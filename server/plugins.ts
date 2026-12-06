import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT, DATA_DIR } from "./config.js";
import { createLogger } from "./logger.js";
import type { ToolDefinition } from "./ai/providers.js";

const log = createLogger("plugins");

export const PLUGINS_DIR = path.join(ROOT, "plugins");
const STATE_FILE = path.join(DATA_DIR, "plugins.json");
const TOOL_TIMEOUT_MS = 60_000;
const MAX_TOOL_NAME = 64;

export interface PluginContext {
  root: string;
  dataDir: string;
  fetch: typeof fetch;
  log: { info: (...args: unknown[]) => void; warn: (...args: unknown[]) => void };
}

export interface PluginTool {
  name: string;
  description: string;
  parameters?: Record<string, unknown>;
  confirm?: boolean;
  run: (args: Record<string, unknown>, ctx: PluginContext) => Promise<unknown> | unknown;
}

export interface PluginModule {
  id?: string;
  name?: string;
  version?: string;
  description?: string;
  author?: string;
  tools?: PluginTool[];
}

export interface PluginToolInfo {
  name: string;
  label: string;
  description: string;
  parameters: Record<string, unknown>;
  confirm: boolean;
}

export interface PluginInfo {
  id: string;
  name: string;
  version: string;
  description: string;
  author: string;
  file: string;
  enabled: boolean;
  status: "loaded" | "disabled" | "error";
  error?: string;
  warnings: string[];
  tools: PluginToolInfo[];
}

interface LoadedPlugin {
  info: Omit<PluginInfo, "enabled">;
  tools: Map<string, { tool: PluginTool; registeredName: string }>;
  module: PluginModule;
}

function sanitizeSegment(value: string, fallback: string): string {
  const cleaned = String(value || "").toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");
  return cleaned || fallback;
}

function readState(): { disabled: string[] } {
  try {
    const raw = JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) as { disabled?: string[] };
    return { disabled: Array.isArray(raw.disabled) ? raw.disabled.map(String) : [] };
  } catch {
    return { disabled: [] };
  }
}

function writeState(state: { disabled: string[] }): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), "utf8");
}

let cache: LoadedPlugin[] | null = null;

function scanFiles(): string[] {
  fs.mkdirSync(PLUGINS_DIR, { recursive: true });
  return fs
    .readdirSync(PLUGINS_DIR, { withFileTypes: true })
    .filter((e) => e.isFile() && (e.name.endsWith(".mjs") || e.name.endsWith(".js")))
    .map((e) => e.name)
    .sort();
}

