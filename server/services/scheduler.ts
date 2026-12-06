import { exec } from "node:child_process";
import { promisify } from "node:util";
import { SCHEDULE_FILE, loadJson, saveJson, loadConfig } from "../config.js";
import { createLogger } from "../logger.js";
import { backupDirectory } from "./backup.js";
import { runTask } from "./tasks.js";

const execAsync = promisify(exec);
const log = createLogger("scheduler");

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

interface ScheduleStore {
  tasks: ScheduleTask[];
}

export class Scheduler {
  private tasks: ScheduleTask[] = [];
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private lastTick = 0;

  constructor() {
    this.reload();
  }

  reload(): ScheduleTask[] {
    const data = loadJson<ScheduleStore>(SCHEDULE_FILE, { tasks: [] });
    if (!Array.isArray(data.tasks)) data.tasks = [];
    this.tasks = data.tasks;
    return this.tasks;
  }

  private save(): void {
    saveJson(SCHEDULE_FILE, { tasks: this.tasks });
  }

  list(): ScheduleTask[] {
    return this.tasks;
  }

  add(name: string, type: ScheduleTask["type"], config: Record<string, string>, cron: string): ScheduleTask {
    if (!name || !cron) throw new Error("名称与周期不能为空");
    const id = Math.max(0, ...this.tasks.map((t) => t.id || 0)) + 1;
    const task: ScheduleTask = {
      id,
      name: name.trim(),
      type,
      config: config || {},
      cron: cron.trim(),
      enabled: true,
      last_run: null,
      created: new Date().toISOString(),
    };
    this.tasks.push(task);
    this.save();
    return task;
  }

  remove(id: number): boolean {
    const before = this.tasks.length;
    this.tasks = this.tasks.filter((t) => t.id !== id);
    if (this.tasks.length === before) return false;
    this.save();
    return true;
  }

  toggle(id: number, enabled: boolean): ScheduleTask | undefined {
    const task = this.tasks.find((t) => t.id === id);
    if (!task) return undefined;
    task.enabled = enabled;
    this.save();
    return task;
  }

  isRunning(): boolean {
    return this.running;
  }

  start(): boolean {
    if (this.running) return false;
    this.running = true;
    const interval = Math.max(5, Number(loadConfig().scheduler?.check_interval_seconds || 30)) * 1000;
    this.lastTick = Date.now();
    this.timer = setInterval(() => void this.tick(), interval);
    log.info(`调度器已启动，检查周期 ${interval / 1000}s`);
    return true;
  }

  stop(): boolean {
    if (!this.running) return false;
    this.running = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    log.info("调度器已停止");
    return true;
  }

  private shouldRun(cron: string, last: string | null, now: number): boolean {
    const value = Number.parseInt(cron.slice(0, -1), 10);
    if (!Number.isFinite(value) || value <= 0) return false;
    const unit = cron.slice(-1);
    const lastMs = last ? new Date(last).getTime() : 0;
    const elapsed = now - lastMs;
    if (unit === "m") return elapsed >= value * 60_000;
    if (unit === "h") return elapsed >= value * 3_600_000;
    if (unit === "d") return elapsed >= value * 86_400_000;
    return false;
  }

  private async tick(): Promise<void> {
    const now = Date.now();
    for (const task of this.tasks) {
      if (!task.enabled) continue;
      if (!this.shouldRun(task.cron, task.last_run, now)) continue;
      await this.execute(task);
    }
  }

  private async execute(task: ScheduleTask): Promise<void> {
    log.info(`执行定时任务: ${task.name}`);
    try {
      if (task.type === "backup") {
        const source = task.config.source || ".";
        backupDirectory(source);
        task.last_result = "备份完成";
      } else if (task.type === "cleanup") {
        const res = await runTask("清理临时文件", { allowDestructive: true });
        task.last_result = res.output;
      } else if (task.type === "command") {
        const command = task.config.command || "";
        if (!command) throw new Error("缺少命令配置");
        const { stdout, stderr } = await execAsync(command, { timeout: 60000, maxBuffer: 2 * 1024 * 1024 });
        task.last_result = [stdout, stderr].filter(Boolean).join("\n").slice(0, 2000) || "命令执行完成";
      }
    } catch (err) {
      task.last_result = `失败: ${(err as Error).message}`;
      log.warn(`定时任务失败: ${task.name}`, err);
    }
    task.last_run = new Date().toISOString();
    this.save();
  }
}

export const scheduler = new Scheduler();
