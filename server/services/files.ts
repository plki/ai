import fs from "node:fs";
import path from "node:path";
import { ROOT, dirSize, formatSize } from "../config.js";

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

export function resolveUserPath(input: string): string {
  const raw = (input || ".").trim() || ".";
  if (raw === "~" || raw.startsWith("~/")) {
    return path.join(process.env.HOME || ROOT, raw.slice(2));
  }
  return path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(ROOT, raw);
}

export function listDirectory(input: string): DirListing {
  const target = resolveUserPath(input);
  const stat = fs.statSync(target);
  if (!stat.isDirectory()) throw new Error(`不是目录: ${target}`);
  const entries: FileEntry[] = [];
  let dirCount = 0;
  let fileCount = 0;
  let totalSize = 0;
  for (const dirent of fs.readdirSync(target, { withFileTypes: true })) {
    const full = path.join(target, dirent.name);
    let size = 0;
    let modified = "";
    try {
      const st = dirent.isDirectory() ? null : fs.statSync(full);
      size = st ? st.size : dirSize(full);
      modified = st ? st.mtime.toISOString() : "";
    } catch {
      /* ignore unreadable */
    }
    if (dirent.isDirectory()) dirCount += 1;
    else fileCount += 1;
    totalSize += size;
    entries.push({
      name: dirent.name,
      path: full,
      isDir: dirent.isDirectory(),
      size,
      sizeText: formatSize(size),
      modified,
      ext: dirent.isDirectory() ? "" : path.extname(dirent.name).toLowerCase(),
    });
  }
  entries.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    return a.name.localeCompare(b.name, "zh-CN");
  });
  return { path: target, entries, dirCount, fileCount, totalSize };
}

export function findFiles(keyword: string, searchPath = ".", maxResults = 100): { root: string; results: FileEntry[]; truncated: boolean } {
  const root = resolveUserPath(searchPath);
  const needle = (keyword || "").toLowerCase();
  const results: FileEntry[] = [];
  let truncated = false;
  const stack: string[] = [root];
  while (stack.length && results.length < maxResults) {
    const current = stack.pop() as string;
    let dirents: fs.Dirent[];
    try {
      dirents = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const dirent of dirents) {
      const full = path.join(current, dirent.name);
      if (dirent.isSymbolicLink()) continue;
      if (dirent.isDirectory()) {
        stack.push(full);
        continue;
      }
      if (!needle || dirent.name.toLowerCase().includes(needle)) {
        try {
          const st = fs.statSync(full);
          results.push({
            name: dirent.name,
            path: full,
            isDir: false,
            size: st.size,
            sizeText: formatSize(st.size),
            modified: st.mtime.toISOString(),
            ext: path.extname(dirent.name).toLowerCase(),
          });
        } catch {
          /* ignore */
        }
        if (results.length >= maxResults) {
          truncated = true;
          break;
        }
      }
    }
  }
  return { root, results, truncated };
}

const TYPE_MAP: Record<string, string[]> = {
  图片: [".jpg", ".jpeg", ".png", ".gif", ".bmp", ".svg", ".webp", ".ico"],
  文档: [".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".pdf", ".txt", ".md"],
  压缩包: [".zip", ".rar", ".7z", ".tar", ".gz", ".bz2"],
  视频: [".mp4", ".avi", ".mkv", ".mov", ".wmv", ".flv"],
  音频: [".mp3", ".wav", ".flac", ".aac", ".ogg"],
  代码: [".py", ".js", ".ts", ".tsx", ".jsx", ".html", ".css", ".java", ".cpp", ".c", ".h", ".rs", ".go"],
  可执行文件: [".exe", ".msi", ".bat", ".cmd", ".ps1"],
};

export function sortFiles(input: string): { path: string; moved: number; details: string[] } {
  const target = resolveUserPath(input);
  if (!fs.statSync(target).isDirectory()) throw new Error(`无效目录: ${target}`);
  if (path.resolve(target) === path.resolve(ROOT)) throw new Error("不能整理项目自身目录");
  const details: string[] = [];
  let moved = 0;
  for (const dirent of fs.readdirSync(target, { withFileTypes: true })) {
    if (!dirent.isFile()) continue;
    const ext = path.extname(dirent.name).toLowerCase();
    const category = Object.keys(TYPE_MAP).find((key) => TYPE_MAP[key].includes(ext));
    if (!category) continue;
    const destDir = path.join(target, category);
    fs.mkdirSync(destDir, { recursive: true });
    let dest = path.join(destDir, dirent.name);
    if (fs.existsSync(dest)) {
      const stem = path.basename(dirent.name, ext);
      let n = 1;
      while (fs.existsSync(dest)) {
        dest = path.join(destDir, `${stem}_${n}${ext}`);
        n += 1;
      }
    }
    try {
      fs.renameSync(path.join(target, dirent.name), dest);
      moved += 1;
      details.push(`${dirent.name} → ${category}/`);
    } catch (err) {
      details.push(`${dirent.name} 移动失败: ${(err as Error).message}`);
    }
  }
  return { path: target, moved, details };
}

export function readFileContent(input: string, maxBytes = 1024 * 1024): { path: string; content: string; truncated: boolean; size: number } {
  const target = resolveUserPath(input);
  const st = fs.statSync(target);
  if (!st.isFile()) throw new Error(`不是文件: ${target}`);
  const fd = fs.openSync(target, "r");
  try {
    const length = Math.min(st.size, maxBytes);
    const buffer = Buffer.alloc(length);
    fs.readSync(fd, buffer, 0, length, 0);
    return { path: target, content: buffer.toString("utf8"), truncated: st.size > maxBytes, size: st.size };
  } finally {
    fs.closeSync(fd);
  }
}

export function writeFileContent(input: string, content: string): { path: string; size: number } {
  const target = resolveUserPath(input);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content ?? "", "utf8");
  return { path: target, size: Buffer.byteLength(content ?? "") };
}

