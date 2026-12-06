import fs from "node:fs";
import path from "node:path";
import AdmZip from "adm-zip";
import { DATA_DIR, ensureDir, formatSize, loadJson, saveJson } from "../config.js";

const BACKUP_ROOT = path.join(DATA_DIR, "backups");
const INDEX_FILE = path.join(BACKUP_ROOT, "backup_index.json");
let mutex = Promise.resolve();

export interface BackupEntry {
  name: string;
  source: string;
  backup_path: string;
  timestamp: string;
  size: number;
  sizeText: string;
  files_count: number;
}

interface BackupIndex {
  backups: Array<Omit<BackupEntry, "sizeText">>;
}

function loadIndex(): BackupIndex {
  const data = loadJson<BackupIndex>(INDEX_FILE, { backups: [] });
  if (!Array.isArray(data.backups)) data.backups = [];
  return data;
}

export function listBackups(): BackupEntry[] {
  const data = loadIndex();
  return [...data.backups]
    .reverse()
    .map((b) => ({ ...b, sizeText: formatSize(b.size) }));
}

export function backupDirectory(sourcePath: string, name?: string): BackupEntry {
  const source = path.resolve(sourcePath);
  if (!fs.existsSync(source)) throw new Error(`路径不存在: ${source}`);
  if (!fs.statSync(source).isDirectory()) throw new Error(`请指定目录而非文件: ${source}`);
  ensureDir(BACKUP_ROOT);
  const baseName = name?.trim() || path.basename(source);
  const timestamp = new Date()
    .toISOString()
    .replace(/[-:T]/g, "")
    .replace(/\.\d+Z$/, "");
  const zipPath = path.join(BACKUP_ROOT, `${baseName}_${timestamp}.zip`);
  const zip = new AdmZip();
  zip.addLocalFolder(source, path.basename(source));
  zip.writeZip(zipPath);
  const size = fs.statSync(zipPath).size;
  const entry = {
    name: baseName,
    source,
    backup_path: zipPath,
    timestamp,
    size,
    files_count: countFiles(source),
  };
  const index = loadIndex();
  index.backups.push(entry);
  saveJson(INDEX_FILE, index);
  return { ...entry, sizeText: formatSize(size) };
}

function countFiles(dir: string): number {
  let count = 0;
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop() as string;
    let dirents: fs.Dirent[];
    try {
      dirents = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const d of dirents) {
      if (d.isDirectory()) stack.push(path.join(current, d.name));
      else count += 1;
    }
  }
  return count;
}

export function restoreBackup(indexOrPath: number | string, dest?: string): { extracted: number; dest: string; skipped: number } {
  let zipPath = "";
  let source = "";
  if (typeof indexOrPath === "number") {
    const data = loadIndex();
    const entry = data.backups[indexOrPath - 1];
    if (!entry) throw new Error("无效的备份编号");
    zipPath = entry.backup_path;
    source = entry.source;
  } else {
    zipPath = indexOrPath;
  }
  if (!fs.existsSync(zipPath)) throw new Error(`备份文件不存在: ${zipPath}`);
  const destPath = path.resolve(dest || source || ".");
  ensureDir(destPath);
  const zip = new AdmZip(zipPath);
  const entries = zip.getEntries();
  let extracted = 0;
  let skipped = 0;
  for (const entry of entries) {
    const target = path.resolve(destPath, entry.entryName);
    const rel = path.relative(destPath, target);
    if (rel.startsWith("..") || path.isAbsolute(rel)) {
      skipped += 1;
      continue;
    }
    if (entry.isDirectory) {
      fs.mkdirSync(target, { recursive: true });
      continue;
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, entry.getData());
    extracted += 1;
    if (extracted % 200 === 0) {
      // yield to keep the event loop responsive for large archives
      void Promise.resolve();
    }
  }
  return { extracted, dest: destPath, skipped };
}

export function deleteBackup(index: number): boolean {
  const data = loadIndex();
  if (index < 1 || index > data.backups.length) return false;
  const entry = data.backups.splice(index - 1, 1)[0];
  saveJson(INDEX_FILE, data);
  try {
    if (fs.existsSync(entry.backup_path)) fs.unlinkSync(entry.backup_path);
  } catch {
    /* ignore */
  }
  return true;
}
