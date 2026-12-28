window.EzvizAssetUpload = {
  supportedImage: /\.(?:avif|gif|jpe?g|png|svg|webp)$/i,

  async uploadImage(file, options = {}) {
    const formData = new FormData();
    formData.append("file", file, file.name);
    if (options?.platform) {
      formData.append("platform", options.platform);
    }
    const response = await fetch("/api/assets/upload-image", { method: "POST", body: formData });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload.ok || !payload.url) {
      throw new Error(payload.error || "上传失败，请检查后台服务后重试。");
    }
    return payload.url;
  }
};
