# EZVIZ 国际商城后台导航清单

本清单于 2026-07-21 通过 Playwright CLI 从国际站后台实时提取，登录后的采集入口为 `https://shop.ezvizlife.com/templates/index`。

页面实际使用的导航容器是 `.sidebar .nav-bar`，当次采集未发现字面量为 `.navigation` 的 CSS 类。页面可能同时渲染多份响应式侧栏，因此扩展脚本应按 `route + label` 去重，不应依赖菜单在 DOM 中只出现一次。

机器可读配置位于 `src/server/config/shop-navigation.json`，辅助查询方法位于 `src/server/features/shop-navigation.js`。

本地平台的“一键内联打包”会同步完成 Webflow CSS 作用域处理，并把编辑器产生的同族数字后缀类在 HTML、CSS 和组合选择器中统一为基础类；`w-*` 系统类及没有同族证据的单个编号类保持不变。打包 CSS 时按所选 HTML 保留用到的类选择器并移除未使用的类选择器；Webflow 动态类、非类规则、动画与字体声明保留。原 991/767/479（兼容 476）断点按顺序合并为唯一的 `max-width: 767px` 移动端规则，479 规则覆盖同属性的 767 规则；>767px 直接使用 PC 样式。已上架产品执行同一断点归一时只修改 Details 的 `<style>`；商城若重排 HTML 空白，回读内容再次归一后无变化即视为通过，其他 Detail 操作仍逐字校验。最终 CSS 固定附加 `.page.page-webflow b, .page.page-webflow strong { font-weight: 500 !important; }`，每个 `li` 的 `style` 固定为 `list-style: decimal;`，但保留原有 class。最终 HTML 输出前把 `&amp;` 还原为 `&`。可选输出 `head`、`body` 标签；默认不输出，便于粘贴到商城后台。最终代码始终以 `<!-- product detail webflow -->` 标记开头，包括保留 `head`、`body` 时。下载 `store.html` 的同时在页面展示最终 CSS，并提供 `webflow.scoped.css` 下载。“图片 AI 标志”的输出超过 512 KB 时会保持原分辨率转为 JPG 并降低画质；最低画质仍超限时明确报错，不会缩放图片。其“DOC上传”使用文件服务 `service/attach` 动态 token 批量上传 PDF，并为每个成功文件生成一个与 `declaration-of-conformity.html` 一致的独立 `<li>` 标签，不包含外层 `<ul>`；“PDF / HTML 文字对比”可上传总语言包还原 `goods.xxx` 字段；生成字段修改建议后，可将建议应用到原始 HTML 的对应语言字段，并在页面显示完整修改版源码，不覆盖用户原文件。若原始 HTML 是片段，输出仍保持片段，不额外补 `DOCTYPE` / `html` 外层标签。

本地 GA4 / Google 数据连接会把十分钟有效的 OAuth 临时状态保存在忽略 Git 的 `runtime/ga4-oauth-pending.json`，即使授权期间后台进程重载，回调也能继续完成；成功后立即清除对应状态。

“图片 AI 标志”的标志文案默认是 `AI MODIFIED`，可选择自动或 8–64 px 固定字号，自动时图片按宽度取 8–20 px，网页 HTML 标识为 12 px。网页 HTML 模式可上传或粘贴代码后生成可复制、下载的 HTML；运行时仅在每个可见 `section` 的所选位置显示标识，包括没有背景图的区块；单独的 `img` 不打标，也不改原图片文件。

基础工具另有独立的“Blog 图片 AI 标志”：上传或粘贴 Blog HTML 后，通过 `/api/blog-ai-badge` 为每张 `<img>`（或包含图片的 `<picture>`）生成右下角标识，整体尺寸为原来的 75%，结果可下载。仅插入内联 HTML/CSS，不依赖脚本，不修改图片地址；再次处理会替换旧标识而非叠加。

商城 Detail 模板处理可能把内联脚本中相邻的 `}}` 改写为 `;?>`，造成前台脚本语法错误；网页 AI 标志生成器通过分隔闭合花括号规避此问题。旧版生成的 HTML 需要重新生成后替换，单纯刷新前台无效。

## 菜单结构

| 一级菜单 | 子菜单 | 后台原始路由 |
| --- | --- | --- |
| Store Management | Language Management | `/language/index` |
| Store Management | Homepage | `/pages/index` |
| Store Management | Custom Page | `/templates/index` |
| Store Management | Newsroom | `/news/index` |
| Store Management | Category Page | `/category/index` |
| Store Management | Map Management | `/map/index` |
| Store Management | Customization | `/config/edit` |
| Store Management | Contact | `/mailtemplate/index` |
| Store Management | Contact Submission | `/feedback/index` |
| Store Management | TDK | `/tdk/index` |
| Store Management | Where to buy | `/whereToBuy/index` |
| Store Management | Cloudplay | `/cloudplay/index` |
| Store Management | Popup | `/config/popup` |
| Store Management | Legal | `/config/legal-edit` |
| Store Management | Topic Manage | `/topic-management/index` |
| Store Management | Combination | `/combination/index` |
| Store Management | Campaign | `/campaign/index` |
| Store Management | Award | `/award/index` |
| Mall Management | Mall Homepage | `/mall-pages/index` |
| Mall Management | Mall Category Page | `/mall-category/index` |
| Mall Management | Mall Topic Manage | `/mall-topic-management/index` |
| Blog Management | Blog | `/blog/index` |
| Blog Management | Blog Category | `/blog/category/index` |
| Event Management | Event Management | `/event/index` |
| Promotion Management | All Promotions | `/promotion/index` |
| Promotion Management | Coupon Management | `/discount-coupon/coupon-list` |
| Promotion Management | Coupon Receive Management | `/coupon-receive/receive-list` |
| Promotion Management | Coupon Send Management | `/coupon-send/send-list` |
| Promotion Management | Coupon Used Management | `/coupon-used/used-list` |
| Product Page | Product Page | `/goods/index` |
| Product Page | Product Support | `/support/index` |
| Account Management | Sub-Account Management | `/subuser/index` |
| Account Management | Role Management | `/role/index` |

