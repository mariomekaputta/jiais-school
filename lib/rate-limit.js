/*
 * Rate limit sederhana per kunci (mis. IP), in-memory, per instance server.
 * Di Vercel setiap instance punya hitungan sendiri, jadi batas ini tidak global.
 */
"use strict";

function createRateLimiter({ limit, windowMs = 60000 }) {
  const hits = new Map();
  return function rateLimited(key) {
    const now = Date.now();
    // Bersihkan entri lama secara malas (tanpa setInterval, aman untuk serverless).
    if (hits.size > 5000) {
      for (const [k, times] of hits) if (times.every((t) => now - t >= windowMs)) hits.delete(k);
    }
    const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
    recent.push(now);
    hits.set(key, recent);
    return recent.length > limit;
  };
}

module.exports = { createRateLimiter };
