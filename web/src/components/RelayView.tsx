import { useEffect, useState } from "react";
import { KeyRound, Plus, RefreshCw, Server, Trash2 } from "lucide-react";
import { api } from "../api";
import type { RelayKey, RelayLog } from "../types";

export default function RelayView() {
  const [upstream, setUpstream] = useState({ base_url: "", api_key: "", model: "", timeout: 60 });
  const [ready, setReady] = useState(false);
  const [keys, setKeys] = useState<RelayKey[]>([]);
  const [logs, setLogs] = useState<RelayLog[]>([]);
  const [form, setForm] = useState({ name: "", models: "" });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = async () => {
    try {
      const [up, ks, lg] = await Promise.all([api.relayUpstream(), api.relayKeys(), api.relayLogs()]);
      setUpstream({ ...up.upstream, api_key: "" });
      setReady(up.ready);
      setKeys(ks.keys);
      setLogs(lg.logs);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const saveUpstream = async () => {
    setError("");
    setNotice("");
    try {
      const res = await api.setRelayUpstream(upstream);
      setReady(res.ready);
      setUpstream({ ...res.upstream, api_key: "" });
      setNotice("上游配置已保存");
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const createKey = async () => {
    if (!form.name.trim()) return;
    try {
      const res = await api.createRelayKey({
        name: form.name.trim(),
        models: form.models.split(",").map((m) => m.trim()).filter(Boolean),
      });
      setForm({ name: "", models: "" });
      setNotice(`新 Key 已创建：${res.key.key}（请立即复制保存）`);
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const toggle = async (key: RelayKey) => {
    try {
      await api.updateRelayKey(key.id, { status: key.status === "enabled" ? "disabled" : "enabled" });
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const reset = async (key: RelayKey) => {
    try {
      await api.resetRelayKey(key.id);
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const remove = async (key: RelayKey) => {
    if (!window.confirm(`删除子 Key「${key.name}」？`)) return;
    try {
      await api.deleteRelayKey(key.id);
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="view">
      <header className="view-header">
        <div>
          <h2>API 中转站</h2>
          <p className="muted small">用统一上游 Key 生成多个子 Key，供他人调用 /v1/chat/completions</p>
        </div>
        <button className="btn ghost" onClick={() => void load()}><RefreshCw size={15} /> 刷新</button>
      </header>
      {error && <div className="banner error">{error}</div>}
      {notice && <div className="banner ok">{notice}</div>}

      <div className="card">
        <div className="card-head"><span><Server size={15} /> 上游配置 {ready ? <span className="tag ok">已就绪</span> : <span className="tag warn">未就绪</span>}</span></div>
        <div className="pad col gap">
          <div className="row gap">
            <input className="input flex" placeholder="上游 Base URL（如 .../v1）" value={upstream.base_url} onChange={(e) => setUpstream({ ...upstream, base_url: e.target.value })} />
            <input className="input" placeholder="上游 API Key（留空保持不变）" value={upstream.api_key} onChange={(e) => setUpstream({ ...upstream, api_key: e.target.value })} />
          </div>
          <div className="row gap">
            <input className="input flex" placeholder="默认模型（可选）" value={upstream.model} onChange={(e) => setUpstream({ ...upstream, model: e.target.value })} />
            <input className="input" type="number" value={upstream.timeout} onChange={(e) => setUpstream({ ...upstream, timeout: Number(e.target.value) })} />
            <button className="btn primary" onClick={() => void saveUpstream()}>保存</button>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-head"><span><KeyRound size={15} /> 子 Key</span><span className="muted small">{keys.length} 个</span></div>
        <div className="toolbar pad">
          <input className="input flex" placeholder="子 Key 名称" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input className="input flex" placeholder="模型白名单（逗号分隔，可选）" value={form.models} onChange={(e) => setForm({ ...form, models: e.target.value })} />
          <button className="btn primary" onClick={() => void createKey()}><Plus size={15} /> 创建</button>
        </div>
        <div className="list">
          {keys.map((key) => (
            <div className="list-item" key={key.id}>
              <div className="list-main">
                <span>{key.name} <span className={`tag ${key.status === "enabled" ? "ok" : "neutral"}`}>{key.status === "enabled" ? "启用" : "禁用"}</span></span>
                <span className="mono small">{key.key_prefix}...{key.key.slice(-4)}</span>
                <span className="muted small">调用 {key.usage.calls} · Tokens {key.usage.tokens} · 今日 {key.usage.daily_calls}</span>
                {key.models.length > 0 && <span className="muted small">白名单：{key.models.join(", ")}</span>}
              </div>
              <div className="row gap">
                <button className="btn ghost" onClick={() => void toggle(key)}>{key.status === "enabled" ? "禁用" : "启用"}</button>
                <button className="btn ghost" onClick={() => void reset(key)}>重置用量</button>
                <button className="icon-btn danger" onClick={() => void remove(key)}><Trash2 size={14} /></button>
              </div>
            </div>
          ))}
          {keys.length === 0 && <div className="muted pad">暂无子 Key</div>}
        </div>
      </div>

      <div className="card">
        <div className="card-head"><span>调用日志</span><span className="muted small">{logs.length} 条</span></div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>时间</th><th>Key</th><th>模型</th><th>状态</th><th>Tokens</th><th>耗时</th></tr></thead>
            <tbody>
              {logs.map((l, i) => (
                <tr key={i}>
                  <td className="muted small">{new Date(l.ts).toLocaleString("zh-CN", { hour12: false })}</td>
                  <td>{l.key_name}</td>
                  <td className="mono small">{l.model}</td>
                  <td><span className={`tag ${l.status_code < 400 ? "ok" : "bad"}`}>{l.status_code}</span></td>
                  <td>{l.tokens}</td>
                  <td className="muted">{l.duration_ms}ms</td>
                </tr>
              ))}
              {logs.length === 0 && <tr><td colSpan={6} className="muted center pad">暂无日志</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
