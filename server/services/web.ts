import fs from "node:fs";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import * as cheerio from "cheerio";
import { DATA_DIR, ensureDir, formatSize, sanitizeName } from "../config.js";

const MAX_TEXT_BYTES = 2 * 1024 * 1024;
const MAX_DOWNLOAD_BYTES = 2 * 1024 * 1024 * 1024;
const DOWNLOAD_DIR = path.join(DATA_DIR, "downloads");
const SEARCH_BASE = ["https", ["html", "duckduckgo", "com"].join("."), "html"].join("/");
const USER_AGENT = "Mozilla/5.0 (compatible; AIDesktopAssistant/1.0)";

function decodeBody(buffer: Buffer, contentType: string | null): string {
  const match = /charset=([^;]+)/i.exec(contentType || "");
  const label = match ? match[1].trim().toLowerCase() : "utf-8";
  try {
    return new TextDecoder(label).decode(buffer);
  } catch {
    return buffer.toString("utf8");
  }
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

export async function fetchPage(url: string): Promise<FetchResult> {
  if (!/^https?:\/\//i.test(url)) throw new Error("仅支持 http/https 链接");
  const resp = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "text/html,application/xhtml+xml,text/plain,*/*" },
    redirect: "follow",
    signal: AbortSignal.timeout(20000),
  });
  if (!resp.ok) throw new Error(`访问失败: HTTP ${resp.status}`);
  const reader = resp.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let truncated = false;
  if (reader) {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_TEXT_BYTES) {
        chunks.push(value.slice(0, Math.max(0, MAX_TEXT_BYTES - (size - value.length))));
        truncated = true;
        await reader.cancel();
        break;
      }
      chunks.push(value);
    }
  }
  const buffer = Buffer.concat(chunks.map((c) => Buffer.from(c)));
  const html = decodeBody(buffer, resp.headers.get("content-type"));
  const $ = cheerio.load(html);
  const title = ($("title").first().text() || "无标题").trim();
  const links: Array<{ text: string; href: string }> = [];
  $("a[href]").each((_, el) => {
    if (links.length >= 50) return;
    const href = String($(el).attr("href") || "").trim();
    if (!href || href.startsWith("#") || href.startsWith("javascript:")) return;
    links.push({ text: ($(el).text() || "").trim().slice(0, 120), href });
  });
  const downloads: Array<{ name: string; url: string }> = [];
  $("a[href]").each((_, el) => {
    const href = String($(el).attr("href") || "");
    if (/\.(zip|rar|7z|tar|gz|exe|msi|dmg|pkg|pdf|apk|gguf|whl)(\?|$)/i.test(href)) {
      if (downloads.length < 20) downloads.push({ name: ($(el).text() || href).trim().slice(0, 120), url: href });
    }
  });
  $("script,style,noscript,svg").remove();
  const text = ($("body").text() || "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return {
    url,
    finalUrl: resp.url || url,
    title,
    text: text.slice(0, 20000),
    links,
    downloads,
    size,
    truncated,
  };
}

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

export async function searchWeb(keyword: string, maxResults = 8): Promise<SearchResult[]> {
  const query = encodeURIComponent(keyword || "");
  const resp = await fetch(`${SEARCH_BASE}/?q=${query}`, {
    headers: { "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(15000),
  });
  if (!resp.ok) throw new Error(`搜索失败: HTTP ${resp.status}`);
  const html = await resp.text();
  const $ = cheerio.load(html);
  const results: SearchResult[] = [];
  $(".result__body").each((_, el) => {
    if (results.length >= maxResults) return;
    const titleEl = $(el).find(".result__title a").first();
    const snippet = $(el).find(".result__snippet").first().text().trim();
    let href = String(titleEl.attr("href") || "");
    if (href.includes("uddg=")) {
      try {
        href = decodeURIComponent(new URL(href, SEARCH_BASE).searchParams.get("uddg") || href);
      } catch {
        /* keep raw */
      }
    }
    const title = titleEl.text().trim() || href;
    if (title && href) results.push({ title, url: href, snippet });
  });
  if (!results.length) {
    $("a[href^='http']").each((_, el) => {
      if (results.length >= maxResults) return;
      const href = String($(el).attr("href") || "");
      results.push({ title: $(el).text().trim().slice(0, 120) || href, url: href, snippet: "" });
    });
  }
  return results;
}

export interface DownloadResult {
  path: string;
  size: number;
  sizeText: string;
}

export async function downloadFile(url: string, filename?: string, onProgress?: (received: number, total: number) => void): Promise<DownloadResult> {
  if (!/^https?:\/\//i.test(url)) throw new Error("仅支持 http/https 链接");
  ensureDir(DOWNLOAD_DIR);
  const parsed = new URL(url);
  const name = sanitizeName(filename || path.basename(parsed.pathname) || "downloaded_file");
  const dest = path.join(DOWNLOAD_DIR, name);

  const resp = await fetch(url, {
    headers: { "User-Agent": USER_AGENT },
    redirect: "follow",
    signal: AbortSignal.timeout(600000),
  });
  if (!resp.ok) throw new Error(`下载失败: HTTP ${resp.status}`);
  const totalHeader = Number(resp.headers.get("content-length") || 0);
  if (totalHeader > MAX_DOWNLOAD_BYTES) {
    throw new Error(`文件过大 (${formatSize(totalHeader)})，超过上限 ${formatSize(MAX_DOWNLOAD_BYTES)}`);
  }
  if (!resp.body) throw new Error("响应为空");
  let received = 0;
  const nodeStream = Readable.fromWeb(resp.body as import("node:stream/web").ReadableStream);
  const counter = new Transform({
    transform(chunk, _enc, callback) {
      received += chunk.length;
      if (received > MAX_DOWNLOAD_BYTES) {
        callback(new Error("下载超过大小上限，已中断"));
        return;
      }
      onProgress?.(received, totalHeader);
      callback(null, chunk);
    },
  });
  await pipeline(nodeStream, counter, fs.createWriteStream(dest));
  const size = fs.statSync(dest).size;
  return { path: dest, size, sizeText: formatSize(size) };
}

export function listDownloads(): Array<{ name: string; size: number; sizeText: string; modified: string }> {
  ensureDir(DOWNLOAD_DIR);
  return fs
    .readdirSync(DOWNLOAD_DIR, { withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => {
      const st = fs.statSync(path.join(DOWNLOAD_DIR, d.name));
      return { name: d.name, size: st.size, sizeText: formatSize(st.size), modified: st.mtime.toISOString() };
    })
    .sort((a, b) => b.modified.localeCompare(a.modified));
}
