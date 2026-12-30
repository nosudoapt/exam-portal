import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import fs from "node:fs";

function excludeMocksFromProd(): Plugin {
  return {
    name: "exclude-mocks-from-prod",
    apply: "build",
    closeBundle() {
      if (process.env.VITE_USE_MOCKS === "true") return;
      const workerPath = path.resolve(__dirname, "dist/mockServiceWorker.js");
      if (fs.existsSync(workerPath)) {
        fs.rmSync(workerPath, { force: true });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), excludeMocksFromProd()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          if (/node_modules\/(react|react-dom|scheduler|react-router|react-router-dom)\//.test(id)) {
            return "vendor-react";
          }
          if (id.includes("/node_modules/@dnd-kit/")) return "vendor-dnd";
          if (id.includes("/node_modules/pdfjs-dist/")) return "vendor-pdf";
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: process.env.VITE_API_ORIGIN || "http://localhost:3000",
        changeOrigin: true,
      },
    },
  },
});
