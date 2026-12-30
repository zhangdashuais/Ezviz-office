# Ezviz Office 项目功能说明

Ezviz Office 是本地运营工作台，用于准备产品页面和资料、配置商城后台、修订多站点内容，以及监测上线计划和网站数据。启动项目后，在本机浏览器打开 [Ezviz Office 工作台](http://localhost:3217/inline-packager.html)。

默认打开「工作台首页」。在顶部便签下方从「图片与视频」「文档与页面」「产品与站点」「监测中心」挑选功能，也可以搜索后按 Enter 打开首个结果。首页会在当前浏览器保留最近使用的四个入口。打开工具后，点击顶部「运营工具箱」或侧栏「工作台首页」即可返回。一键内联打包在首页「文档与页面」或侧栏「基础工具」中。

## 全球站点修订

打开 **运营工具箱 → 后台运营 → 全球站点修订**。填写 Google 表格时选「区域修订表」。修改站点产品和下载资料时选「正常修订流程」，再在「操作流程」下拉框中选择对应功能。

| 操作 | 需要准备 | 执行结果 |
| --- | --- | --- |
| 修订已上架产品 | 准确产品名、修订项目与目标站点（可点击「自动勾选已上线站点」一键匹配）。改规格表时传 Specification Excel；用 AI 局部改 Specification 时填写修改指令；改语言包时传 Datasheet Excel；同步 Details 时可选一张 Product Album 高清图；替换 UMP Datasheet 时可选上传新 Datasheet 或图标（≤ 500 KB）。 | 可组合执行「同步 Details」「只改 Specification（Excel）」「AI 局部改 Specification（小语种自动翻译）」「只改语言包」「替换 UMP Datasheet」。其中「替换 UMP Datasheet」默认开启但可取消勾选，未上传 UMP 文件时自动跳过且不影响其他项目；勾选「跳过保存后的回读核验」对 Details / Specification / 语言包 / UMP 均生效。只同步 Overview 且未传高清图与 UMP 文件时，页面同时提供直接同步入口。 |
| 多产品相同内容修订 | 一个或多个产品名、目标站点、待匹配的完整内容。替换时再填写新内容。 | 可对多个产品的 Detail 或 Specification 执行同一条精确删除或替换，也可单独修订 Specification 的后台输入框名称。预览和结果按站点、产品逐项展示。 |
| 修改 Datasheet | 一份 PDF、XLS 或 XLSX，最大 25 MiB。 | 「上传并登录下载中心」将文件暂存本机并打开 ECADMIN 下载中心。选择目标记录后，可在下载中心编辑页替换资料文件和图标。登录失败可直接重试。 |
| 区域修订表 | 产品名。可选填修订邮件发布时间、语言包返还截止时间。首次使用需连接 Google Sheets 或在此页面配置 Apps Script。 | 「搜索站点并预览」会查询产品上线站点并定位 `Total` 的目标行。「写入区域修订表」新增产品或更新唯一同名行，站点写入 K 列，两个日期分别写入 E、F 列。需求类型在 C 列手填。 |

区域修订表会列出搜索失败的站点。已有记录的 K 列会保留此次搜索失败的旧站点代码。使用 Apps Script 时，在目标表部署项目提供的脚本，再到本页的「Apps Script 连接」填写 Web 应用地址和密钥并验证。[Apps Script 配置步骤](backend-navigation.md#区域修订表-apps-script-配置)

## 产品上线与后台配置

入口统一在 **运营工具箱 → 后台运营**。

| 功能 | 使用方式 |
| --- | --- |
| 产品上线站点搜索 | 输入完整产品名，点击「搜索全部国家官网」。返回命中站点、商品链接、候选及失败站点。搜索只读取官网。 |
| 产品资料操作 | 可选择文件夹批量上架、单产品上架或产品下架。上架时准备 Spec 和 Datasheet，可使用同时含两张工作表的 Excel。先核对产品名、站点和语言列，再确认提交。下架会关闭可搜索状态并取消上架时间配置。 |
| 产品空链接创建 | 输入国际站参考产品名、新产品名和详情占位 HTML，先预览再创建。结果包含已创建商品的前台链接。同名商品会被跳过。 |
| WTB 购买链接 | 选择一个国家站点，下载模板或上传含产品名、产品页 URL、平台和购买链接的 Excel。校验后提交，并检查后台回读及前台购买链接。 |
| TDK 配置 | 可选择目标站点并输入多个产品名或上传产品 Excel，自动匹配站点产品 URL（也支持手动粘贴 URL），通过已登录的 Antigravity CLI 生成 Title、Keywords 和 Description 并导出审核工作簿，完成后无需回读验证。商城提交模式使用单一目标站点和待提交 Excel，预检通过后按行提交，同样不做回读验证。 |
| 模板智能整理 | 在 WTB 购买链接、TDK 智能生成的产品清单或商城 TDK 提交中点击「用 Gemini 整理原始资料」。模板随入口确定。支持 Excel、CSV、TSV、TXT、Markdown 和文字版 PDF（最大 8 MiB）。核对来源和缺项后可下载 Excel 或将有效行带入当前表单，仍需按原流程校验和提交。 |

模板整理复用本机已登录的 Antigravity CLI。调用 `POST /api/template-organizer/organize` 时，使用 multipart 的 `file` 字段上传文件，可在 `template` 选择 `auto`（默认）、`wtb`、`tdk` 或 `tdk-products`。结果含 `columns`、`rows` 和 `issues`，有可用行时另含 `rowSources`、`fileName` 和 `workbookBase64`。内容过多时需按工作表或页码拆分。整理规则见 `.agents/skills/ezviz-template-organizer/SKILL.md`。

## 页面与素材工具

| 导航 | 功能与产物 |
| --- | --- |
| 基础工具 → 一键内联打包 | 输入 Webflow 网页素材，生成带页面作用域的可部署 HTML 和 CSS，可下载 `store.html`。选用上传模式时，本地素材会先上传到文件服务。 |
| 基础工具 → 图片 / SVG 上传 | 将选定素材上传到文件服务，返回可复制的素材链接。 |
| 基础工具 → 视频上传-海外 | 上传 MP4 到海外文件服务，返回 MFS 视频地址。文件最大 500 MB。 |
| 基础工具 → 图片 AI 标志 | 给所选图片加 AI 标志并导出图片。 |
| 基础工具 → HTML Section AI 标志 | 给 HTML 中的可见 Section 添加 AI 标志，导出处理后的 HTML。 |
| 基础工具 → Blog 图片 AI 标志 | 给 Blog HTML 中的图片添加 `AI GENERATED` 标志，可复制或下载处理后的 HTML。 |
| 基础工具 → i18n 语言转换 | 将 HTML 文案转为语言字段，复用单产品语言包的匹配 Key，可导出转换后的 HTML 和字段表。 |
| 产品资料 → DOC上传 | 上传单份、多份或文件夹中的 PDF，每份成功文件都会生成资料页面用的 `LI` 标签。 |
| 产品资料 → Spec 参数解析 | 选择 Specification Excel、语言和移动端固定列数，生成并预览 PC 与移动端规格 HTML。 |
| 产品资料 → UMP 上传 | 自动使用本机 `.env` 中的 `ECADMIN_USER` / `ECADMIN_PASSWORD` 登录 UMP 海外支持下载中心（自动切换至「国内」区域进入服务中心）。支持单条上传与多产品批量上传，可按「自动判断（存在则替换 / 不存在则新增）」「仅替换已有记录」「仅新增记录」三种模式先预览再提交；批量模式支持多选资料与图标按文件名自动配对、设置新增兜底图标，并内置 UMP 现有记录查询与跳过保存后回读核验选项。 |

## 监测中心（与云端 Windy Lite 分工联动）

从工作台顶部切换到「监测中心」（[http://localhost:3217/monitor/](http://localhost:3217/monitor/)）。系统采用**云端巡检 + 本机改后台闭环**分工：

- **云端 Windy Lite（Google Cloud Run）**：24 小时无人值守定时运行 Google 表格与长耗时巡检，包括「分类页 Live 同步」「语言包已返还但未 Live」「运维提需与 Banner / Popup 核对回填」「官网产品与分类页巡查」「WTB 购买链接抽查」和「GA4 / GSC 异常预警」，结果保存在私有 Cloud Storage 结果桶（`windy-city-494410-v3-ezviz-monitor-results`）。
- **本机监测中心（聚焦必须进商城/UMP 后台修改的模块 + 本机状态）**：
  - **Windy 云端待办（`#cloud`）**：直读云端结果桶（免过 IAP 浏览器登录），每 10 分钟或手动同步云端全部任务状态与告警，并接入「告警中心」和 Windows 桌面通知。默认已关闭本机重复的「上线计划 / Live 回填」与「GA4/GSC 定时预警」调度，避免与云端重复写表（在「上线计划（本地备查）」与「GA4 / GSC 预警」仍支持按需手动补跑）。
  - **一键带参跳工作台修复与按需 AI 归因解读**：无论是云端汇总的待办还是本机扫出的告警（产品详情页 TDK、站点 SEO、WTB 坏链、Datasheet 异常、翻译已返还未上架），点击告警旁的「去改 TDK」「去修 WTB」「去传 UMP」「去上架产品」「去修订站点」按钮，都会自动跳转到工作台对应工具并预填站点、产品名或链接；**仅预填表单，绝不跳过预览自动提交后台**。对于 GA4 / GSC 流量与出站异常告警，在「告警中心」「Windy 云端待办」「GA4 / GSC 预警」中点击 **「AI 归因」** 才会按需拉取近 14 天逐日明细（并自动下钻尖峰日来源国家/路径或站点渠道）并调用一次轻量 Gemini CLI 输出归因结论（结果缓存 15 分钟，不点 0 额度消耗）。
  - **产品详情页 TDK（`#products`）与站点 SEO（`#health`）**：在「产品详情页 TDK」保存最多 50 个重点关注产品链接，与「站点与 SEO」共用定时巡检，每次还从启用站点首页轮换抽查最多 5 页。展开明细可直接查看 Title、Description、Keywords、变化字段并点击「去改 TDK」。
  - **GA4 / GSC 看板（`#google`）与免过期授权**：查看近 7 天访问与搜索表现。支持直接导入 GCP Service Account JSON 密钥；若 GCP 组织策略禁止创建静态 JSON 密钥（`iam.disableServiceAccountKeyCreation`），点击「个人 OAuth 重新授权」同样已包含 GA4、GSC、Google 表格与 Windy 云端结果桶只读权限（`devstorage.read_only`），将 GCP OAuth 同意屏幕由 `Testing` 改为 `In production` 即可消除 7 天过期。云端 Windy Lite 则直接采用无密钥服务账号代签运行，无需静态 JSON 密钥。
  - **AI 额度与服务自检（`#quota` / `#system`）**：监测本机 Codex / Gemini / Claude 剩余额度、Google 凭证与各任务心跳健康。

工作台和监测中心共用顶部便签与天气。点击「杭州天气」可以看实况和预报，天气约每 30 分钟更新。Gemini 根据杭州时间和可用的天气资料写便签，每 2 小时自动换一张。手动点击「换张便签」后，从新便签生成时重新计时。页面在后台时暂停刷新，回来会自动更新到期的内容。若 Gemini 暂不可用，页面保留上一张便签或标注本地便签。

## 用 Gemini 问项目功能

点击工作台右下角的「问张大帅」打开对话。输入问题后按 Enter 或点击「发送」，即可查看功能入口、准备事项和操作步骤。可以在同一对话里接着追问。张大帅通过本机已登录的 Antigravity CLI（`agy`）调用 Gemini，每次提交都会读取本说明。

在 Gemini 对话中附上此 Markdown 文档，再提出具体问题。可复制这段提问。

> 请根据附件里的 Ezviz Office 功能说明回答。先给出工作台菜单路径，再告诉我需要准备什么、要点击哪些按钮，以及结果写到哪里。文档没有说明的信息请直接指出。怎么把某个产品的上线站点写入区域修订表？

在项目目录使用 Gemini CLI 时，可在问题前加 `@docs/project-feature-guide.md` 来引用本文件。[Gemini CLI 文件引用](https://geminicli.com/docs/reference/commands/#at-commands-)

适合提问的其他例子包括「替换下载中心的 Datasheet 从哪进」「只更新规格表要准备什么」「如何区分 TDK 生成和商城提交」。
