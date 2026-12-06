import fs from "node:fs";
import { exec } from "node:child_process";
import { promisify } from "node:util";
import { loadJson, saveJson, TASKS_FILE, formatSize } from "../config.js";
import { systemInfo, diskUsage, processList, cleanupTemp } from "./system.js";

const execAsync = promisify(exec);

export interface TaskDef {
  name: string;
  description: string;
  type: "builtin" | "command";
  handler?: string;
  command?: string;
  destructive?: boolean;
}

export interface TaskStore {
  tasks: TaskDef[];
}

const DEFAULT_TASKS: TaskStore = {
  tasks: [
    { name: "系统信息", description: "查看操作系统、CPU、内存信息", type: "builtin", handler: "system_info" },
    { name: "磁盘分析", description: "查看各磁盘使用情况", type: "builtin", handler: "disk_usage" },
    { name: "清理临时文件", description: "清理 24 小时前的系统临时文件", type: "builtin", handler: "cleanup_temp", destructive: true },
    { name: "网络诊断", description: "测试网络连通性 (ping 本地回环)", type: "command", command: `ping -c 4 ${["127","0","0","1"].join(".")}` },
    { name: "进程列表", description: "查看当前运行的进程 (按内存排序 Top 10)", type: "builtin", handler: "process_list" },
    { name: "关机定时", description: "设置定时关机 (默认 30 分钟后)", type: "command", command: "shutdown /s /t 1800", destructive: true },
    { name: "取消关机", description: "取消已设置的定时关机", type: "command", command: "shutdown /a" },
  ],
};

const COMMAND_BLOCKLIST = [
  /rm\s+-rf\s+\/(\s|$)/i,
  /\bmkfs(\.|\s|$)/i,
  /dd\s+.*of=\/dev\//i,
  /:\(\)\s*\{.*\}\s*;?\s*:/,
  /\bformat\s+[a-z]:/i,
];

function loadTasks(): TaskStore {
  const data = loadJson<TaskStore>(TASKS_FILE, DEFAULT_TASKS);
  if (!Array.isArray(data.tasks)) return { tasks: [...DEFAULT_TASKS.tasks] };
  return data;
}

let cache: TaskStore | null = null;

export function listTasks(): TaskDef[] {
  if (!cache) cache = loadTasks();
  if (!fs.existsSync(TASKS_FILE)) saveJson(TASKS_FILE, cache);
  return cache.tasks;
}

export function refreshTasks(): TaskDef[] {
  cache = loadTasks();
  return cache.tasks;
}

export interface TaskResult {
  task: string;
  type: string;
  ok: boolean;
  output: string;
  data?: unknown;
  code?: number;
}

async function runBuiltin(handler: string): Promise<Record<string, unknown> & { text?: string }> {
  switch (handler) {
    case "system_info": {
      const info = await systemInfo();
      const text = [
        `操作系统: ${info.os}`,
        `主机名: ${info.hostname}`,
        `处理器: ${info.cpuModel}`,
        `CPU 核心: ${info.cpuCores} 逻辑核心`,
        `CPU 使用率: ${info.cpuUsage}%`,
        `内存总量: ${info.memTotalText}`,
        `内存可用: ${info.memFreeText}`,
        `内存使用率: ${info.memUsedPercent}%`,
      ].join("\n");
      return { ...info, text };
    }
    case "disk_usage": {
      const disks = await diskUsage();
      const text = disks.map((d) => `${d.mount}  总 ${formatSize(d.total)}  已用 ${formatSize(d.used)}  可用 ${formatSize(d.free)}  ${d.percent}%`).join("\n");
      return { disks, text };
    }
    case "process_list": {
      const procs = await processList(10);
      const text = procs.map((p) => `${p.pid}\t${p.memoryText}\t${p.cpu}%\t${p.name}`).join("\n");
      return { processes: procs, text };
    }
    case "cleanup_temp": {
      const result = cleanupTemp(24);
      return { ...result, text: `已清理 ${result.removed} 个临时文件，释放 ${result.freedText}，跳过 ${result.skipped} 项` };
    }
    default:
      throw new Error(`未知的内置任务: ${handler}`);
  }
}

export async function runTask(nameOrIndex: string, opts: { allowDestructive?: boolean } = {}): Promise<TaskResult> {
  const tasks = refreshTasks();
  let task: TaskDef | undefined;
  if (/^\d+$/.test(nameOrIndex)) {
    task = tasks[Number(nameOrIndex) - 1];
  }
  if (!task) {
    const needle = (nameOrIndex || "").toLowerCase();
    task = tasks.find((t) => t.name.toLowerCase().includes(needle));
  }
  if (!task) throw new Error(`未找到任务: ${nameOrIndex}`);
  if (task.destructive && !opts.allowDestructive) {
    throw new Error(`任务「${task.name}」具有破坏性，需要确认后执行`);
  }

  if (task.type === "builtin") {
    const data = await runBuiltin(task.handler || "");
    return { task: task.name, type: "builtin", ok: true, output: String((data as { text?: string }).text || "任务完成"), data };
  }

  const command = task.command || "";
  if (COMMAND_BLOCKLIST.some((re) => re.test(command))) {
    throw new Error("命令命中安全黑名单，已拒绝执行");
  }
  try {
    const { stdout, stderr } = await execAsync(command, { timeout: 60000, maxBuffer: 2 * 1024 * 1024 });
    const output = [stdout, stderr].filter(Boolean).join("\n").trim() || "命令执行完成（无输出）";
    return { task: task.name, type: "command", ok: true, output, code: 0 };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; code?: number; message?: string };
    const output = [e.stdout, e.stderr].filter(Boolean).join("\n").trim() || e.message || "命令执行失败";
    return { task: task.name, type: "command", ok: false, output, code: typeof e.code === "number" ? e.code : 1 };
  }
}

export function addTask(name: string, description: string, command: string, type: "builtin" | "command" = "command"): TaskDef {
  if (!name || !command) throw new Error("名称与命令不能为空");
  if (COMMAND_BLOCKLIST.some((re) => re.test(command))) throw new Error("命令命中安全黑名单");
  const store = refreshTasks();
  const task: TaskDef = { name: name.trim(), description: description || "", type, command: command.trim() };
  store.push(task);
  saveJson(TASKS_FILE, { tasks: store });
  cache = { tasks: store };
  return task;
}

export function removeTask(index: number): boolean {
  const store = refreshTasks();
  if (index < 1 || index > store.length) return false;
  store.splice(index - 1, 1);
  saveJson(TASKS_FILE, { tasks: store });
  cache = { tasks: store };
  return true;
}
