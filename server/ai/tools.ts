import { exec } from "node:child_process";
import { promisify } from "node:util";
import type { ToolDefinition } from "./providers.js";
import { createHash, randomUUID } from "node:crypto";
import { listDirectory, findFiles, sortFiles, readFileContent, writeFileContent, moveFile, copyFile, makeDirectory, deleteFile, replaceInFile, searchFileContents } from "../services/files.js";
import { getPluginToolDefinitions, getPluginToolLabels, pluginToolRequiresConfirm, resolvePluginTool, runPluginTool } from "../plugins.js";
import { systemInfo, diskUsage, processList } from "../services/system.js";
import { runTask } from "../services/tasks.js";
import { fetchPage, searchWeb, downloadFile } from "../services/web.js";
import { listDownloaded, searchRecommended, startModelDownload } from "../services/models.js";
import { backupDirectory } from "../services/backup.js";
import { formatSize } from "../config.js";

const execAsync = promisify(exec);

export const TOOL_UI_NAMES: Record<string, string> = {
  file_list: "列出文件",
  file_find: "搜索文件",
  file_sort: "整理目录",
  file_read: "读取文件",
  file_write: "写入文件",
  web_fetch: "抓取网页",
  web_search: "搜索网络",
  web_download: "下载文件",
  task_run: "运行任务",
  system_info: "查看系统信息",
  disk_usage: "查看磁盘",
  process_list: "查看进程",
  model_search: "查找模型",
  model_download: "下载模型",
  backup: "备份目录",
  current_time: "当前时间",
  calculator: "计算",
  http_request: "HTTP 请求",
  run_command: "执行命令",
  file_move: "移动/重命名文件",
  file_copy: "复制文件",
  file_mkdir: "创建目录",
  file_delete: "删除文件",
  file_replace: "替换文件内容",
  file_grep: "搜索文件内容",
  hash_text: "计算哈希",
  base64: "Base64 编解码",
  uuid_generate: "生成 UUID",
  json_format: "格式化 JSON",
  url_parse: "解析 URL",
};

