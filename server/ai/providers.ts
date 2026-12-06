import type { AiConfig } from "../config.js";

export interface ChatToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface ChatResult {
  content: string;
  toolCalls: ChatToolCall[];
  usage?: number;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_calls?: unknown[];
  tool_call_id?: string;
}

export interface ToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export class ProviderError extends Error {
  status: number;
  constructor(message: string, status = 500) {
    super(message);
    this.name = "ProviderError";
    this.status = status;
  }
}

export interface Provider {
  name: "ollama" | "cloud";
  model: string;
  listModels(): Promise<Array<Record<string, unknown>>>;
  listRemoteModels(): Promise<Array<{ name: string }>>;
  chat(model: string, messages: ChatMessage[], tools: ToolDefinition[]): Promise<ChatResult>;
  testModel(model: string): Promise<{ ok: boolean; model: string; latency_ms?: number; error?: string }>;
  close(): void;
}

function loopback(port: number): string {
  return ["http", [["127", "0", "0", "1"].join("."), port].join(":")].join("://");
}

function normalizeBase(baseUrl: string): string {
  let base = (baseUrl || "").trim().replace(/\/+$/, "");
  if (!base) return "";
  if (!/^https?:\/\//i.test(base)) base = ["https", base].join("://");
  return base;
}

async function readErrorDetail(resp: Response): Promise<string> {
  try {
    const data = (await resp.json()) as { error?: { message?: string }; message?: string };
    return data?.error?.message || data?.message || `HTTP ${resp.status}`;
  } catch {
    try {
      const text = await resp.text();
      return text.slice(0, 200) || `HTTP ${resp.status}`;
    } catch {
      return `HTTP ${resp.status}`;
    }
  }
}

function parseArguments(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === "object") return raw as Record<string, unknown>;
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

export class OllamaProvider implements Provider {
  name = "ollama" as const;
  model = "";
  private host: string;

  constructor(host: string) {
    this.host = (host || loopback(11434)).replace(/\/+$/, "");
  }

  async listModels(): Promise<Array<Record<string, unknown>>> {
    try {
      const resp = await fetch(`${this.host}/api/tags`, { signal: AbortSignal.timeout(5000) });
      if (!resp.ok) return [];
      const data = (await resp.json()) as { models?: Array<Record<string, unknown>> };
      return data.models || [];
    } catch {
      return [];
    }
  }

  async listRemoteModels(): Promise<Array<{ name: string }>> {
    const models = await this.listModels();
    return models
      .map((m) => ({ name: String(m.name || m.model || "") }))
      .filter((m) => Boolean(m.name));
  }

  async chat(model: string, messages: ChatMessage[], tools: ToolDefinition[]): Promise<ChatResult> {
    const payload: Record<string, unknown> = {
      model,
      messages,
      stream: false,
      options: { temperature: 0.3, num_predict: 512 },
    };
    if (tools.length) payload.tools = tools;
    let resp: Response;
    try {
      resp = await fetch(`${this.host}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(120000),
      });
    } catch {
      throw new ProviderError("Ollama 未运行或无法连接", 503);
    }
    if (resp.status === 404) {
      throw new ProviderError("Ollama 版本过低，不支持 function calling", 400);
    }
    if (!resp.ok) throw new ProviderError(await readErrorDetail(resp), resp.status);
    const data = (await resp.json()) as {
      message?: { content?: string; tool_calls?: Array<Record<string, any>> };
      prompt_eval_count?: number;
      eval_count?: number;
    };
    const msg = data.message || {};
    const toolCalls = (msg.tool_calls || []).map((tc, index) => {
      const fn = (tc.function || {}) as Record<string, unknown>;
      return {
        id: String(fn.id || tc.id || `call_${index}`),
        name: String(fn.name || ""),
        arguments: parseArguments(fn.arguments),
      };
    });
    return {
      content: msg.content || "",
      toolCalls,
      usage: (data.prompt_eval_count || 0) + (data.eval_count || 0),
    };
  }

  async pull(model: string, onStatus?: (status: string, percent: number) => void): Promise<void> {
    let resp: Response;
    try {
      resp = await fetch(`${this.host}/api/pull`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: model, stream: true }),
        signal: AbortSignal.timeout(600000),
      });
    } catch {
      throw new ProviderError("Ollama 未运行或无法连接", 503);
    }
    if (!resp.ok) throw new ProviderError(await readErrorDetail(resp), resp.status);
    if (!resp.body) return;
    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const data = JSON.parse(line);
          const status = String(data.status || "");
          const percent = data.total ? (Number(data.completed || 0) / Number(data.total)) * 100 : 0;
          onStatus?.(status, percent);
        } catch {
          /* ignore partial */
        }
      }
    }
  }

  async testModel(model: string): Promise<{ ok: boolean; model: string; latency_ms?: number; error?: string }> {
    const started = Date.now();
    try {
      const resp = await fetch(`${this.host}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model, messages: [{ role: "user", content: "ping" }], stream: false, options: { num_predict: 1 } }),
        signal: AbortSignal.timeout(20000),
      });
      if (!resp.ok) return { ok: false, model, error: await readErrorDetail(resp) };
      return { ok: true, model, latency_ms: Date.now() - started };
    } catch (err) {
      return { ok: false, model, error: err instanceof Error ? err.message : String(err) };
    }
  }

  close(): void {
    /* fetch keeps no persistent socket object */
  }
}

