/*
 * Vercel Serverless Function: POST /api/admin/reset-password (khusus admin; header Authorization: Bearer <access_token>).
 */
"use strict";

const { handleResetPassword, LIMITS } = require("../../lib/portal-admin");
const { postJsonHandler } = require("../../lib/vercel-http");

module.exports = postJsonHandler(handleResetPassword, LIMITS.bodyBytes);
