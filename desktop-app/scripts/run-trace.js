#!/usr/bin/env node
/**
 * Launches Arva Nexmus Desktop locally with opt-in Developer Flow Tracer enabled.
 * Usage: npm run trace (inside desktop-app)
 */
const { spawn } = require("child_process");
const path = require("path");
const electronPath = require("electron");

const desktopDir = path.resolve(__dirname, "..");
console.log("[ARVA FLOW TRACER] Aktif! Jejak layar akan disimpan ke Arva-Nexmus-data/flow-traces/latest.jsonl");
console.log("[ARVA FLOW TRACER] Nilai ketikan (email/OTP/password) TIDAK pernah dicatat.");

const child = spawn(electronPath, ["."], {
  cwd: desktopDir,
  stdio: "inherit",
  env: {
    ...process.env,
    ARVA_TRACE_FLOW: "1",
  },
});

child.on("exit", (code) => {
  process.exit(code ?? 0);
});
