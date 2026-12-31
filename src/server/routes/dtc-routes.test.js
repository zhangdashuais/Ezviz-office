const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const {registerDtcRoutes} = require("./dtc-routes");

test("general campaign route accepts configured sites independently from DTC and blocks stale submissions", async t => {
  const app = require("express")();
  const config = {sites:[
    {siteCode:"vn",url:"https://www.ezviz.com/vn",enabled:true},
    {siteCode:"fr",url:"https://www.ezviz.com/fr",enabled:true},
    {siteCode:"jp",url:"https://www.ezviz.com/jp",enabled:false}
  ]};
  let shopCalls = 0;
  registerDtcRoutes(app,{
    readCampaignConfig:()=>config, getCampaignSites:c=>c.sites,
    browserAuth:{runWithShopLock:(_,work)=>work()},
    credentialDomainForSite:()=>{ shopCalls++; throw new Error("shop access"); }
  });
  const server = app.listen(0,"127.0.0.1");
  await require("node:events").once(server,"listening");
  t.after(()=>server.close());
  async function request(fields={},scope="site-campaign") {
    const form = new FormData();
    const body = {siteCode:"vn",mode:"both",action:"plan",campaignName:"Ra mắt",destination:"/vn/event?item=123#details",
      popupDestination:"https://partner.example/path?ref=1",reuseExpired:true,color:"Black",
      onlineAtUtc:"2027-01-01T00:00",offlineAtUtc:"2027-01-10T00:00",...fields};
    for (const [key,value] of Object.entries(body)) form.set(key,value);
    for (const role of ["bannerPcImage","bannerMobileImage","popupImage"]) form.set(role,new Blob([role]),"1.jpg");
    const endpoint = "http://127.0.0.1:" + server.address().port + "/api/" + scope + "/single";
    return (await fetch(endpoint,{method:"POST",body:form})).json();
  }
  const [row] = (await request()).rows;
  assert.equal(row.slide.model,"Ra mắt");
  assert.equal(row.slide.url,"https://www.ezviz.com/vn/event?item=123&utm_source=vn_banner&utm_medium=banner1&utm_campaign=web_vn_banner#details");
  assert.equal(row.popup.popupWebUrl,"https://partner.example/path?ref=1");
  assert.equal(row.popup.popupMobileUrl,row.popup.popupWebUrl);
  assert.match((await request({action:"publish",token:row.token,campaignName:"Changed"})).error,/重新预检/);
  assert.match((await request({siteCode:"jp"})).error,/启用/);
  assert.match((await request({destination:"/fr/promo"})).error,/FR/);
  assert.match((await request({destination:"javascript:alert(1)"})).error,/跳转链接/);
  assert.match((await request({},"dtc")).error,/单个/);
  const fr = {siteCode:"fr",campaignName:"Promotion",destination:"/fr/store/topic/hot-sale",popupDestination:""};
  const dtc = (await request(fr,"dtc")).rows[0];
  const generic = (await request(fr)).rows[0];
  assert.deepEqual(generic.slide,dtc.slide);
  assert.deepEqual(generic.popup,dtc.popup);
  assert.notEqual(generic.token,dtc.token);
  assert.equal(shopCalls,0);
});

test("single-site upload needs no folder or naming convention and binds each image independently", async t => {
  const app = require("express")();
  let shopCalls = 0;
  registerDtcRoutes(app,{
    readCampaignConfig:()=>({}), getCampaignSites:()=>[{enabled:true,siteCode:"fr"}],
    browserAuth:{runWithShopLock:(_,work)=>work()},
    credentialDomainForSite:()=>{ shopCalls++; throw new Error("shop access"); }
  });
  const server = app.listen(0,"127.0.0.1");
  await require("node:events").once(server,"listening");
  t.after(()=>server.close());
  const endpoint = "http://127.0.0.1:" + server.address().port + "/api/dtc/single";
  async function request(fields = {}, images = {}) {
    const form = new FormData();
    const body = {siteCode:"fr",mode:"both",action:"plan",onlineAtUtc:"2027-01-01T00:00",offlineAtUtc:"2027-01-10T00:00",...fields};
    for (const [key,value] of Object.entries(body)) form.set(key,value);
    for (const [key,bytes] of Object.entries(images)) form.set(key,new Blob([bytes]),"定稿.jpg");
    return (await fetch(endpoint,{method:"POST",body:form})).json();
  }
  const images = {bannerPcImage:"a",bannerMobileImage:"b",popupImage:"c"};
  const [row] = (await request({reuseExpired:true},images)).rows;
  assert.ok(row.token);
  assert.equal(row.reuseExpired,true);
  assert.equal(row.files.popupImage.path,"定稿.jpg");
  assert.equal(row.slide.model,"Promotion");
  const different = {...images,bannerMobileImage:"a",bannerPcImage:"b"};
  const denied = await request({action:"publish",token:row.token,reuseExpired:true},different);
  assert.match(denied.error,/重新预检/);
  assert.match((await request({siteCode:"all"},images)).error,/单个/);
  assert.match((await request({mode:"popup"},{popupImage:Buffer.alloc(512*1024)})).rows[0].issues.join(),/512/);
  assert.match((await request({mode:"popup"})).rows[0].issues.join(),/Popup/);
  assert.equal((await request({mode:"banner"},{bannerPcImage:"a"})).rows[0].files.bannerMobileImage.fallbackFromPc,true);
  assert.equal(shopCalls,0);
});

test("local DTC previews pin image bytes and reject stale submissions before shop access", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),"dtc-preview-"));
  t.after(() => fs.rmSync(root,{recursive:true,force:true}));
  fs.mkdirSync(path.join(root,"de"));
  const file = path.join(root,"de","PC_banner.jpg");
  fs.writeFileSync(file,"before");
  const handlers = {};
  let shopCalls = 0;
  registerDtcRoutes({
    get: (_,fn) => { handlers.preview = fn; },
    post: (_,fn) => { handlers.action = fn; }
  }, {
    readCampaignConfig:()=>({}), getCampaignSites:()=>[{enabled:true,siteCode:"de"}],
    browserAuth:{runWithShopLock:(_,work)=>work()},
    credentialDomainForSite:()=>{ shopCalls++; throw new Error("shop access"); }
  });
  const res = {
    json:value=>value, send:value=>value, sendStatus:code=>code,
    set(headers) { assert.equal(headers["Cache-Control"],"no-store"); },
    type(mime) { assert.equal(mime,"image/jpeg"); return this; },
    status(code) { assert.equal(code,400); return this; }
  };
  const body = {siteCode:"de",assetRootPath:root,onlineAtUtc:"2027-01-01T00:00",offlineAtUtc:"2027-01-10T00:00"};
  const plan = async () => (await handlers.action({params:{action:"plan"},body},res)).rows[0];
  const row = await plan();
  const next = await plan();
  assert.equal(row.token,next.token);
  assert.notEqual(row.previews.bannerPcImage,next.previews.bannerPcImage);
  assert.equal(row.previews.bannerPcImage,row.previews.bannerMobileImage);
  const id = row.previews.bannerPcImage.split("/").at(-1);
  const preview = id => handlers.preview({params:{id}},res);
  assert.equal(await preview(file),404);
  assert.equal((await preview(id)).toString(),"before");
  fs.writeFileSync(file,"change");
  assert.equal(await preview(id),409);
  const result = await handlers.action({params:{action:"publish"},body:{...body,token:row.token}},res);
  assert.match(result.error,/重新预检/);
  assert.equal(shopCalls,0);
});
