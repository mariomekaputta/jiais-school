/*
 * Vercel Serverless Function: POST /api/chat
 * Set GEMINI_API_KEY di Vercel → Project Settings → Environment Variables.
 */
"use strict";

const { handleChatPayload, LIMITS } = require("../lib/chat-core");
const { postJsonHandler } = require("../lib/vercel-http");

module.exports = postJsonHandler(handleChatPayload, LIMITS.bodyBytes);
