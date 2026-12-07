/*
 * Vercel Serverless Function: GET /api/config
 * Mengembalikan SUPABASE_URL + SUPABASE_PUBLISHABLE_KEY untuk supabase-js di browser.
 */
"use strict";

const { handleConfig } = require("../lib/portal-admin");
const { getJsonHandler } = require("../lib/vercel-http");

module.exports = getJsonHandler(handleConfig);
