const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const {plan, publish, codes} = require("./dtc-campaign");
const sites = codes.map(siteCode => ({siteCode}));

function fixture(t) {
  const assetRootPath = fs.mkdtempSync(path.join(os.tmpdir(),"dtc-"));
  t.after(() => fs.rmSync(assetRootPath,{recursive:true, force:true}));
  const file = path.join(assetRootPath,"德国","banner-pc.png");
  fs.mkdirSync(path.dirname(file));
  fs.writeFileSync(file,"mock");
  const body = {assetRootPath, onlineAtUtc:"2027-01-01T00:00", offlineAtUtc:"2027-02-01T00:00", color:"Black"};
  const rows = plan(body,sites);
  Object.assign(body,{siteCode:"de",token:rows[0].token});
  const writes = [];
  const component = {componentType:"swipeBanner",componentId:3,componentData:[{url:"old",nested:{id:1}}]};
  const post = async (action,data) => {
    if (action === "get-list") return [{status:1,themeNo:"123",template:"web.index.index6"}];
    if (action === "get-detail") return structuredClone({themeNo:"123",regions:[{regionId:2,components:[component]}]});
    writes.push(action);
    if (action === "modify") component.componentData = structuredClone(data.componentData);
    if (action === "publish") assert.deepEqual(data,{themeNo:"123"});
  };
  const upload = async () => ({url:"https://mfs.ezvizlife.com/mall/mock.png"});
  return {body,rows,file,component,post,writes,upload};
}

test("DTC validates UTC, aliases, mobile fallback and duplicates", t => {
  const {body,rows,file} = fixture(t);
  assert.equal(rows.length,5);
  assert.equal(rows[0].slide.timerOnline,"2027-01-01 00:00:00");
  assert.equal(rows[0].files.bannerMobileImage.fallbackFromPc,true);
  assert.ok(rows.slice(1).every(r => r.issues.length));
  assert.throws(()=>plan({...body,offlineAtUtc:body.onlineAtUtc},sites));
  fs.copyFileSync(file,file.replace("png","jpg"));
  assert.ok(plan(body,sites)[0].issues.length);
});

test("publish inserts first, preserves existing data, refuses duplicates", async t => {
  const {body,component,post,writes,upload} = fixture(t);
  await publish(body,sites,post,upload);
  const [first,old] = component.componentData;
  assert.equal(first.model,"Angebote");
  assert.equal(first.color,"#2C2C2C");
  assert.equal(first.pcImg,first.mobileImg);
  assert.match(first.url,/de\/store\/topic\/hot-sale\?utm_source=de_banner&utm_medium=banner1&utm_campaign=web_de_banner$/);
  assert.deepEqual(old,{url:"old",nested:{id:1}});
  await assert.rejects(publish(body,sites,post,upload),/相同档期/);
  assert.deepEqual(writes,["modify","publish"]);
});

test("changed files and concurrent edits stop before modify", async t => {
  const {body,component,file,post,writes,upload} = fixture(t);
  await assert.rejects(publish(body,sites,post,async()=>{component.componentData.push({});return upload();}),/已变化/);
  fs.writeFileSync(file,"changed");
  await assert.rejects(publish(body,sites,post,upload),/预检/);
  assert.deepEqual(writes,[]);
});

test("inconsistent readback stops publication", async t => {
  const {body,component,post,writes,upload} = fixture(t);
  await assert.rejects(publish(body,sites,async(action,data)=>{
    const result = await post(action,data);
    if(action === "modify") component.componentData.shift();
    return result;
  },upload),/已保存，未发布/);
  assert.deepEqual(writes,["modify"]);
});

const { repairUtm, visibleSlides, planUtm } = require("./dtc-utm");
const site = {siteCode:"de",url:"https://www.ezviz.com/de"};
test("UTM positions include external slides but skip hidden and duplicate swiper clones", () => {
  const html = '<div class="home-banner js-widget-wrapper"><div class="swiper-container-home"><div class="swiper-wrapper">' +
    '<div class="swiper-slide swiper-slide-duplicate"></div><div class="swiper-slide"><a href="https://example.org"></a></div>' +
    '<div class="swiper-slide"><a href="/de/test?a=%20&amp;utm_medium=banner5#spec"></a></div></div></div></div>';
  const live = visibleSlides(html);
  const slides = [{url:"/de/hidden"},{url:live[0].href},{url:live[1].href}];
  const changes = planUtm(slides,live,site,{});
  assert.deepEqual(changes,[{index:2,position:2,from:slides[2].url,to:"/de/test?a=%20&utm_source=de_banner&utm_medium=banner2&utm_campaign=web_de_banner#spec"}]);
  assert.throws(()=>planUtm([...slides,slides[2]],live,site,{}),/唯一/);
  assert.throws(()=>planUtm(slides.slice(0,2),live,site,{}),/唯一/);
});

test("UTM repair requires current preview, preserves hidden slides and skips second publish", async t => {
  const {component,post,writes} = fixture(t);
  component.componentData = [{url:"/de/a",pcImg:"host/a"}, {url:"/de/a",pcImg:"host/b"}];
  const read = async()=>[{href:component.componentData[1].url,image:"//host/b?ver=1"}];
  const args = {post,site,read};
  const {token} = await repairUtm(args);
  assert.deepEqual(writes,[]);
  await assert.rejects(repairUtm({...args,apply:true,token:"stale"}),/预览/);
  const result = await repairUtm({...args,apply:true,token});
  assert.equal(result.verified,true);
  assert.equal(component.componentData[0].url,"/de/a");
  const next = await repairUtm(args);
  assert.equal(next.changes.length,0);
  await repairUtm({...args,apply:true,token:next.token});
  assert.deepEqual(writes,["modify","publish"]);
});
