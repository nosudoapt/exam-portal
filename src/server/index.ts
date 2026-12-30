import { loadEnv } from "./env.js";
loadEnv([".env.local", ".env"]);

import path from "node:path";
import fs from "node:fs";
import express from "express";
import { createApp } from "./app.js";

const app = createApp();
const distDir = path.resolve("frontend/dist");

if (fs.existsSync(path.join(distDir, "index.html"))) {
  app.use(express.static(distDir));
  app.get("*", (_req, res) => {
    res.sendFile(path.join(distDir, "index.html"));
  });
}

const port = Number(process.env.PORT || 3000);
app.listen(port, () => {
  console.log(`Exam Portal listening on http://localhost:${port}`);
});
