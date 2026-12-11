# Ezviz Office 本地功能导航

入口：`http://localhost:3217/inline-packager.html`

前端真源：`办公软件/111/inline-packager.html` 与 `办公软件/111/src/`

## 导航与能力

i18n 转换从 HTML 生成新字段时，英文原文中的源码换行、缩进和连续空格会规范为单个空格，再写入页面结果和字段结果 Excel。HTML 替换直接使用文本节点的源码起止位置或当前 DOM 文本节点，不再以规范化文案严格匹配原源码；首尾排版空白与相邻 `<sup>` 等元素会保留。

文字翻译字段结果 Excel 和本地 Datasheet 的样式处理优先使用 `PYTHON` 指定的解释器；未指定时查找 Codex 随附的 Python，最后使用系统 PATH 中的 `python`。所选 Python 需安装 `openpyxl`。生成工作簿的全部字体统一为 Calibri 11，所有工作表首行固定为 `#a6a6a6` 填充；黄色 `If you have proofread …` 提示行按 DL10 模板合并 A、B 单元格，并只把其中的产品名称标红。

| 分组 | 页面入口 | 主要能力 | 默认风险 |
| --- | --- | --- | --- |
| 基础工具 | 一键内联打包 | 将页面 CSS、图片和 HTML 处理为带 Webflow 页面作用域的上线代码；自动合并编辑器产生的同族数字后缀类（含组合选择器，保留 `w-*` 系统类），按所选 HTML 清理未使用的 CSS 类选择器（保留 Webflow 动态类与非类规则）；将 991/767/479（兼容 476）断点按顺序合并为唯一的 `max-width: 767px` 移动端规则，>767px 使用 PC 样式；最终 CSS 固定附加 `.page.page-webflow b, .page.page-webflow strong { font-weight: 500 !important; }`，并将每个 `li` 的 `style` 统一为 `list-style: decimal;`，保留原有 class；最终 HTML 输出前把 `&amp;` 还原为 `&`；可选输出 `head`、`body` 标签，最终代码最开头固定添加 `<!-- product detail webflow -->`；本地图片、CSS 和 Webflow JS 共用内部 Webflow 工具的 `mall/static` 签名上传通道，CSS 上传副本先压成一行；打包后下载 `store.html`，同时展示并下载作用域 CSS；不处理语言字段 | 本地生成；图片模式可能上传文件 |
| 基础工具 | 图片 AI 标志 | 图片文件模式用 Canvas 在所选位置叠加默认文案 `AI MODIFIED`，输出超过 512 KB 时保持原分辨率并转为 JPG；字号可选择自动或 8–64 px，自动时图片按宽度取 8–20 px；网页 HTML 模式复用文案和字号选项，自动字号仍为 12 px，仅在每个可见 `section` 的所选位置显示标识，不单独标记 `img`，无背景图的 `section` 也会打标；生成的脚本避免相邻双右花括号，兼容商城 Detail 模板处理 | 本地生成；不上传、不覆盖原文件；网页模式保留原始图片地址和页面结构 |
| 基础工具 | Blog 图片 AI 标志 | Blog HTML 可上传或粘贴，为每个真实 `<img>` 右下角生成缩放至原尺寸 75% 的 `AI GENERATED` 标识；`<picture>` 整体作为一张图片处理，重复处理不叠加；使用内联 HTML/CSS，不依赖运行时脚本 | 本地生成；不上传、不覆盖原文件；保留图片 URL 和原始 `<img>` 标记 |
| 基础工具 | 视频上传-海外 | 选择 MP4，经项目已登录的 UMP“视频上传-海外”页面取得动态 token 并上传至文件服务，回传 MFS 视频地址；限 500 MB | 写入正式文件服务；不创建产品记录；不要重复提交 |
| 基础工具 | PDF / HTML 文字对比 | 先汇总 HTML 全部可见文字，排除 PDF 从 Specification 标题页到文件末尾的全部内容，再逐条检查此前正文；支持 HTML/PDF 拆分的数值与单位反向匹配，仅列出未匹配片段；可将语言字段建议应用到原 HTML 并在页面显示完整源码 | 本地读取；不覆盖原文件 |
| 基础工具 | i18n 语言转换 | 硬编码英文文案只按单产品语言包原文复用 Key；页面转换中 HTML 原有 Key 若不在单产品包，仍归为新字段并提示补原文。本地 Datasheet 生成会在单产品包缺少 HTML Key 时按 Key 查询总包补英文原文；若 HTML 备份含旧 Key，也会按旧 Key 查询总包后迁移到当前产品新 Key并改写 HTML。总包不提供其他语种时译文列保持空白。当前产品已有 Key 译文保留；转换结果最开头固定添加 `<!-- product detail webflow -->`，HTML 片段中的全部原始 `<link>` 标签原样保留；本地 Datasheet 的六项路径可直接编辑，并通过一个“同步所有默认路径”按钮统一保存 | 本地处理 |
| 产品资料处理 | PDF 上传转地址 | 上传 PDF 并返回线上地址 | 写入文件服务 |
| 产品资料处理 | Spec 参数解析 | Excel 转 PC/Mobile Specifications HTML | 本地处理 |
| 产品资料处理 | Datasheet 生成 Spec 表 | 从 PDF/文本生成 Spec Excel | 本地生成 |
| 产品资料处理 | 网站翻译表精简 | 自动识别 Datasheet 与 Specification 的语言列；选择目标语言后分别导出仅含英文和目标语言的工作簿，并保留原模板及字体颜色 | 本地生成 |
| 产品上架与维护 | Specification 翻译上架 | 预览翻译结果或提交后台 | `preview` 只读；`submit` 写后台 |
| 产品上架与维护 | 产品上架（单产品或文件夹批量） | 单产品模式填写产品名并分别上传 Spec 与 Datasheet，复用 `/api/product-publishing/preview`、`submit`；批量模式从文件夹识别多个产品。目标站点只显示各产品 Specification 状态为 `OK` 的语言列；没有状态行的普通独立 Spec 文件保留兼容行为。两种模式均可选择是否覆盖已有译文、是否绑定 Product Support，均须先预览。英文源列和 `Sheet1` 不修改 | `preview` 只读；`submit` 写后台并回读 |
| 产品上架与维护 | Product Support 自动绑定 | 批量上架默认开启；预览按完整产品名精确匹配商城产品和 Support Center 产品，提交在产品保存后写入并回读。候选缺失或同名候选不唯一时只告警跳过，不做模糊绑定，不影响已完成的上架步骤 | `preview` 只读；`submit` 写后台并回读 |
| 产品上架与维护 | 语言包上传 | 上传 `.xls/.xlsx` 到 Language Management | 写后台 |
| 产品上架与维护 | 单产品 Datasheet 更新语言包 | 识别 Datasheet 语种列，按该语种锁定后台语言行，再逐站按稳定 Key 覆盖译文；英文原文不一致时在预览及上传结果中逐条列出全部 Key、Datasheet 英文单元格及内容、后台英文单元格及内容，以及每条处理方式。默认以站点英文原文为准，原文差异不阻止其他语种匹配 Key 的非空译文上传；国际站选 `English (Source)` 时，差异字段的英文原文和英文译文都保留。只有确认 Datasheet 英文更正确时才勾选覆盖，切换后须重新预览；只写可写工作表，提交后双列回读，失败回滚 | `inspect/preview` 只读；`submit` 写后台并可回滚 |
| 产品上架与维护 | 已上架产品单独更新 Specification | `updateScope=specification-only` 时只保存并回读 Specification；可直接上传欧洲云盘的 Datasheet + Spec/Specification 双工作表 Excel，自动选择规格工作表。操作下拉中的“只改语言包”会跳转至独立的单产品 Datasheet 更新语言包功能，不再读取产品 Detail/Spec | `preview` 只读；`submit` 写后台并回读 |
| 产品上架与维护 | Details 一键同步 | 固定以国际站同名产品为源，只需填写产品名并选择目标站点；可选上传一张 Product Album 高清图，预览只检查字段，提交时上传并逐站替换、回读；目标站点来自全局启用站点配置，包含 South Asia (`sas`)、Hungary (`hu`)和 Greece (`gr`)；同步 PC Details Overview，目标站不存在产品时跳过；未识别的规格字段名不会阻止仅同步 Overview。保存后区分“回读通过”“Overview 通过但其他自定义字段需核查”“保存请求成功但回读未确认”，逐字段列出差异；不修改语言包或 Product Description | `preview` 只读；`submit` 写后台并回读 |
| 产品上架与维护 | 产品上线站点搜索（独立 Tab） | 输入产品名称后只读搜索全部启用的 EZVIZ 国家官网；匹配忽略大小写和所有空格；日本站同时搜索并接受 `1080P/2MP`、`2K/3MP`、`2K+/4MP`、`3K/5MP`、`4K/8MP` 等价名称；返回命中站点、产品链接及失败站点 | 只读官网搜索 |
| 产品上架与维护 | HG2_400_4 语言包定向修订 | 逐站预览 E 列，删除 `15s / 18s / 20s` 后原生保存、上传并回读；空值不上传 | `preview` 只读；`submit` 写后台并可回滚 |
| 产品上架与维护 | WTB 产品购买链接 | 下拉框单选站点，计划、提交、回读、往返测试和恢复购买链接 | `plan` 只读；其他接口可写后台 |
| 产品上架与维护 | TDK 配置 | 按国家站校验 Excel 并提交 SEO TDK | `plan` 只读；`submit` 写后台 |
| 产品上架与维护 | 后台产品替换 | 批量读取 Overview/Specifications | 当前只读，不保存产品 |
| 临时功能 | Detail 批量替换/删除 | 七列表格逐产品配置 Detail 地址、代码块和 Product Album 本地高清图路径；提交时上传并覆盖 | `preview` 只读；`submit` 每产品保存一次并逐项回读 |
| 资料平台 | 资料上传平台 | 识别资料并按选项上传/创建/归档；扩展语言接口可仅凭产品标题独立访问；SharePoint 素材类目固定为四类 | 依勾选项可能写外部后台 |
| 营销运营 | Banner / Popup / 巡查 | 生成清单、提交活动、发布；独立国家多选列表支持任意多国或全选，只读列出全部当前可见 Banner/Popup 链接、HTTP 状态、最终地址与 UTM 结果；首个链接读取和 UTM 修复仍限单国；可按前台可见顺序修复 UTM；Banner 各站默认第 1 位，图片使用带签名上传 | plan/audit/fix dryRun 只读；submit/fix 写后台 |
| 巡查与质量 | EZVIZ 官网定时巡查 | 产品文案/详情巡查、随机任务、定时执行 | 只读巡查并生成报告 |

