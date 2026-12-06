import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { DATA_DIR, RELAY_FILE, ensureDir, loadJson, saveJson } from "../config.js";
import { createLogger } from "../logger.js";

const log = createLogger("relay");
const RELAY_LOG_PATH = path.join(DATA_DIR, "relay_logs.jsonl");
const MAX_LOG_LINES = 2000;
const KEY_PREFIX = "sk-relay-";

export class RelayError extends Error {
  status: number;
  errorType: string;
  constructor(message: string, status = 400, errorType = "relay_error") {
    super(message);
    this.name = "RelayError";
    this.status = status;
    this.errorType = errorType;
  }
}

export interface RelayQuota {
  max_calls: number;
  max_tokens: number;
  max_concurrent: number;
  daily_limit: number;
}

export interface RelayKey {
  id: string;
  name: string;
  key: string;
  key_prefix: string;
  models: string[];
  status: "enabled" | "disabled";
  quota: RelayQuota;
  usage: {
    calls: number;
    tokens: number;
    daily_date: string;
    daily_calls: number;
    last_used_at: number | null;
  };
  created_at: number;
}

interface RelayData {
  upstream: { base_url: string; api_key: string; model: string; timeout: number };
  keys: RelayKey[];
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export class RelayManager {
  private data: RelayData;
  private active = new Map<string, number>();

  constructor() {
    const raw = loadJson<Partial<RelayData>>(RELAY_FILE, {});
    this.data = {
      upstream: { base_url: "", api_key: "", model: "", timeout: 60, ...(raw.upstream || {}) },
      keys: Array.isArray(raw.keys) ? raw.keys : [],
    };
  }

  private save(): void {
    saveJson(RELAY_FILE, this.data);
  }

  static mask(value: string): string {
    if (!value) return "";
    if (value.length <= 8) return "******";
    return `${value.slice(0, 4)}****${value.slice(-4)}`;
  }

  private static maskKey(key: RelayKey): RelayKey {
    return { ...key, key: RelayManager.mask(key.key) };
  }

  getUpstream(): { base_url: string; api_key: string; model: string; timeout: number } {
    return { ...this.data.upstream, api_key: RelayManager.mask(this.data.upstream.api_key) };
  }

  getUpstreamCredentials(): { base_url: string; api_key: string; model: string; timeout: number } {
    return {
      base_url: (this.data.upstream.base_url || "").replace(/\/+$/, ""),
      api_key: this.data.upstream.api_key || "",
      model: this.data.upstream.model || "",
      timeout: Number(this.data.upstream.timeout) || 60,
    };
  }

  setUpstream(baseUrl: string, apiKey: string, model = "", timeout = 60): ReturnType<RelayManager["getUpstream"]> {
    const current = this.data.upstream;
    this.data.upstream = {
      base_url: (baseUrl || current.base_url || "").trim().replace(/\/+$/, ""),
      api_key: apiKey && !apiKey.includes("****") ? apiKey.trim() : current.api_key || "",
      model: (model || current.model || "").trim(),
      timeout: Number(timeout) || current.timeout || 60,
    };
    this.save();
    return this.getUpstream();
  }

  get upstreamReady(): boolean {
    return Boolean(this.data.upstream.base_url && this.data.upstream.api_key);
  }

  listKeys(): RelayKey[] {
    return this.data.keys.map((key) => RelayManager.maskKey(key));
  }

  getKeyByToken(token: string): RelayKey | undefined {
    if (!token) return undefined;
    return this.data.keys.find((k) => k.key === token);
  }

  createKey(name: string, models: string[] = [], quota: Partial<RelayQuota> = {}): RelayKey {
    const token = KEY_PREFIX + randomBytes(24).toString("base64url");
    const key: RelayKey = {
      id: randomBytes(6).toString("hex"),
      name: (name || "").trim() || "未命名",
      key: token,
      key_prefix: token.slice(0, 16),
      models: models.filter(Boolean),
      status: "enabled",
      quota: {
        max_calls: Number(quota.max_calls) || 0,
        max_tokens: Number(quota.max_tokens) || 0,
        max_concurrent: Number(quota.max_concurrent) || 0,
        daily_limit: Number(quota.daily_limit) || 0,
      },
      usage: { calls: 0, tokens: 0, daily_date: today(), daily_calls: 0, last_used_at: null },
      created_at: Date.now(),
    };
    this.data.keys.push(key);
    this.save();
    return key;
  }

  updateKey(id: string, patch: { name?: string; models?: string[]; quota?: Partial<RelayQuota>; status?: string }): RelayKey {
    const key = this.data.keys.find((k) => k.id === id);
    if (!key) throw new RelayError("子 API 不存在", 404, "not_found");
    if (patch.name !== undefined) key.name = (patch.name || "").trim() || "未命名";
    if (patch.models !== undefined) key.models = patch.models.filter(Boolean);
    if (patch.quota) {
      for (const field of ["max_calls", "max_tokens", "max_concurrent", "daily_limit"] as const) {
        if (patch.quota[field] !== undefined) key.quota[field] = Math.max(0, Number(patch.quota[field]) || 0);
      }
    }
    if (patch.status === "enabled" || patch.status === "disabled") key.status = patch.status;
    this.save();
    return RelayManager.maskKey(key);
  }

  deleteKey(id: string): boolean {
    const before = this.data.keys.length;
    this.data.keys = this.data.keys.filter((k) => k.id !== id);
    if (this.data.keys.length === before) return false;
    this.active.delete(id);
    this.save();
    return true;
  }

  resetUsage(id: string): RelayKey {
    const key = this.data.keys.find((k) => k.id === id);
    if (!key) throw new RelayError("子 API 不存在", 404, "not_found");
    key.usage = { calls: 0, tokens: 0, daily_date: today(), daily_calls: 0, last_used_at: null };
    this.save();
    return RelayManager.maskKey(key);
  }

  /** Validate quotas and reserve a concurrency slot. Caller must call release(). */
  begin(key: RelayKey): void {
    if (key.status !== "enabled") throw new RelayError("子 API 已停用", 403, "disabled");
    const usage = key.usage;
    if (usage.daily_date !== today()) {
      usage.daily_date = today();
      usage.daily_calls = 0;
    }
    if (key.quota.max_calls && usage.calls >= key.quota.max_calls) throw new RelayError("调用次数已达上限", 429, "quota_exceeded");
    if (key.quota.max_tokens && usage.tokens >= key.quota.max_tokens) throw new RelayError("token 总量已达上限", 429, "quota_exceeded");
    if (key.quota.daily_limit && usage.daily_calls >= key.quota.daily_limit) throw new RelayError("今日调用已达上限", 429, "quota_exceeded");
    if (key.quota.max_concurrent) {
      const active = this.active.get(key.id) || 0;
      if (active >= key.quota.max_concurrent) throw new RelayError("并发请求数已达上限", 429, "concurrency_limited");
    }
    this.active.set(key.id, (this.active.get(key.id) || 0) + 1);
  }

  release(key: RelayKey): void {
    const active = this.active.get(key.id) || 0;
    if (active > 0) this.active.set(key.id, active - 1);
  }

  recordUsage(key: RelayKey, tokens = 0): void {
    key.usage.calls += 1;
    key.usage.daily_calls += 1;
    key.usage.tokens += Math.max(0, Number(tokens) || 0);
    key.usage.last_used_at = Date.now();
    this.save();
  }

  writeLog(entry: { key_name: string; key_prefix: string; model: string; status_code: number; tokens?: number; duration_ms?: number }): void {
    const line = JSON.stringify({ ts: Date.now(), ...entry, tokens: entry.tokens || 0, duration_ms: entry.duration_ms || 0 });
    try {
      ensureDir(path.dirname(RELAY_LOG_PATH));
      fs.appendFileSync(RELAY_LOG_PATH, line + "\n", "utf8");
      this.trimLog();
    } catch (err) {
      log.warn("写入中转日志失败", err);
    }
  }

  private trimLog(): void {
    try {
      const content = fs.readFileSync(RELAY_LOG_PATH, "utf8");
      const lines = content.split("\n").filter(Boolean);
      if (lines.length > MAX_LOG_LINES) {
        fs.writeFileSync(RELAY_LOG_PATH, lines.slice(-MAX_LOG_LINES).join("\n") + "\n", "utf8");
      }
    } catch {
      /* ignore */
    }
  }

  getLogs(name = "", limit = 100): Array<Record<string, unknown>> {
    try {
      const lines = fs.readFileSync(RELAY_LOG_PATH, "utf8").split("\n").filter(Boolean);
      const entries: Array<Record<string, unknown>> = [];
      for (const line of lines) {
        try {
          const entry = JSON.parse(line);
          if (name && entry.key_name !== name) continue;
          entries.push(entry);
        } catch {
          /* skip bad line */
        }
      }
      entries.sort((a, b) => Number(b.ts || 0) - Number(a.ts || 0));
      return entries.slice(0, Math.max(1, Math.min(Number(limit) || 100, 1000)));
    } catch {
      return [];
    }
  }
}
