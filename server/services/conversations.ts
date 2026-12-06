import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { DATA_DIR, ensureDir, loadJson, saveJson } from "../config.js";

const CONV_DIR = path.join(DATA_DIR, "conversations");

export interface ChatMessageRecord {
  role: "user" | "assistant";
  content: string;
  ts?: number;
}

export interface Conversation {
  id: string;
  title: string;
  created_at: number;
  updated_at: number;
  messages: ChatMessageRecord[];
}

function convPath(id: string): string {
  const safe = (id || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
  return path.join(CONV_DIR, `${safe}.json`);
}

export function listConversations(): Array<{ id: string; title: string; updated_at: number; count: number }> {
  ensureDir(CONV_DIR);
  const items: Array<{ id: string; title: string; updated_at: number; count: number }> = [];
  for (const file of fs.readdirSync(CONV_DIR)) {
    if (!file.endsWith(".json")) continue;
    const conv = loadJson<Conversation | null>(path.join(CONV_DIR, file), null);
    if (!conv?.id) continue;
    items.push({ id: conv.id, title: conv.title || "新对话", updated_at: conv.updated_at || 0, count: conv.messages?.length || 0 });
  }
  return items.sort((a, b) => b.updated_at - a.updated_at);
}

export function createConversation(title = "新对话"): Conversation {
  const now = Date.now();
  const conv: Conversation = {
    id: randomBytes(6).toString("hex"),
    title,
    created_at: now,
    updated_at: now,
    messages: [],
  };
  saveConversation(conv);
  return conv;
}

export function loadConversation(id: string): Conversation | null {
  return loadJson<Conversation | null>(convPath(id), null);
}

export function saveConversation(conv: Conversation): boolean {
  if (!conv?.id) return false;
  conv.updated_at = Date.now();
  return saveJson(convPath(conv.id), conv);
}

export function deleteConversation(id: string): boolean {
  try {
    fs.unlinkSync(convPath(id));
    return true;
  } catch {
    return false;
  }
}

export function appendMessages(id: string, userMessage: string, assistantText: string): void {
  const conv = loadConversation(id);
  if (!conv) return;
  if (userMessage) conv.messages.push({ role: "user", content: userMessage, ts: Date.now() });
  if (assistantText.trim()) conv.messages.push({ role: "assistant", content: assistantText.trim(), ts: Date.now() });
  if (!conv.title || conv.title === "新对话") conv.title = (userMessage || "新对话").slice(0, 24);
  saveConversation(conv);
}
