# Category Page 与 Combination 后台方案文档

本文档记录 2026-12-25 实测采集的 EZVIZ 国际商城后台 `Category Page` 与 `Combination` 真实页面路由、接口契约、请求体结构与安全操作流程，供后续在 `EZVIZ Office` 中开发新功能（如产品上架/修订后自动挂分类页、变体产品自动建立 Combination 关联）直接复用。

## 1. 后台入口与前置条件

两个模块当前均位于旧版商城后台 `https://shop.ezvizlife.com`（不会重定向至 `new-shop`）：

| 功能模块 | 列表页路由 | 编辑 / 新增页路由 | 前端 JS 模块 |
| --- | --- | --- | --- |
| Category Page | `/category/index` | `/category/sub-edit?id=<catId>&method=edit` | `business/category/0.0.1/sub.js` |
| Combination | `/combination/index` | `/combination/edit?method=add&shop_code=<SHOP_CODE>`<br>`/combination/edit?method=edit&id=<combination_id>&shop_code=<SHOP_CODE>` | `business/combination/0.0.1/index.js`<br>`business/combination/0.0.1/edit.js` |

注：`shop_code` 可通过 `GET /to/buy/shop/query/list?shop_code=<CODE>` 获取（例如 `SASSTORE`、`AFSTORE`、`INSTORE`、`MYSTORE`、`IDSTORE`）。

## 2. Category Page（分类页挂载）接口契约

### 2.1 读取与查询
- **分类列表**：`GET https://shop.ezvizlife.com/category/list?page=1`
  - 返回 `data.list[]`，关键字段：`id`、`shop_code`、`cat_name`、`cat_name_alias`、`parent_id`、`isvalid`、`sort`、`level`、`extend_data.goods`（逗号分隔的 `goods_id` 字符串）、`extend_data.star_goods`。
- **分类详情**：`GET https://shop.ezvizlife.com/category/detail?id=<catId>`
  - 返回单个分类完整记录（含 `extend_data` 下全部 Banner/导航图/广告图/`goods`/`star_goods`）。
- **别名列表**：`GET https://shop.ezvizlife.com/category/query-cat-name-alias`
- **可选商品搜索**：`GET https://shop.ezvizlife.com/goods/get-can-show-list?page=1&page_size=50&goods_name=<keyword>`
  - 注意：真实商品数组位于 `data.data`，总数为 `data.total`（不是 `data.list`）。

### 2.2 保存接口
- **请求**：`POST https://shop.ezvizlife.com/category/save`（`application/x-www-form-urlencoded`，按 jQuery `$.ajax` 默认序列化）
- **必需字段**（修改前必须先 `GET /category/detail` 完整备份并原样透传其余字段，禁止漏传图片/Banner 字段导致被清空）：

```js
{
  id: String(d.id),
  cat_name: d.cat_name || "",
  cat_name_alias: d.cat_name_alias || "",
  parent_id: String(d.parent_id ?? 0),
  sort: String(d.sort ?? 0),
  isvalid: d.isvalid ? 1 : 0,
  extend_data: {
    cat_desc: ext.cat_desc ?? "",
    cat_desc_link: ext.cat_desc_link ?? "",
    about: ext.about ?? "",
    about_mobile: ext.about_mobile ?? "",
    banner_url: ext.banner_url ?? "",
    banner_link: ext.banner_link ?? "",
    banner_url_mobile: ext.banner_url_mobile ?? "",
    banner_link_mobile: ext.banner_link_mobile ?? "",
    nav_url: ext.nav_url ?? "",
    ad_src: ext.ad_src ?? "",
    ad_link: ext.ad_link ?? "",
    ad_src_mobile: ext.ad_src_mobile ?? "",
    ad_link_mobile: ext.ad_link_mobile ?? "",
    goods: nextGoodsIds.join(","), // 仅在参考产品旁插入或追加新 goods_id，保留原有全部顺序
    star_goods: ext.star_goods ?? ""
  }
}
```