export const TOOLS: ToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "file_list",
      description: "列出指定目录的内容（文件大小、修改时间）",
      parameters: { type: "object", properties: { path: { type: "string", description: "目录路径，默认当前工作区" } } },
    },
  },
  {
    type: "function",
    function: {
      name: "file_find",
      description: "在指定目录中递归搜索文件名包含关键词的文件",
      parameters: {
        type: "object",
        properties: { keyword: { type: "string", description: "搜索关键词" }, path: { type: "string", description: "搜索路径" } },
        required: ["keyword"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "file_sort",
      description: "按文件类型（图片/文档/压缩包/视频/音频/代码）自动整理目录",
      parameters: { type: "object", properties: { path: { type: "string", description: "要整理的目录" } }, required: ["path"] },
    },
  },
  {
    type: "function",
    function: {
      name: "file_read",
      description: "读取文本文件内容（最大 1MB）",
      parameters: { type: "object", properties: { path: { type: "string", description: "文件路径" } }, required: ["path"] },
    },
  },
  {
    type: "function",
    function: {
      name: "file_write",
      description: "把文本内容写入文件（覆盖已有文件，自动创建目录）",
      parameters: {
        type: "object",
        properties: { path: { type: "string", description: "文件路径" }, content: { type: "string", description: "要写入的文本" } },
        required: ["path", "content"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "web_fetch",
      description: "获取网页内容并提取标题、正文与链接",
      parameters: { type: "object", properties: { url: { type: "string", description: "网页地址" } }, required: ["url"] },
    },
  },
  {
    type: "function",
    function: {
      name: "web_search",
      description: "搜索网络信息，返回标题、链接与摘要",
      parameters: { type: "object", properties: { keyword: { type: "string", description: "搜索关键词" } }, required: ["keyword"] },
    },
  },
  {
    type: "function",
    function: {
      name: "web_download",
      description: "下载网络文件到本地下载目录",
      parameters: {
        type: "object",
        properties: { url: { type: "string", description: "文件地址" }, filename: { type: "string", description: "保存文件名，可选" } },
        required: ["url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "task_run",
      description: "运行预设任务（如系统信息、磁盘分析、进程列表、清理临时文件等）",
      parameters: { type: "object", properties: { name: { type: "string", description: "任务名称或编号" } }, required: ["name"] },
    },
  },
  {
    type: "function",
    function: { name: "system_info", description: "查看操作系统、CPU、内存等系统信息", parameters: { type: "object", properties: {} } },
  },
  {
    type: "function",
    function: { name: "disk_usage", description: "查看各磁盘分区的容量与使用率", parameters: { type: "object", properties: {} } },
  },
  {
    type: "function",
    function: { name: "process_list", description: "查看占用内存最高的进程列表", parameters: { type: "object", properties: {} } },
  },
  {
    type: "function",
    function: {
      name: "model_search",
      description: "查看推荐可下载的本地 AI 模型",
      parameters: { type: "object", properties: { keyword: { type: "string", description: "搜索关键词，可选" } } },
    },
  },
  {
    type: "function",
    function: {
      name: "model_download",
      description: "下载推荐的本地 AI 模型",
      parameters: { type: "object", properties: { name: { type: "string", description: "模型名称或编号" } }, required: ["name"] },
    },
  },
  {
    type: "function",
    function: {
      name: "backup",
      description: "把指定目录压缩备份到本地备份目录",
      parameters: {
        type: "object",
        properties: { path: { type: "string", description: "要备份的目录" }, name: { type: "string", description: "备份名称，可选" } },
        required: ["path"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "current_time",
      description: "获取当前本地日期与时间",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function",
    function: {
      name: "calculator",
      description: "计算数学表达式，支持 + - * / % ^ 与括号",
      parameters: { type: "object", properties: { expression: { type: "string", description: "数学表达式" } }, required: ["expression"] },
    },
  },
  {
    type: "function",
    function: {
      name: "http_request",
      description: "发送 HTTP 请求并返回状态码与响应内容（前 5000 字符）",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "请求地址" },
          method: { type: "string", description: "GET/POST/PUT/DELETE，默认 GET" },
          headers: { type: "object", description: "请求头对象，可选" },
          body: { type: "string", description: "请求体，可选" },
        },
        required: ["url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "run_command",
      description: "执行一条本地 shell 命令并返回输出（需要用户确认）",
      parameters: { type: "object", properties: { command: { type: "string", description: "要执行的命令" } }, required: ["command"] },
    },
  },
  {
    type: "function",
    function: {
      name: "file_move",
      description: "移动或重命名文件（目标已存在则失败）",
      parameters: {
        type: "object",
        properties: { path: { type: "string", description: "源文件路径" }, dest: { type: "string", description: "目标路径（文件或目录）" } },
        required: ["path", "dest"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "file_copy",
      description: "复制文件到目标位置（目标已存在则失败）",
      parameters: {
        type: "object",
        properties: { path: { type: "string", description: "源文件路径" }, dest: { type: "string", description: "目标路径（文件或目录）" } },
        required: ["path", "dest"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "file_mkdir",
      description: "创建目录（含父目录）",
      parameters: { type: "object", properties: { path: { type: "string", description: "目录路径" } }, required: ["path"] },
    },
  },
  {
    type: "function",
    function: {
      name: "file_delete",
      description: "删除文件（移动到项目 .trash 目录，不会永久删除）",
      parameters: { type: "object", properties: { path: { type: "string", description: "要删除的文件路径" } }, required: ["path"] },
    },
  },
  {
    type: "function",
    function: {
      name: "file_replace",
      description: "在文本文件中查找并替换内容（纯文本，非正则）",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "文件路径" },
          find: { type: "string", description: "要查找的文本" },
          replace: { type: "string", description: "替换为的文本" },
          all: { type: "boolean", description: "是否替换全部，默认 true" },
        },
        required: ["path", "find", "replace"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "file_grep",
      description: "在目录中递归搜索包含关键字的文本文件内容，返回文件与行号（跳过 node_modules/.git/dist）",
      parameters: {
        type: "object",
        properties: {
          keyword: { type: "string", description: "搜索关键字（不区分大小写）" },
          path: { type: "string", description: "搜索目录，默认项目根目录" },
        },
        required: ["keyword"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "hash_text",
      description: "计算文本的哈希值（md5/sha1/sha256/sha512）",
      parameters: {
        type: "object",
        properties: {
          text: { type: "string", description: "要计算的文本" },
          algorithm: { type: "string", description: "md5 | sha1 | sha256 | sha512，默认 sha256" },
        },
        required: ["text"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "base64",
      description: "Base64 编码或解码文本",
      parameters: {
        type: "object",
        properties: {
          text: { type: "string", description: "输入文本" },
          mode: { type: "string", description: "encode（默认）或 decode" },
        },
        required: ["text"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "uuid_generate",
      description: "生成一个或多个 UUID v4",
      parameters: {
        type: "object",
        properties: { count: { type: "number", description: "生成数量，1-20，默认 1" } },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "json_format",
      description: "校验并格式化 JSON 文本（缩进 2 空格）",
      parameters: {
        type: "object",
        properties: { text: { type: "string", description: "JSON 文本" } },
        required: ["text"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "url_parse",
      description: "解析 URL，返回协议、主机、路径、查询参数等",
      parameters: {
        type: "object",
        properties: { url: { type: "string", description: "要解析的 URL" } },
        required: ["url"],
      },
    },
  },
];

const DESTRUCTIVE = new Set(["file_write", "file_sort", "web_download", "model_download", "backup", "run_command", "file_move", "file_delete", "file_replace"]);
const COMMAND_BLOCKLIST = [/rm\s+-rf\s+\/(\s|$)/i, /\bmkfs(\.|\s|$)/i, /dd\s+.*of=\/dev\//i, /:\(\)\s*\{.*\}\s*;?\s*:/, /\bformat\s+[a-z]:/i];

export function isDestructive(name: string): boolean {
  return DESTRUCTIVE.has(name);
}

export interface ToolResult {
  text: string;
  data?: unknown;
}

function asString(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === undefined || value === null) return "";
  return String(value);
}

export function evaluateExpression(expression: string): number {
  const tokens = expression.replace(/\s+/g, "").match(/(\d+\.?\d*|\.\d+|[+\-*/%^()])/g);
  if (!tokens) throw new Error("空表达式");
  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];
  function parsePrimary(): number {
    const token = next();
    if (token === undefined) throw new Error("表达式不完整");
    if (token === "(") {
      const value = parseAdd();
      if (next() !== ")") throw new Error("括号不匹配");
      return value;
    }
    if (token === "-") return -parsePrimary();
    if (token === "+") return parsePrimary();
    const num = Number(token);
    if (Number.isNaN(num)) throw new Error(`非法字符: ${token}`);
    return num;
  }
  function parsePower(): number {
    const base = parsePrimary();
    if (peek() === "^") {
      next();
      return Math.pow(base, parsePower());
    }
    return base;
  }
  function parseMul(): number {
    let value = parsePower();
    while (peek() === "*" || peek() === "/" || peek() === "%") {
      const op = next();
      const rhs = parsePower();
      if (op === "*") value *= rhs;
      else if (op === "/") value /= rhs;
      else value %= rhs;
    }
    return value;
  }
  function parseAdd(): number {
    let value = parseMul();
    while (peek() === "+" || peek() === "-") {
      const op = next();
      const rhs = parseMul();
      value = op === "+" ? value + rhs : value - rhs;
    }
    return value;
  }
  const result = parseAdd();
  if (pos < tokens.length) throw new Error("表达式无法完全解析");
  if (!Number.isFinite(result)) throw new Error("计算结果无效");
  return result;
}

export async function executeTool(name: string, args: Record<string, unknown>): Promise<ToolResult> {
  switch (name) {
    case "file_list": {
      const listing = listDirectory(asString(args.path) || ".");
      const lines = listing.entries.slice(0, 200).map((e) => `${e.isDir ? "[目录]" : "[文件]"} ${e.name}${e.isDir ? "/" : `  ${e.sizeText}  ${e.modified.slice(0, 19)}`}`);
      return { text: `目录 ${listing.path}\n${listing.dirCount} 个目录，${listing.fileCount} 个文件\n${lines.join("\n")}`, data: listing };
    }
    case "file_find": {
      const res = findFiles(asString(args.keyword), asString(args.path) || ".");
      return {
        text: res.results.length
          ? `在 ${res.root} 找到 ${res.results.length} 个结果${res.truncated ? "（已截断）" : ""}\n` + res.results.map((r) => `${r.path}  ${r.sizeText}`).join("\n")
          : `在 ${res.root} 未找到匹配文件`,
        data: res,
      };
    }
    case "file_sort": {
      const res = sortFiles(asString(args.path) || ".");
      return { text: `整理 ${res.path} 完成，移动 ${res.moved} 个文件\n${res.details.join("\n")}`, data: res };
    }
    case "file_read": {
      const res = readFileContent(asString(args.path));
      return { text: `文件 ${res.path}（${formatSize(res.size)}${res.truncated ? "，已截断" : ""}）:\n${res.content}`, data: res };
    }
    case "file_write": {
      const res = writeFileContent(asString(args.path), asString(args.content));
      return { text: `已写入 ${res.path}（${formatSize(res.size)}）`, data: res };
    }
    case "web_fetch": {
      const res = await fetchPage(asString(args.url));
      return { text: `标题: ${res.title}\n大小: ${formatSize(res.size)}\n链接数: ${res.links.length}\n\n${res.text}`, data: res };
    }
    case "web_search": {
      const res = await searchWeb(asString(args.keyword));
      return { text: res.map((r, i) => `${i + 1}. ${r.title}\n   ${r.url}\n   ${r.snippet}`).join("\n") || "未找到结果", data: res };
    }
    case "web_download": {
      const res = await downloadFile(asString(args.url), asString(args.filename) || undefined);
      return { text: `下载完成: ${res.path}（${res.sizeText}）`, data: res };
    }
    case "task_run": {
      const res = await runTask(asString(args.name), { allowDestructive: true });
      return { text: res.output, data: res };
    }
    case "system_info": {
      const res = await runTask("系统信息");
      return { text: res.output, data: res.data };
    }
    case "disk_usage": {
      const res = await runTask("磁盘分析");
      return { text: res.output, data: res.data };
    }
    case "process_list": {
      const res = await runTask("进程列表");
      return { text: res.output, data: res.data };
    }
    case "model_search": {
      const list = searchRecommended(asString(args.keyword));
      const downloaded = listDownloaded();
      return {
        text: list.map((m, i) => `${i + 1}. ${m.name}（${m.size}）${m.desc}`).join("\n") + `\n已下载: ${downloaded.length} 个`,
        data: { recommended: list, downloaded },
      };
    }
    case "model_download": {
      const job = startModelDownload(asString(args.name));
      return { text: `已开始下载模型 ${job.name}，可在「模型」页面查看进度`, data: job };
    }
    case "backup": {
      const entry = backupDirectory(asString(args.path), asString(args.name) || undefined);
      return { text: `备份完成: ${entry.backup_path}（${entry.sizeText}）`, data: entry };
    }
    case "current_time": {
      const now = new Date();
      return { text: now.toLocaleString("zh-CN", { hour12: false }), data: { iso: now.toISOString(), local: now.toString() } };
    }
    case "calculator": {
      const value = evaluateExpression(asString(args.expression));
      return { text: `${asString(args.expression)} = ${value}`, data: { value } };
    }
    case "http_request": {
      const method = (asString(args.method) || "GET").toUpperCase();
      const headers = (args.headers as Record<string, string>) || {};
      const resp = await fetch(asString(args.url), {
        method,
        headers,
        body: method === "GET" || method === "HEAD" ? undefined : asString(args.body),
        signal: AbortSignal.timeout(30000),
      });
      const text = await resp.text();
      return {
        text: `HTTP ${resp.status} ${resp.statusText}\n${text.slice(0, 5000)}${text.length > 5000 ? "\n...(已截断)" : ""}`,
        data: { status: resp.status, headers: Object.fromEntries(resp.headers.entries()) },
      };
    }
    case "run_command": {
      const command = asString(args.command);
      if (!command) throw new Error("命令不能为空");
      if (COMMAND_BLOCKLIST.some((re) => re.test(command))) throw new Error("命令命中安全黑名单，已拒绝执行");
      try {
        const { stdout, stderr } = await execAsync(command, { timeout: 30000, maxBuffer: 2 * 1024 * 1024 });
        return { text: [stdout, stderr].filter(Boolean).join("\n").trim() || "命令执行完成（无输出）", data: { code: 0 } };
      } catch (err) {
        const e = err as { stdout?: string; stderr?: string; code?: number; message?: string };
        const output = [e.stdout, e.stderr].filter(Boolean).join("\n").trim() || e.message || "命令执行失败";
        return { text: output, data: { code: typeof e.code === "number" ? e.code : 1 } };
      }
    }
    case "file_move": {
      const res = moveFile(asString(args.path), asString(args.dest));
      return { text: `已移动: ${res.from} → ${res.to}`, data: res };
    }
    case "file_copy": {
      const res = copyFile(asString(args.path), asString(args.dest));
      return { text: `已复制到: ${res.to}（${formatSize(res.size)}）`, data: res };
    }
    case "file_mkdir": {
      const res = makeDirectory(asString(args.path));
      return { text: `已创建目录: ${res.path}`, data: res };
    }
    case "file_delete": {
      const res = deleteFile(asString(args.path));
      return { text: `已移入回收站: ${res.trashedTo}`, data: res };
    }
    case "file_replace": {
      const res = replaceInFile(asString(args.path), asString(args.find), asString(args.replace), args.all !== false);
      return { text: res.count ? `已替换 ${res.count} 处: ${res.path}` : "未找到匹配内容", data: res };
    }
    case "file_grep": {
      const res = searchFileContents(asString(args.keyword), asString(args.path) || ".");
      const body = res.results.map((r) => `${r.path}:${r.line}: ${r.text}`).join("\n");
      return {
        text: res.results.length ? `找到 ${res.results.length} 处匹配${res.truncated ? "（已截断）" : ""}\n${body}` : "未找到匹配内容",
        data: res,
      };
    }
    case "hash_text": {
      const algo = (asString(args.algorithm) || "sha256").toLowerCase();
      if (!["md5", "sha1", "sha256", "sha512"].includes(algo)) throw new Error("不支持的算法，可选 md5/sha1/sha256/sha512");
      const hex = createHash(algo).update(asString(args.text), "utf8").digest("hex");
      return { text: `${algo}: ${hex}`, data: { algorithm: algo, hash: hex } };
    }
    case "base64": {
      const mode = (asString(args.mode) || "encode").toLowerCase();
      const text = asString(args.text);
      if (mode === "decode") {
        const decoded = Buffer.from(text, "base64").toString("utf8");
        return { text: decoded, data: { mode, length: decoded.length } };
      }
      if (mode !== "encode") throw new Error("mode 必须是 encode 或 decode");
      const encoded = Buffer.from(text, "utf8").toString("base64");
      return { text: encoded, data: { mode, length: encoded.length } };
    }
    case "uuid_generate": {
      const count = Math.max(1, Math.min(20, Math.floor(Number(args.count) || 1)));
      const uuids = Array.from({ length: count }, () => randomUUID());
      return { text: uuids.join("\n"), data: { uuids } };
    }
    case "json_format": {
      const parsed = JSON.parse(asString(args.text));
      const formatted = JSON.stringify(parsed, null, 2);
      return { text: formatted, data: { formatted } };
    }
    case "url_parse": {
      const url = new URL(asString(args.url));
      const query: Record<string, string> = {};
      url.searchParams.forEach((value, key) => {
        query[key] = value;
      });
      const data = {
        protocol: url.protocol,
        host: url.host,
        hostname: url.hostname,
        port: url.port,
        pathname: url.pathname,
        hash: url.hash,
        search: url.search,
        query,
      };
      return { text: JSON.stringify(data, null, 2), data };
    }
    default: {
      try {
        return await runPluginTool(name, args);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (message.startsWith("未知插件工具")) return { text: `未知工具: ${name}` };
        throw err;
      }
    }
  }
}

export async function executeToolList(calls: Array<{ name: string; arguments: Record<string, unknown> }>): Promise<string> {
  const parts: string[] = [];
  for (const call of calls) {
    const label = await resolveToolLabel(call.name);
    try {
      const result = await executeTool(call.name, call.arguments || {});
      parts.push(`### ${label}\n${result.text}`);
    } catch (err) {
      parts.push(`### ${label}\n执行失败: ${(err as Error).message}`);
    }
  }
  return parts.join("\n\n");
}

export function builtinToolNames(): string[] {
  return TOOLS.map((t) => t.function.name);
}

export async function getAllTools(): Promise<ToolDefinition[]> {
  const pluginTools = await getPluginToolDefinitions();
  return [...TOOLS, ...pluginTools];
}

export async function resolveToolLabel(name: string): Promise<string> {
  if (TOOL_UI_NAMES[name]) return TOOL_UI_NAMES[name];
  const pluginLabels = await getPluginToolLabels();
  return pluginLabels[name] || name;
}

export async function toolNeedsConfirmation(name: string): Promise<boolean> {
  if (DESTRUCTIVE.has(name)) return true;
  return pluginToolRequiresConfirm(name);
}

export const TOOL_DEFAULTS: Record<string, Record<string, unknown>> = {
  file_list: { path: "." },
  file_find: { path: "." },
  file_sort: { path: "." },
  model_search: { keyword: "" },
};

export const TOOL_ACTIONS = {
  listDirectory,
  findFiles,
  systemInfo,
  diskUsage,
  processList,
  runTask,
  fetchPage,
  searchWeb,
  downloadFile,
};