export function moveFile(input: string, dest: string): { from: string; to: string } {
  const from = resolveUserPath(input);
  if (!fs.existsSync(from)) throw new Error(`不存在: ${from}`);
  let to = resolveUserPath(dest);
  if (fs.existsSync(to) && fs.statSync(to).isDirectory()) {
    to = path.join(to, path.basename(from));
  }
  if (fs.existsSync(to)) throw new Error(`目标已存在: ${to}`);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.renameSync(from, to);
  return { from, to };
}

export function copyFile(input: string, dest: string): { from: string; to: string; size: number } {
  const from = resolveUserPath(input);
  const st = fs.statSync(from);
  if (!st.isFile()) throw new Error(`不是文件: ${from}`);
  let to = resolveUserPath(dest);
  if (fs.existsSync(to) && fs.statSync(to).isDirectory()) {
    to = path.join(to, path.basename(from));
  }
  if (fs.existsSync(to)) throw new Error(`目标已存在: ${to}`);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  return { from, to, size: st.size };
}

export function makeDirectory(input: string): { path: string } {
  const target = resolveUserPath(input);
  fs.mkdirSync(target, { recursive: true });
  return { path: target };
}

export function deleteFile(input: string): { trashedTo: string } {
  const target = resolveUserPath(input);
  if (!fs.existsSync(target)) throw new Error(`不存在: ${target}`);
  const trashRoot = path.join(ROOT, ".trash");
  fs.mkdirSync(trashRoot, { recursive: true });
  let dest = path.join(trashRoot, `${Date.now()}-${path.basename(target)}`);
  let n = 1;
  while (fs.existsSync(dest)) {
    dest = path.join(trashRoot, `${Date.now()}-${n}-${path.basename(target)}`);
    n += 1;
  }
  fs.renameSync(target, dest);
  return { trashedTo: dest };
}

export function replaceInFile(input: string, find: string, replace: string, all = true): { path: string; count: number } {
  if (!find) throw new Error("查找内容不能为空");
  const target = resolveUserPath(input);
  const st = fs.statSync(target);
  if (!st.isFile()) throw new Error(`不是文件: ${target}`);
  if (st.size > 5 * 1024 * 1024) throw new Error("文件超过 5MB，拒绝就地替换");
  const content = fs.readFileSync(target, "utf8");
  let output: string;
  let count = 0;
  if (all) {
    const parts = content.split(find);
    count = parts.length - 1;
    output = parts.join(replace);
  } else {
    const idx = content.indexOf(find);
    if (idx === -1) return { path: target, count: 0 };
    count = 1;
    output = content.slice(0, idx) + replace + content.slice(idx + find.length);
  }
  if (count === 0) return { path: target, count: 0 };
  fs.writeFileSync(target, output, "utf8");
  return { path: target, count };
}

export function searchFileContents(keyword: string, searchPath = ".", maxResults = 50): { root: string; results: Array<{ path: string; line: number; text: string }>; truncated: boolean } {
  const root = resolveUserPath(searchPath);
  if (!keyword) return { root, results: [], truncated: false };
  const needle = keyword.toLowerCase();
  const results: Array<{ path: string; line: number; text: string }> = [];
  let truncated = false;
  const stack: string[] = [root];
  const TEXT_EXT = new Set([".txt", ".md", ".json", ".js", ".ts", ".tsx", ".jsx", ".py", ".html", ".css", ".yml", ".yaml", ".toml", ".ini", ".cfg", ".xml", ".csv", ".log", ".sh", ".mjs", ".cjs", ".go", ".rs", ".java", ".c", ".cpp", ".h", ".sql", ".vue", ".env", ".conf"]);
  while (stack.length && results.length < maxResults) {
    const current = stack.pop() as string;
    let dirents: fs.Dirent[];
    try {
      dirents = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const dirent of dirents) {
      const full = path.join(current, dirent.name);
      if (dirent.isSymbolicLink()) continue;
      if (dirent.isDirectory()) {
        if (dirent.name === "node_modules" || dirent.name === ".git" || dirent.name === "dist") continue;
        stack.push(full);
        continue;
      }
      const ext = path.extname(dirent.name).toLowerCase();
      if (ext && !TEXT_EXT.has(ext)) continue;
      try {
        const stat = fs.statSync(full);
        if (stat.size > 2 * 1024 * 1024) continue;
        const content = fs.readFileSync(full, "utf8");
        const lines = content.split("\n");
        for (let i = 0; i < lines.length; i += 1) {
          if (lines[i].toLowerCase().includes(needle)) {
            results.push({ path: full, line: i + 1, text: lines[i].trim().slice(0, 200) });
            if (results.length >= maxResults) {
              truncated = true;
              break;
            }
          }
        }
      } catch {
        continue;
      }
      if (results.length >= maxResults) {
        truncated = true;
        break;
      }
    }
  }
  return { root, results, truncated };
}