## 脚本调用示例

```js
const {
  findShopNavigationItem,
  resolveShopNavigationUrl
} = require("./src/server/features/shop-navigation");

const tdk = findShopNavigationItem("tdk");
const wtbUrl = resolveShopNavigationUrl("where-to-buy");
const popupUrl = resolveShopNavigationUrl("popup", { preferAutomationUrl: true });
```

TDK 当前会从 `shop.ezvizlife.com/tdk/index` 跳转到 `new-eu-shop.ezvizlife.com/tdk/index`。



## 添加产品特殊入口

国际站创建占位产品使用本地工具“产品空链接创建”。预览接口为 `POST /api/product-empty-link/preview`，提交接口为 `POST /api/product-empty-link/submit`。它读取一个现有国际站产品作为配置参考，经 Manual Add 对应的 `/goods/do-add` 新增产品，保留分类、类型、品牌、相册、规格、价格和库存，重置产品名称、序列号、SEO 与推荐关系，把 PC / Mobile Details 写为指定占位 HTML，并固定取消 Searchable。创建后若进入新版 `new-shop` 编辑页，则通过 `sgpshop-api` 的详情、购买渠道和保存接口写入并回读；旧版编辑页仍使用原生旧接口。提交前检查重名和预览指纹，不因后续保存失败或前台缓存未刷新而重复创建。预览所需账号表可从桌面、项目 `credentials/`、`EZVIZ_CREDENTIAL_DIR` 或当前用户 `Documents/HikLink_Files/*/received/` 读取；同目录多份账号表优先选最近修改的一份。

从国际站复制产品到当前国家站时，直接打开 `/goods/int-goods-list`，无需先进入 `/goods/index`。默认按 `WiFi Cameras → For Home → 其他有效类目` 查找产品。只读页面快照同时返回列表产品的 `goods_id`、型号、类型、上架状态、创建时间、URL，以及响应中实际存在的 Searchable 字段；未返回该字段时不得由列表数据推断 Detail 开关。页面的 `Copy → Complete` 最终提交 `POST /goods/save-cite`，表单字段为 `cite=` 和 `copy=<goods_id>,`。WTB 登录后从 `https://shop.ezvizlife.com/goods/index` 读取账号并查找产品；旧入口重定向至新版商品列表时继续按新版页面和接口操作。

本地完整上架流程提供 `POST /api/product-publishing/preview` 和 `POST /api/product-publishing/submit`。产品上架只登录目标国家站账号，不登录国际站账号；目标站没有同名产品时，在目标站会话中打开 `/goods/int-goods-list`，明确把复制来源站选择为“国际站”，再等待目标分类的产品列表真实刷新后精确匹配。预览读取 `goods_id`、摘要和列表图片并生成复制源指纹，不打开尚未复制的空 Detail；提交时先核对目标站语言包与预览指纹，默认仅计划填入空译文并保留已有译文；传入 `forceTranslationOverwrite=1` 时改为用 Datasheet 强制覆盖目标译文列，但始终保留英文源列，预检通过后才复制国际产品，再从目标站新产品回读完整 Detail、Specification 图片和 Product Description 并执行本地化更新。目标站已有同名产品时跳过国际复制，直接读取现有产品并只更新 Specification、Product Description 和语言包，Overview 保持不变。预览接口不写入后台。
保存产品资料前，空的 Ads Additional Information → Product Title 会自动补为当前产品名称；已有值不覆盖。

Detail 中的 Specification 表格内容使用目标站映射到的 Specifications 工作簿译文列；后台 Custom Page Name 输入框（`vm.pcView.customs[n].name`）按官网 tab 固定文案本地化，HTML 顶部标题按规格内容标题本地化，不再依赖工作簿首行是否已经翻译。Custom Page Name 固定映射包括：荷兰/比利时 `Specificaties`，德国 `Technische Daten`，法国 `Spécifications`，西班牙/拉美/阿根廷 `Especificaciones`，意大利 `Specifiche`，捷克 `Technické údaje`，泰国 `รายละเอียด`；未知站点才回退到工作簿标题。

“网站翻译表精简”用于处理同一 Excel 中并存的 Datasheet 与 Specification/Spec 工作表。页面自动读取首行语言表头，Datasheet 以单列为一个语言块，Specification 以相邻两列为一个语言块；用户可分别选择目标语言并下载两份文件。输出只保留英文和所选语言，Datasheet 额外保留字段键列，原有模板样式与字体颜色不改写。

