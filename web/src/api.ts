import type {
  AppConfigView,
  PluginInfo,
  ToolInfo,
  BackupEntry,
  Conversation,
  ConversationSummary,
  DirListing,
  DownloadState,
  FetchResult,
  FindResult,
  MessageRecord,
  ModelInfo,
  RecommendedModel,
  RelayKey,
  RelayLog,
  ScheduleTask,
  SearchResult,
  Status,
  TaskDef,
  TaskResult,
} from "./types";

const TOKEN_KEY = "aid-assistant-token";

export function getToken(): string {
  return localStorage.getItem(TOKEN_KEY) || "";
}

export function setToken(token: string): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json");
  const token = getToken();
  if (token) headers.set("x-auth-token", token);
  const resp = await fetch(url, { ...init, headers });
  const text = await resp.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { ok: false, error: text.slice(0, 300) };
  }
  if (!resp.ok) {
    const message = (data as { error?: string })?.error || `请求失败 (${resp.status})`;
    throw new Error(message);
  }
  return data as T;
}

function post<T>(url: string, body: unknown): Promise<T> {
  return request<T>(url, { method: "POST", body: JSON.stringify(body) });
}

export const api = {
  status: () => request<{ ok: true } & Status>("/api/status"),

  getConfig: () => request<{ ok: true; config: AppConfigView }>("/api/config"),
  saveConfig: (body: Record<string, unknown>) => post<{ ok: boolean; message: string; config: AppConfigView }>("/api/config", body),
  testConfig: (body: Record<string, unknown>) =>
    post<{ ok: boolean; model?: string; latency_ms?: number; error?: string }>("/api/config/test", body),

  models: () =>
    request<{ ok: true; provider: string; current: string; remote: Array<{ name: string }>; downloaded: ModelInfo[] }>("/api/models"),
  fetchModels: () => post<{ ok: true; provider: string; models: Array<{ name: string }> }>("/api/models/fetch", {}),
  testModel: (model: string) => post<{ ok: boolean; model: string; latency_ms?: number; error?: string }>("/api/models/test", { model }),
  pullModel: (name: string) => post<{ ok: true; job: DownloadState }>("/api/models/pull", { name }),
  recommended: (keyword = "") =>
    request<{ ok: true; models: RecommendedModel[]; downloaded: ModelInfo[] }>(`/api/models/recommended?keyword=${encodeURIComponent(keyword)}`),
  downloadModel: (name: string) => post<{ ok: true; job: DownloadState }>("/api/models/download", { name }),
  jobs: () => request<{ ok: true; jobs: DownloadState[] }>("/api/models/jobs"),
  job: (id: string) => request<{ ok: true; job: DownloadState }>(`/api/models/jobs/${id}`),

  conversations: () => request<{ ok: true; conversations: ConversationSummary[] }>("/api/conversations"),
  createConversation: () => post<{ ok: true; conversation: Conversation }>("/api/conversations", {}),
  conversation: (id: string) => request<{ ok: true; conversation: Conversation }>(`/api/conversations/${id}/messages`),
  deleteConversation: (id: string) => request<{ ok: boolean }>(`/api/conversations/${id}`, { method: "DELETE" }),
  chat: (body: { message: string; conversation_id?: string; model?: string }) =>
    post<{ ok: true; session_id: string; conversation_id: string }>("/api/chat", body),
  confirm: (sessionId: string, approved: boolean) => post<{ ok: true }>(`/api/confirm/${sessionId}`, { approved }),
  stop: (sessionId: string) => post<{ ok: true }>(`/api/stop/${sessionId}`, {}),

  files: (path: string) => request<{ ok: true; data: DirListing }>(`/api/files?path=${encodeURIComponent(path)}`),
  findFiles: (keyword: string, path: string) =>
    request<{ ok: true; data: FindResult }>(`/api/files/find?keyword=${encodeURIComponent(keyword)}&path=${encodeURIComponent(path)}`),
  sortFiles: (path: string) => post<{ ok: true; data: { path: string; moved: number; details: string[] } }>("/api/files/sort", { path }),
  readFile: (path: string) => request<{ ok: true; data: { path: string; content: string; truncated: boolean; size: number } }>(`/api/files/read?path=${encodeURIComponent(path)}`),
  writeFile: (path: string, content: string) => post<{ ok: true; data: { path: string; size: number } }>("/api/files/write", { path, content }),

  tasks: () => request<{ ok: true; tasks: TaskDef[] }>("/api/tasks"),
  runTask: (name: string, confirm = false) => post<{ ok: true; result: TaskResult }>("/api/tasks/run", { name, confirm }),
  addTask: (name: string, description: string, command: string) => post<{ ok: true; task: TaskDef }>("/api/tasks", { name, description, command }),
  removeTask: (index: number) => request<{ ok: boolean }>(`/api/tasks/${index}`, { method: "DELETE" }),

  fetchUrl: (url: string) => post<{ ok: true; data: FetchResult }>("/api/web/fetch", { url }),
  search: (keyword: string) => post<{ ok: true; data: SearchResult[] }>("/api/web/search", { keyword }),
  download: (url: string, filename?: string) => post<{ ok: true; data: { path: string; size: number; sizeText: string } }>("/api/web/download", { url, filename }),
  downloads: () => request<{ ok: true; files: Array<{ name: string; size: number; sizeText: string; modified: string }> }>("/api/downloads"),

  backups: () => request<{ ok: true; backups: BackupEntry[] }>("/api/backups"),
  createBackup: (path: string, name?: string) => post<{ ok: true; backup: BackupEntry }>("/api/backups", { path, name }),
  restoreBackup: (index: number, dest?: string) => post<{ ok: true; data: { extracted: number; dest: string; skipped: number } }>(`/api/backups/${index}/restore`, { dest }),
  deleteBackup: (index: number) => request<{ ok: boolean }>(`/api/backups/${index}`, { method: "DELETE" }),

  schedules: () => request<{ ok: true; tasks: ScheduleTask[]; running: boolean }>("/api/schedules"),
  addSchedule: (body: { name: string; type: string; config: Record<string, string>; cron: string }) =>
    post<{ ok: true; task: ScheduleTask }>("/api/schedules", body),
  removeSchedule: (id: number) => request<{ ok: boolean }>(`/api/schedules/${id}`, { method: "DELETE" }),
  toggleSchedule: (id: number, enabled: boolean) => post<{ ok: true; task: ScheduleTask }>(`/api/schedules/${id}/toggle`, { enabled }),
  startScheduler: () => post<{ ok: true; running: boolean }>("/api/schedules/start", {}),
  stopScheduler: () => post<{ ok: true; running: boolean }>("/api/schedules/stop", {}),

  relayUpstream: () => request<{ ok: true; upstream: { base_url: string; api_key: string; model: string; timeout: number }; ready: boolean }>("/api/relay/upstream"),
  setRelayUpstream: (body: Record<string, unknown>) => post<{ ok: true; upstream: { base_url: string; api_key: string; model: string; timeout: number }; ready: boolean }>("/api/relay/upstream", body),
  relayKeys: () => request<{ ok: true; keys: RelayKey[] }>("/api/relay/keys"),
  createRelayKey: (body: Record<string, unknown>) => post<{ ok: true; key: RelayKey }>("/api/relay/keys", body),
  updateRelayKey: (id: string, body: Record<string, unknown>) => request<{ ok: true; key: RelayKey }>(`/api/relay/keys/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  deleteRelayKey: (id: string) => request<{ ok: boolean }>(`/api/relay/keys/${id}`, { method: "DELETE" }),
  resetRelayKey: (id: string) => post<{ ok: true; key: RelayKey }>(`/api/relay/keys/${id}/reset`, {}),
  relayLogs: (name = "") => request<{ ok: true; logs: RelayLog[] }>(`/api/relay/logs?name=${encodeURIComponent(name)}`),

  tools: () => request<{ ok: true; tools: ToolInfo[] }>("/api/tools"),
  plugins: () => request<{ ok: true; directory: string; plugins: PluginInfo[] }>("/api/plugins"),
  reloadPlugins: () => post<{ ok: true; plugins: PluginInfo[] }>("/api/plugins/reload", {}),
  togglePlugin: (id: string, enabled: boolean) =>
    post<{ ok: true; plugins: PluginInfo[] }>(`/api/plugins/${encodeURIComponent(id)}/toggle`, { enabled }),
  testTool: (tool: string, args: Record<string, unknown>) =>
    post<{ ok: true; ms: number; result: { text: string; data?: unknown } }>("/api/plugins/test-tool", { tool, args }),
};

export type { MessageRecord };
