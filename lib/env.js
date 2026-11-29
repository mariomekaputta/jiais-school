/*
 * .env loader sederhana (hanya untuk lokal; di Vercel pakai Environment Variables).
 * Cukup di-require; file dibaca sekali. Variabel yang sudah ada tidak ditimpa.
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");

function loadEnv(file) {
  try {
    const text = fs.readFileSync(file, "utf8");
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!m || line.trim().startsWith("#")) continue;
      const value = m[2].replace(/^(['"])(.*)\1$/, "$2");
      if (process.env[m[1]] === undefined) process.env[m[1]] = value;
    }
  } catch {
    /* .env opsional */
  }
}
loadEnv(path.join(__dirname, "..", ".env"));

module.exports = { loadEnv };
