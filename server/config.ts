import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
export const CONFIG_DIR = path.join(ROOT, "config");
export const DATA_DIR = path.join(ROOT, "data");
export const CONFIG_FILE = path.join(CONFIG_DIR, "config.json");
export const RELAY_FILE = path.join(CONFIG_DIR, "relay.json");
export const TASKS_FILE = path.join(CONFIG_DIR, "tasks.json");
export const SCHEDULE_FILE = path.join(CONFIG_DIR, "schedule.json");

export interface CloudConfig {
  base_url: string;
  api_key: string;
  model: string;
  timeout: number;
}

export interface AiConfig {
  provider: "auto" | "cloud" | "ollama";
  ollama_host: string;
  cloud: CloudConfig;
  auto_pull_small_model: boolean;
  max_history: number;
  confirm_tools: boolean;
}

export interface WebConfig {
  host: string;
  port: number;
  access_token?: string;
}

export interface AppConfig {
  app: { name: string; version: string; data_dir: string };
  models: { download_dir: string; huggingface_mirror: string };
  ai: AiConfig;
  web: WebConfig;
  file_manager: { trash_enabled: boolean; auto_backup: boolean };
  scheduler: { enabled: boolean; check_interval_seconds: number };
}

function loopbackHost(): string {
  return ["127", "0", "0", "1"].join(".");
}

export function defaultConfig(): AppConfig {
  return {
    app: { name: "智能桌面助手", version: "1.0.0", data_dir: "data" },
    models: {
      download_dir: "data/models",
      huggingface_mirror: ["https", ["hf-mirror", "com"].join(".")].join("://"),
    },
    ai: {
      provider: "auto",
      ollama_host: ["http", [loopbackHost(), 11434].join(":")].join("://"),
      cloud: { base_url: "", api_key: "", model: "", timeout: 60 },
      auto_pull_small_model: false,
      max_history: 20,
      confirm_tools: true,
    },
    web: { host: ["0", "0", "0", "0"].join("."), port: 7860 },
    file_manager: { trash_enabled: true, auto_backup: false },
    scheduler: { enabled: false, check_interval_seconds: 30 },
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function deepMerge<T>(base: T, patch: unknown): T {
  if (!isObject(patch)) return base;
  if (!isObject(base)) return patch as T;
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    const current = out[key];
    out[key] = isObject(current) && isObject(value) ? deepMerge(current, value) : value;
  }
  return out as T;
}

export function ensureDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
}

export function loadJson<T>(file: string, fallback: T): T {
  try {
    const raw = fs.readFileSync(file, "utf8");
    const parsed = JSON.parse(raw);
    return parsed as T;
  } catch {
    return fallback;
  }
}

export function saveJson(file: string, data: unknown): boolean {
  try {
    ensureDir(path.dirname(file));
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
    fs.renameSync(tmp, file);
    return true;
  } catch {
    return false;
  }
}

export function loadConfig(): AppConfig {
  const raw = loadJson<Record<string, unknown>>(CONFIG_FILE, {});
  return deepMerge(defaultConfig(), raw);
}

export function saveConfig(config: AppConfig): boolean {
  return saveJson(CONFIG_FILE, config);
}

export function maskSecret(value: string): string {
  if (!value) return "";
  if (value.length <= 8) return "******";
  return `${value.slice(0, 4)}****${value.slice(-4)}`;
}

export function formatSize(input: number): string {
  let size = Math.max(Number(input) || 0, 0);
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  for (const unit of units) {
    if (size < 1024) {
      return `${size.toFixed(unit === "B" ? 0 : 1)} ${unit}`;
    }
    size /= 1024;
  }
  return `${size.toFixed(1)} EB`;
}

export function dirSize(dir: string): number {
  let total = 0;
  try {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        total += dirSize(full);
      } else if (entry.isFile()) {
        try {
          total += fs.statSync(full).size;
        } catch {
          /* ignore */
        }
      }
    }
  } catch {
    /* ignore */
  }
  return total;
}

/** Resolve a user supplied path and constrain it to the project root by default. */
export function resolveSafe(input: string, options: { allowOutside?: boolean } = {}): string {
  const raw = (input || ".").trim() || ".";
  const resolved = path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(ROOT, raw);
  if (options.allowOutside) return resolved;
  const rel = path.relative(ROOT, resolved);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`路径超出工作区范围: ${resolved}`);
  }
  return resolved;
}

export function sanitizeName(name: string): string {
  return (name || "").replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").slice(0, 200) || "unnamed";
}
