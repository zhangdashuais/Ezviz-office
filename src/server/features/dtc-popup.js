"use strict";

const { isDeepStrictEqual } = require("node:util");

async function readPopup(post, siteCode) {
  const rows = await post("list", {moduleType:"popup", page:1, pageSize:50});
  if (!Array.isArray(rows) || rows.length > 1) throw new Error("Popup 列表不唯一，请先核对后台");
  const item = rows[0];
  if (!item) return null;
  if (item.shopCode !== siteCode.toUpperCase() + "STORE" || item.moduleType !== "popup" ||
      !item.configNo || !item.content || typeof item.isValid !== "boolean") {
    throw new Error("Popup 站点或配置异常，已停止");
  }
  return item;
}

async function preparePopup(post, {siteCode, popup, reuseExpired}) {
  const item = await readPopup(post, siteCode);
  if (!item) return null;
  const old = item.content;
  if (item.configType !== "all" || old.popupType !== "image" || old.popupName !== popup.popupName) {
    throw new Error("已有其他 Popup，未覆盖。请核对原配置");
  }
  if (old.startTime === popup.startTime && old.endTime === popup.endTime) return item;
  // Use the same UTC convention as the schedule fields. Never replace a current or future slot.
  const timestamp = value => {
    if (!/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value)) return NaN;
    const date = new Date(value.replace(" ", "T") + "Z");
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0,19).replace("T"," ") === value
      ? date.getTime() : NaN;
  };
  const end = timestamp(old.endTime);
  if (!(timestamp(old.startTime) < end) || end >= Date.now() || old.endTime > popup.startTime) {
    throw new Error("已有其他档期，尚未结束、时间不明或与新档期重叠，未覆盖");
  }
  if (!reuseExpired) throw new Error("同名 Popup 已过期。勾选复用后重新预检即可更新");
  return item;
}

async function submitPopup(post, row, original, image) {
  const popupImage = await image(row.files.popupImage);
  const latest = await readPopup(post, row.siteCode);
  if (!isDeepStrictEqual(latest, original)) throw new Error("Popup 在上传期间被修改，未保存");
  const content = {...row.popup, popupImage};
  const config = {moduleType:"popup", configType:"all", content};
  let configNo = original?.configNo;
  let enabled = original?.isValid;
  let action;
  if (original) {
    const same = Object.entries(content).every(([key,value]) => original.content[key] === value);
    if (!same) await post("update", {...config,configNo});
    action = same ? "原配置一致" : "已更新";
  } else {
    const created = await post("create",config);
    configNo = created?.configNo;
    enabled = created?.isValid;
    // Some create responses omit the new identifier needed for activation.
    if (!configNo || typeof enabled !== "boolean") {
      const saved = await preparePopup(post,row);
      if (!saved || (configNo && saved.configNo !== configNo) || Object.entries(content).some(([key,value]) => saved.content[key] !== value)) throw new Error("未能确定新建 Popup 编号，未执行启用");
      ({configNo,isValid:enabled} = saved);
    }
    action = "已新建";
  }
  if (!enabled) await post("switch",{moduleType:"popup",configNo,isValid:true});
  return {action,configNo,enabled:true};
}

module.exports = { readPopup, preparePopup, submitPopup };