后台运营中的“全球站点修订”分为“区域修订表”和“正常修订流程”。正常修订流程包含“修订已上架产品”“多产品相同内容修订”和“修改 Datasheet”。修订已上架产品支持多选组合「同步 Details」「只改 Specification（Excel）」「AI 局部改 Specification（小语种自动翻译）」「只改语言包」和默认勾选的「替换 UMP Datasheet（未传文件自动跳过）」，并支持「自动勾选已上线站点」一键调用 `/api/product-availability/search` 匹配官网已上线站点。一次预览后确认提交，按勾选项目依次处理并汇总各站点结果；未上传 `umpDatasheetFile` 与 `umpCoverFile` 时自动跳过 UMP 阶段而不阻塞其他修订项。仅勾选「替换 UMP Datasheet」且已上传文件时，无需勾选国家商城站点即可预览与提交。「AI 局部改 Specification」逐站读取当前 Specification HTML，调用本机 `agy`（Gemini）按站点语言生成 `replace/delete` 局部修改计划，严格校验 `matchCount === 1` 且保留 Overview、规格字段名与 Product Description。「跳过保存后的回读核验（`skipReadbackVerification=1`）」现已覆盖 Details（含直接同步 Overview）、Specification、AI 局部改 Specification、语言包与 UMP Datasheet 替换。商城后台切换站点若首次账号栏暂未渲染，登录流程会自动回首页重试读取一次登录态。

“修改 Datasheet”先调用 `POST /api/product-revision/datasheet-upload`，使用 `multipart/form-data` 的 `file` 字段上传一份 PDF、XLS 或 XLSX，单文件最多 25 MiB。HTTP 201 返回 `result.uploadId`、`result.fileName` 和 `result.size`（字节）。文件暂存在本地 `runtime_uploads/<uploadId>`，进入工作台现有的七天清理流程。

暂存完成后，页面将 `uploadId` 传给 `POST /api/product-revision/datasheet-login`，在专用浏览器打开 ECADMIN 海外支持下载中心。HikLink 单点登录读取本机 `.env` 中的 `ECADMIN_USER` 和 `ECADMIN_PASSWORD`。下载中心列表成功加载后，用户可以在该窗口选择资料记录并换档。登录失败可直接重试，沿用暂存文件。

海外下载中心的编辑页使用 `downloadId` 定位记录。`POST https://ecadmin-api.ys7.com/api/route/euJavaApi/get/support/ecadmin/download_info/get` 读取详情。上传文件和图标共用 `POST https://fs.ezvizlife.com/upload.php`，从 `/common/ovs-file-token` 取得当前会话的上传授权，按附件 `app=service, flag=attach` 或图标 `app=service, flag=img` 传参。附件文件的返回 `uri` 写入 `direct`，图标的返回 `uri` 写入 `cover`。编辑页通过 `POST https://ecadmin-api.ys7.com/api/route/euJavaApi/json/support/ecadmin/download_info/update` 整体保存表单；新建页（`SupportDownloadInfoCreate`）通过 `POST https://ecadmin-api.ys7.com/api/route/euJavaApi/json/support/ecadmin/download_info/create` 新增记录（文件类型来自 `download_type/gets`，二级分类来自 `download_info/gets_for_level2`，关联产品来自 `product/gets`，新建时图标必填且 ≤ 500 KB）。需保持 UMP 顶部区域为「国内」才能访问海外服务中心下载中心，工具会自动检测并从「欧洲」切回「国内」。产品资料分组新增独立入口「UMP 上传」，对应 `/api/ump-upload/status`、`/api/ump-upload/catalog`、`/api/ump-upload/search`、`/api/ump-upload/preview` 和 `/api/ump-upload/submit`，支持单条与批量的新增/替换/自动判断，`server.js` 启动时会自动加载 `.env` 中的 `ECADMIN_USER` / `ECADMIN_PASSWORD`。

