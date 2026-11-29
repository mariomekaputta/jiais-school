/*
 * Helper untuk Vercel Serverless Function (api/*.js).
 */
"use strict";

const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

function reply(res, status, data) {
  for (const [k, v] of Object.entries(JSON_HEADERS)) res.setHeader(k, v);
  res.statusCode = status;
  res.end(JSON.stringify(data));
}

// Vercel mem-parse body JSON otomatis; tetap ditangani bila datang sebagai string/kosong.
function parseBody(req, maxBytes) {
  let body = req.body;
  if (typeof body === "string") {
    if (body.length > maxBytes) return { tooLarge: true };
    try {
      body = JSON.parse(body);
    } catch {
      return { body: null };
    }
  }
  if (body && JSON.stringify(body).length > maxBytes) return { tooLarge: true };
  return { body: body || null };
}

// Vercel mengisi x-forwarded-for dengan IP asli pengunjung.
function clientIp(req) {
  return String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "unknown";
}

/*
 * Bungkus handler payload ({body, ip}) → {status, data} menjadi Vercel function POST-only.
 */
function postJsonHandler(handlePayload, maxBytes) {
  return async function handler(req, res) {
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return reply(res, 405, { error: "method_not_allowed" });
    }
    let parsed;
    try {
      parsed = parseBody(req, maxBytes);
    } catch {
      return reply(res, 400, { error: "bad_request" });
    }
    if (parsed.tooLarge) return reply(res, 413, { error: "bad_request" });

    const { status, data } = await handlePayload({ body: parsed.body, ip: clientIp(req) });
    return reply(res, status, data);
  };
}

module.exports = { reply, parseBody, clientIp, postJsonHandler };
