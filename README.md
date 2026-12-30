# Ezviz Office

本项目是一个本地办公自动化工具，用于网站资料处理、商城后台配置、上线计划监测、Spec 解析等内部工作流。

点击工作台右下角的「项目功能助手」，可用 Gemini 查询菜单路径、所需资料和操作步骤。助手通过本机 Antigravity CLI 读取 [项目功能说明](docs/project-feature-guide.md)，也可将该 Markdown 附到 Gemini 对话中。

新电脑获取源码请参阅 [Git 获取与更新说明](docs/git-source-install.md)；安装、配置、验证、回退与排障请参阅 [项目部署说明](项目部署说明.md)。本地服务仅监听 127.0.0.1，使用本机浏览器打开工作台。

## Gemini 运营总结

运营工具箱支持语言包变更统计和长文总结，监测中心支持汇总筛选或选定的告警。更新后需重启 Node 服务以加载 `/api/operation-summary`，使用已登录的本机 Antigravity CLI。统计由本地代码计算，点击总结才请求 Gemini。操作路径和统计口径见[功能说明](docs/project-feature-guide.md#gemini-总结与核对)。

原生 Excel 语言包保存优先使用 PATH 中的 PowerShell 7（`pwsh.exe`），未安装时使用 Windows PowerShell。保存失败不自动重复执行。

## 监测中心

从工作台顶部进入「监测中心」，也可以直接打开同一端口下的 /monitor/。总览汇总上线计划、AI 额度、站点与 SEO、GA4 / GSC 预警和心跳状态。告警中心支持分组处理和恢复；上线状态写回仍需核对预览并确认。面板设置中可调整浏览器刷新频率、网页提醒和 Windows 桌面通知。

GA4 / GSC 与上线计划使用同一套本地 Google 连接。AI 额度在启动后按记录是否过期进行查询，默认每小时更新。设置 `EZVIZ_QUOTA_AUTO_REFRESH=0` 可关闭定时查询。额度查询支持本机 Codex 或 Antigravity CLI，Windows 下也可使用本机可信的 QuotaMonitor.exe。运营工具箱「后台运营 → TDK 配置」使用已登录的 Antigravity CLI 生成文案。审核工作簿的「TDK配置」工作表可在同一入口切换到「商城 TDK 提交」进行预检和提交。

## TDK 配置通道

后台已集成国家站点 TDK 批量配置。页面先选择一个目标国家站，Excel 使用 `Url Path`、`Title`、`Keyword`、`Discription` 四个字段；本地服务负责解析、校验路径是否属于所选站点，确认后复用对应商城后台登录态，直接调用 `/seo-tdk/create` 逐行提交并返回结果。

WTB 页面提供可下载的信息模板，字段为 `Product`、`Product Page URL`、`Channel`、`Purchasing Link`。

## 产品 Detail 只读接口

`POST /api/product-replacement/detail` 会按所选国家站点重新登录商城后台，根据产品名称定位商品，并且只返回 `Details` 标签下的 `Overview` 与 `Specifications` HTML。该接口不会发送产品保存请求。

## 使用

新电脑先安装 Git 和 Node.js 24.x，再从 `main` 获取源码：

```powershell
Set-Location 'E:\'
git clone --branch main https://github.com/zhangdashuais/Ezviz-office.git
Set-Location 'E:\Ezviz-office'
npm ci
npx playwright install chromium
npm start
```

启动后访问：

```text
http://localhost:3217/inline-packager.html
```

## 项目内配置

商品操作、WTB 和 TDK 共用的站点清单位于 `config/banner-check.json`，独立的活动链接检查脚本位于 `scripts/check-homepage-campaign-rendered.mjs`。项目运行不再依赖外部 `Website-backend` 文件夹。

如需临时使用另一份站点配置，可以设置 `EZVIZ_CAMPAIGN_CONFIG` 环境变量覆盖默认站点配置。

## 账号密码表

账号密码 Excel 不放在 Git 仓库里。可以把名称包含 `网站账号密码` 或 `账号密码` 的 `.xlsx` 文件放入项目内 `credentials/` 目录；该目录下的 Excel 已被 Git 忽略。程序也兼容从当前 Windows 用户桌面读取。

也可以设置 `EZVIZ_CREDENTIAL_DIR` 环境变量，指定账号密码表所在文件夹。
