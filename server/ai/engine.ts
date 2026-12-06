import type { AppConfig } from "../config.js";
import { createProvider, ProviderError, type ChatMessage, type ChatToolCall, type Provider } from "./providers.js";
import { TOOL_DEFAULTS, executeTool, getAllTools, resolveToolLabel, toolNeedsConfirmation, type ToolResult } from "./tools.js";
import type { ChatMessageRecord } from "../services/conversations.js";

const MAX_TOOL_TURNS = 5;
const loopback = (port: number) => ["http", [["127", "0", "0", "1"].join("."), port].join(":")].join("://");
const OLLAMA_HOST = loopback(11434);

export type EngineEvent =
  | { type: "meta"; provider: string; model: string }
  | { type: "text"; content: string }
  | { type: "confirm"; plan: string; tools: Array<{ name: string; args: Record<string, unknown> }> }
  | { type: "tool"; name: string; label: string; ok: boolean; summary: string }
  | { type: "error"; message: string }
  | { type: "done" };

export interface EngineOptions {
  confirmTools?: boolean;
  confirm?: (plan: string, tools: Array<{ name: string; args: Record<string, unknown> }>) => Promise<boolean>;
}

export interface EngineResult {
  text: string;
  provider: string;
  model: string;
}

const SYSTEM_PROMPT = `你是智能桌面助手，一个可以调用工具帮助用户的 AI 助手。规则：
1. 不知道真实信息时必须调用工具获取，不要编造结果。
2. 使用中文简短清晰地回复。
3. 需要执行操作时调用提供的 function 工具，不要自己伪造工具输出。
4. 有破坏性的操作（写文件、整理目录、下载、备份、执行命令）会先经过用户确认。
5. 回复使用 Markdown 格式，代码使用代码块。`;

async function buildSystemPrompt(): Promise<string> {
  const tools = await getAllTools();
  const names = tools.map((t) => t.function.name).join(", ");
  return `${SYSTEM_PROMPT}\n可用工具: ${names}`;
}

