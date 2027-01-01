/**
 * Arva Nexmus Desktop — Local MCP & REST API Bridge Server
 * Binds strictly to 127.0.0.1 (OFF by default).
 * Allows Claude Desktop, Cursor, Antigravity, n8n, or local scripts to brief
 * Arva Nexmus accounts via REST (/v1/*) or MCP (/mcp) over the user's VPS-isolated sessions.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const crypto = require("crypto");
const { safeStorage } = require("electron");

const accounts = require("./accounts-store");
const proxy = require("./proxy-core");
const musepoolStore = require("./musepool-store");
const musepoolEngine = require("./musepool-engine");

const DEFAULT_PORT = 47821;
const MCP_SESSION_ID = "anx_mcp_" + crypto.randomBytes(10).toString("hex");
let httpServer = null;
let activePort = 0;

function getAppDir() {
  return (
    process.env.ARVA_NEXMUS_APP_DIR ||
    process.env.TERNAK_MUSE_APP_DIR ||
    path.join(__dirname, "..", "Arva-Nexmus-data")
  );
}

function getConfigPath() {
  return path.join(getAppDir(), "local-api.json");
}

function encryptSecret(plain) {
  const s = String(plain || "");
  if (!s) return "";
  try {
    if (safeStorage && safeStorage.isEncryptionAvailable()) {
      return "enc:" + safeStorage.encryptString(s).toString("base64");
    }
  } catch {}
  return "b64:" + Buffer.from(s, "utf8").toString("base64");
}

function decryptSecret(stored) {
  const s = String(stored || "");
  if (!s) return "";
  try {
    if (s.startsWith("enc:") && safeStorage && safeStorage.isEncryptionAvailable()) {
      return safeStorage.decryptString(Buffer.from(s.slice(4), "base64"));
    }
    if (s.startsWith("b64:")) {
      return Buffer.from(s.slice(4), "base64").toString("utf8");
    }
  } catch {}
  return "";
}

function generateApiKey() {
  return "anx_" + crypto.randomBytes(24).toString("hex");
}

function loadRawConfig() {
  const p = getConfigPath();
  const empty = {
    enabled: false,
    port: DEFAULT_PORT,
    apiKeyEnc: "",
  };
  if (!fs.existsSync(p)) {
    return empty;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(p, "utf8"));
    return {
      enabled: Boolean(parsed.enabled),
      port: Math.max(1024, Math.min(65535, Number(parsed.port) || DEFAULT_PORT)),
      apiKeyEnc: String(parsed.apiKeyEnc || ""),
    };
  } catch {
    return empty;
  }
}

function saveRawConfig(cfg) {
  const p = getConfigPath();
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(cfg, null, 2), "utf8");
}

function ensureApiKey(raw) {
  let key = decryptSecret(raw.apiKeyEnc);
  if (!key) {
    key = generateApiKey();
    raw.apiKeyEnc = encryptSecret(key);
    saveRawConfig(raw);
  }
  return key;
}

function maskKey(k) {
  if (!k || k.length < 12) return "";
  return `${k.slice(0, 8)}••••••••${k.slice(-4)}`;
}

function detectInstalledAgents() {
  const home = os.homedir();
  const appData = process.env.APPDATA || path.join(home, "AppData", "Roaming");
  const localAppData = process.env.LOCALAPPDATA || path.join(home, "AppData", "Local");

  const hasEntry = (p) => {
    try {
      if (!p || !fs.existsSync(p)) return false;
      const parsed = JSON.parse(fs.readFileSync(p, "utf8"));
      return Boolean(parsed?.mcpServers && parsed.mcpServers["arva-nexmus"]);
    } catch {
      return false;
    }
  };

  const claudePaths =
    process.platform === "darwin"
      ? [path.join(home, "Library", "Application Support", "Claude", "claude_desktop_config.json")]
      : [path.join(appData, "Claude", "claude_desktop_config.json")];
  if (process.platform === "win32") {
    const claudeDataRoot = path.join(localAppData, "Claude-Data");
    if (fs.existsSync(claudeDataRoot)) {
      try {
        for (const d of fs.readdirSync(claudeDataRoot)) {
          if (/^claude_/i.test(d)) claudePaths.push(path.join(claudeDataRoot, d, "claude_desktop_config.json"));
        }
      } catch {}
    }
    const pkgRoot = path.join(localAppData, "Packages");
    if (fs.existsSync(pkgRoot)) {
      try {
        const pkg = fs.readdirSync(pkgRoot).find((d) => /^Claude_/i.test(d));
        if (pkg) claudePaths.push(path.join(pkgRoot, pkg, "LocalCache", "Roaming", "Claude", "claude_desktop_config.json"));
      } catch {}
    }
  }

  return {
    antigravity:
      hasEntry(path.join(home, ".gemini", "config", "mcp_config.json")) ||
      hasEntry(path.join(home, ".gemini", "antigravity", "mcp_config.json")),
    cursor: hasEntry(path.join(home, ".cursor", "mcp.json")),
    claude: claudePaths.some(hasEntry),
  };
}

function getPublicConfig() {
  const raw = loadRawConfig();
  const key = raw.apiKeyEnc ? decryptSecret(raw.apiKeyEnc) : "";
  const port = raw.port || DEFAULT_PORT;
  return {
    enabled: Boolean(raw.enabled),
    running: Boolean(httpServer && activePort > 0),
    port,
    activePort,
    hasKey: Boolean(key),
    apiKeyMasked: maskKey(key),
    mcpUrl: `http://127.0.0.1:${port}/mcp`,
    restBaseUrl: `http://127.0.0.1:${port}/v1`,
    installedAgents: detectInstalledAgents(),
  };
}

function revealApiKey() {
  const raw = loadRawConfig();
  const key = ensureApiKey(raw);
  return { ok: true, apiKey: key, ...getPublicConfig() };
}

function buildStatusPayload() {
  const full = musepoolStore.getFullState(accounts.listUsableAccounts());
  const busySet = new Set(musepoolEngine.getBusyAccountIds());
  const readyAccounts = full.poolAccounts
    .filter((a) => a.status === "ready")
    .map((a) => ({
      id: a.id,
      label: a.label,
      handle: a.poolHandle || "",
      busy: busySet.has(a.id),
      autoApprove: Boolean(a.autoApprove),
      quotaRemainingPct: typeof a.usageInfo?.percentRemaining === "number" ? a.usageInfo.percentRemaining : null,
      quotaText: a.usageInfo?.remainingText || "",
    }));
  return {
    ok: true,
    product: "Arva Nexmus Desktop",
    vpsConnected: proxy.isConnected(),
    readyCount: readyAccounts.length,
    busyCount: busySet.size,
    accounts: readyAccounts,
    capabilities: ["chat", "image", "video", "extend", "autonomous", "attachments"],
  };
}

function buildEmployeesPayload() {
  const full = musepoolStore.getFullState(accounts.listUsableAccounts());
  const skillMap = new Map((full.skills || []).map((s) => [s.id, s]));
  return {
    ok: true,
    employees: full.poolAccounts.map((a) => ({
      id: a.id,
      label: a.label,
      handle: a.poolHandle || "",
      status: a.status,
      ready: a.status === "ready",
      skill: skillMap.get(a.poolSkillId)?.name || "",
      memoryNotes: a.poolMemoryNotes || "",
      quotaRemainingPct: typeof a.usageInfo?.percentRemaining === "number" ? a.usageInfo.percentRemaining : null,
    })),
  };
}

async function waitForTask(idOrCode, waitSeconds = 0) {
  const maxMs = Math.max(0, Math.min(30, Number(waitSeconds) || 0)) * 1000;
  const start = Date.now();
  let task = musepoolStore.getManagedTask(idOrCode);
  while (task && (task.status === "queued" || task.status === "running") && Date.now() - start < maxMs) {
    await new Promise((r) => setTimeout(r, 700));
    task = musepoolStore.getManagedTask(idOrCode);
  }
  return task;
}

const MCP_TOOLS = [
  {
    name: "nexmus_status",
    description: "Check Arva Nexmus VPS connection, ready Muse accounts, remaining quotas, and active workers.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "nexmus_employees",
    description: "List Muse AI employees with their handle, status, Soul Skill, and persistent memory notes.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "nexmus_assign_task",
    description: "Assign a chat, image, or video task to a Muse account (use account='auto' to pick the best idle account with highest quota). Pass a unique request_id to prevent duplicate quota spending.",
    inputSchema: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "Clear task prompt for Muse" },
        account: { type: "string", description: "Account handle, label, id, or 'auto'" },
        kind: { type: "string", enum: ["chat", "image", "video"] },
        request_id: { type: "string", description: "Unique idempotency key for this task" },
        attachments: { type: "array", items: { type: "string" }, description: "Local file paths to attach as reference" },
        autonomous: { type: "boolean", description: "Allow up to 4 automatic follow-up option turns" },
        wait_seconds: { type: "number", description: "Optional wait up to 30 seconds" },
      },
      required: ["prompt"],
    },
  },
  {
    name: "nexmus_get_job",
    description: "Get status and output of a task by taskCode (e.g. NX-0001) or job id.",
    inputSchema: {
      type: "object",
      properties: {
        job_id: { type: "string" },
        wait_seconds: { type: "number" },
      },
      required: ["job_id"],
    },
  },
  {
    name: "nexmus_cancel_job",
    description: "Cancel a queued or running task by taskCode or job id.",
    inputSchema: {
      type: "object",
      properties: { job_id: { type: "string" } },
      required: ["job_id"],
    },
  },
  {
    name: "nexmus_extend_video",
    description: "Extend an existing Media Vault video clip step-by-step (1-4 steps) on Muse.",
    inputSchema: {
      type: "object",
      properties: {
        media_id: { type: "string" },
        account: { type: "string" },
        directive: { type: "string" },
        steps: { type: "number" },
        request_id: { type: "string" },
      },
    },
  },
];

async function handleMcpRpc(body) {
  const id = body?.id ?? null;
  const method = String(body?.method || "");
  const params = body?.params || {};

  if (method === "initialize") {
    const reqVer = String(params.protocolVersion || "");
    const negotiated = reqVer === "2025-03-26" || reqVer === "2024-11-05" ? reqVer : "2025-03-26";
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: negotiated,
        capabilities: { tools: {} },
        serverInfo: { name: "arva-nexmus", version: "1.0.17" },
      },
    };
  }
  if (method === "ping") {
    return { jsonrpc: "2.0", id, result: {} };
  }
  if (method === "tools/list") {
    return { jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } };
  }
  if (method === "tools/call") {
    const name = String(params.name || "");
    const args = params.arguments || {};
    let out;
    if (name === "nexmus_status") {
      out = buildStatusPayload();
    } else if (name === "nexmus_employees") {
      out = buildEmployeesPayload();
    } else if (name === "nexmus_assign_task") {
      const assigned = musepoolEngine.assignManagedTask({
        requestId: args.request_id || "",
        kind: args.kind || "chat",
        prompt: args.prompt || "",
        account: args.account || "auto",
        attachments: args.attachments || [],
        autonomous: Boolean(args.autonomous),
      });
      if (assigned.ok && assigned.task && Number(args.wait_seconds) > 0) {
        assigned.task = await waitForTask(assigned.task.id, args.wait_seconds);
      }
      out = assigned;
    } else if (name === "nexmus_get_job") {
      const task = await waitForTask(args.job_id, args.wait_seconds || 0);
      out = task ? { ok: true, task } : { ok: false, message: "Tugas tidak ditemukan." };
    } else if (name === "nexmus_cancel_job") {
      out = musepoolEngine.cancelManagedTask(args.job_id);
    } else if (name === "nexmus_extend_video") {
      out = musepoolEngine.extendVideoChain({
        mediaId: args.media_id || "",
        accountId: args.account || "",
        directive: args.directive || "",
        steps: args.steps || 1,
        requestId: args.request_id || "",
      });
    } else {
      return { jsonrpc: "2.0", id, error: { code: -32601, message: `Unknown tool: ${name}` } };
    }
    return {
      jsonrpc: "2.0",
      id,
      result: {
        content: [{ type: "text", text: JSON.stringify(out, null, 2) }],
      },
    };
  }
  return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } };
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 2 * 1024 * 1024) {
        reject(new Error("Payload terlalu besar"));
      }
    });
    req.on("end", () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Body JSON tidak valid"));
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res, status, obj, extraHeaders = {}) {
  const payload = JSON.stringify(obj);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...extraHeaders,
  });
  res.end(payload);
}

function isAuthorized(req) {
  const raw = loadRawConfig();
  const key = decryptSecret(raw.apiKeyEnc);
  if (!key) return false;
  const auth = String(req.headers.authorization || "").trim();
  const headerKey = String(req.headers["x-api-key"] || "").trim();
  const token = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : headerKey;
  if (!token || token.length !== key.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(token), Buffer.from(key));
  } catch {
    return false;
  }
}

async function handleRequest(req, res) {
  const urlObj = new URL(req.url || "/", "http://127.0.0.1");
  const pathname = urlObj.pathname;
  const method = String(req.method || "GET").toUpperCase();

  if (method === "GET" && pathname === "/v1/health") {
    return sendJson(res, 200, { ok: true, product: "Arva Nexmus Desktop", port: activePort });
  }

  if (!isAuthorized(req)) {
    return sendJson(res, 401, { ok: false, message: "Unauthorized. Sertakan Authorization: Bearer anx_..." });
  }

  try {
    if (pathname === "/mcp") {
      if (method === "GET") {
        res.writeHead(405, { Allow: "POST, DELETE", "Mcp-Session-Id": MCP_SESSION_ID });
        return res.end();
      }
      if (method === "DELETE") {
        res.writeHead(204, { "Mcp-Session-Id": MCP_SESSION_ID });
        return res.end();
      }
      if (method === "POST") {
        const body = await readJsonBody(req);
        const rpcMethod = String(body?.method || "");
        const hasId = body && body.id !== undefined && body.id !== null;
        if (!hasId || rpcMethod.startsWith("notifications/")) {
          res.writeHead(202, { "Mcp-Session-Id": MCP_SESSION_ID });
          return res.end();
        }
        const rpcRes = await handleMcpRpc(body);
        return sendJson(res, 200, rpcRes, { "Mcp-Session-Id": MCP_SESSION_ID });
      }
    }
    if (method === "GET" && pathname === "/v1/status") {
      return sendJson(res, 200, buildStatusPayload());
    }
    if (method === "GET" && pathname === "/v1/employees") {
      return sendJson(res, 200, buildEmployeesPayload());
    }
    if (method === "GET" && pathname === "/v1/jobs") {
      const status = urlObj.searchParams.get("status") || "";
      const limit = Number(urlObj.searchParams.get("limit") || 30);
      return sendJson(res, 200, { ok: true, jobs: musepoolStore.listManagedTasks({ status, limit }) });
    }
    if (method === "POST" && pathname === "/v1/jobs") {
      const body = await readJsonBody(req);
      const assigned = musepoolEngine.assignManagedTask({
        requestId: body.request_id || body.requestId || "",
        kind: body.kind || "chat",
        prompt: body.prompt || "",
        account: body.account || "auto",
        skillId: body.skill_id || body.skillId || "",
        attachments: body.attachments || [],
        autonomous: Boolean(body.autonomous),
        extendSteps: body.extend_steps || body.steps || 0,
        sourceMediaId: body.source_media_id || body.media_id || "",
      });
      if (!assigned.ok) return sendJson(res, 400, assigned);
      if (Number(body.wait_seconds) > 0 && assigned.task) {
        assigned.task = await waitForTask(assigned.task.id, body.wait_seconds);
      }
      return sendJson(res, 200, assigned);
    }
    const jobMatch = /^\/v1\/jobs\/([^/]+)$/.exec(pathname);
    if (method === "GET" && jobMatch) {
      const waitSec = Number(urlObj.searchParams.get("wait_seconds") || 0);
      const task = await waitForTask(decodeURIComponent(jobMatch[1]), waitSec);
      if (!task) return sendJson(res, 404, { ok: false, message: "Tugas tidak ditemukan." });
      return sendJson(res, 200, { ok: true, task });
    }
    const cancelMatch = /^\/v1\/jobs\/([^/]+)\/cancel$/.exec(pathname);
    if (method === "POST" && cancelMatch) {
      const resCancel = musepoolEngine.cancelManagedTask(decodeURIComponent(cancelMatch[1]));
      return sendJson(res, resCancel.ok ? 200 : 404, resCancel);
    }
    return sendJson(res, 404, { ok: false, message: "Endpoint tidak ditemukan." });
  } catch (err) {
    return sendJson(res, 500, { ok: false, message: String(err?.message || err) });
  }
}

function ensurePermanentStdioBridge(baseDirOverride = "") {
  const src = path.join(__dirname, "mcp-stdio-bridge.js");
  const localAppData = baseDirOverride
    ? path.join(baseDirOverride, "AppData", "Local")
    : process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
  const destDir = path.join(localAppData, "ArvaNexmus");
  const dest = path.join(destDir, "mcp-stdio-bridge.js");
  fs.mkdirSync(destDir, { recursive: true });
  fs.copyFileSync(src, dest);
  return dest;
}

function mergeMcpJsonFile(configPath, entryObj, label) {
  let data = {};
  if (fs.existsSync(configPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(configPath, "utf8"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        data = parsed;
      }
    } catch {
      return {
        ok: false,
        message: `File config ${label} (${configPath}) berisi JSON yang rusak. Perbaiki dulu sebelum memasang otomatis.`,
      };
    }
  }
  if (!data.mcpServers || typeof data.mcpServers !== "object" || Array.isArray(data.mcpServers)) {
    data.mcpServers = {};
  }
  data.mcpServers["arva-nexmus"] = entryObj;
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  fs.writeFileSync(configPath, JSON.stringify(data, null, 2), "utf8");
  return { ok: true };
}

async function installToAgent(agentId, { baseDirOverride = "" } = {}) {
  const target = String(agentId || "").trim().toLowerCase();
  const raw = loadRawConfig();
  if (!raw.enabled) {
    raw.enabled = true;
    saveRawConfig(raw);
  }
  const key = ensureApiKey(raw);
  if (!httpServer || !activePort) {
    const started = await start(raw.port);
    if (!started.ok) {
      return { ok: false, message: started.message, config: getPublicConfig() };
    }
  }

  const port = activePort || raw.port || DEFAULT_PORT;
  const mcpUrl = `http://127.0.0.1:${port}/mcp`;
  const home = baseDirOverride || os.homedir();
  const appData = baseDirOverride
    ? path.join(baseDirOverride, "AppData", "Roaming")
    : process.env.APPDATA || path.join(home, "AppData", "Roaming");
  const localAppData = baseDirOverride
    ? path.join(baseDirOverride, "AppData", "Local")
    : process.env.LOCALAPPDATA || path.join(home, "AppData", "Local");

  const targets = [];
  let label = "";
  let entryObj = {
    url: mcpUrl,
    headers: {
      Authorization: `Bearer ${key}`,
    },
  };

  if (target === "cursor") {
    targets.push(path.join(home, ".cursor", "mcp.json"));
    label = "Cursor";
  } else if (target === "antigravity") {
    targets.push(path.join(home, ".gemini", "config", "mcp_config.json"));
    targets.push(path.join(home, ".gemini", "antigravity", "mcp_config.json"));
    label = "Antigravity";
  } else if (target === "claude") {
    label = "Claude Desktop";
    const bridgePath = ensurePermanentStdioBridge(baseDirOverride);
    entryObj = {
      command: process.execPath,
      args: [bridgePath],
      env: {
        ELECTRON_RUN_AS_NODE: "1",
        ARVA_MCP_URL: mcpUrl,
        ARVA_MCP_TOKEN: key,
      },
    };
    if (process.platform === "darwin") {
      targets.push(path.join(home, "Library", "Application Support", "Claude", "claude_desktop_config.json"));
    } else {
      targets.push(path.join(appData, "Claude", "claude_desktop_config.json"));
      // Also detect Microsoft Store (MSIX) Claude Desktop package config path on Windows
      const pkgRoot = path.join(localAppData, "Packages");
      if (fs.existsSync(pkgRoot)) {
        try {
          const claudePkg = fs.readdirSync(pkgRoot).find((d) => /^Claude_/i.test(d));
          if (claudePkg) {
            targets.push(path.join(pkgRoot, claudePkg, "LocalCache", "Roaming", "Claude", "claude_desktop_config.json"));
          }
        } catch {}
      }
      // Also detect newer Claude Desktop Windows Claude-Data directory (%LOCALAPPDATA%\Claude-Data\claude_*)
      const claudeDataRoot = path.join(localAppData, "Claude-Data");
      if (fs.existsSync(claudeDataRoot)) {
        try {
          for (const d of fs.readdirSync(claudeDataRoot)) {
            if (/^claude_/i.test(d)) {
              targets.push(path.join(claudeDataRoot, d, "claude_desktop_config.json"));
            }
          }
        } catch {}
      }
    }
  } else {
    return { ok: false, message: `Agent "${target}" tidak dikenali.` };
  }

  for (const cfgPath of targets) {
    const res = mergeMcpJsonFile(cfgPath, entryObj, label);
    if (!res.ok) return res;
  }

  const extraHint =
    target === "claude"
      ? " Tutup Claude Desktop sampai tuntas (klik kanan ikon Claude di pojok kanan bawah taskbar → Quit), lalu buka lagi."
      : ` Restart ${label} sekali, lalu tinggal ketik perintah di chat.`;

  return {
    ok: true,
    agent: target,
    configPath: targets[0],
    configPaths: targets,
    message: `Berhasil dipasang ke ${label}!${extraHint}`,
    config: getPublicConfig(),
  };
}

function stop() {
  return new Promise((resolve) => {
    if (!httpServer) {
      activePort = 0;
      return resolve({ ok: true });
    }
    const srv = httpServer;
    httpServer = null;
    activePort = 0;
    try {
      srv.close(() => resolve({ ok: true }));
    } catch {
      resolve({ ok: true });
    }
  });
}

async function start(portOverride) {
  const raw = loadRawConfig();
  ensureApiKey(raw);
  const port = Math.max(1024, Math.min(65535, Number(portOverride || raw.port) || DEFAULT_PORT));
  await stop();
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      void handleRequest(req, res);
    });
    srv.on("error", (err) => {
      httpServer = null;
      activePort = 0;
      resolve({ ok: false, message: `Gagal menyalakan API Lokal di port ${port}: ${err.message}` });
    });
    srv.listen(port, "127.0.0.1", () => {
      httpServer = srv;
      activePort = port;
      resolve({ ok: true, port, message: `API Lokal & MCP Bridge aktif di http://127.0.0.1:${port}` });
    });
  });
}

async function saveConfig({ enabled, port, regenerateKey = false } = {}) {
  const raw = loadRawConfig();
  if (enabled !== undefined) raw.enabled = Boolean(enabled);
  if (port !== undefined) {
    raw.port = Math.max(1024, Math.min(65535, Number(port) || DEFAULT_PORT));
  }
  if (regenerateKey || !raw.apiKeyEnc) {
    raw.apiKeyEnc = encryptSecret(generateApiKey());
  }
  saveRawConfig(raw);

  if (raw.enabled) {
    const started = await start(raw.port);
    if (!started.ok) {
      return { ok: false, message: started.message, config: getPublicConfig() };
    }
    return { ok: true, message: started.message, config: getPublicConfig() };
  }
  await stop();
  return { ok: true, message: "API Lokal & MCP Bridge dimatikan.", config: getPublicConfig() };
}

async function initOnBoot() {
  const raw = loadRawConfig();
  if (raw.enabled) {
    await start(raw.port);
  }
}

module.exports = {
  getPublicConfig,
  revealApiKey,
  saveConfig,
  installToAgent,
  start,
  stop,
  initOnBoot,
};
