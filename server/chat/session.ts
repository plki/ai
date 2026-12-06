import { randomBytes } from "node:crypto";
import type { AppConfig } from "../config.js";
import { loadConfig } from "../config.js";
import { AIEngine, type EngineEvent } from "../ai/engine.js";
import { appendMessages } from "../services/conversations.js";
import { createLogger } from "../logger.js";

const log = createLogger("chat");

export interface ServerEvent {
  type: "meta" | "text" | "confirm" | "tool" | "error" | "done";
  [key: string]: unknown;
}

class AsyncQueue<T> {
  private buffer: T[] = [];
  private waiters: Array<(value: T | null) => void> = [];
  private closed = false;

  push(item: T): void {
    if (this.closed) return;
    const waiter = this.waiters.shift();
    if (waiter) waiter(item);
    else this.buffer.push(item);
  }

  close(): void {
    this.closed = true;
    for (const waiter of this.waiters.splice(0)) waiter(null);
  }

  async next(): Promise<T | null> {
    if (this.buffer.length) return this.buffer.shift() as T;
    if (this.closed) return null;
    return new Promise((resolve) => this.waiters.push(resolve));
  }
}

export class ChatSession {
  readonly id: string;
  readonly conversationId: string;
  readonly userMessage: string;
  private engine: AIEngine;
  private queue = new AsyncQueue<ServerEvent>();
  private confirmResolver: ((approved: boolean) => void) | null = null;
  private confirmTimer: NodeJS.Timeout | null = null;
  private stopped = false;
  private collected = "";
  private startedAt = Date.now();
  running = true;

  constructor(params: { conversationId: string; message: string; model?: string; config?: AppConfig; history?: Array<{ role: "user" | "assistant"; content: string }> }) {
    this.id = randomBytes(6).toString("hex");
    this.conversationId = params.conversationId;
    this.userMessage = params.message;
    const config = params.config || loadConfig();
    this.engine = new AIEngine(config, params.model);
    this.engine.seedHistory(params.history, config.ai.max_history);
    this.start();
  }

  private start(): void {
    void this.run().catch((err) => {
      log.error("会话线程异常", err);
      this.queue.push({ type: "error", message: (err as Error).message });
    });
  }

  private async run(): Promise<void> {
    try {
      const generator = this.engine.chatStream(this.userMessage, {
        confirmTools: loadConfig().ai.confirm_tools,
        confirm: (plan, tools) =>
          new Promise<boolean>((resolve) => {
            if (this.stopped) {
              resolve(false);
              return;
            }
            this.confirmResolver = resolve;
            this.clearConfirmTimer();
            this.confirmTimer = setTimeout(() => this.confirm(false), 5 * 60 * 1000);
            this.queue.push({ type: "confirm", plan, tools });
          }),
      });
      for await (const event of generator) {
        if (this.stopped) break;
        if (event.type === "text") this.collected += event.content;
        if (event.type === "done") continue;
        this.queue.push(event as ServerEvent);
      }
    } catch (err) {
      this.queue.push({ type: "error", message: (err as Error).message });
    } finally {
      this.clearConfirmTimer();
      this.running = false;
      if (this.conversationId) {
        try {
          appendMessages(this.conversationId, this.userMessage, this.collected);
        } catch (err) {
          log.warn("保存会话失败", err);
        }
      }
      this.queue.push({ type: "done" });
      this.queue.close();
      try {
        this.engine.close();
      } catch {
        /* ignore */
      }
    }
  }

  async *stream(): AsyncGenerator<ServerEvent> {
    for (;;) {
      const event = await this.queue.next();
      if (event === null) return;
      yield event;
      if (event.type === "done") return;
    }
  }

  private clearConfirmTimer(): void {
    if (this.confirmTimer) {
      clearTimeout(this.confirmTimer);
      this.confirmTimer = null;
    }
  }

  confirm(approved: boolean): void {
    this.clearConfirmTimer();
    if (this.confirmResolver) {
      const resolve = this.confirmResolver;
      this.confirmResolver = null;
      resolve(approved);
    }
  }

  stop(): void {
    this.stopped = true;
    this.clearConfirmTimer();
    if (this.confirmResolver) {
      const resolve = this.confirmResolver;
      this.confirmResolver = null;
      resolve(false);
    }
    try {
      this.engine.close();
    } catch {
      /* ignore */
    }
  }

  get ageMs(): number {
    return Date.now() - this.startedAt;
  }
}

const sessions = new Map<string, ChatSession>();

export function createSession(params: ConstructorParameters<typeof ChatSession>[0]): ChatSession {
  cleanupSessions();
  const session = new ChatSession(params);
  sessions.set(session.id, session);
  return session;
}

export function getSession(id: string): ChatSession | undefined {
  return sessions.get(id);
}

export function removeSession(id: string): void {
  const session = sessions.get(id);
  if (session) session.stop();
  sessions.delete(id);
}

export function cleanupSessions(maxIdleMs = 30 * 60 * 1000): void {
  const now = Date.now();
  for (const [id, session] of sessions) {
    if (!session.running && session.ageMs > maxIdleMs) {
      sessions.delete(id);
    }
  }
}
