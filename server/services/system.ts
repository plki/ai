import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { formatSize } from "../config.js";

const execFileAsync = promisify(execFile);

export interface SystemInfo {
  os: string;
  hostname: string;
  platform: string;
  arch: string;
  cpuModel: string;
  cpuCores: number;
  cpuUsage: number;
  memTotal: number;
  memFree: number;
  memUsedPercent: number;
  uptime: number;
  nodeVersion: string;
  memTotalText: string;
  memFreeText: string;
}

async function sampleCpuUsage(): Promise<number> {
  const snapshot = () => os.cpus().map((cpu) => cpu.times);
  const first = snapshot();
  await new Promise((resolve) => setTimeout(resolve, 200));
  const second = snapshot();
  let idle = 0;
  let total = 0;
  for (let i = 0; i < second.length; i += 1) {
    const a = first[i];
    const b = second[i];
    const idleDelta = b.idle - a.idle;
    const totalDelta = b.user - a.user + (b.nice - a.nice) + (b.sys - a.sys) + (b.irq - a.irq) + idleDelta;
    idle += idleDelta;
    total += totalDelta;
  }
  if (total <= 0) return 0;
  return Math.round(((total - idle) / total) * 1000) / 10;
}

export async function systemInfo(): Promise<SystemInfo> {
  const cpus = os.cpus();
  const total = os.totalmem();
  const free = os.freemem();
  return {
    os: `${os.type()} ${os.release()}`,
    hostname: os.hostname(),
    platform: os.platform(),
    arch: os.arch(),
    cpuModel: cpus[0]?.model || "unknown",
    cpuCores: cpus.length,
    cpuUsage: await sampleCpuUsage(),
    memTotal: total,
    memFree: free,
    memUsedPercent: Math.round(((total - free) / total) * 1000) / 10,
    uptime: Math.round(os.uptime()),
    nodeVersion: process.version,
    memTotalText: formatSize(total),
    memFreeText: formatSize(free),
  };
}

export interface DiskUsage {
  mount: string;
  total: number;
  used: number;
  free: number;
  percent: number;
}

export async function diskUsage(): Promise<DiskUsage[]> {
  if (process.platform === "win32") {
    return diskUsageWindows();
  }
  try {
    const { stdout } = await execFileAsync("df", ["-kP"], { timeout: 5000 });
    const rows: DiskUsage[] = [];
    const lines = stdout.split("\n").slice(1);
    for (const line of lines) {
      const parts = line.trim().split(/\s+/);
      if (parts.length < 6) continue;
      const [fsName, totalK, usedK, freeK, , mount] = parts;
      if (!fsName.startsWith("/")) continue;
      const total = Number(totalK) * 1024;
      const used = Number(usedK) * 1024;
      const free = Number(freeK) * 1024;
      if (!Number.isFinite(total) || total === 0) continue;
      rows.push({ mount, total, used, free, percent: Math.round((used / total) * 1000) / 10 });
    }
    return rows;
  } catch {
    return [];
  }
}

async function diskUsageWindows(): Promise<DiskUsage[]> {
  try {
    const { stdout } = await execFileAsync("wmic", ["logicaldisk", "get", "caption,freespace,size", "/format:csv"], { timeout: 5000 });
    const rows: DiskUsage[] = [];
    for (const line of stdout.split("\n").slice(1)) {
      const parts = line.trim().split(",");
      if (parts.length < 4) continue;
      const total = Number(parts[2]);
      const free = Number(parts[3]);
      if (!Number.isFinite(total) || total === 0) continue;
      rows.push({ mount: parts[1], total, used: total - free, free, percent: Math.round(((total - free) / total) * 1000) / 10 });
    }
    return rows;
  } catch {
    return [];
  }
}

export interface ProcessInfo {
  pid: number;
  name: string;
  memory: number;
  memoryText: string;
  cpu: number;
}

export async function processList(limit = 15): Promise<ProcessInfo[]> {
  if (process.platform === "win32") {
    try {
      const { stdout } = await execFileAsync("tasklist", ["/fo", "csv", "/nh"], { timeout: 8000 });
      const rows: ProcessInfo[] = [];
      for (const line of stdout.split("\n")) {
        const parts = line.replace(/"/g, "").trim().split(",");
        if (parts.length < 5) continue;
        const pid = Number(parts[1]);
        const memory = Number((parts[4] || "0").replace(/[^\d]/g, "")) * 1024;
        rows.push({ pid, name: parts[0], memory, memoryText: formatSize(memory), cpu: 0 });
      }
      return rows.sort((a, b) => b.memory - a.memory).slice(0, limit);
    } catch {
      return [];
    }
  }
  try {
    const { stdout } = await execFileAsync("ps", ["-eo", "pid=,rss=,pcpu=,comm=", "--sort=-rss"], { timeout: 8000 });
    const rows: ProcessInfo[] = [];
    for (const line of stdout.split("\n")) {
      const parts = line.trim().split(/\s+/, 4);
      if (parts.length < 4) continue;
      const pid = Number(parts[0]);
      const memory = Number(parts[1]) * 1024;
      const cpu = Number(parts[2]);
      if (!Number.isFinite(pid)) continue;
      rows.push({ pid, name: parts[3], memory, memoryText: formatSize(memory), cpu: Number.isFinite(cpu) ? cpu : 0 });
    }
    return rows.slice(0, limit);
  } catch {
    return [];
  }
}

export interface CleanupResult {
  scanned: number;
  removed: number;
  skipped: number;
  freed: number;
  freedText: string;
}

export function cleanupTemp(maxAgeHours = 24): CleanupResult {
  const tempDir = os.tmpdir();
  const cutoff = Date.now() - maxAgeHours * 3600 * 1000;
  let scanned = 0;
  let removed = 0;
  let skipped = 0;
  let freed = 0;
  let dirents: fs.Dirent[];
  try {
    dirents = fs.readdirSync(tempDir, { withFileTypes: true });
  } catch {
    return { scanned, removed, skipped, freed, freedText: formatSize(0) };
  }
  for (const dirent of dirents) {
    if (!dirent.isFile()) {
      skipped += 1;
      continue;
    }
    const full = path.join(tempDir, dirent.name);
    scanned += 1;
    try {
      const st = fs.statSync(full);
      if (st.mtimeMs > cutoff) {
        skipped += 1;
        continue;
      }
      fs.unlinkSync(full);
      removed += 1;
      freed += st.size;
    } catch {
      skipped += 1;
    }
  }
  return { scanned, removed, skipped, freed, freedText: formatSize(freed) };
}
