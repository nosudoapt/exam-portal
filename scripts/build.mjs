import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(import.meta.dirname, "..");
const webDir = path.join(root, "frontend", "dist");
const outFile = path.join(root, "api", "assets.mjs");

if (!fs.existsSync(path.join(webDir, "index.html"))) {
  throw new Error("frontend/dist/index.html missing; run build:frontend first");
}

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const abs = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(abs) : [abs];
  });
}

const files = walk(webDir).map((abs) => ({
  abs,
  key: path.relative(webDir, abs).split(path.sep).join("/"),
}));
files.sort((a, b) => (a.key === "index.html" ? -1 : b.key === "index.html" ? 1 : a.key.localeCompare(b.key)));

const entries = files
  .map(({ abs, key }) => `  ${JSON.stringify(key)}: Buffer.from(${JSON.stringify(fs.readFileSync(abs).toString("base64"))}, "base64"),`)
  .join("\n");
const output = `// auto-generated web assets\nexport const assets = {\n${entries}\n};\n`;
fs.writeFileSync(outFile, output);
console.log(`assets: ${files.length} files embedded from frontend/dist (${(output.length / 1024).toFixed(0)} KiB)`);

const compiledServer = walk(path.join(root, "server-compiled")).filter((f) => f.endsWith(".js"));
for (const file of [path.join(root, "api", "main.js"), path.join(root, "api", "assets.mjs"), ...compiledServer]) {
  execFileSync(process.execPath, ["--check", file], { stdio: "inherit" });
}
console.log(`syntax: ${compiledServer.length + 2} compiled JS files OK`);
