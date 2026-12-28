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
  bulkImportVpsProfiles: (payload) => ipcRenderer.invoke("proxy:bulkImportVpsProfiles", payload || {}),
  pickPrivateKeyFile: () => ipcRenderer.invoke("proxy:pickPrivateKey"),
  pruneJunk: () => ipcRenderer.invoke("cleanup:prune"),

  // Accounts & Isolated Mobile Muse Windows
  listAccounts: () => ipcRenderer.invoke("accounts:list"),
  createAccount: (label) => ipcRenderer.invoke("accounts:create", label),
  updateAccount: (id, patch) => ipcRenderer.invoke("accounts:update", id, patch),
  deleteAccount: (id) => ipcRenderer.invoke("accounts:delete", id),
  probeAccountVm: (accountId) => ipcRenderer.invoke("accounts:probeVm", accountId),
  probeAccountUsage: (accountId, opts) => ipcRenderer.invoke("accounts:probeUsage", accountId, opts),
  probeAccountReferral: (accountId, opts) => ipcRenderer.invoke("accounts:probeReferral", accountId, opts),
  getAccountTotpCode: (accountId) => ipcRenderer.invoke("accounts:getTotpCode", accountId),
  listAccountBackups: () => ipcRenderer.invoke("accounts:listBackups"),
  restoreAccountBackup: (fileName) => ipcRenderer.invoke("accounts:restoreBackup", fileName),
  exportTransfer: (password) => ipcRenderer.invoke("transfer:export", password),
  importTransfer: (password) => ipcRenderer.invoke("transfer:import", password),
  getAnnouncement: () => ipcRenderer.invoke("app:getAnnouncement"),
  emulator: {
    status: () => ipcRenderer.invoke("emulator:status"),
    openSignup: (accountId, serial) => ipcRenderer.invoke("emulator:openSignup", accountId, serial),
  },
  imapOtp: {
    getConfig: () => ipcRenderer.invoke("imap:getConfig"),
    saveConfig: (patch) => ipcRenderer.invoke("imap:saveConfig", patch || {}),
    fetchOtps: (opts) => ipcRenderer.invoke("imap:fetchOtps", opts || {}),
  },
  getSystemResources: () => ipcRenderer.invoke("system:getResources"),
  openMuseSignup: (accountId) => ipcRenderer.invoke("muse:openSignup", accountId),
  openMuseAccount: (accountId) => ipcRenderer.invoke("muse:openAccount", accountId),
  closeAllMuseWindows: () => ipcRenderer.invoke("muse:closeAll"),
  resetMuseSession: (accountId) => ipcRenderer.invoke("muse:resetSession", accountId),

  // Chrome Launcher (profil Chrome terkunci per akun)
  emailChange: {
    start: (id, newEmail) => ipcRenderer.invoke("emailChange:start", id, newEmail),
    removeOld: (id) => ipcRenderer.invoke("emailChange:removeOld", id),
    finish: (id) => ipcRenderer.invoke("emailChange:finish", id),
    cancel: (id) => ipcRenderer.invoke("emailChange:cancel", id),
    auto: (id, options) => ipcRenderer.invoke("emailChange:auto", id, options),
    status: (id) => ipcRenderer.invoke("emailChange:status", id),
    stop: (id) => ipcRenderer.invoke("emailChange:stop", id),
  },
  chrome: {
    open: (id) => ipcRenderer.invoke("chrome:open", id),
    focus: (id) => ipcRenderer.invoke("chrome:focus", id),
    close: (id) => ipcRenderer.invoke("chrome:close", id),
    closeAll: () => ipcRenderer.invoke("chrome:closeAll"),
    arrangeAll: () => ipcRenderer.invoke("chrome:arrangeAll"),
    newTab: (id, url) => ipcRenderer.invoke("chrome:newTab", id, url),
    resetProfile: (id) => ipcRenderer.invoke("chrome:resetProfile", id),
    forceKillOrphan: (id) => ipcRenderer.invoke("chrome:forceKillOrphan", id),
    getState: () => ipcRenderer.invoke("chrome:getState"),
    getConfig: () => ipcRenderer.invoke("chrome:getConfig"),
    setConfig: (patch) => ipcRenderer.invoke("chrome:setConfig", patch),
    pickChromePath: () => ipcRenderer.invoke("chrome:pickChromePath"),
    openExtensionStore: (id) => ipcRenderer.invoke("chrome:openExtensionStore", id),
    openInvite: (payload) => ipcRenderer.invoke("chrome:openInvite", payload),
    fetchNetworkInvite: (accountId) => ipcRenderer.invoke("chrome:fetchNetworkInvite", accountId),
    restoreLogin: (accountId) => ipcRenderer.invoke("chrome:restoreLogin", accountId),
    redeemInviteCode: (payload) => ipcRenderer.invoke("chrome:redeemInviteCode", payload),
    removeMuseConnection: (accountId, connId) => ipcRenderer.invoke("chrome:removeMuseConnection", accountId, connId),
  },
  onAccountsChanged: (cb) => {
    if (typeof cb !== "function") return () => {};
    const handler = (_event, data) => cb(data);
    ipcRenderer.on("accounts:changed", handler);
    return () => ipcRenderer.removeListener("accounts:changed", handler);
  },

  // Native Guided Signup Wizard APIs
  signupWizard: {
    start: (accountId) => ipcRenderer.invoke("signupWizard:start", accountId),
    submitEmail: (payload) => ipcRenderer.invoke("signupWizard:submitEmail", payload),
    submitOtp: (payload) => ipcRenderer.invoke("signupWizard:submitOtp", payload),
    submitIdentity: (payload) => ipcRenderer.invoke("signupWizard:submitIdentity", payload),
    chooseMetaAccount: (payload) => ipcRenderer.invoke("signupWizard:chooseMetaAccount", payload),
    dismissError: (accountId) => ipcRenderer.invoke("signupWizard:dismissError", accountId),
    toggleBrowser: (payload) => ipcRenderer.invoke("signupWizard:toggleBrowser", payload),
    cancel: (accountId) => ipcRenderer.invoke("signupWizard:cancel", accountId),
    onState: (cb) => {
      if (typeof cb !== "function") return () => {};
      const handler = (_event, data) => cb(data);
      ipcRenderer.on("signupWizard:state", handler);
      return () => ipcRenderer.removeListener("signupWizard:state", handler);
    },
  },


  // Local MCP & REST API Bridge (127.0.0.1, OFF by default)
  localApi: {
    getConfig: () => ipcRenderer.invoke("localApi:getConfig"),
    saveConfig: (payload) => ipcRenderer.invoke("localApi:saveConfig", payload || {}),
    revealKey: () => ipcRenderer.invoke("localApi:revealKey"),
    installToAgent: (agentId) => ipcRenderer.invoke("localApi:installToAgent", agentId),
  },

  // MusePool Orchestrator & Media Vault APIs
  musepool: {
    getState: () => ipcRenderer.invoke("musepool:getState"),
    createGroup: (name, description) => ipcRenderer.invoke("musepool:createGroup", { name, description }),
    deleteGroup: (groupId) => ipcRenderer.invoke("musepool:deleteGroup", groupId),
    setPoolMember: (accountId, patch) => ipcRenderer.invoke("musepool:setPoolMember", { accountId, patch }),
    saveSkill: (payload) => ipcRenderer.invoke("musepool:saveSkill", payload),
    deleteSkill: (skillId) => ipcRenderer.invoke("musepool:deleteSkill", skillId),
    enqueuePrompt: (payload) => ipcRenderer.invoke("musepool:enqueuePrompt", payload),
    sendChat: (payload) => ipcRenderer.invoke("musepool:sendChat", payload),
    pickReferenceImage: () => ipcRenderer.invoke("musepool:pickReferenceImage"),
    extendVideo: (payload) => ipcRenderer.invoke("musepool:extendVideo", payload),
    listTasks: (opts) => ipcRenderer.invoke("musepool:listTasks", opts || {}),
    cancelTask: (idOrCode) => ipcRenderer.invoke("musepool:cancelTask", idOrCode),
    clearChat: (groupId) => ipcRenderer.invoke("musepool:clearChat", groupId),
    enqueueLongVideo: (payload) => ipcRenderer.invoke("musepool:enqueueLongVideo", payload),
    clearFinishedJobs: () => ipcRenderer.invoke("musepool:clearFinishedJobs"),
    stitchClips: (payload) => ipcRenderer.invoke("musepool:stitchClips", payload),
    importMedia: (groupId) => ipcRenderer.invoke("musepool:importMedia", { groupId }),
    deleteMedia: (mediaId) => ipcRenderer.invoke("musepool:deleteMedia", mediaId),
    revealMedia: (filePath) => ipcRenderer.invoke("musepool:revealMedia", filePath),
    openVaultFolder: () => ipcRenderer.invoke("musepool:openVaultFolder"),
    pickVaultFolder: () => ipcRenderer.invoke("musepool:pickVaultFolder"),
    updateSettings: (patch) => ipcRenderer.invoke("musepool:updateSettings", patch),
    checkFfmpeg: () => ipcRenderer.invoke("musepool:checkFfmpeg"),
    onEvent: (cb) => {
      if (typeof cb !== "function") return () => {};
      const handler = (_event, data) => cb(data);
      ipcRenderer.on("musepool:event", handler);
      return () => ipcRenderer.removeListener("musepool:event", handler);
    },
  },
});