离线分享包：`outputs/i18n-converter-sheet1-20261028.zip`。解压后双击 `index.html`；总语言包只读取 Sheet1（Category + Single word），不读取 Sheet2；保留 HTML 转换、单产品包对齐和结果下载，不包含依赖服务端路径的 Datasheet 生成。

## 关键文件

- 本地服务入口：`server.js`
- 站点与活动配置：`config/banner-check.json`
- 商城账号读取：`src/server/features/shop-credentials.js`。依次查找桌面、`EZVIZ_CREDENTIAL_DIR`、项目 `credentials/` 和当前用户 `Documents/HikLink_Files/*/received/`；同一目录有多个命名匹配的账号表时选最近修改的一份，不输出密码。“产品上线站点搜索”本身只读官网、不使用商城账号；其启用站点包含 `sas`、`sa`、`mx`、`hu`、`gr`。
- 登录与浏览器会话：`src/server/features/browser-auth.js`
- Banner：`src/server/features/banner-management.js`
- Popup：`src/server/features/popup-management.js`
- TDK：`src/server/features/tdk-management.js`
- WTB：`src/server/features/wtb.js`
- 产品 Detail 批量读取：`src/server/features/product-replacement.js`
- Detail 内容替换/删除：`src/server/features/detail-address-replacement.js`
- 语言包：`src/server/features/language-package.js`
- Specification 上架：`src/server/features/specification-translation.js`
- 官网巡查：`src/server/features/ezviz-site-audit/`

