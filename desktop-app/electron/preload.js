const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("arvaDesktop", {
  // Window Chrome & Clipboard APIs
  setWindowChrome: (opts) => ipcRenderer.invoke("ui:setWindowChrome", opts),
  readClipboardText: () => ipcRenderer.invoke("clipboard:readText"),
  writeClipboardText: (text) => ipcRenderer.invoke("clipboard:writeText", text),

  // Update & Changelog APIs
  checkUpdate: () => ipcRenderer.invoke("app:checkUpdate"),
  installUpdate: (payload) => ipcRenderer.invoke("app:installUpdate", payload),
  onUpdateProgress: (cb) => {
    if (typeof cb !== "function") return () => {};
    const handler = (_event, data) => cb(data);
    ipcRenderer.on("app:updateProgress", handler);
    return () => ipcRenderer.removeListener("app:updateProgress", handler);
  },
  openExternalUrl: (url) => ipcRenderer.invoke("app:openExternalUrl", url),

  // License APIs
  getLicenseStatus: () => ipcRenderer.invoke("license:getStatus"),
  activateLicense: (key) => ipcRenderer.invoke("license:activate", key),
  deactivateLicense: () => ipcRenderer.invoke("license:deactivate"),

  // App & Proxy APIs
  getState: () => ipcRenderer.invoke("app:getState"),
  saveProxyProfile: (profile) => ipcRenderer.invoke("proxy:saveProfile", profile),
  proxyStart: () => ipcRenderer.invoke("proxy:start"),
  proxyStop: () => ipcRenderer.invoke("proxy:stop"),
  checkIp: () => ipcRenderer.invoke("proxy:checkIp"),
  egressProof: () => ipcRenderer.invoke("proxy:egressProof"),
  setActiveVpsProfile: (id, formPatch) => ipcRenderer.invoke("proxy:setActiveVpsProfile", id, formPatch),
  createVpsProfile: (name) => ipcRenderer.invoke("proxy:createVpsProfile", name),
  deleteVpsProfile: (id) => ipcRenderer.invoke("proxy:deleteVpsProfile", id),
  pickPrivateKeyFile: () => ipcRenderer.invoke("proxy:pickPrivateKey"),
  pruneJunk: () => ipcRenderer.invoke("cleanup:prune"),

  // Accounts & Isolated Mobile Muse Windows
  listAccounts: () => ipcRenderer.invoke("accounts:list"),
  createAccount: (label) => ipcRenderer.invoke("accounts:create", label),
  updateAccount: (id, patch) => ipcRenderer.invoke("accounts:update", id, patch),
  deleteAccount: (id) => ipcRenderer.invoke("accounts:delete", id),
  openMuseSignup: (accountId) => ipcRenderer.invoke("muse:openSignup", accountId),
  openMuseAccount: (accountId) => ipcRenderer.invoke("muse:openAccount", accountId),
  closeAllMuseWindows: () => ipcRenderer.invoke("muse:closeAll"),
  resetMuseSession: (accountId) => ipcRenderer.invoke("muse:resetSession", accountId),
});
