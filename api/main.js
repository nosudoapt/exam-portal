import { loadEnv } from "../server-compiled/server/env.js";
loadEnv([".env.local", ".env"]);

import { createApp } from "../server-compiled/server/app.js";
import { assets } from "./assets.mjs";
import path from "node:path";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

const app = createApp();

export default async function handler(req, res) {
  try {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    const p = url.pathname;
    if (p.startsWith("/api/")) return app(req, res);

    // Apply baseline security headers on HTML/static responses too
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
    res.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' https://vercel.com; frame-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");

    const key = p === "/" ? "index.html" : p.replace(/^\//, "");
    if (assets[key]) {
      res.setHeader("Content-Type", TYPES[path.extname(key)] ?? "application/octet-stream");
      res.setHeader("Cache-Control", key.startsWith("assets/") ? "public, max-age=31536000, immutable" : "public, max-age=300");
      res.end(assets[key]);
      return;
    }
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache");
    res.end(assets["index.html"]);
  } catch (err) {
    console.error("handler error", err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: "internal_error" }));
    }
  }
}
