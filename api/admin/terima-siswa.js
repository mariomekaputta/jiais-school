/*
 * Vercel Serverless Function: POST /api/admin/terima-siswa (khusus admin; header Authorization: Bearer <access_token>).
 */
"use strict";

const { handleTerimaSiswa, LIMITS } = require("../../lib/portal-admin");
const { postJsonHandler } = require("../../lib/vercel-http");

module.exports = postJsonHandler(handleTerimaSiswa, LIMITS.bodyBytes);
