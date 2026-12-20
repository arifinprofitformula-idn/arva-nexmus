/**
 * Arva Nexmus — Zero-Dependency MCP Stdio-to-HTTP Bridge (for Claude Desktop & stdio clients)
 * Reads newline-delimited JSON-RPC from stdin, forwards to local Arva Nexmus HTTP MCP
 * (127.0.0.1:47821/mcp) with Bearer auth, and writes JSON-RPC responses to stdout.
 */
"use strict";

const http = require("http");
const readline = require("readline");

const MCP_URL = new URL(process.env.ARVA_MCP_URL || "http://127.0.0.1:47821/mcp");
const MCP_TOKEN = String(process.env.ARVA_MCP_TOKEN || "").trim();

function postRpc(payloadStr) {
  return new Promise((resolve, reject) => {
    const buf = Buffer.from(payloadStr, "utf8");
    const req = http.request(
      {
        hostname: MCP_URL.hostname,
        port: Number(MCP_URL.port) || 47821,
        path: MCP_URL.pathname || "/mcp",
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": buf.length,
          ...(MCP_TOKEN ? { Authorization: `Bearer ${MCP_TOKEN}` } : {}),
        },
        timeout: 45000,
      },
      (res) => {
        let chunks = "";
        res.on("data", (c) => (chunks += c));
        res.on("end", () => resolve({ status: res.statusCode || 500, body: chunks }));
      }
    );
    req.on("timeout", () => req.destroy(new Error("Arva Nexmus local MCP timeout")));
    req.on("error", reject);
    req.write(buf);
    req.end();
  });
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on("line", async (line) => {
  const trimmed = String(line || "").trim();
  if (!trimmed) return;
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return;
  }
  const hasId = parsed && parsed.id !== undefined && parsed.id !== null;
  try {
    const res = await postRpc(trimmed);
    if (!hasId) return; // JSON-RPC notifications expect no stdout reply
    if (res.body && res.body.trim()) {
      process.stdout.write(res.body.trim() + "\n");
    } else {
      process.stdout.write(
        JSON.stringify({
          jsonrpc: "2.0",
          id: parsed.id,
          error: { code: -32603, message: `Arva Nexmus HTTP ${res.status}` },
        }) + "\n"
      );
    }
  } catch (err) {
    if (!hasId) return;
    process.stdout.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id: parsed.id,
        error: {
          code: -32000,
          message: `Arva Nexmus belum aktif di ${MCP_URL.href}: ${String(err?.message || err)}`,
        },
      }) + "\n"
    );
  }
});