## 启动与诊断

```powershell
npm install
npm start
Invoke-RestMethod http://localhost:3217/api/health
npm test
```

端口默认是 `3217`。启动前先检查端口是否已有本项目的 Node 进程；不要误停其他服务。

新版商品后台兼容：旧 `/goods/index` 会重定向到 `new-shop` 或区域新版列表；商品编辑为 `/goods/edit/<goods_id>`。产品预览按精确名称查找卡片，再用后台 JSON 核对 ID 与名称，不依赖旧 Angular `#replenish`。新版 Specification 批量列表使用 `get-goods-list` 分页；新版 WTB 渠道由 `get-where-to-buy` 返回。执行任何提交后仍要回读目标商品核验，预览不得写后台。
产品上架与修订的规格字段兼容 `Spec` / `Specs` 简称。原 Specification 为空或不含图片时仍可生成并替换规格表格，不添加图片；有图时保留原图及 alt。预览、提交及回读使用相同的字段识别规则。上架站点语言列匹配时，西班牙 `es` 优先选择 `15_`，拉美 `la` / 阿根廷 `arg` 优先选择 `42_`，避免两种 Español 表头互相误匹配。
批量上架双工作表文件名末尾的 `- Website (1)`、`- Website (2)` 等浏览器下载副本编号会在识别产品名时移除。还会读取 Datasheet 首列第一个有效产品 Key（如 `CB8_Lite_4G_3K_Kit_2`），去掉编号后作为辅助型号依据；文件名只有尾部多余字样或词序不一致时可按 Key 收敛。若 Key 属于被复用的旧产品型号，与文件名有实质冲突，则保留文件名。商城产品仍按规范化后的完整型号核对，不用相似名称自动选择，避免误把 Kit 与非 Kit 版本混淆。
独立 Spec/Datasheet 文件成对上架时，下划线按空格处理（如 `CB90x_Dual_4G_Kit_datasheet.xlsx` → `CB90x Dual 4G Kit`），两者配对后始终以 Datasheet 文件名作为产品名；Datasheet 内首列 Key 不覆盖这个名称。

# 欧洲分类页与 Support 巡查

命令入口：`node scripts/audit-europe-category-support.js`。默认读取配置中的 12 个欧洲站点，覆盖两个分类页、分类导航以及产品卡片的全部变体标签组合；逐产品检查详情页和 Support 入口。可通过 `CATEGORY_AUDIT_SITES` 缩小站点范围。只读，不保存绑定。报告及页面截图位于 `outputs/europe-category-support-audit-2026-10-15/`。
