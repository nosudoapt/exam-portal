import express from "express";
import compression from "compression";
import { csrfProtectionMiddleware, securityHeadersMiddleware } from "./security.js";
import { publicRouter } from "./routes/public.js";
import { candidatesRouter } from "./routes/candidates.js";
import { attemptsRouter } from "./routes/attempts.js";
import { adminRouter } from "./routes/admin.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  app.use(compression());
  app.use(securityHeadersMiddleware);
  app.use(csrfProtectionMiddleware);

  // Body parsers: JSON (up to 600KB for base64 uploads), CSV/plain text, and raw binary/multipart for uploads
  app.use(express.json({ limit: "600kb" }));
  app.use(express.text({ type: ["text/csv", "text/plain"], limit: "600kb" }));
  app.use(express.raw({ type: ["multipart/form-data", "image/*"], limit: "450kb" }));

  app.use("/api", publicRouter);
  app.use("/api", candidatesRouter);
  app.use("/api", attemptsRouter);
  app.use("/api", adminRouter);

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "not_found", message: "API endpoint not found." });
  });

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (typeof err === "object" && err !== null && "type" in err && (err as { type?: string }).type === "entity.too.large") {
      res.status(413).json({ error: "payload_too_large", message: "Request body is too large." });
      return;
    }
    console.error("Unhandled API error:", err);
    if (!res.headersSent) {
      res.status(500).json({ error: "internal_error" });
    }
  });

  return app;
}
