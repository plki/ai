import fs from "node:fs";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { randomUUID } from "node:crypto";
import { ROOT, DATA_DIR, loadConfig, loadJson, saveJson, formatSize, ensureDir, sanitizeName } from "../config.js";
import { createProvider } from "../ai/providers.js";

export interface RecommendedModel {
  name: string;
  repo: string;
  file: string;
  size: string;
  desc: string;
}

export const RECOMMENDED: RecommendedModel[] = [
  { name: "Qwen2.5-0.5B-Instruct-GGUF", repo: "Qwen/Qwen2.5-0.5B-Instruct-GGUF", file: "qwen2.5-0.5b-instruct-q4_k_m.gguf", size: "~350MB", desc: "阿里通义千问 0.5B（轻量，中文强）" },
  { name: "Llama-3.2-1B-Instruct-Q4", repo: "hugging-quants/Llama-3.2-1B-Instruct-Q4_K_M-GGUF", file: "llama-3.2-1b-instruct-q4_k_m.gguf", size: "~700MB", desc: "Meta Llama 3.2 1B（英文强）" },
  { name: "TinyLlama-1.1B-Chat-GGUF", repo: "TheBloke/TinyLlama-1.1B-Chat-v1.0-GGUF", file: "tinyllama-1.1b-chat-v1.0-q4_k_m.gguf", size: "~700MB", desc: "TinyLlama 1.1B（均衡）" },
  { name: "DeepSeek-R1-Distill-Qwen-1.5B", repo: "unsloth/DeepSeek-R1-Distill-Qwen-1.5B-GGUF", file: "DeepSeek-R1-Distill-Qwen-1.5B-Q4_K_M.gguf", size: "~1GB", desc: "DeepSeek R1 蒸馏版（推理强）" },
];

export interface ModelInfo {
  name: string;
  size: number;
  sizeText: string;
  status: string;
  file?: string;
}

function modelsDir(): string {
  const cfg = loadConfig();
  const rel = cfg.models?.download_dir || "data/models";
  return path.isAbsolute(rel) ? rel : path.join(ROOT, rel);
}

export function listDownloaded(): ModelInfo[] {
  const dir = modelsDir();
  ensureDir(dir);
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => {
      const full = path.join(dir, d.name);
      const info = loadJson<{ status?: string; file?: string }>(path.join(full, "info.json"), {});
      let size = 0;
      for (const f of fs.readdirSync(full, { withFileTypes: true })) {
        if (f.isFile()) size += fs.statSync(path.join(full, f.name)).size;
      }
      return { name: d.name, size, sizeText: formatSize(size), status: info.status || "unknown", file: info.file };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function searchRecommended(keyword = ""): RecommendedModel[] {
  const needle = keyword.toLowerCase();
  if (!needle) return RECOMMENDED;
  return RECOMMENDED.filter((m) => m.name.toLowerCase().includes(needle) || m.desc.toLowerCase().includes(needle));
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
  startedAt: number;
  finishedAt?: number;
}

const jobs = new Map<string, DownloadState>();

export function getJob(id: string): DownloadState | undefined {
  return jobs.get(id);
}

export function activeJobs(): DownloadState[] {
  return [...jobs.values()].filter((j) => j.status === "running").sort((a, b) => b.startedAt - a.startedAt);
}

function findRecommended(nameOrIndex: string): RecommendedModel | undefined {
  if (/^\d+$/.test(nameOrIndex)) return RECOMMENDED[Number(nameOrIndex) - 1];
  const needle = (nameOrIndex || "").toLowerCase();
  return RECOMMENDED.find((m) => m.name.toLowerCase().includes(needle));
}

export function startModelDownload(nameOrIndex: string): DownloadState {
  const model = findRecommended(nameOrIndex);
  if (!model) throw new Error(`未找到推荐模型: ${nameOrIndex}`);
  const id = randomUUID().slice(0, 12);
  const state: DownloadState = {
    id,
    kind: "hf",
    name: model.name,
    status: "running",
    percent: 0,
    received: 0,
    total: 0,
    message: "准备下载",
    startedAt: Date.now(),
  };
  jobs.set(id, state);
  void runDownload(model, state);
  return state;
}

async function runDownload(model: RecommendedModel, state: DownloadState): Promise<void> {
  const dir = modelsDir();
  const targetDir = path.join(dir, sanitizeName(model.name));
  ensureDir(targetDir);
  const partPath = path.join(targetDir, `${model.file}.part`);
  const finalPath = path.join(targetDir, model.file);
  const infoPath = path.join(targetDir, "info.json");
  const mirror = loadConfig().models?.huggingface_mirror || "";
  const url = `${mirror.replace(/\/+$/, "")}/${model.repo}/resolve/main/${model.file}`;
  try {
    saveJson(infoPath, { status: "downloading", repo: model.repo, file: model.file, started_at: state.startedAt });
    const resp = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(3600000) });
    if (!resp.ok) throw new Error(`下载失败: HTTP ${resp.status}`);
    if (!resp.body) throw new Error("响应为空");
    const total = Number(resp.headers.get("content-length") || 0);
    state.total = total;
    let received = 0;
    const counter = new Transform({
      transform(chunk, _enc, cb) {
        received += chunk.length;
        state.received = received;
        state.percent = total ? Math.min(100, Math.round((received / total) * 1000) / 10) : 0;
        state.message = total ? `下载中 ${formatSize(received)} / ${formatSize(total)}` : `下载中 ${formatSize(received)}`;
        cb(null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(resp.body as import("node:stream/web").ReadableStream), counter, fs.createWriteStream(partPath));
    fs.renameSync(partPath, finalPath);
    const size = fs.statSync(finalPath).size;
    saveJson(infoPath, { status: "completed", repo: model.repo, file: model.file, size, finished_at: Date.now() });
    state.status = "success";
    state.percent = 100;
    state.file = finalPath;
    state.message = `下载完成 ${formatSize(size)}`;
    state.finishedAt = Date.now();
  } catch (err) {
    state.status = "error";
    state.message = (err as Error).message;
    state.finishedAt = Date.now();
    saveJson(infoPath, { status: "error", repo: model.repo, file: model.file, error: state.message });
    try {
      if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
    } catch {
      /* ignore */
    }
  }
}

export function startOllamaPull(name: string): DownloadState {
  const id = randomUUID().slice(0, 12);
  const state: DownloadState = {
    id,
    kind: "ollama",
    name,
    status: "running",
    percent: 0,
    received: 0,
    total: 0,
    message: "准备拉取",
    startedAt: Date.now(),
  };
  jobs.set(id, state);
  void (async () => {
    try {
      const cfg = loadConfig();
      const provider = createProvider(cfg.ai);
      if (!("pull" in provider)) throw new Error("当前 provider 不支持拉取本地模型（请切换为 Ollama）");
      await (provider as unknown as { pull: (name: string, cb: (s: string, p: number) => void) => Promise<void> }).pull(name, (status, percent) => {
        state.message = status;
        state.percent = Math.round(percent * 10) / 10;
      });
      state.status = "success";
      state.percent = 100;
      state.message = "拉取完成";
      state.finishedAt = Date.now();
    } catch (err) {
      state.status = "error";
      state.message = (err as Error).message;
      state.finishedAt = Date.now();
    }
  })();
  return state;
}

export function cleanupJobs(olderThanMs = 30 * 60 * 1000): void {
  const now = Date.now();
  for (const [id, job] of jobs) {
    if (job.status !== "running" && job.finishedAt && now - job.finishedAt > olderThanMs) jobs.delete(id);
  }
}