### 2.3 自动挂分类页安全流程（未来新功能设计）
1. 输入：`siteCode`、`referenceProductName`（如 `DL05`）、`targetProductName`（如 `DL05 (5085)`）。
2. 在后台解析两款产品的 `goods_id`（精确匹配）。
3. 遍历 `GET /category/list?page=1`，找出所有 `extend_data.goods` 包含参考产品 `goods_id` 的分类：
   - 若某分类已包含目标产品 `goods_id`，跳过该分类（幂等）。
   - 若仅含参考产品，记录为待更新分类（优先预览展示：分类 ID、名称、层级、已有商品数、插入位置）。
4. 提交前保存 `GET /category/detail?id=<catId>` 原始快照。
5. 将目标 `goods_id` 插入到参考产品 `goods_id` 后一位（或列表末尾），原样保留其余 `extend_data` 字段后调用 `POST /category/save`。
6. 提交后回读 `GET /category/detail?id=<catId>` 核验：目标 `goods_id` 存在、原有全部 `goods_id` 未丢失、`nav_url`/`ad_src`/`banner_url` 未变更。

## 3. Combination（变体产品组合链接）接口契约

### 3.1 读取与查询
- **店铺列表**：`GET https://shop.ezvizlife.com/to/buy/shop/query/list?shop_code=<SHOP_CODE>`
- **组合列表**：`GET https://shop.ezvizlife.com/combination/list?page=1&shop_code=<SHOP_CODE>`
  - 返回 `data.list[]`，含 `combination_id`（UUID）、`combination_name`、`isvalid`（`"enable"`/`"disable"`）、`goods_names`；`data.meta.total` 为总数。
- **组合详情**：`GET https://shop.ezvizlife.com/combination/detail?combination_id=<uuid>`
  - 返回 `data.relations[]`，每项含 `goods_id`、`goods_name`、`sort`。

### 3.2 新增 / 编辑保存接口
- **请求**：`POST https://shop.ezvizlife.com/combination/save`（`application/x-www-form-urlencoded`，jQuery `$.ajax` 默认序列化）
- **请求体**：

```js
{
  combination_id: "", // 新增留空；编辑传已有 UUID
  combination_name: "DL05",
  isvalid: 1, // 1=enable, 0=disable
  combination_data: [
    { goods_id: 532803, goods_name: "DL05 (5085)", sort: 0 },
    { goods_id: 532815, goods_name: "DL05 (6068)", sort: 1 }
  ]
}
```

### 3.3 删除接口（仅作记录，自动化不默认调用）
- `POST /combination/delete`，参数 `{ combination_id }`。

### 3.4 自动建立 Combination 安全流程（未来新功能设计）
1. 输入：`siteCode`、`combinationName`（如 `DL05`）、有序产品清单（如 `["DL05 (5085)", "DL05 (6068)"]`）。
2. 检查各产品在目标站是否都存在并取得精确 `goods_id` / `goods_name`；任一缺失则中止或告警跳过。
3. 读取 `GET /combination/list?page=1&shop_code=<SHOP_CODE>`：
   - 若已存在同名 Combination，先 `GET /combination/detail` 查看现有 `relations`，按合并或人工确认策略更新（不重复创建）。
   - 若不存在，新建 `combination_id: ""`、`isvalid: 1`。
4. 提交 `POST /combination/save` 后回读 `list` 与 `detail`，确认 `relations` 中目标 `goods_id` 顺序与数量一致。

## 4. 建议的后端 API 与界面扩展规划（后续开发参考）
- `POST /api/category-combination/preview`：输入 `siteCodes`、`referenceProductName`、`targetProductName`、`combinationName`、`combinationProducts`，只读返回每个站点：
  - 目标产品存在性检查
  - 参考产品所在分类清单与待新增分类项
  - 现有 Combination 冲突与待创建/待追加项
- `POST /api/category-combination/submit`：校验预览快照指纹，逐站备份 `category/detail` 与 `combination/detail`，先更新分类页再保存 Combination，逐项回读验证并返回报告。
- 安全边界：
  - 所有写操作走 `browserAuth.runWithShopLock` 互斥锁，避免与产品上架/修订抢占浏览器。
  - 若目标产品 `5085` / `6068` 尚未存在，不创建空占位或模糊匹配旧产品，直接标为 `skipped` 并说明缺少的产品。
  - 默认不在预览接口执行任何保存操作。
