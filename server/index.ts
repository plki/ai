import express from "express";
import fs from "node:fs";
import path from "node:path";
import { ROOT, loadConfig } from "./config.js";
import { createLogger } from "./logger.js";
import { registerRoutes } from "./routes.js";
import { scheduler } from "./services/scheduler.js";

const log = createLogger("server");
const app = express();

app.disable("x-powered-by");
app.use(express.json({ limit: "20mb" }));
app.use(express.urlencoded({ extended: true, limit: "20mb" }));

app.get("/healthz", (_req, res) => {
  res.json({ ok: true, uptime: Math.round(process.uptime()) });
});

registerRoutes(app);

const distDir = path.join(ROOT, "dist");
if (fs.existsSync(path.join(distDir, "index.html"))) {
  app.use(express.static(distDir, { index: false, maxAge: "1h" }));
  app.get("*", (req, res, next) => {
    if (req.path.startsWith("/api/") || req.path.startsWith("/v1/")) return next();
    res.sendFile(path.join(distDir, "index.html"));
  });
} else {
  app.get("/", (_req, res) => {
    res.status(200).type("text/html; charset=utf-8").send(
      "<h2>前端尚未构建</h2><p>请先运行 <code>npm run build</code>，然后访问本页面。</p>",
    );
  });
}

app.use((req, res, next) => {
  if (req.path.startsWith("/api/") || req.path.startsWith("/v1/")) {
    res.status(404).json({ ok: false, error: "接口不存在" });
    return;
  }
  next();
});

app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  log.error("未处理错误", err);
  if (!res.headersSent) res.status(500).json({ ok: false, error: err.message });
});

const config = loadConfig();
const port = Number(process.env.PORT || config.web?.port || 7860);

const server = app.listen(port, () => {
  log.info(`AI Desktop Assistant 已启动，端口 ${port}`);
  if (config.scheduler?.enabled) scheduler.start();
});

function shutdown(signal: string): void {
  log.info(`收到 ${signal}，正在关闭...`);
  scheduler.stop();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 3000);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("unhandledRejection", (reason) => log.error("未处理的 Promise 拒绝", reason));
