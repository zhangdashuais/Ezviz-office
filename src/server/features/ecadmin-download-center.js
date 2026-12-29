const downloadCenterUrl = "https://ecadmin.ys7.com/#/app-support/Support/SupportOvs/SupportDownloadCenter/SupportDownloadInfo/SupportDownloadInfoList?table%5Bpage%5D=1&table%5BpageSize%5D=20";
const downloadListUrl = "https://ecadmin-api.ys7.com/api/route/euJavaApi/get/support/ecadmin/download_info/list";

function createEcadminDownloadCenter({ getContext, ensureLoggedIn, profileDir }) {
  let opening;

  async function open() {
    const context = await getContext(profileDir);
    const page = context.pages()[0] || await context.newPage();
    await page.bringToFront();
    const listResponse = page.waitForResponse(async (response) => {
      if (!response.ok() || response.url() !== downloadListUrl || response.request().method() !== "POST") return false;
      const data = await response.json().catch(() => null);
      return Array.isArray(data?.data?.data) || Array.isArray(data);
    }, { timeout: 90000 }).catch(() => null);
    await ensureLoggedIn(page, downloadCenterUrl, {}, []);
    if (!await listResponse || page.url().split("?")[0] !== downloadCenterUrl.split("?")[0]) {
      throw new Error("下载中心列表未加载，请在打开的窗口核对登录和访问权限。");
    }
    return { url: page.url() };
  }

  return function openDownloadCenter() {
    if (!opening) opening = open().finally(() => { opening = null; });
    return opening;
  };
}

module.exports = { createEcadminDownloadCenter };
