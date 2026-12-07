/*
 * Vercel Serverless Function: POST /api/admin/pengguna (khusus admin; header Authorization: Bearer <access_token>).
 */
"use strict";

const { handleBuatPengguna, LIMITS } = require("../../lib/portal-admin");
const { postJsonHandler } = require("../../lib/vercel-http");

module.exports = postJsonHandler(handleBuatPengguna, LIMITS.bodyBytes);
