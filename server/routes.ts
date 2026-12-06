import express, { type Request, type Response } from "express";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { loadConfig, saveConfig, maskSecret, ROOT, formatSize } from "./config.js";
import { createLogger } from "./logger.js";
import { AIEngine } from "./ai/engine.js";
import { createProvider } from "./ai/providers.js";
import { createSession, getSession, removeSession } from "./chat/session.js";
import {
  listConversations,
  createConversation,
  loadConversation,
  deleteConversation,
} from "./services/conversations.js";
import { listDirectory, findFiles, sortFiles, readFileContent, writeFileContent } from "./services/files.js";
import { listTasks, runTask, addTask, removeTask } from "./services/tasks.js";
import { fetchPage, searchWeb, downloadFile, listDownloads } from "./services/web.js";
import { listDownloaded, searchRecommended, startModelDownload, startOllamaPull, getJob, activeJobs } from "./services/models.js";
import { listBackups, backupDirectory, restoreBackup, deleteBackup } from "./services/backup.js";
import { scheduler } from "./services/scheduler.js";
import { RelayManager, RelayError } from "./services/relay.js";
import { listPlugins, reloadPlugins, setPluginEnabled, runPluginTool, PLUGINS_DIR } from "./plugins.js";
import { getAllTools, executeTool, resolveToolLabel, builtinToolNames } from "./ai/tools.js";

const log = createLogger("api");
const relay = new RelayManager();

type Handler = (req: Request, res: Response) => Promise<unknown> | unknown;
function wrap(handler: Handler) {
  return async (req: Request, res: Response): Promise<void> => {
    try {
      await handler(req, res);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      log.warn(`API 错误 ${req.method} ${req.path}: ${message}`);
      if (!res.headersSent) {
        const status = err instanceof RelayError ? err.status : 400;
        res.status(status).json({ ok: false, error: message });
      }
    }
  };
}

function publicConfig() {
  const cfg = loadConfig();
  const cloud = cfg.ai.cloud;
  return {
    ...cfg,
    web: { ...cfg.web, access_token: cfg.web.access_token ? "******" : "" },
    ai: {
      ...cfg.ai,
      cloud: { ...cloud, api_key: cloud.api_key ? maskSecret(cloud.api_key) : "", has_api_key: Boolean(cloud.api_key) },
    },
  };
}

