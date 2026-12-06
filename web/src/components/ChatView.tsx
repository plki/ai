import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bot, Check, History, Loader2, Plus, Send, Square, Trash2, User, Wrench, X } from "lucide-react";
import { api } from "../api";
import type { ConversationSummary, Status, StreamEvent } from "../types";
import Markdown from "./Markdown";

interface ToolNote {
  label: string;
  ok: boolean;
  summary: string;
}

interface UiMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  tools?: ToolNote[];
  streaming?: boolean;
  error?: boolean;
}

const uid = () => Math.random().toString(36).slice(2, 10);

function formatTime(ts: number): string {
  if (!ts) return "";
  const d = new Date(ts);
  return d.toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export default function ChatView({ status }: { status: Status | null }) {
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [pending, setPending] = useState<{ plan: string; tools: Array<{ name: string; args: Record<string, unknown> }> } | null>(null);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [convOpen, setConvOpen] = useState(false);
  const esRef = useRef<EventSource | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const streamTextRef = useRef<{ id: string | null }>({ id: null });

  const refreshConversations = useCallback(async () => {
    try {
      const res = await api.conversations();
      setConversations(res.conversations);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    void refreshConversations();
  }, [refreshConversations]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, pending]);

  const patchAssistant = useCallback((updater: (msg: UiMessage) => UiMessage) => {
    setMessages((prev) => {
      const index = [...prev].reverse().findIndex((m) => m.role === "assistant" && m.streaming);
      if (index === -1) return prev;
      const realIndex = prev.length - 1 - index;
      const next = [...prev];
      next[realIndex] = updater(next[realIndex]);
      return next;
    });
  }, []);

  const closeStream = useCallback(() => {
    if (esRef.current) {
      esRef.current.close();
      esRef.current = null;
    }
  }, []);

  const handleEvent = useCallback(
    (event: StreamEvent) => {
      switch (event.type) {
        case "text":
          patchAssistant((m) => ({ ...m, content: m.content + (event.content || "") }));
          break;
        case "tool":
          patchAssistant((m) => ({
            ...m,
            tools: [...(m.tools || []), { label: event.label || event.name || "工具", ok: Boolean(event.ok), summary: event.summary || "" }],
          }));
          break;
        case "confirm":
          setPending({ plan: event.plan || "", tools: event.tools || [] });
          break;
        case "error":
          patchAssistant((m) => ({ ...m, content: m.content + `\n\n> 错误：${event.message || "未知错误"}`, error: true, streaming: false }));
          break;
        case "done":
          patchAssistant((m) => ({ ...m, streaming: false }));
          closeStream();
          setSending(false);
          setPending(null);
          setSessionId(null);
          void refreshConversations();
          break;
        default:
          break;
      }
    },
    [closeStream, patchAssistant, refreshConversations],
  );

  useEffect(() => () => closeStream(), [closeStream]);

  const openConversation = async (id: string) => {
    if (sending) return;
    setConvOpen(false);
    setActiveId(id);
    setPending(null);
    setLoadingMessages(true);
    try {
      const res = await api.conversation(id);
      setMessages(
        res.conversation.messages.map((m) => ({ id: uid(), role: m.role, content: m.content })),
      );
    } catch {
      setMessages([]);
    } finally {
      setLoadingMessages(false);
    }
  };

  const newConversation = async () => {
    if (sending) return;
    setConvOpen(false);
    try {
      const res = await api.createConversation();
      setActiveId(res.conversation.id);
      setMessages([]);
      setPending(null);
      await refreshConversations();
    } catch {
      /* ignore */
    }
  };

  const send = async () => {
    const text = input.trim();
    if (!text || sending) return;
    setInput("");
    setSending(true);
    setPending(null);
    setMessages((prev) => [
      ...prev,
      { id: uid(), role: "user", content: text },
      { id: uid(), role: "assistant", content: "", streaming: true },
    ]);
    try {
      const res = await api.chat({ message: text, conversation_id: activeId || undefined });
      setActiveId(res.conversation_id);
      setSessionId(res.session_id);
      const es = new EventSource(`/api/stream/${res.session_id}`);
      esRef.current = es;
      es.onmessage = (evt) => {
        try {
          handleEvent(JSON.parse(evt.data) as StreamEvent);
        } catch {
          /* ignore malformed */
        }
      };
      es.onerror = () => {
        closeStream();
        patchAssistant((m) => ({ ...m, streaming: false }));
        setSending(false);
      };
    } catch (err) {
      setMessages((prev) => {
        const next = [...prev];
        const last = next[next.length - 1];
        if (last?.role === "assistant") {
          next[next.length - 1] = { ...last, content: (err as Error).message, streaming: false, error: true };
        }
        return next;
      });
      setSending(false);
    }
  };

  const approve = async (approved: boolean) => {
    if (!sessionId) return;
    setPending(null);
    try {
      await api.confirm(sessionId, approved);
    } catch {
      /* ignore */
    }
  };

  const stop = async () => {
    if (!sessionId) return;
    try {
      await api.stop(sessionId);
    } catch {
      /* ignore */
    }
    closeStream();
    patchAssistant((m) => ({ ...m, streaming: false }));
    setSending(false);
    setPending(null);
    setSessionId(null);
    void refreshConversations();
  };

  const deleteConversation = async (id: string, ev: React.MouseEvent) => {
    ev.stopPropagation();
    if (sending) return;
    try {
      await api.deleteConversation(id);
      if (activeId === id) {
        setActiveId(null);
        setMessages([]);
      }
      await refreshConversations();
    } catch {
      /* ignore */
    }
  };

  const statusChip = useMemo(() => {
    if (!status) return "连接中...";
    const model = status.model || "未配置模型";
    return `${status.provider === "cloud" ? "云端" : "本地"} · ${model}`;
  }, [status]);

  return (
    <div className="view chat-view">
      <header className="view-header chat-page-head">
        <div className="chat-heading">
          <button className="icon-btn conv-toggle" aria-label="打开对话列表" onClick={() => setConvOpen(true)}>
            <History size={17} />
          </button>
          <div>
            <h2>AI 对话</h2>
            <p className="muted small">{statusChip}</p>
          </div>
        </div>
        <div className="row gap">
          {status && !status.cloud_ready && status.provider === "ollama" && (
            <span className="tag warn">本地模式</span>
          )}
          <button className="btn primary" onClick={() => void newConversation()} disabled={sending}>
            <Plus size={16} /> 新建对话
          </button>
        </div>
      </header>

      <div className={`chat-shell ${convOpen ? "conv-open" : ""}`}>
        <button className="conv-backdrop" aria-label="关闭对话列表" onClick={() => setConvOpen(false)} />
        <aside className="conv-panel">
          <div className="conv-head">
            <span>对话历史</span>
            <button className="icon-btn conv-close" aria-label="关闭对话列表" onClick={() => setConvOpen(false)}>
              <X size={16} />
            </button>
          </div>
          <div className="conv-list">
          {conversations.length === 0 && <div className="muted small pad">还没有对话</div>}
          {conversations.map((c) => (
            <div
              key={c.id}
              className={`conv-item ${c.id === activeId ? "active" : ""}`}
              onClick={() => void openConversation(c.id)}
            >
              <div className="conv-title">{c.title}</div>
              <div className="conv-meta">
                <span>{formatTime(c.updated_at)}</span>
                <button className="icon-btn danger" title="删除" onClick={(ev) => void deleteConversation(c.id, ev)}>
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      </aside>

        <section className="chat-main">
          <div className="chat-scroll">
          {loadingMessages && <div className="center muted"><Loader2 className="spin" size={18} /> 加载中...</div>}
          {!loadingMessages && messages.length === 0 && (
            <div className="empty-state">
              <Bot size={42} />
              <h3>你好，我是智能桌面助手</h3>
              <p>可以让我查看系统信息、整理文件、搜索网页、备份目录，或执行你定义的任务。</p>
              <div className="suggest-grid">
                {["查看系统信息", "列出当前目录文件", "搜索最新的 AI 新闻", "帮我备份 data 目录"].map((s) => (
                  <button key={s} className="suggest" onClick={() => setInput(s)}>
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m) => (
            <div key={m.id} className={`bubble-row ${m.role}`}>
              <div className={`avatar ${m.role}`}>{m.role === "user" ? <User size={16} /> : <Bot size={16} />}</div>
              <div className={`bubble ${m.role} ${m.error ? "error" : ""}`}>
                {m.role === "assistant" ? (
                  <>
                    {m.tools && m.tools.length > 0 && (
                      <div className="tool-notes">
                        {m.tools.map((t, i) => (
                          <div key={i} className={`tool-note ${t.ok ? "ok" : "bad"}`}>
                            <Wrench size={13} />
                            <span className="tool-label">{t.label}</span>
                            <span className="tool-summary">{t.summary}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    {m.content ? <Markdown text={m.content} /> : m.streaming ? <span className="typing">思考中<span>.</span><span>.</span><span>.</span></span> : null}
                    {m.streaming && m.content && <span className="cursor" />}
                  </>
                ) : (
                  <div className="plain">{m.content}</div>
                )}
              </div>
            </div>
          ))}

          {pending && (
            <div className="confirm-card">
              <div className="confirm-head"><Wrench size={16} /> 需要你的确认</div>
              <div className="confirm-plan">{pending.plan}</div>
              <div className="confirm-actions">
                <button className="btn primary" onClick={() => void approve(true)}>
                  <Check size={15} /> 允许执行
                </button>
                <button className="btn ghost" onClick={() => void approve(false)}>
                  <X size={15} /> 拒绝
                </button>
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        <div className="composer">
          <textarea
            value={input}
            placeholder="输入消息，Enter 发送，Shift+Enter 换行"
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
            rows={2}
          />
          {sending ? (
            <button className="btn danger" onClick={() => void stop()}>
              <Square size={15} /> 停止
            </button>
          ) : (
            <button className="btn primary" onClick={() => void send()} disabled={!input.trim()}>
              <Send size={15} /> 发送
            </button>
          )}
        </div>
        </section>
      </div>
    </div>
  );
}
