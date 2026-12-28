# EZVIZ 官网巡查

独立命令入口为 npm run audit:ezviz-sites。

产品标语语种巡查：

- 标语选择器：`.site-product-desc.J_SiteProductDesc`
- 站点地区入口：`.yf.yf-shop-region`
- 优先使用页面 `<html lang>` 判断站点语种，缺失时使用 URL 国家/地区段
- 短文本证据不足时标记为 `unknown`，不直接报错
- 仅将高置信度、明显与站点语种不一致的标语加入问题清单

产品详情页巡查（随机巡查范围）：

- 从 `.site-product-btns-link.J_SiteProductDetailLink` 进入详情页
- 检查产品详情页能否打开、Detail 正文是否存在
- 检查产品标语是否存在
- 检查产品标语语言是否与站点一致
- 检查 Detail 正文语言是否与站点一致
- 不检查 Support、Datasheet、图片、导航菜单或页面内链接

随机多站点任务：

- 从 `/choose-country-region` 动态发现站点
- 从每个站点导航读取 Security Cameras 与 Smart Home 分类
- 每个站点从两个分类中随机抽取 5 个不重复产品
- 对每个产品只执行标语与 Detail 存在性、语种一致性巡查
- 在命令行输出进度并生成问题报告

Campaign Audit 巡查逻辑已迁入本项目，可直接运行 `scripts/check-homepage-campaign-rendered.mjs`，默认读取 `config/banner-check.json`。