export function registerRoutes(app: express.Express): void {
  // Optional access token for /api/*
  app.use((req, res, next) => {
    const token = loadConfig().web?.access_token || "";
    if (!token) return next();
    if (!req.path.startsWith("/api/")) return next();
    if (req.path.startsWith("/api/stream/")) return next();
    if (req.headers["x-auth-token"] === token) return next();
    res.status(401).json({ ok: false, error: "访问口令错误" });
    return;
  });

  app.get("/api/status", wrap(async (_req, res) => {
    const cfg = loadConfig();
    const engine = new AIEngine(cfg);
    let provider = engine.provider.name;
    let model = "";
    try {
      model = await engine.resolveModel();
    } catch {
      model = "";
    }
    engine.close();
    const mem = process.memoryUsage();
    res.json({
      ok: true,
      app: { name: cfg.app.name, version: cfg.app.version, root: ROOT },
      provider,
      model,
      confirm_tools: cfg.ai.confirm_tools,
      cloud_ready: Boolean(cfg.ai.cloud.base_url && cfg.ai.cloud.api_key),
      scheduler_running: scheduler.isRunning(),
      uptime: Math.round(process.uptime()),
      memory: {
        rss: formatSize(mem.rss),
        heapUsed: formatSize(mem.heapUsed),
        heapTotal: formatSize(mem.heapTotal),
      },
      node: process.version,
    });
  }));

  app.get("/api/config", wrap((_req, res) => {
    res.json({ ok: true, config: publicConfig() });
  }));

  app.post("/api/config", wrap((req, res) => {
    const body = req.body || {};
    const cfg = loadConfig();
    if (body.provider === "auto" || body.provider === "cloud" || body.provider === "ollama") cfg.ai.provider = body.provider;
    if (typeof body.confirm_tools === "boolean") cfg.ai.confirm_tools = body.confirm_tools;
    if (typeof body.max_history === "number" && body.max_history > 0) cfg.ai.max_history = Math.min(100, Math.floor(body.max_history));
    if (typeof body.ollama_host === "string" && body.ollama_host.trim()) cfg.ai.ollama_host = body.ollama_host.trim();
    if (typeof body.base_url === "string") cfg.ai.cloud.base_url = body.base_url.trim();
    if (typeof body.model === "string") cfg.ai.cloud.model = body.model.trim();
    if (typeof body.api_key === "string" && body.api_key.trim()) cfg.ai.cloud.api_key = body.api_key.trim();
    if (body.timeout) cfg.ai.cloud.timeout = Math.max(1, Number(body.timeout) || 60);
    if (typeof body.access_token === "string" && body.access_token !== "******") {
      cfg.web.access_token = body.access_token.trim();
    }
    const saved = saveConfig(cfg);
    const warning = cfg.ai.provider === "cloud" && !(cfg.ai.cloud.base_url && cfg.ai.cloud.api_key && cfg.ai.cloud.model)
      ? "配置已保存，但云端信息不完整"
      : "配置已保存";
    res.json({ ok: saved, message: warning, config: publicConfig() });
  }));

  app.post("/api/config/test", wrap(async (req, res) => {
    const cfg = loadConfig();
    const body = req.body || {};
    const provider = body.provider === "cloud" || body.provider === "ollama" ? { ...cfg.ai, provider: body.provider } : cfg.ai;
    const model = body.model || cfg.ai.cloud.model;
    const instance = createProvider(provider as typeof cfg.ai);
    try {
      if (!model) {
        const models = await instance.listRemoteModels();
        if (!models.length) {
          res.json({ ok: false, error: "没有可用模型" });
          return;
        }
        res.json(await instance.testModel(models[0].name));
        return;
      }
      res.json(await instance.testModel(model));
    } finally {
      instance.close();
    }
  }));

  // ---- models ----
  app.get("/api/models", wrap(async (_req, res) => {
    const cfg = loadConfig();
    const engine = new AIEngine(cfg);
    const provider = engine.provider;
    const current = await engine.resolveModel();
    const remote = await provider.listRemoteModels();
    engine.close();
    res.json({ ok: true, provider: provider.name, current, remote, downloaded: listDownloaded() });
  }));

  app.post("/api/models/fetch", wrap(async (_req, res) => {
    const cfg = loadConfig();
    const instance = createProvider(cfg.ai);
    try {
      res.json({ ok: true, provider: instance.name, models: await instance.listRemoteModels() });
    } finally {
      instance.close();
    }
  }));

  app.post("/api/models/test", wrap(async (req, res) => {
    const model = String(req.body?.model || "").trim();
    if (!model) {
      res.status(400).json({ ok: false, error: "model 必填" });
      return;
    }
    const cfg = loadConfig();
    const instance = createProvider(cfg.ai);
    try {
      res.json(await instance.testModel(model));
    } finally {
      instance.close();
    }
  }));

  app.post("/api/models/pull", wrap((req, res) => {
    const name = String(req.body?.name || "").trim();
    if (!name) throw new Error("name 必填");
    const cfg = loadConfig();
    if (cfg.ai.provider === "cloud") throw new Error("云端模式无需拉取本地模型");
    res.json({ ok: true, job: startOllamaPull(name) });
  }));

  app.get("/api/models/recommended", wrap((req, res) => {
    res.json({ ok: true, models: searchRecommended(String(req.query.keyword || "")), downloaded: listDownloaded() });
  }));

  app.post("/api/models/download", wrap((req, res) => {
    const name = String(req.body?.name || "").trim();
    if (!name) throw new Error("name 必填");
    res.json({ ok: true, job: startModelDownload(name) });
  }));

  app.get("/api/models/jobs", wrap((_req, res) => {
    res.json({ ok: true, jobs: activeJobs() });
  }));

  app.get("/api/models/jobs/:id", wrap((req, res) => {
    const job = getJob(req.params.id);
    if (!job) {
      res.status(404).json({ ok: false, error: "任务不存在" });
      return;
    }
    res.json({ ok: true, job });
  }));

  // ---- conversations ----
  app.get("/api/conversations", wrap((_req, res) => {
    res.json({ ok: true, conversations: listConversations() });
  }));

  app.post("/api/conversations", wrap((_req, res) => {
    res.json({ ok: true, conversation: createConversation() });
  }));

  app.get("/api/conversations/:id/messages", wrap((req, res) => {
    const conv = loadConversation(req.params.id);
    if (!conv) {
      res.status(404).json({ ok: false, error: "会话不存在" });
      return;
    }
    res.json({ ok: true, conversation: conv });
  }));

  app.delete("/api/conversations/:id", wrap((req, res) => {
    const ok = deleteConversation(req.params.id);
    res.status(ok ? 200 : 404).json({ ok });
  }));

  // ---- chat ----
  app.post("/api/chat", wrap((req, res) => {
    const message = String(req.body?.message || "").trim();
    if (!message) {
      res.status(400).json({ ok: false, error: "消息不能为空" });
      return;
    }
    const cfg = loadConfig();
    let conversationId = String(req.body?.conversation_id || "").trim();
    let history: Array<{ role: "user" | "assistant"; content: string }> = [];
    if (!conversationId) {
      conversationId = createConversation().id;
    } else {
      const conv = loadConversation(conversationId);
      history = conv?.messages.map((m) => ({ role: m.role, content: m.content })) || [];
    }
    const session = createSession({
      conversationId,
      message,
      model: String(req.body?.model || "").trim() || undefined,
      config: cfg,
      history,
    });
    res.json({ ok: true, session_id: session.id, conversation_id: conversationId });
  }));

  app.get("/api/stream/:id", (req, res) => {
    const session = getSession(req.params.id);
    if (!session) {
      res.status(404).json({ ok: false, error: "会话不存在" });
      return;
    }
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    const heartbeat = setInterval(() => {
      if (!res.writableEnded) res.write(": keep-alive\n\n");
    }, 15000);
    let closed = false;
    req.on("close", () => {
      closed = true;
      session.stop();
    });
    void (async () => {
      try {
        for await (const event of session.stream()) {
          if (closed) break;
          res.write(`data: ${JSON.stringify(event)}\n\n`);
          if (event.type === "done") break;
        }
      } catch (err) {
        if (!closed) res.write(`data: ${JSON.stringify({ type: "error", message: (err as Error).message })}\n\n`);
      } finally {
        clearInterval(heartbeat);
        if (!res.writableEnded) res.end();
        removeSession(session.id);
      }
    })();
  });

  app.post("/api/confirm/:id", wrap((req, res) => {
    const session = getSession(req.params.id);
    if (!session) {
      res.status(404).json({ ok: false, error: "会话不存在或已结束" });
      return;
    }
    session.confirm(Boolean(req.body?.approved));
    res.json({ ok: true });
  }));

  app.post("/api/stop/:id", wrap((req, res) => {
    const session = getSession(req.params.id);
    if (!session) {
      res.status(404).json({ ok: false, error: "会话不存在或已结束" });
      return;
    }
    session.stop();
    res.json({ ok: true });
  }));

  // ---- files ----
  app.get("/api/files", wrap((req, res) => {
    res.json({ ok: true, data: listDirectory(String(req.query.path || ".")) });
  }));
  app.get("/api/files/find", wrap((req, res) => {
    res.json({ ok: true, data: findFiles(String(req.query.keyword || ""), String(req.query.path || ".")) });
  }));
  app.post("/api/files/sort", wrap((req, res) => {
    res.json({ ok: true, data: sortFiles(String(req.body?.path || ".")) });
  }));
  app.get("/api/files/read", wrap((req, res) => {
    res.json({ ok: true, data: readFileContent(String(req.query.path || "")) });
  }));
  app.post("/api/files/write", wrap((req, res) => {
    res.json({ ok: true, data: writeFileContent(String(req.body?.path || ""), String(req.body?.content ?? "")) });
  }));

  // ---- tasks ----
  app.get("/api/tasks", wrap((_req, res) => {
    res.json({ ok: true, tasks: listTasks() });
  }));
  app.post("/api/tasks/run", wrap(async (req, res) => {
    const name = String(req.body?.name || "").trim();
    if (!name) throw new Error("name 必填");
    const result = await runTask(name, { allowDestructive: Boolean(req.body?.confirm) });
    res.json({ ok: true, result });
  }));
  app.post("/api/tasks", wrap((req, res) => {
    const task = addTask(String(req.body?.name || ""), String(req.body?.description || ""), String(req.body?.command || ""));
    res.json({ ok: true, task });
  }));
  app.delete("/api/tasks/:index", wrap((req, res) => {
    res.json({ ok: removeTask(Number(req.params.index)) });
  }));

  // ---- web ----
  app.post("/api/web/fetch", wrap(async (req, res) => {
    res.json({ ok: true, data: await fetchPage(String(req.body?.url || "")) });
  }));
  app.post("/api/web/search", wrap(async (req, res) => {
    res.json({ ok: true, data: await searchWeb(String(req.body?.keyword || "")) });
  }));
  app.post("/api/web/download", wrap(async (req, res) => {
    res.json({ ok: true, data: await downloadFile(String(req.body?.url || ""), req.body?.filename ? String(req.body.filename) : undefined) });
  }));
  app.get("/api/downloads", wrap((_req, res) => {
    res.json({ ok: true, files: listDownloads() });
  }));

  // ---- backups ----
  app.get("/api/backups", wrap((_req, res) => {
    res.json({ ok: true, backups: listBackups() });
  }));
  app.post("/api/backups", wrap((req, res) => {
    res.json({ ok: true, backup: backupDirectory(String(req.body?.path || ""), req.body?.name ? String(req.body.name) : undefined) });
  }));
  app.post("/api/backups/:index/restore", wrap((req, res) => {
    res.json({ ok: true, data: restoreBackup(Number(req.params.index), req.body?.dest ? String(req.body.dest) : undefined) });
  }));
  app.delete("/api/backups/:index", wrap((req, res) => {
    res.json({ ok: deleteBackup(Number(req.params.index)) });
  }));

  // ---- schedules ----
  app.get("/api/schedules", wrap((_req, res) => {
    res.json({ ok: true, tasks: scheduler.list(), running: scheduler.isRunning() });
  }));
  app.post("/api/schedules", wrap((req, res) => {
    const body = req.body || {};
    const task = scheduler.add(String(body.name || ""), body.type || "command", body.config || {}, String(body.cron || "1h"));
    res.json({ ok: true, task });
  }));
  app.delete("/api/schedules/:id", wrap((req, res) => {
    res.json({ ok: scheduler.remove(Number(req.params.id)) });
  }));
  app.post("/api/schedules/:id/toggle", wrap((req, res) => {
    res.json({ ok: true, task: scheduler.toggle(Number(req.params.id), Boolean(req.body?.enabled)) });
  }));
  app.post("/api/schedules/start", wrap((_req, res) => {
    res.json({ ok: true, running: scheduler.start() });
  }));
  app.post("/api/schedules/stop", wrap((_req, res) => {
    res.json({ ok: true, running: scheduler.stop() });
  }));

  // ---- tools & plugins ----
  app.get("/api/tools", wrap(async (_req, res) => {
    const builtin = new Set(builtinToolNames());
    const all = await getAllTools();
    const tools = await Promise.all(
      all.map(async (t) => {
        const name = t.function.name;
        return {
          name,
          label: await resolveToolLabel(name),
          description: t.function.description,
          parameters: t.function.parameters,
          source: builtin.has(name) ? "builtin" : "plugin",
        };
      }),
    );
    res.json({ ok: true, tools });
  }));

  app.get("/api/plugins", wrap(async (_req, res) => {
    res.json({ ok: true, directory: PLUGINS_DIR, plugins: await listPlugins() });
  }));

  app.post("/api/plugins/reload", wrap(async (_req, res) => {
    res.json({ ok: true, plugins: await reloadPlugins() });
  }));

  app.post("/api/plugins/:id/toggle", wrap(async (req, res) => {
    const id = String(req.params.id || "").trim();
    if (!id) throw new Error("缺少插件 id");
    const enabled = Boolean(req.body?.enabled);
    res.json({ ok: true, plugins: await setPluginEnabled(id, enabled) });
  }));

  app.post("/api/plugins/test-tool", wrap(async (req, res) => {
    const tool = String(req.body?.tool || "").trim();
    if (!tool) throw new Error("tool 必填");
    const args = (req.body?.args && typeof req.body.args === "object" ? req.body.args : {}) as Record<string, unknown>;
    const started = Date.now();
    try {
      const result = builtinToolNames().includes(tool) ? await executeTool(tool, args) : await runPluginTool(tool, args);
      res.json({ ok: true, ms: Date.now() - started, result });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : String(err), ms: Date.now() - started });
    }
  }));

  // ---- relay management ----
  app.get("/api/relay/upstream", wrap((_req, res) => {
    res.json({ ok: true, upstream: relay.getUpstream(), ready: relay.upstreamReady });
  }));
  app.post("/api/relay/upstream", wrap((req, res) => {
    const body = req.body || {};
    const upstream = relay.setUpstream(String(body.base_url || ""), String(body.api_key || ""), String(body.model || ""), Number(body.timeout) || 60);
    res.json({ ok: true, upstream, ready: relay.upstreamReady });
  }));
  app.get("/api/relay/keys", wrap((_req, res) => {
    res.json({ ok: true, keys: relay.listKeys() });
  }));
  app.post("/api/relay/keys", wrap((req, res) => {
    const body = req.body || {};
    res.status(201).json({ ok: true, key: relay.createKey(String(body.name || ""), body.models || [], body.quota || {}) });
  }));
  app.put("/api/relay/keys/:id", wrap((req, res) => {
    res.json({ ok: true, key: relay.updateKey(req.params.id, req.body || {}) });
  }));
  app.delete("/api/relay/keys/:id", wrap((req, res) => {
    res.json({ ok: relay.deleteKey(req.params.id) });
  }));
  app.post("/api/relay/keys/:id/reset", wrap((req, res) => {
    res.json({ ok: true, key: relay.resetUsage(req.params.id) });
  }));
  app.get("/api/relay/logs", wrap((req, res) => {
    res.json({ ok: true, logs: relay.getLogs(String(req.query.name || ""), Number(req.query.limit) || 100) });
  }));

  // ---- OpenAI compatible relay endpoint ----
  app.post("/v1/chat/completions", wrap(async (req, res) => {
    const auth = String(req.headers.authorization || "");
    const token = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
    const key = relay.getKeyByToken(token);
    const body = req.body || {};
    if (!key) {
      relay.writeLog({ key_name: "无效Key", key_prefix: (token || "无Token").slice(0, 16), model: String(body.model || ""), status_code: 401 });
      res.status(401).json({ error: { message: "无效的子 API Key", type: "invalid_key", status: 401 } });
      return;
    }
    if (!relay.upstreamReady) {
      res.status(503).json({ error: { message: "上游未配置", type: "upstream_not_configured", status: 503 } });
      return;
    }
    const model = String(body.model || "").trim();
    if (!model) {
      res.status(400).json({ error: { message: "缺少 model 字段", type: "missing_model", status: 400 } });
      return;
    }
    if (key.models.length && !key.models.includes(model)) {
      res.status(400).json({ error: { message: `model 不在白名单: ${model}`, type: "model_not_allowed", status: 400 } });
      return;
    }
    try {
      relay.begin(key);
    } catch (err) {
      const e = err as RelayError;
      res.status(e.status).json({ error: { message: e.message, type: e.errorType, status: e.status } });
      return;
    }

    const started = Date.now();
    const upstream = relay.getUpstreamCredentials();
    const url = `${upstream.base_url}/chat/completions`;
    const headers: Record<string, string> = { "Content-Type": "application/json", Authorization: `Bearer ${upstream.api_key}` };
    let released = false;
    const doRelease = () => {
      if (!released) {
        released = true;
        relay.release(key);
      }
    };

    if (body.stream) {
      let resp: globalThis.Response;
      try {
        resp = await fetch(url, { method: "POST", headers, body: JSON.stringify(body) });
      } catch {
        doRelease();
        res.status(502).json({ error: { message: "无法连接上游", type: "upstream_connection_error", status: 502 } });
        return;
      }
      if (!resp.ok || !resp.body) {
        doRelease();
        res.status(resp.status || 502).json({ error: { message: `上游错误 HTTP ${resp.status}`, type: "upstream_error", status: resp.status } });
        return;
      }
      res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache", "X-Accel-Buffering": "no" });
      try {
        const reader = resp.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          res.write(Buffer.from(value));
        }
        relay.recordUsage(key, 0);
        relay.writeLog({ key_name: key.name, key_prefix: key.key_prefix, model, status_code: 200, duration_ms: Date.now() - started });
      } catch {
        relay.writeLog({ key_name: key.name, key_prefix: key.key_prefix, model, status_code: 502, duration_ms: Date.now() - started });
      } finally {
        res.end();
        doRelease();
      }
      return;
    }

    try {
      const resp = await fetch(url, { method: "POST", headers, body: JSON.stringify(body) });
      const text = await resp.text();
      let payload: unknown;
      try {
        payload = JSON.parse(text);
      } catch {
        payload = text;
      }
      const tokens = Number((payload as { usage?: { total_tokens?: number } })?.usage?.total_tokens || 0);
      if (resp.ok) relay.recordUsage(key, tokens);
      relay.writeLog({ key_name: key.name, key_prefix: key.key_prefix, model, status_code: resp.status, tokens, duration_ms: Date.now() - started });
      res.status(resp.status).type(resp.headers.get("content-type") || "application/json").send(typeof payload === "string" ? payload : JSON.stringify(payload));
    } catch {
      relay.writeLog({ key_name: key.name, key_prefix: key.key_prefix, model, status_code: 502, duration_ms: Date.now() - started });
      res.status(502).json({ error: { message: "无法连接上游", type: "upstream_connection_error", status: 502 } });
    } finally {
      doRelease();
    }
  }));

  void path;
  void randomBytes;
}