export class CloudProvider implements Provider {
  name = "cloud" as const;
  model: string;
  private baseUrl: string;
  private apiKey: string;
  private timeout: number;

  constructor(baseUrl: string, apiKey: string, model: string, timeout = 60) {
    this.baseUrl = normalizeBase(baseUrl);
    this.apiKey = apiKey || "";
    this.model = model || "";
    this.timeout = Number(timeout) || 60;
  }

  get configured(): boolean {
    return Boolean(this.baseUrl && this.apiKey);
  }

  private url(path: string): string {
    if (this.baseUrl.endsWith("/chat/completions")) {
      return this.baseUrl.replace(/\/chat\/completions$/, path);
    }
    return `${this.baseUrl}${path}`;
  }

  private headers(): Record<string, string> {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (this.apiKey) headers.Authorization = `Bearer ${this.apiKey}`;
    return headers;
  }

  async listModels(): Promise<Array<Record<string, unknown>>> {
    return this.model ? [{ name: this.model }] : [];
  }

  async listRemoteModels(): Promise<Array<{ name: string }>> {
    try {
      const resp = await fetch(this.url("/models"), {
        headers: this.headers(),
        signal: AbortSignal.timeout(this.timeout * 1000),
      });
      if (!resp.ok) return this.listRemoteModelsFallback();
      const data = (await resp.json()) as { data?: Array<{ id?: string }> };
      return (data.data || []).map((m) => ({ name: String(m.id || "") })).filter((m) => m.name);
    } catch {
      return this.listRemoteModelsFallback();
    }
  }

  private listRemoteModelsFallback(): Array<{ name: string }> {
    return this.model ? [{ name: this.model }] : [];
  }

  async chat(model: string, messages: ChatMessage[], tools: ToolDefinition[]): Promise<ChatResult> {
    if (!this.configured) throw new ProviderError("云端 API 未配置完整", 400);
    const body: Record<string, unknown> = { model, messages, stream: false };
    if (tools.length) body.tools = tools;
    let resp: Response;
    try {
      resp = await fetch(this.url("/chat/completions"), {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeout * 1000),
      });
    } catch {
      throw new ProviderError("无法连接云端 API，请检查 Base URL 与网络", 502);
    }
    if (resp.status === 401 || resp.status === 403) throw new ProviderError("云端 API 认证失败，请检查 Key", 401);
    if (resp.status === 404) throw new ProviderError(`模型不存在或接口地址有误: ${model}`, 404);
    if (!resp.ok) throw new ProviderError(await readErrorDetail(resp), resp.status);
    const data = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string; tool_calls?: Array<Record<string, any>> } }>;
      usage?: { total_tokens?: number };
    };
    const msg = data.choices?.[0]?.message || {};
    let content = msg.content || "";
    const toolCalls = (msg.tool_calls || []).map((tc, index) => {
      const fn = (tc.function || {}) as Record<string, unknown>;
      return {
        id: String(tc.id || fn.id || `call_${index}`),
        name: String(fn.name || ""),
        arguments: parseArguments(fn.arguments),
      };
    });
    if (toolCalls.length && content.trim().length < 3) {
      content = `[计划调用 ${toolCalls.length} 个工具]`;
    }
    return { content, toolCalls, usage: data.usage?.total_tokens || 0 };
  }

  async testModel(model: string): Promise<{ ok: boolean; model: string; latency_ms?: number; error?: string }> {
    const started = Date.now();
    try {
      const resp = await fetch(this.url("/chat/completions"), {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify({ model, messages: [{ role: "user", content: "ping" }], max_tokens: 4, stream: false }),
        signal: AbortSignal.timeout(this.timeout * 1000),
      });
      if (!resp.ok) return { ok: false, model, error: await readErrorDetail(resp) };
      return { ok: true, model, latency_ms: Date.now() - started };
    } catch (err) {
      return { ok: false, model, error: err instanceof Error ? err.message : String(err) };
    }
  }

  close(): void {
    /* no persistent connection */
  }
}

export function createProvider(cfg: AiConfig): Provider {
  const cloud = cfg.cloud || ({} as AiConfig["cloud"]);
  let useCloud = cfg.provider === "cloud";
  if (cfg.provider === "auto") useCloud = Boolean(cloud.base_url && cloud.api_key);
  if (useCloud) {
    return new CloudProvider(cloud.base_url, cloud.api_key, cloud.model, cloud.timeout);
  }
  return new OllamaProvider(cfg.ollama_host);
}