“区域修订表”通过 `POST /api/regional-revision-sheet/preview` 搜索已上线官网并定位 [区域修订表的 Total 页](https://docs.google.com/spreadsheets/d/1wGIErUHty37GbRTcfPAa6CjSk_QG86GeaRFdgQk4exU/edit#gid=0)。确认后，`POST /api/regional-revision-sheet/submit` 在唯一同名行更新，或在末尾新增产品。B 列写产品名，K 列写上线站点代码，填写了日期才更新 E 列的修订邮件发布时间和 F 列的语言包返还截止时间。C 列需求类型由用户在表中填写。搜索失败站点会在预览中列出，已有 K 列中这些站点的代码会保留。写入使用工作台现有的 Google Sheets 授权并回读核验。

### 区域修订表 Apps Script 配置

区域修订表可使用单独的 Google Apps Script Web 应用。脚本固定处理 `Total`，和分类页 Live 联动的部署使用不同的表格和密钥。

1. 在目标表打开 **扩展程序 → Apps Script**，将 `scripts/google-apps-script-regional-revision.gs` 粘贴到 `Code.gs`，在左侧 **服务** 添加 **Google Sheets API**。
2. 在项目设置的脚本属性中设置 `REGIONAL_REVISION_SECRET`，使用至少 24 位随机密钥。
3. 由有表格编辑权限的账号部署为 **Web 应用**，选择以部署者身份执行，并允许本机工作台访问。在 Google 侧完成首次授权。
4. 在 **全球站点修订 → 区域修订表 → Apps Script 连接** 粘贴 `/exec` 地址和同一个密钥，点击 **验证并保存连接**。验证成功后，工作台通过该部署读写和回读表格。

预览及上传结果发现英文原文不一致时，页面逐条显示全部差异的 Key、Datasheet 英文原文单元格及内容、站点语言包英文原文单元格及内容；默认只提示差异并保留站点英文原文。旧的只改语言包同步结果也显示同样的完整清单，不截断为前 50 条。
单产品 Datasheet 语言包流程另提供默认关闭的“覆盖站点原有英文”复选框。预览和结果逐条列出英文差异的 Key、Datasheet 英文单元格与全文、站点语言包英文单元格与全文及处理方式；Datasheet 译文为空的行也列出英文差异，但该行不上传。默认以站点语言包英文为准，差异不阻止其他语种按 Key 上传非空译文。国际站选 `English (Source)` 且原文不一致时，默认同时保留站点英文原文与英文译文，避免把错误 Datasheet 英文写入译文列；读取语言包时源列必须选不可修改的 `en-US` 列，不把 `en-US(need translation)` 误作英文原文。勾选后重新预览，只把可写工作表中匹配 Key 的英文差异纳入待更新数；提交指纹包含覆盖选择，改变选项必须重预览。生成后和上传后均回读英文源列及译文列；`Sheet1` 仍受保护，缺少 Datasheet 英文原文时停止，不会静默清空站点英文。

独立的“只改语言包”按 Datasheet 的非空译文默认覆盖目标站已有译文；预览会列出实际待覆盖字段，相同译文显示为不变。该规则不影响产品上架默认只填空译文的保护策略。对于后台下载的 `.xls`，提交使用 Excel 原生写入，逐格核对 Sheet1 的实际内容，避免通用 BIFF8 写入截断长文案。

批量产品上架可传 `bindProductSupport=1`，页面默认开启。预览只读 `/support/goods-list` 与 `/support/inter-goods-list`，按忽略大小写、空格、常见连接符和 `⁺/+` 差异后的完整产品名精确匹配；提交在产品保存后调用 `/support/edit-config` 并回读 `goods_id` 对应的 `inter_goods_id`。候选缺失或同名候选不唯一时仅告警并跳过，不猜测绑定，也不回滚已完成的产品上架。预览与提交的 `bindProductSupport` 值必须一致。

“本地 i18n Datasheet 生成”从产品 HTML 提取未 i18n 化的英文文案，将当前产品的新字段放在黄色提示行上方；HTML 已引用或按英文原文复用的旧字段放在黄色提示行下方。生成成功后先备份原 HTML，再把硬编码文案写回对应的 `goods.*` 字段；重复执行会复用现有输出并保持字段归类不变。
生成 Datasheet、导出语言字段结果和向站点语言包写入译文时，单元格内的回车、换行及 `_x000d_` 转为空格；没有换行的单元格保留原样。仅填空模式遇到已有译文的换行时，只清理该译文的换行，不使用 Datasheet 候选文案覆盖其余文字。
“i18n 语言转换”的最终代码始终以 `<!-- product detail webflow -->` 开头，且只保留一个该标记。处理 HTML 片段时会原样保留全部 `<link>` 标签，包括样式表、预加载字体以及属性顺序或引号写法不同的 CSS 引用，避免浏览器解析时将其移入临时 `head` 后从片段输出中丢失。
产品名及其从左到右的名称前缀（如 `TY1`、`TY1 G1`、`TY1 G1 3K`）视为型号，不生成语言包字段；包含型号的完整描述句不受此规则影响。
纯数字单独出现时不转换为语言字段；数字出现在完整文案中时保留在整句语言字段内，例如 `Up to 15m` 必须整体转换。单位值、角度和加密协议单独出现时也不转换。
重复生成会读取输出目录中的既有 Datasheet 和备份，为 HTML 已引用但当前输出缺少的产品字段恢复源文案。
页面开放 HTML、单产品 Excel、总语言包、样式模板、输出目录和最终保存文件六个可编辑路径。“同步所有默认路径”会一次保存全部字段到忽略 Git 的 `runtime/local-i18n-paths.json`，清空某个字段后同步即可恢复该项自动匹配。最终保存文件必须是绝对 `.xlsx` 路径并优先于输出目录；生成请求中的路径优先于已保存默认值，已保存默认值优先于内置自动匹配。自动匹配不到单产品 Excel 时仍执行 i18n 语言转换，只是不加载单产品历史字段作为参考；输出的语言列沿用样式模板。

/api/detail-address-replacement 的预览、提交和模板接口继续兼容现有调用，并为一键同步 Details 提供 Product Album 高清图替换能力。接口接受七列 Excel，Product_Album_Image 可填写本机 jpg/jpeg/png/webp 绝对路径或 HTTPS 图片地址。预览检查字段，提交后逐站回读。

“一键同步 Details”仅同步 Overview 时可直接执行，按站点展示变更片段和回读结果。附带高清图时须先预览。该功能固定以国际站同名产品为 Overview 源，并可选上传一张 Product Album 高清图。预览阶段只读取目标产品并检查高清图字段，不上传；提交阶段上传高清图并在每个目标站替换、回读。Specifications、语言包和 Product Description 保持不变。

产品批量上架遇到带翻译状态行的 Specification 时，目标站点列表只显示全部所选产品对应语言列状态均为 `OK` 的站点；没有状态行的普通独立 Specification 文件保持原有兼容行为。

「后台运营 → 产品资料操作」可选单产品上架。分开上传 Spec 和 Datasheet，或将双工作表合并文件选入任一文件框。核对型号和语言列后，先调用 `/api/product-publishing/preview`，确认后再调用 `/api/product-publishing/submit`。单产品逐站复核语言包指纹，处理商品后再按需上传语言包。目标站已有同名商品时跳过复制。缺少商品时，使用该站账号在国际产品列表锁定复制源，提交时再次核对后复制。

单产品和批量上架均默认绑定 Product Support、同步上线计划表，默认关闭冲突译文覆盖和跳过回读。若开启 `skipReadbackVerification`，跳过商品资料和单产品语言包的保存后回读，批量合并语言包上传后仍核验。执行结果为 completed 或 no-change 时，可向上线计划表对应空白且无公式的状态格回填 Live。表格同步失败不回滚商品。此流程不会主动打开 Searchable 或重设上架时间。

产品上架支持英文站点。Specification 继续匹配工作簿英文列；Datasheet 在没有实际英文译文表头时，通过仅在上架流程启用的虚拟表头 `English (Source)` 把第二列英文原文映射为目标站译文。若工作簿已有可识别的英文译文列，则使用实际列且不生成虚拟列。服务端解析、批量预览和提交使用同一规则；写入仍只作用于目标译文列，不修改语言包英文源列或 `Sheet1`。

文件夹批量模式读取双工作表 `- Website.xlsx` 时，也会去掉下载副本编号（如 `- Website (1).xlsx`），再以完整产品名查询商城；相似产品只作为诊断提示，不自动把 Kit、非 Kit 等不同型号当作同一产品。

上架表格同时有西班牙语和拉美西班牙语列时，`es` 精确匹配语言编号 `15_`，`la` / `arg` 精确匹配 `42_`；只有缺少唯一编号匹配时才退回语言名称匹配，避免西班牙站因两个 Español 表头同时命中而被隐藏。

批量上架的“覆盖当前冲突语言包译文”选项直接显示在“后台产品资料操作”的上架表单中，默认关闭。未预览时切换只改变本次策略并提示先预览具体清单；已有有效预览时切换会自动重新执行只读预览。只有当前选项对应的预览通过后才能提交；开启后仍只覆盖目标译文列，不修改英文原文或 `Sheet1`。

多产品文件夹流程使用 `/api/product-publishing/batch-preview` 和 `/api/product-publishing/batch-submit`；每个产品配对 Datasheet 与 Specifications，语言表头从实际工作簿读取并由页面选择。目标站已有同名产品时跳过复制，只更新 Specification、Product Description 和语言包，保留 Overview。批量上架先读取 Datasheet 黄色的 `If you have proofread …` 依赖说明，若依赖产品同批次上架则先处理依赖产品；预览和提交均逐站查询依赖产品是否已存在。黄色行后续字段与其他字段一样按 Key 处理：默认只补后台空译文或追加缺失字段，勾选“强制覆盖已有译文”后用 Datasheet 覆盖目标译文列；即使英文原文不匹配也始终保留后台英文源列并提示差异。批量提交逐站合并语言包，一站一次上传；默认保留的已有译文列入人工校对 CSV。预览和提交的 `forceTranslationOverwrite` 值必须一致，否则拒绝执行并要求重新预览。产品上架不允许修改语言包 `Sheet1`：预览阻止写入，生成后逐格比对，不一致不上传。读取译文时将 Excel `_x000d_`、回车和换行统一转为单个空格；一次上传后最多下载回读 6 次，不重复上传，正文不同仍判失败。语言包处理失败的站点不再执行产品复制或保存，其他通过站点可继续。每个产品还须在该站预览通过，才进入产品操作。明确提供 Product Description 时写入目标译文。缺少字段时按当前描述反查唯一译文，无法确定则保留复制后或现有商品的描述。Detail 规格字段兼容 `Specification/Specifications`、本地化标题与日本站 `仕様`。产品下架仍使用 `/api/product-delisting/preview` 和 `/api/product-delisting/submit`，关闭 `isSearchable` 并设 `whenType=0` 后回读。

无需 Excel 的产品内容同步使用 `/api/product-content-sync/preview` 和 `/api/product-content-sync/submit`。源固定为国际站 `hq`，目标站点从全局启用站点配置读取，包含 South Asia (`sas`)、Hungary (`hu`)和 Greece (`gr`)。按同名产品只把 PC Details 的 Overview 原样同步到所选目标站；目标站不存在产品时跳过，不复制产品，也不修改 Specifications、语言包、Product Description、Specification 字段名或其他配置。目标站的规格自定义字段名即使未识别，也可只比较和同步 Overview。提交前同时校验源站与目标站 Overview 指纹；保存后逐站回读 Overview，并按自定义字段名与内容比较原字段（忽略后台附加元数据）。Overview 已通过但其他字段变化时列为“已同步但需核查”并列出差异；保存接口成功但回读未确认时列为“已保存待核验”，不误报为未保存，也不重复提交。

左侧“后台运营”分组中的独立 Tab“产品上线站点搜索”使用只读接口 `POST /api/product-availability/search`，不再放在“产品资料操作”的流程下拉框中。它访问全部启用站点的官网 `/search?keywords=` 页面，同时读取普通搜索结果和组合产品卡片 `data-jsond` 内全部规格 Tab；启用站点包含 South Asia (`sas`)、Saudi Arabia (`sa`)、Mexico (`mx`)、Hungary (`hu`) 和 Greece (`gr`)。按 Unicode NFKC、忽略大小写和所有空格后的完整产品名精确匹配；括号后缀仍参与最终匹配，但会追加一次去后缀搜索以兼容官网检索。日本站对 `1080P/2MP`、`2K/3MP`、`2K+/4MP`、`3K/5MP`、`4K/8MP` 分别使用 K 与 MP 两种关键词搜索，并把对应名称视为同一分辨率。单站搜索失败独立记录，不影响其他站点。

## 后台会话与产品查询复用

同一站点的连续任务优先复用已验证的商城后台页和账号，不再每次返回 `/templates/index` 或重新读取凭据。产品首次查询仍从 `/goods/index` 严格匹配名称，找到后按“账号 + 产品名”缓存编辑地址。后续回读直接重新加载该地址，依然从后台取得最新数据。

## 项目功能助手

从工作台右下角的「问张大帅」打开对话。`POST /api/project-assistant/ask` 读取 `docs/project-feature-guide.md`，通过本机 `agy` 调用 Gemini 生成客服式答复。请求可附上最近对话以支持追问。对话框内可下载 Markdown 原文。

## 监测中心与 Windy Lite 云端联动

本机监测中心（`/monitor/`）与云端 `Windy Lite`（`Ezviz-office-private` 的 `deploy/windy-lite` 分支）按「云端 24h 采集巡检、本机专注后台整改闭环」分工：
- `ga4-connection.js` 扩展 Service Account 全权限 scope（`analytics.readonly`、`webmasters.readonly`、`spreadsheets`、`devstorage.read_only`）并优先使用 Service Account，支持通过 `POST /api/ga4/service-account` 与 `POST /api/ga4/property` 免 7 天 OAuth 过期配置，同时提供 GCS 对象列表与 JSON 读取方法。
- `windy-cloud-sync.js` 与 `/api/monitor/windy-cloud/{status,sync,config}` 直读私有结果桶（默认 `windy-city-494410-v3-ezviz-monitor-results`）下 `live`、`plan`、`ops`、`site`、`wtb`、`analytics` 六类任务的最新运行 JSON，把可整改告警接入监测总览、`#cloud` 页面、告警中心及 Windows 桌面通知。
- 本机默认停止自动启动重复的 `launching-plan-monitor`（仅当 `EZVIZ_LAUNCHING_PLAN_MONITOR_ENABLED=1` 启用）和本地 `ga4-gsc-anomaly` 定时（仅当 `EZVIZ_GA4_GSC_ANOMALY_ENABLED=1` 启用），避免与云端冲突，手动补跑与本地实时看板继续可用。
- 所有可操作告警均生成工作台深链（`/inline-packager.html?tool=tdk|wtb|ump|publish|revision&site=...&product=...&url=...`），由 `办公软件/111/src/ui.js` 解析并通过 `window.__ezvizWorkbenchPrefill` 自动预填对应工具表单（仅预填，不自动提交）。

工作台与监测中心通过 `GET /api/weather-reminder` 共用杭州天气与 Gemini 便签。服务端按 30 分钟更新中国天气网实况与预报，便签由本机 `agy` 撰写，生成后缓存 2 小时。前端按 `nextWeatherAt` 和 `nextNoteAt` 中较早的时间请求更新。手动调用 `POST /api/weather-reminder/note` 成功后重新计时。服务重启会清空内存缓存。

## 本地 i18n 语言转换

HTML 文本节点中的换行、缩进和连续空格会压缩为单个空格后写入新字段英文原文；替换 HTML 时直接使用解析器返回的文本节点源码起止位置，不再用规范化文案反查源码。源码换行、缩进和 HTML 实体不会造成漏转换，节点两侧排版空白及相邻 `<sup>` 等子元素保持不变。

文字翻译字段结果 Excel 和本地 Datasheet 的样式处理优先使用 `PYTHON` 指定的解释器；未指定时查找 Codex 随附的 Python，最后使用系统 PATH 中的 `python`。所选 Python 需安装 `openpyxl`。所有输出工作表统一使用 Calibri 11，首行固定为 `#a6a6a6` 填充。黄色 `If you have proofread …` 提示行合并 A、B 单元格，产品名称单独标红，其余文字保持深色；该行的其他列继续保留黄色填充。

离线分享版位于 `outputs/i18n-converter-sheet1-20261028.zip`：解压后直接打开 `index.html`。总语言包仅读取 Sheet1，将 Category 与 Single word 拼成完整字段名，不读取 Sheet2；单产品语言包仍按 Datasheet 结构读取。支持转换后 HTML 与字段结果 Excel 下载，不包含需本地服务和绝对路径的 Datasheet 生成。

本地页面的 i18n 工具将 HTML 英文文案生成新字段；单独出现的纯数字跳过，完整文案中的数字保留在原句内一起转换。单独出现的单位值、产品名称、数字上下角标、AES/TLS、度数和纯标点节点也跳过。新字段与英文原文在页面单独展示。硬编码文案的字段复用仍只依据单产品语言包；总包不参与复用判定。HTML 已有 Key 若不在单产品包，页面转换模式仍保留原 Key、归入新字段并提示人工补英文原文；本地按路径生成 Datasheet 时会按该 Key 从总语言包回查英文原文，HTML 备份保留旧 Key 时也会尝试按旧 Key 回查，再将英文原文填入当前产品的新字段。结果 Excel 分列“新语言包字段”和“产品包复用字段”。

上传单产品语言包后，解析器只接受 Datasheet 布局（第 1 列字段键、第 2 列英文原文）；硬编码英文文案会先按原文精确匹配并复用原字段，未匹配文案按用户设置的产品名称生成新字段。HTML 原有 Key 在页面转换模式仍只按单产品包检查，缺失时保留 Key 并列为新字段，需人工补英文原文。本地按路径生成 Datasheet 时，若 HTML 引用的 Key 不在单产品包，会按 Key 从总语言包补英文原文；HTML 备份保留了旧 Key 时也会按旧 Key 回查总语言包，再将原文迁移到当前产品的新 Key 并同步改写 HTML。当前产品已有 Key 的译文予以保留；总语言包没有可直接沿用的其他语种译文。

## 海外视频上传


基础工具新增“视频上传-海外”：`POST /api/ecadmin/upload-video` 通过已登录的 UMP 视频上传页面上传单个 MP4（不超过 500 MB），并返回经校验的 MFS 视频地址。页面实际先取 `/common/ovs-file-token`，再上传至 `https://fs.ezvizlife.com/upload.php`；项目不保存临时 token，也不创建产品记录。

“图片上传”使用 `POST /api/assets/upload-image`。接口复用内部 Webflow 工具的文件服务协议：服务端从当前 Webflow 页面发现前端包并读取签名配置，按原始文件名生成 `mall` token，以 `app=mall`、`appid=mall`、`flag=static`、`is_org_name=0` 上传到 `https://fs.ezvizlife.com/upload.php`，并携带该 Webflow 页面的 Origin 和 Referer。图片、一键内联生成的 CSS 和 Webflow JS 共用该通道，不需商城登录态；SVG 上传前补齐 XML 声明，CSS 上传副本会先压成一行，避免文件服务误判为 `text/plain`，本地下载版 CSS 保持原样。

## 商城后台登录兼容

商城旧入口 `shop.ezvizlife.com/templates/index` 可能重定向到新版全球后台 `new-shop.ezvizlife.com`，也可能按账号区域重定向到 `new-<区域>-shop.ezvizlife.com`；拉美站实测落点为 `new-sa-shop.ezvizlife.com/templates/list`。本地工具只将 HTTPS 下的旧后台、全球新版后台和两到三位区域码新版后台视为正式后台，并分别从旧版登录栏或新版 `#username` 区域读取当前账号；相似域名、非 HTTPS 地址和其他页面仍会被拒绝。切换不同国家站账号时会先清理商城专用浏览器的旧 Cookie，再直接打开目标账号登录入口，不再为了退出旧账号先进入旧站后台首页。新版页面只显示站点别名时，工具仅在明确提交目标凭据并认证成功后，为当前服务进程记录登录账号与显示别名的对应关系；未知会话仍强制重新登录，且同一别名不能绑定两个站点账号。若页面返回包含数字或邮箱标记的具体登录账号且与目标凭据不一致，工具会立即停止，绝不会将其自动记作目标站点别名。

产品上架和产品修订使用的语言包 Datasheet 允许穿插说明行：当一行只有第一列说明文字、原文及全部译文列均为空时会安全跳过；只要任一译文列有内容而原文为空，仍会阻止预览。

产品上架和产品修订读取 Detail 规格字段时兼容明确的单数 `Specification`、复数 `Specifications`、简称 `Spec` / `Specs` 和已记录的本地化规格标题；若单复数同时存在，优先使用复数。不会回退到其他自定义字段。原规格内容为空或没有图片时，仍按工作簿目标语言列替换规格表格，不生成图片标签；有图片时继续保留原图片地址和 alt。

规格 HTML 的主图地址支持标准 `src` 以及常见懒加载属性 `data-src`、`data-original`、`data-lazy-src` 和 `srcset`。
若源规格明确包含无地址的空图片占位标签，则视为源产品无规格图，目标规格会省略图片块；不会猜测或生成图片地址。
“产品资料操作”提供文件夹批量上架、单产品上架和产品下架。“全球站点修订 → 产品修订”的“只改语言包”使用本页 Datasheet 和目标站点映射，仅更新语言包。“只改 Specification”可上传欧洲云盘双工作表 Excel 并自动选择 Spec / Specification。“多产品相同内容修订”可同时选择多个国家站点，对最多 50 个产品的 Detail 或 Specification 执行同一条精确删除或替换，也可只修订 Specification 的 Custom Page Name。直接修订接口可只更新 Basic Information 的 Product Description，或只更新 Specification 自定义字段名。

文件夹批量上架遇到 Datasheet + Spec 双工作表 Excel 时，同时核对文件名和 Datasheet 首列首个有效产品 Key；Key 的末尾数字是字段序号，不属于产品型号。文件名尾部多余下载标识或词序不一致时可用 Key 收敛；实质型号不一致时保留文件名，不自动模糊选中 Kit/非 Kit 等相近产品。
独立的 Spec 与 Datasheet 文件名中的下划线按单词空格处理；配对后以 Datasheet 文件名决定产品名，例如 `CB90x_Dual_4G_Kit_datasheet.xlsx` 识别为 `CB90x Dual 4G Kit`，不让缺少 `Dual` 的语言字段 Key 改写产品型号。

已上架产品只需更新资料文案和语言包时，`/api/product-revision-sync/preview` 与 `/api/product-revision-sync/submit` 可传 `updateScope=specification-language`。该范围不读取或复制国际站源产品，明确保留目标站当前 Overview 和规格图；Product Description 若在 Datasheet 中存在或能由当前后台文案反查到唯一字段行，则按目标语种更新，缺失时才保留现值；Specification 自定义字段名按官网 tab 固定映射，HTML 顶部标题按规格内容标题映射，正文按目标语言列生成，并按稳定 Key 更新总语言包。新增语言键只追加到与本次既有键匹配最多的语言工作表，避免跨工作表重复。
产品预览、修订、上架与回读查找产品时从 `https://shop.ezvizlife.com/goods/index` 发起。后台可能重定向到 `new-shop` 或区域新版的 `/goods/index`；最终地址、HTTP 状态及商品列表控件都验证通过才继续。旧版表格行和新版商品卡片均支持查找；真正的 404 或空后台壳仍停止。

新版商品编辑页是 `/goods/edit/<goods_id>`，不再提供旧 Angular 的 `#replenish` 模型。商品预览通过经登录会话读取旧商品 JSON 接口 `/goods/edit-goods?goods_id=...`，并核对商品 ID 与名称；Overview 对应 `summary_intro`，Detail 自定义字段对应 `extra[].name_key/name_value`，Product Description 对应 `brief`。产品列表的精确搜索优先使用 `Product Name` 输入框，不使用分页数量输入框；缓存的编辑地址须重新核验，否则回到列表查找。空链接创建、产品下架、Detail 替换和产品修订预览均沿用这套读取与核验流程。WTB 在新版编辑页通过 `get-where-to-buy` 读取购买渠道，提交时按 Additional Information 中的渠道名称匹配可编辑的链接框，兼容名称显示为文本或输入框的页面。填写本次目标渠道后检查 `goods/modify` 结果。预览只读，提交路径仍需以具体商品的保存后回读为准。

# 欧洲分类页与 Support 只读巡查

运行 `node scripts/audit-europe-category-support.js`。站点来自本地 `/api/campaign/sites`，默认覆盖 `eu,de,fr,it,es,pl,cz,be,uk,nl,ro,tr`；可通过 `CATEGORY_AUDIT_SITES` 指定其中的站点代码。

逐站发现 Security Cameras / Smart Home 分类入口，点击顶部分类导航以及产品卡片的全部可选变体组合，核对切换后的型号、详情链接与图片地址。全部变体按站点和产品 ID 去重后，读取详情页及 Support 入口并检查目标页面可访问性。原始结果和分类页截图保存在 `outputs/europe-category-support-audit-2026-10-15/`。不会提交后台配置，也不执行自动绑定。

# Category Page 与 Combination 方案留存

已实测记录旧版后台 `Category Page`（`/category/index`、`/category/list`、`/category/detail`、`/category/save`）与 `Combination`（`/combination/index`、`/combination/list`、`/combination/detail`、`/combination/save`）的完整接口契约与安全流程，供后续开发自动挂分类页与变体链接功能复用：

- 方案文档：[docs/category-combination-plan.md](category-combination-plan.md)
- 机器可读配置：[src/server/config/category-combination-plan.json](../src/server/config/category-combination-plan.json)

产品修订新增三个默认关闭的可选参数：`redOnlyLanguage=1`（仅修订 Datasheet 字段 Key 列、英文原文列或当前目标语种列标红的行）、`redOnlySpec=1`（仅修订 Spec Excel 标红行并保留原尺寸图及未标红行）和 `skipReadbackVerification=1`（跳过保存/上传后回读核验以节省耗时与 token）；Spec 解析同步检测 `#VALUE!` 等公式错误并在结果 warnings 中告警，非英文站点沿用复制源标语时也会显式提醒核对语种。

## 站点 Banner / Popup

入口为 /inline-packager.html?tool=banner，可附加 &site=vn 预选站点。站点列表来自 GET /api/campaign/sites，仅可选择启用的站点。通用单站选图走 POST /api/site-campaign/single，沿用下方单站 multipart 字段，额外传 campaignName、destination，可选 popupDestination。组合投放时如未填 popupDestination，弹窗使用同一落地页，按独立的 Popup 规则生成 UTM。外链按原样保留。

读取配置、预览和修复 UTM 分别使用 /api/site-campaign/inspect、/api/site-campaign/utm-preview 和 /api/site-campaign/utm-repair。通用入口和 DTC 独立校验站点与预检 token，共用新版首页和 Popup 接口。通用入口不预设活动文案或 Hot Sale 链接。

## DTC Banner / Popup

单站手动选图使用本机 `POST /api/dtc/single`，请求格式为 `multipart/form-data`。先用 `action=plan` 预检，传入单站 `siteCode`、`mode`、`onlineAtUtc`、`offlineAtUtc`，可选 `color` 和 `reuseExpired`。按投放类型附带 `bannerPcImage`、可选的 `bannerMobileImage` 和 `popupImage`，无需目录路径。文件名不参与用途识别。浏览器直接预览所选图片，本机服务仅在请求期间保留文件内容。确认提交时使用 `action=publish`，重传相同文件、参数和预检返回的 `rows[0].token`。每次提交都会在登录前重新核对文件与参数。

入口为 /inline-packager.html?tool=dtc。德、法、西、意、荷可单站或组合投放。预检和图片预览只访问本地或共享盘。选择「读取现有配置」或确认提交时，使用 Website 站点凭据，按新版管理页实际请求确定区域 API 域名。

Banner 通过 homepage 进入，POST /website-theme/get-list 选择唯一启用模板，get-detail 定位唯一 swipeBanner。先检查同档期重复轮播，再上传图片。保存前核对原配置，modify 仅传 themeNo、regionId、componentId 和 componentData。核对保存的草稿后，publish 传 themeNo，发布范围是整个模板。

Popup 通过 /popup/index 进入，读取 /shop-config/list。多条记录、站点不符、类型或名称冲突时停止。允许更新同档期的全站图片弹窗，复用已过期且与新档期不重叠的同名记录需显式勾选。上传后复核原记录，调用 create 或 update。新建响应缺少编号或启用状态时，核对新记录再决定是否调用 switch。组合提交先检查 Popup 冲突，再发布 Banner，最后提交 Popup。若 Banner 已发布而 Popup 失败，保留该站点进度，允许仅重试 Popup。

UTM 修复按官网首页实际渲染顺序与后台 URL、PC 图片匹配。站内链接只更新 utm_source、utm_medium 和 utm_campaign，预览失效、匹配不唯一或无需变更时不发布。以上流程均以最后一次写入接口响应为准，不做最终回读。