async function importPlugin(file: string): Promise<PluginModule> {
  const full = path.join(PLUGINS_DIR, file);
  const url = `${pathToFileURL(full).href}?v=${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const mod = (await import(url)) as Record<string, unknown>;
  const candidate = (mod.default ?? mod) as PluginModule;
  if (!candidate || typeof candidate !== "object") {
    throw new Error("插件未导出默认对象（export default { ... }）");
  }
  if (!Array.isArray(candidate.tools)) {
    throw new Error("插件缺少 tools 数组");
  }
  return candidate;
}

function buildPlugin(file: string, mod: PluginModule, reserved: Set<string>): LoadedPlugin {
  const id = sanitizeSegment(mod.id || path.basename(file).replace(/\.(mjs|js)$/i, ""), "plugin");
  const pluginLog = {
    info: (...args: unknown[]) => log.info(`[${id}]`, ...args),
    warn: (...args: unknown[]) => log.warn(`[${id}]`, ...args),
  };
  const warnings: string[] = [];
  const tools = new Map<string, { tool: PluginTool; registeredName: string }>();
  const infoTools: PluginToolInfo[] = [];
  for (const rawTool of mod.tools || []) {
    if (!rawTool || typeof rawTool !== "object") {
      warnings.push("存在无效的工具定义（非对象），已跳过");
      continue;
    }
    if (typeof rawTool.name !== "string" || !rawTool.name.trim()) {
      warnings.push("存在缺少 name 的工具，已跳过");
      continue;
    }
    if (typeof rawTool.run !== "function") {
      warnings.push(`工具 ${rawTool.name} 缺少 run() 函数，已跳过`);
      continue;
    }
    const toolSegment = sanitizeSegment(rawTool.name, "tool");
    let registered = `${id}_${toolSegment}`.slice(0, MAX_TOOL_NAME);
    if (reserved.has(registered)) {
      warnings.push(`工具 ${registered} 与内置工具或已有插件冲突，已跳过`);
      continue;
    }
    reserved.add(registered);
    tools.set(registered, { tool: rawTool, registeredName: registered });
    infoTools.push({
      name: registered,
      label: `${mod.name || id} · ${rawTool.name}`,
      description: String(rawTool.description || "插件工具"),
      parameters: isRecord(rawTool.parameters) ? rawTool.parameters : { type: "object", properties: {} },
      confirm: Boolean(rawTool.confirm),
    });
  }
  void pluginLog;
  return {
    info: {
      id,
      name: String(mod.name || id),
      version: String(mod.version || "0.0.0"),
      description: String(mod.description || ""),
      author: String(mod.author || ""),
      file,
      status: "loaded",
      warnings,
      tools: infoTools,
    },
    tools,
    module: mod,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

async function loadAll(): Promise<LoadedPlugin[]> {
  const files = scanFiles();
  const { builtinToolNames } = await import("./ai/tools.js");
  const reserved = new Set<string>(builtinToolNames());
  const loaded: LoadedPlugin[] = [];
  for (const file of files) {
    try {
      const mod = await importPlugin(file);
      loaded.push(buildPlugin(file, mod, reserved));
    } catch (err) {
      const id = sanitizeSegment(file.replace(/\.(mjs|js)$/i, ""), "plugin");
      loaded.push({
        info: {
          id,
          name: id,
          version: "-",
          description: "",
          author: "",
          file,
          status: "error",
          error: err instanceof Error ? err.message : String(err),
          warnings: [],
          tools: [],
        },
        tools: new Map(),
        module: {},
      });
    }
  }
  return loaded;
}

async function ensureLoaded(force = false): Promise<LoadedPlugin[]> {
  if (!cache || force) cache = await loadAll();
  return cache;
}

export async function listPlugins(): Promise<PluginInfo[]> {
  const plugins = await ensureLoaded();
  const { disabled } = readState();
  return plugins.map((p) => ({
    ...p.info,
    enabled: p.info.status !== "error" && !disabled.includes(p.info.id),
    status: p.info.status === "error" ? "error" : disabled.includes(p.info.id) ? "disabled" : "loaded",
  }));
}

export async function reloadPlugins(): Promise<PluginInfo[]> {
  await ensureLoaded(true);
  return listPlugins();
}

export async function setPluginEnabled(id: string, enabled: boolean): Promise<PluginInfo[]> {
  const plugins = await ensureLoaded();
  const target = plugins.find((p) => p.info.id === id);
  if (!target) throw new Error("插件不存在");
  const { disabled } = readState();
  const next = new Set(disabled);
  if (enabled) next.delete(id);
  else next.add(id);
  writeState({ disabled: [...next] });
  return listPlugins();
}

async function enabledPlugins(): Promise<LoadedPlugin[]> {
  const plugins = await ensureLoaded();
  const { disabled } = readState();
  return plugins.filter((p) => p.info.status === "loaded" && !disabled.includes(p.info.id));
}

export async function getPluginToolDefinitions(): Promise<ToolDefinition[]> {
  const plugins = await enabledPlugins();
  const defs: ToolDefinition[] = [];
  for (const plugin of plugins) {
    for (const { tool, registeredName } of plugin.tools.values()) {
      defs.push({
        type: "function",
        function: {
          name: registeredName,
          description: String(tool.description || registeredName),
          parameters: isRecord(tool.parameters) ? (tool.parameters as ToolDefinition["function"]["parameters"]) : { type: "object", properties: {} },
        },
      });
    }
  }
  return defs;
}

export async function getPluginToolLabels(): Promise<Record<string, string>> {
  const plugins = await enabledPlugins();
  const labels: Record<string, string> = {};
  for (const plugin of plugins) {
    for (const t of plugin.info.tools) labels[t.name] = t.label;
  }
  return labels;
}

export async function pluginToolRequiresConfirm(name: string): Promise<boolean> {
  const plugins = await enabledPlugins();
  for (const plugin of plugins) {
    const entry = plugin.tools.get(name);
    if (entry) return Boolean(entry.tool.confirm);
  }
  return false;
}

export async function resolvePluginTool(name: string): Promise<{ plugin: LoadedPlugin; tool: PluginTool } | null> {
  const plugins = await enabledPlugins();
  for (const plugin of plugins) {
    const entry = plugin.tools.get(name);
    if (entry) return { plugin, tool: entry.tool };
  }
  return null;
}

function buildContext(): PluginContext {
  return {
    root: ROOT,
    dataDir: DATA_DIR,
    fetch: globalThis.fetch.bind(globalThis),
    log: {
      info: (...args: unknown[]) => log.info(args.map(String).join(" ")),
      warn: (...args: unknown[]) => log.warn(args.map(String).join(" ")),
    },
  };
}

export async function runPluginTool(name: string, args: Record<string, unknown>): Promise<{ text: string; data?: unknown }> {
  const resolved = await resolvePluginTool(name);
  if (!resolved) throw new Error(`未知插件工具: ${name}`);
  const { tool } = resolved;
  const ctx = buildContext();
  let timer: NodeJS.Timeout | undefined;
  try {
    const result = await Promise.race([
      Promise.resolve().then(() => tool.run(args || {}, ctx)),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`插件工具执行超时（${TOOL_TIMEOUT_MS / 1000}s）`)), TOOL_TIMEOUT_MS);
      }),
    ]);
    if (result && typeof result === "object" && typeof (result as { text?: unknown }).text === "string") {
      const obj = result as { text: string; data?: unknown };
      return { text: obj.text, data: obj.data };
    }
    if (typeof result === "string") return { text: result };
    return { text: JSON.stringify(result, null, 2) ?? "null", data: result };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
