const { BrowserWindow, Menu, shell } = require("electron");

function installEditSupport() {
  const isMac = process.platform === "darwin";
  const template = [
    ...(isMac ? [{ role: "appMenu" }] : []),
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "delete" },
        { type: "separator" },
        { role: "selectAll" },
      ],
    },
    {
      label: "Tampilan",
      submenu: [
        { role: "reload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function attachContextMenu(webContents) {
  if (!webContents || webContents.isDestroyed()) return;
  webContents.on("context-menu", (_event, params) => {
    const { editFlags, linkURL, selectionText } = params;
    const items = [];
    if (editFlags.canCut) items.push({ role: "cut" });
    if (editFlags.canCopy) items.push({ role: "copy" });
    if (editFlags.canPaste) items.push({ role: "paste" });
    if (editFlags.canSelectAll) items.push({ role: "selectAll" });
    if (linkURL) {
      if (items.length) items.push({ type: "separator" });
      items.push({ label: "Buka link", click: () => shell.openExternal(linkURL) });
    }
    if (!items.length && selectionText) items.push({ role: "copy" });
    if (!items.length) return;
    const win = BrowserWindow.fromWebContents(webContents);
    Menu.buildFromTemplate(items).popup({ window: win ?? undefined });
  });
}

module.exports = { installEditSupport, attachContextMenu };
