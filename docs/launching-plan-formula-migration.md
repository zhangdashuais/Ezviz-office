# `[NEW] Website Product Launching Plan` 公式反转方案（总表 → 子表）

## 1. 当前表格结构（2026-12-25 实测）

- 表格 ID：`1WB-qHIK6_jjH56ubzytJyOerl_HsrYJ08zslkMg3Vig`
- 当前数据流向：
  1. **产品基础信息（`A4:D1010`）**：总表 `Product Status`（`gid=0`）为数据源，各国家分表 `A4:D1408` 通过 `FILTER('Product Status'!A4:D1408, 'Product Status'!A4:A1408 <> "")` 自动同步。
  2. **站点 `Page Status` & `WTB button`**：**目前是反向的（子表 → 总表）**！
     - 子表 `H` 列（`Page Status`）和 `J` 列（`WTB button`）是静态值；
     - 总表 `Product Status` 第 4 行用数组公式拉取子表：
       ```gs
       =IF(A4:A1010="",, {XLOOKUP(A4:A1010, DE!A:A, DE!H:H)&"", XLOOKUP(A4:A1010, DE!A:A, DE!J:J)&""})
       ```
- **实测隐患提醒**：
  1. 以下 4 个分表表名含有前后空格，脚本已按 `trim()` 兼容：`' TH'`、`' LA'`、`'ARG '`、`' AU'`。
  2. 总表 `Product Status` 的 28 个站点 `Page Status` 列中**暂未包含 `MX` 和 `SAS`**（`MX` 已有独立分表 `MX`，`SAS` 无分表）。
  3. 总表 `Product Status` 当前未包含 `DL05` / `DL05 (5085)` / `DL05 (6068)` 产品行，产品上架自动回填时会弹窗提醒确认，不会自动插行。
  4. 本地 `runtime/ga4-oauth-token.json` 当前报错 `Token has been expired or revoked.`，重新授权前自动化无法直接改写在线表格。

## 2. 改造目标（总表 `Live` → 子表自动同步 `Live`）

将所有国家站点 `Page Status`（及可选 `WTB button`）的权威数据源反转到总表 `Product Status`：
1. **总表 `Product Status`**：先快照保存当前公式计算出的显示值（如 `"Live"`），再清除站点列的 `XLOOKUP` 数组公式并回填静态值，使其可直接手动/API 写入 `"Live"`。
2. **各国家分表（子表）**：将 `H` 列（`Page Status`）与 `J` 列（`WTB button`）改为按产品名引用总表 `Product Status` 对应列：
   ```gs
   =IF($A4="",, IFERROR(XLOOKUP($A4, 'Product Status'!$A$4:$A$1010, 'Product Status'!$I$4:$I$1010), ""))
   ```
   （以 `DE` 对应的总表 `I` 列为例）。

## 3. 一键迁移 Apps Script（含安全备份检查）

由于本地 Google OAuth Token 已过期，你可以二选一：
- **方式 A**：在 `EZVIZ Office` 设置中重新完成 Google 授权后，告知我代为执行迁移并核验；
- **方式 B**：打开该 Google 表格 → `扩展程序` → `Apps Script` → 新建脚本文件粘贴以下函数并运行 `migrateMasterToChildSync()`（运行前建议先在 Google 表格 `文件 → 制作副本` 备份一份！）：

```javascript
function migrateMasterToChildSync() {
  var ss = SpreadsheetApp.openById("1WB-qHIK6_jjH56ubzytJyOerl_HsrYJ08zslkMg3Vig");
  var master = ss.getSheetByName("Product Status");
  var lastRow = 1010;
  var masterHeaders = master.getRange(2, 1, 1, master.getLastColumn()).getDisplayValues()[0];
  var masterSubs = master.getRange(3, 1, 1, master.getLastColumn()).getDisplayValues()[0];

  var sheetsByCode = {};
  ss.getSheets().forEach(function (s) {
    var code = s.getName().trim().toLowerCase();
    if (code && code !== "product status" && code !== "read me") sheetsByCode[code] = s;
  });

  // 1) Snapshot current computed values in master BEFORE removing XLOOKUP formulas
  var pending = [];
  for (var c = 0; c < masterHeaders.length; c++) {
    var siteCode = String(masterHeaders[c] || "").trim().toLowerCase();
    var sub = String(masterSubs[c] || "").trim().toLowerCase();
    if (!siteCode || siteCode === "eu") continue;
    var isPage = /page\s*status/.test(sub);
    var isWtb = /wtb/.test(sub);
    if (!isPage && !isWtb) continue;
    var child = sheetsByCode[siteCode];
    if (!child) continue;
    pending.push({
      siteCode: siteCode,
      masterCol: c + 1,
      child: child,
      childCol: isPage ? 8 : 10, // H=8 (Page Status), J=10 (WTB button)
      values: master.getRange(4, c + 1, lastRow - 3, 1).getDisplayValues()
    });
  }

  // 2) Replace master formulas with static snapshot values
  pending.forEach(function (p) {
    var rng = master.getRange(4, p.masterCol, lastRow - 3, 1);
    rng.clearContent();
    rng.setValues(p.values.map(function (r) { return [r[0] === "#N/A" ? "" : r[0]]; }));
  });
  SpreadsheetApp.flush();

  // 3) Point child H / J columns to master Product Status via XLOOKUP
  pending.forEach(function (p) {
    var colLetter = master.getRange(1, p.masterCol).getA1Notation().replace(/\d+/g, "");
    var formulas = [];
    for (var r = 4; r <= lastRow; r++) {
      formulas.push(['=IF($A' + r + '="",,IFERROR(XLOOKUP($A' + r + ',\'Product Status\'!$A$4:$A$' + lastRow + ',\'Product Status\'!$' + colLetter + '$4:$' + colLetter + '$' + lastRow + '),""))']);
    }
    p.child.getRange(4, p.childCol, lastRow - 3, 1).setFormulas(formulas);
    p.child.getRange(1, p.childCol).setValue("Auto from Product Status (Do NOT edit)");
  });
  SpreadsheetApp.flush();
}
```

## 4. `EZVIZ Office` 自动兼容策略
`src/server/features/launching-plan-publish-sync.js` 已同时兼容迁移前后：
- **迁移后**（总表为静态值，子表为公式）：写入总表 `Product Status` 对应站点 `Page Status` 列 `"Live"`，子表自动同步（跳过子表公式单元格）；
- **双写兼容**（若总表与子表均非公式）：按你的要求同时写入总表与子表 `"Live"`；
- **迁移前**（总表仍为 `XLOOKUP` 数组公式）：保护公式不覆盖，仅写子表 `H` 列 `"Live"` 让总表联动，并在日志提示；
- **找不到产品或重名**：不自动插行，返回 `missing` / `ambiguous`，前端自动弹窗提醒确认。
