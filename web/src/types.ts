export interface ConversationSummary {
  id: string;
  title: string;
  updated_at: number;
  count: number;
}

export interface MessageRecord {
  role: "user" | "assistant";
  content: string;
  ts?: number;
}

export interface Conversation {
  id: string;
  title: string;
  created_at: number;
  updated_at: number;
  messages: MessageRecord[];
}

export interface Status {
  app: { name: string; version: string; root: string };
  provider: string;
  model: string;
  confirm_tools: boolean;
  cloud_ready: boolean;
  scheduler_running: boolean;
  uptime: number;
  memory: { rss: string; heapUsed: string; heapTotal: string };
  node: string;
}

export interface CloudConfigView {
  base_url: string;
  api_key: string;
  model: string;
  timeout: number;
  has_api_key: boolean;
}

export interface AppConfigView {
  app: { name: string; version: string };
  models: { download_dir: string; huggingface_mirror: string };
  ai: {
    provider: "auto" | "cloud" | "ollama";
    ollama_host: string;
    cloud: CloudConfigView;
    max_history: number;
    confirm_tools: boolean;
  };
  web: { host: string; port: number };
}

export interface FileEntry {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  sizeText: string;
  modified: string;
  ext: string;
}

export interface DirListing {
  path: string;
  entries: FileEntry[];
  dirCount: number;
  fileCount: number;
  totalSize: number;
}

export interface FindResult {
  root: string;
  results: FileEntry[];
  truncated: boolean;
}

export interface TaskDef {
  name: string;
  description: string;
  type: "builtin" | "command";
  handler?: string;
  command?: string;
  destructive?: boolean;
}

export interface TaskResult {
  task: string;
  type: string;
  ok: boolean;
  output: string;
  code?: number;
}

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

export interface FetchResult {
  url: string;
  finalUrl: string;
  title: string;
  text: string;
  links: Array<{ text: string; href: string }>;
  downloads: Array<{ name: string; url: string }>;
  size: number;
  truncated: boolean;
}

export interface ModelInfo {
  name: string;
  size: number;
  sizeText: string;
  status: string;
  file?: string;
}

export interface RecommendedModel {
  name: string;
  repo: string;
  file: string;
  size: string;
  desc: string;
}

export interface DownloadState {
  id: string;
  kind: "hf" | "ollama";
  name: string;
  status: "running" | "success" | "error";
  percent: number;
  received: number;
  total: number;
  message: string;
  file?: string;
}

export interface BackupEntry {
  name: string;
  source: string;
  backup_path: string;
  timestamp: string;
  size: number;
  sizeText: string;
  files_count: number;
}

export interface ScheduleTask {
  id: number;
  name: string;
  type: "backup" | "command" | "cleanup";
  config: Record<string, string>;
  cron: string;
  enabled: boolean;
  last_run: string | null;
  created: string;
  last_result?: string;
}

export interface RelayKey {
  id: string;
  name: string;
  key: string;
  key_prefix: string;
  models: string[];
  status: "enabled" | "disabled";
  quota: { max_calls: number; max_tokens: number; max_concurrent: number; daily_limit: number };
  usage: { calls: number; tokens: number; daily_date: string; daily_calls: number; last_used_at: number | null };
  created_at: number;
}

export interface RelayLog {
  ts: number;
  key_name: string;
  key_prefix: string;
  model: string;
  status_code: number;
  tokens: number;
  duration_ms: number;
}

export interface StreamEvent {
  type: "meta" | "text" | "confirm" | "tool" | "error" | "done";
  content?: string;
  message?: string;
  plan?: string;
  tools?: Array<{ name: string; args: Record<string, unknown> }>;
  name?: string;
  label?: string;
  ok?: boolean;
  summary?: string;
  provider?: string;
  model?: string;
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

export interface ToolInfo {
  name: string;
  label: string;
  description: string;
  parameters: Record<string, unknown>;
  source: "builtin" | "plugin";
}
