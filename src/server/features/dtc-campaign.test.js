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

test("DTC uses the separate mo_banner from the design folder", t => {
  const {body,file} = fixture(t);
  const mobile = path.join(path.dirname(file), "【mo_banner】【DE】750x1000.jpg");
  fs.writeFileSync(mobile, "mobile");
  const [row] = plan(body,sites);
  assert.deepEqual(row.issues, []);
  assert.equal(row.files.bannerMobileImage.path, mobile);
  assert.equal(row.files.bannerPcImage.path, file);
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

test("DTC can stop after publish while still checking the saved draft", async t => {
  const {body,post,upload} = fixture(t);
  const calls = [];
  const result = await publish(body,sites,async (action,data) => {
    calls.push(action);
    return post(action,data);
  },upload);
  assert.deepEqual(calls.slice(-4),["modify","get-list","get-detail","publish"]);
  assert.equal(result.finalReadbackSkipped,true);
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
  let reads = 0;
  const read = async()=>{ reads++; return [{href:component.componentData[1].url,image:"//host/b?ver=1"}]; };
  const args = {post,site,read};
  const {token} = await repairUtm(args);
  assert.deepEqual(writes,[]);
  await assert.rejects(repairUtm({...args,apply:true,token:"stale"}),/预览/);
  const result = await repairUtm({...args,apply:true,token});
  assert.equal(result.published,true);
  assert.equal(reads,3);
  assert.equal(component.componentData[0].url,"/de/a");
  const next = await repairUtm(args);
  assert.equal(next.changes.length,0);
  await repairUtm({...args,apply:true,token:next.token});
  assert.deepEqual(writes,["modify","publish"]);
});

function popupFixture(t, mode = "popup") {
  const setup = fixture(t);
  const {body, file} = setup;
  body.mode = mode;
  const image = path.join(path.dirname(file), "【弹窗】【DE】800x800.jpg");
  fs.writeFileSync(image,"popup");
  const [row] = plan(body, sites);
  assert.deepEqual(row.issues,[]);
  body.token = row.token;
  const existing = {
    moduleType:"popup",shopCode:"DESTORE",configType:"all",isValid:true,configNo:"123",
    content:{...row.popup,popupImage:"mfs.ezvizlife.com/mall/old.jpg"}
  };
  return {...setup,row,image,existing};
}

test("hand-picked images with the same name reach the correct upload slots", async t => {
  const {body,post,component} = fixture(t);
  const {prepareSubmission,submit} = require("./dtc-campaign");
  delete body.assetRootPath;
  body.mode = "both";
  const image = data => [{originalname:"1.png",buffer:Buffer.from(data)}];
  const uploads = {popupImage:image("pop"),bannerPcImage:image("pc"),bannerMobileImage:image("mob")};
  body.token = plan(body,sites,{uploads})[0].token;
  const submission = prepareSubmission(body,sites,uploads);
  const reply = await submit(submission,post,async(action,data)=>{
    if (action === "list") return [];
    assert.equal(data.content.popupImage,"example.org/pop.png");
    return {configNo:"123",isValid:true};
  },async bytes=>({url:"https://example.org/"+bytes+".png"}));
  assert.equal(reply.popup.enabled,true);
  assert.equal(component.componentData[0].pcImg,"example.org/pc.png");
  assert.equal(component.componentData[0].mobileImg,"example.org/mob.png");
});

test("general site preflight binds external URLs to the selected site and uses configured UTM codes", () => {
  const sites = [
    {siteCode:"hq",url:"https://www.ezviz.com/inter",campaignCode:"hq"},
    {siteCode:"vn",url:"https://www.ezviz.com/vn",campaignCode:"vietnam"}
  ];
  const uploads = {popupImage:[{originalname:"1.jpg",buffer:Buffer.from("test")}]};
  const options = {siteConfig:{sites},uploads};
  const body = {siteCode:"hq",mode:"popup",campaignName:"Event",destination:"https://external.example/event",
    onlineAtUtc:"2027-01-01T00:00",offlineAtUtc:"2027-01-10T00:00"};
  const external = plan(body,sites,options)[0];
  assert.equal(external.popup.popupWebUrl,body.destination);
  body.siteCode = "vn";
  assert.notEqual(plan(body,sites,options)[0].token,external.token);
  body.destination = "/vn/event";
  assert.match(plan(body,sites,options)[0].popup.popupWebUrl,/utm_source=vietnam_popup/);
  body.destination = "https://ezviz.com/inter/event";
  assert.throws(()=>plan(body,sites,options),/HQ/);
  body.siteCode = "hq";
  assert.match(plan(body,sites,options)[0].popup.popupWebUrl,/utm_source=hq_popup/);
});

test("popup-only plan ignores missing PC image and enforces upload rules", t => {
  const {body,file,image,row} = popupFixture(t);
  assert.equal(row.slide,null);
  assert.equal(row.popup.popupWebUrl,row.popup.popupMobileUrl);
  assert.match(row.popup.popupWebUrl,/de_popup&utm_medium=popup&utm_campaign=web_de_popup$/);
  fs.unlinkSync(file);
  assert.equal(plan(body,sites)[0].token,row.token);
  fs.writeFileSync(image,Buffer.alloc(512*1024));
  assert.match(plan(body,sites)[0].issues.join(),/512/);
  assert.throws(()=>plan({...body,mode:"unknown"},sites),/投放/);
});

test("Popup creates and enables without reading again after switch", async t => {
  const {body,upload} = popupFixture(t);
  const calls=[];
  const post = async (action,data) => {
    calls.push(action);
    if (action==="list") return [];
    if (action==="create") {
      assert.equal(data.content.popupFrequency,2);
      assert.equal(data.configType,"all");
      return {configNo:"456",isValid:false};
    }
    assert.deepEqual(data,{configNo:"456",moduleType:"popup",isValid:true});
  };
  const r=await publish(body,sites,null,upload,post);
  assert.equal(r.popup.enabled,true);
  assert.deepEqual(calls,["list","list","create","switch"]);
});

test("combined mode stops before banner on wrong shop or popup schedule", async t => {
  const {body,post,writes,upload,existing}=popupFixture(t,"both");
  await assert.rejects(publish(body,sites,post,upload,async()=>[{...existing,shopCode:"FRSTORE"}]),/站点/);
  existing.content.startTime="2026-12-20 00:00:00";
  await assert.rejects(publish(body,sites,post,upload,async()=>[existing]),/档期/);
  assert.deepEqual(writes,[]);
});

test("expired Popup reuse requires an explicit new preview and only updates the same slot", async t => {
  const {body,upload,existing} = popupFixture(t);
  existing.content.startTime = "2020-01-01 00:00:00";
  existing.content.endTime = "2020-01-10 00:00:00";
  const writes = [];
  const post = async (action,data) => {
    if (action === "list") return [existing];
    writes.push([action,data.configNo]);
  };
  await assert.rejects(publish(body,sites,null,upload,post),/过期/);
  body.reuseExpired = true;
  await assert.rejects(publish(body,sites,null,upload,post),/重新预检/);
  body.token = plan(body,sites)[0].token;
  for (const value of ["2020-02-31 00:00:00","2019-01-01 00:00:00","2099-01-01 00:00:00"]) {
    existing.content.endTime = value;
    await assert.rejects(publish(body,sites,null,upload,post),/档期/);
  }
  existing.content.endTime = "2020-01-10 00:00:00";
  await publish(body,sites,null,upload,post);
  assert.deepEqual(writes,[["update",existing.configNo]]);
});

test("Popup activation uses a missing create identifier only after exact matching", async t => {
  const {body,upload,existing} = popupFixture(t);
  let created, calls = [];
  const post = async (action,data) => {
    calls.push(action);
    if (action === "list") return created ? [created] : [];
    if (action === "create") created = {...existing,isValid:false,content:{...data.content,popupImage:"other"}};
  };
  await assert.rejects(publish(body,sites,null,upload,post),/编号/);
  assert.deepEqual(calls,["list","list","create","list"]);
});

test("combined mode updates matching popup and reports partial failures", async t => {
  const {body,post,writes,upload,existing}=popupFixture(t,"both");
  const calls=[];
  const answer=await publish(body,sites,post,upload,async(action,data)=>{
    calls.push(action);
    if(action==="list") return [existing];
    assert.equal(data.configNo,existing.configNo);
    assert.equal(data.content.popupImage,"mfs.ezvizlife.com/mall/mock.png");
  });
  assert.equal(answer.popup.action,"已更新");
  assert.deepEqual(writes,["modify","publish"]);
  assert.deepEqual(calls,["list","list","update"]);
  const other=popupFixture(t,"both");
  await assert.rejects(publish(other.body,sites,other.post,upload,async action=>{
    if(action==="list") return [existing];
    throw new Error("update failed");
  }), /Banner 发布接口已成功.*update failed/);
});
