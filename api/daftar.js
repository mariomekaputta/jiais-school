/*
 * Vercel Serverless Function: POST /api/daftar
 * Set SUPABASE_URL dan SUPABASE_SECRET_KEY di Vercel → Project Settings → Environment Variables.
 */
"use strict";

const { handleDaftarPayload, LIMITS } = require("../lib/daftar-core");
const { postJsonHandler } = require("../lib/vercel-http");

module.exports = postJsonHandler(handleDaftarPayload, LIMITS.bodyBytes);