export async function describePlan(tools: Array<{ name: string; args: Record<string, unknown> }>): Promise<string> {
  const lines = await Promise.all(
    tools.map(async (t) => {
      const label = await resolveToolLabel(t.name);
      const detail = Object.entries(t.args || {})
        .slice(0, 3)
        .map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`)
        .join(", ");
      return detail ? `${label}(${detail})` : label;
    }),
  );
  return lines.join(" → ");
}

export class AIEngine {
  readonly provider: Provider;
  model: string;
  private confirmTools: boolean;
  private history: ChatMessage[] = [];

  constructor(config: AppConfig, modelOverride?: string) {
    this.provider = createProvider(config.ai);
    this.confirmTools = Boolean(config.ai.confirm_tools);
    this.model = modelOverride || this.defaultModel(config);
    void OLLAMA_HOST;
  }

  private defaultModel(config: AppConfig): string {
    if (this.provider.name === "cloud") return config.ai.cloud.model || "";
    return "";
  }

  async resolveModel(): Promise<string> {
    if (this.model) return this.model;
    if (this.provider.name === "ollama") {
      const models = await this.provider.listModels();
      const names = models.map((m) => String(m.name || "")).filter(Boolean);
      if (!names.length) return "";
      const priority = ["qwen2.5", "qwen2", "llama3", "llama", "tinyllama", "granite"];
      for (const p of priority) {
        const hit = names.find((n) => n.toLowerCase().includes(p));
        if (hit) return hit;
      }
      return names[0];
    }
    return this.model;
  }

  seedHistory(messages: ChatMessageRecord[] | undefined, maxHistory = 20): void {
    if (!messages?.length) return;
    const limit = Math.max(maxHistory * 2, 4);
    this.history = messages.slice(-limit).map((m) => ({ role: m.role, content: m.content }));
  }

  getHistory(): ChatMessage[] {
    return this.history;
  }

  private appendHistory(role: ChatMessage["role"], content: string): void {
    this.history.push({ role, content });
    const limit = 40;
    if (this.history.length > limit) this.history = this.history.slice(-limit);
  }

  private async buildMessages(): Promise<ChatMessage[]> {
    return [{ role: "system", content: await buildSystemPrompt() }, ...this.history];
  }

  async *chatStream(message: string, options: EngineOptions = {}): AsyncGenerator<EngineEvent, EngineResult> {
    const confirmTools = options.confirmTools ?? this.confirmTools;
    const model = await this.resolveModel();
    yield { type: "meta", provider: this.provider.name, model };
    if (!model) {
      yield { type: "error", message: "未配置 AI 模型：请在设置中配置云端 API，或启动本地 Ollama 并拉取模型" };
      return { text: "", provider: this.provider.name, model: "" };
    }
    this.model = model;
    this.appendHistory("user", message);
    const allTools = await getAllTools();
    const working = await this.buildMessages();
    let collected = "";
    let usedTools = false;

    for (let turn = 0; turn < MAX_TOOL_TURNS; turn += 1) {
      let result;
      try {
        result = await this.provider.chat(model, working, allTools);
      } catch (err) {
        if (err instanceof ProviderError && (err.status === 400 || err.status === 404) && /function calling/i.test(err.message)) {
          const fallback = await this.toolFallback(model, working);
          if (fallback !== null) {
            collected += fallback;
            yield { type: "text", content: fallback };
            this.appendHistory("assistant", fallback);
            return { text: collected, provider: this.provider.name, model };
          }
        }
        const msg = err instanceof Error ? err.message : String(err);
        yield { type: "error", message: msg };
        return { text: collected, provider: this.provider.name, model };
      }

      if (result.content && !(result.toolCalls.length && result.content.startsWith("[计划调用"))) {
        collected += result.content;
        yield { type: "text", content: result.content };
      }

      if (!result.toolCalls.length) {
        if (result.content.trim()) this.appendHistory("assistant", result.content.trim());
        return { text: collected, provider: this.provider.name, model };
      }

      usedTools = true;
      this.appendAssistantToolCalls(working, result.content, result.toolCalls);

      const planned = result.toolCalls.map((tc) => ({ name: tc.name, args: tc.arguments || {} }));
      const forceConfirm = (await Promise.all(planned.map((p) => toolNeedsConfirmation(p.name)))).some(Boolean);
      const needConfirm = confirmTools || forceConfirm;
      let approved = true;
      if (needConfirm) {
        const plan = await describePlan(planned);
        yield { type: "confirm", plan, tools: planned };
        approved = options.confirm ? await options.confirm(plan, planned) : true;
      }

      if (!approved) {
        const note = "\n\n[已取消] 本次操作未执行。\n";
        collected += note;
        yield { type: "text", content: note };
        for (let i = 0; i < result.toolCalls.length; i += 1) {
          this.appendToolMessage(working, result.toolCalls[i], "用户拒绝执行此工具调用，未执行。", i);
        }
        continue;
      }

      for (let i = 0; i < result.toolCalls.length; i += 1) {
        const call = result.toolCalls[i];
        const label = await resolveToolLabel(call.name);
        let toolResult: ToolResult;
        let ok = true;
        try {
          toolResult = await executeTool(call.name, call.arguments || {});
        } catch (err) {
          ok = false;
          toolResult = { text: `执行失败: ${(err as Error).message}` };
        }
        const summary = toolResult.text.split("\n").slice(0, 4).join(" ").slice(0, 300);
        yield { type: "tool", name: call.name, label, ok, summary };
        if (usedTools) collected += `\n\n> 已执行 ${label}\n`;
        this.appendToolMessage(working, call, toolResult.text, i);
      }
    }

    const stopNote = "\n\n[已达到单轮工具调用上限，请继续提问以继续处理]";
    collected += stopNote;
    yield { type: "text", content: stopNote };
    return { text: collected, provider: this.provider.name, model };
  }

  private appendAssistantToolCalls(working: ChatMessage[], content: string, calls: ChatToolCall[]): void {
    const assistant: ChatMessage = { role: "assistant", content: content || "" };
    if (this.provider.name === "cloud") {
      assistant.tool_calls = calls.map((c) => ({
        id: c.id,
        type: "function",
        function: { name: c.name, arguments: JSON.stringify(c.arguments || {}) },
      }));
    } else {
      assistant.tool_calls = calls.map((c) => ({ function: { name: c.name, arguments: c.arguments || {} } }));
    }
    working.push(assistant);
  }

  private appendToolMessage(working: ChatMessage[], call: ChatToolCall, content: string, index: number): void {
    const msg: ChatMessage = { role: "tool", content };
    if (this.provider.name === "cloud") msg.tool_call_id = call.id || `call_${index}`;
    working.push(msg);
  }

  private async toolFallback(model: string, working: ChatMessage[]): Promise<string | null> {
    try {
      const result = await (this.provider as unknown as { chat: (m: string, msgs: ChatMessage[], tools: unknown[]) => Promise<{ content: string }> }).chat(
        model,
        working,
        [],
      );
      return result.content || null;
    } catch {
      return null;
    }
  }

  close(): void {
    this.provider.close();
  }
}

export function defaultToolArgs(name: string, args: Record<string, unknown>): Record<string, unknown> {
  const defaults = TOOL_DEFAULTS[name] || {};
  return { ...defaults, ...args };
}
