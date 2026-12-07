/*
 * Klien Supabase minimal untuk server (fetch, tanpa SDK).
 * Secret key (service_role) HANYA dipakai di server; jangan pernah dikirim ke browser.
 */
"use strict";

require("./env");

const TIMEOUT_MS = 10000;

function supabaseConfig() {
  // Terima juga URL yang ikut disalin dengan akhiran /rest/v1/.
  const url = (process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "").replace(/\/rest\/v1$/, "");
  const key = process.env.SUPABASE_SECRET_KEY || "";
  return url && key ? { url, key } : null;
}

function publicConfig() {
  const cfg = supabaseConfig();
  const key = (process.env.SUPABASE_PUBLISHABLE_KEY || "").trim();
  return cfg && key ? { supabaseUrl: cfg.url, supabaseKey: key } : null;
}

function supabaseHeaders(key) {
  const headers = { apikey: key, "Content-Type": "application/json" };
  // Key lama (service_role / anon) berupa JWT dan juga dikirim sebagai Bearer.
  // Key baru (sb_secret_... / sb_publishable_...) cukup lewat header apikey.
  if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;
  return headers;
}

class SupabaseError extends Error {
  constructor(status, code, detail) {
    super(`supabase_${status}_${code || "unknown"}`);
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

/*
 * Panggil endpoint Supabase. Melempar SupabaseError bila status bukan 2xx.
 * opts: { method, body, headers, key } — key default = secret key.
 */
async function sbFetch(cfg, path, { method = "GET", body, headers = {}, key } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(`${cfg.url}${path}`, {
      method,
      signal: controller.signal,
      headers: { ...supabaseHeaders(key || cfg.key), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await r.text();
    let payload = null;
    try {
      payload = text ? JSON.parse(text) : null;
    } catch {
      payload = null;
    }
    if (!r.ok) {
      // PostgREST: {code, message}; GoTrue: {error_code | code, msg | message}
      const code = payload && (payload.error_code || payload.code);
      const detail = payload && (payload.message || payload.msg);
      throw new SupabaseError(r.status, code, detail);
    }
    return payload;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { supabaseConfig, publicConfig, supabaseHeaders, SupabaseError, sbFetch };
