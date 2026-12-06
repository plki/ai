import { useEffect, useState } from "react";
import { CheckCircle2, KeyRound, Loader2, Save, Zap } from "lucide-react";
import { api, getToken, setToken } from "../api";
import type { AppConfigView, Status } from "../types";

export default function SettingsView({ status, onSaved }: { status: Status | null; onSaved: () => void }) {
  const [config, setConfig] = useState<AppConfigView | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [token, setTokenValue] = useState(getToken());
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [testResult, setTestResult] = useState("");

  useEffect(() => {
    void api.getConfig().then((res) => setConfig(res.config)).catch((err) => setError((err as Error).message));
  }, []);

  if (!config) {
    return <div className="view center muted"><Loader2 className="spin" size={20} /> 加载配置...</div>;
  }

  const update = (patch: Partial<AppConfigView["ai"]>) => setConfig({ ...config, ai: { ...config.ai, ...patch } });
  const updateCloud = (patch: Partial<AppConfigView["ai"]["cloud"]>) => update({ cloud: { ...config.ai.cloud, ...patch } });

  const save = async () => {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const res = await api.saveConfig({
        provider: config.ai.provider,
        base_url: config.ai.cloud.base_url,
        model: config.ai.cloud.model,
        api_key: apiKey || undefined,
        timeout: config.ai.cloud.timeout,
        ollama_host: config.ai.ollama_host,
        confirm_tools: config.ai.confirm_tools,
        max_history: config.ai.max_history,
      });
      setConfig(res.config);
      setApiKey("");
      setMessage(res.message);
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const test = async () => {
    setTesting(true);
    setTestResult("");
    try {
      const res = await api.testConfig({ provider: config.ai.provider, model: config.ai.cloud.model });
      setTestResult(res.ok ? `连接成功${res.latency_ms ? ` · ${res.latency_ms}ms` : ""}` : `连接失败：${res.error || "未知错误"}`);
    } catch (err) {
      setTestResult(`连接失败：${(err as Error).message}`);
    } finally {
      setTesting(false);
    }
  };

  const saveToken = () => {
    setToken(token.trim());
    setMessage(token.trim() ? "访问口令已保存在浏览器" : "已清除访问口令");
  };

  return (
    <div className="view">
      <header className="view-header">
        <div>
          <h2>设置</h2>
          <p className="muted small">配置 AI 提供方、云端 API 与对话行为</p>
        </div>
      </header>
      {error && <div className="banner error">{error}</div>}
      {message && <div className="banner ok">{message}</div>}
      {status && (
        <div className="banner neutral small">
          当前：{status.provider === "cloud" ? "云端 API" : "本地 Ollama"} · {status.model || "未选择模型"} · {status.cloud_ready ? "云端已配置" : "云端未配置"}
        </div>
      )}

      <div className="card">
        <div className="card-head"><span><Zap size={15} /> AI 提供方</span></div>
        <div className="pad col gap">
          <div className="field">
            <label>提供方</label>
            <select className="input" value={config.ai.provider} onChange={(e) => update({ provider: e.target.value as AppConfigView["ai"]["provider"] })}>
              <option value="auto">自动（云端优先，否则本地 Ollama）</option>
              <option value="cloud">云端 API（OpenAI 兼容）</option>
              <option value="ollama">本地 Ollama</option>
            </select>
          </div>
          <div className="field">
            <label>本地 Ollama 地址</label>
            <input className="input" value={config.ai.ollama_host} onChange={(e) => update({ ollama_host: e.target.value })} />
          </div>
          <div className="field">
            <label>执行工具前确认</label>
            <label className="switch">
              <input type="checkbox" checked={config.ai.confirm_tools} onChange={(e) => update({ confirm_tools: e.target.checked })} />
              <span>{config.ai.confirm_tools ? "开启（更安全）" : "关闭（自动执行）"}</span>
            </label>
          </div>
          <div className="field">
            <label>对话历史保留条数</label>
            <input className="input" type="number" min={2} max={100} value={config.ai.max_history} onChange={(e) => update({ max_history: Number(e.target.value) })} />
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-head"><span><KeyRound size={15} /> 云端 API</span></div>
        <div className="pad col gap">
          <div className="field">
            <label>Base URL（需要包含 /v1）</label>
            <input className="input" value={config.ai.cloud.base_url} onChange={(e) => updateCloud({ base_url: e.target.value })} />
          </div>
          <div className="field">
            <label>API Key {config.ai.cloud.has_api_key && <span className="tag ok">已配置</span>}</label>
            <input className="input" type="password" placeholder={config.ai.cloud.has_api_key ? "已配置，留空保持不变" : "填入你的 API Key"} value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
          </div>
          <div className="field">
            <label>模型名</label>
            <input className="input" placeholder="例如 deepseek-chat" value={config.ai.cloud.model} onChange={(e) => updateCloud({ model: e.target.value })} />
          </div>
          <div className="field">
            <label>超时（秒）</label>
            <input className="input" type="number" min={5} value={config.ai.cloud.timeout} onChange={(e) => updateCloud({ timeout: Number(e.target.value) })} />
          </div>
          <div className="row gap">
            <button className="btn primary" onClick={() => void save()} disabled={saving}>
              {saving ? <Loader2 className="spin" size={15} /> : <Save size={15} />} 保存
            </button>
            <button className="btn ghost" onClick={() => void test()} disabled={testing}>
              {testing ? <Loader2 className="spin" size={15} /> : <CheckCircle2 size={15} />} 测试连接
            </button>
            {testResult && <span className={`small ${testResult.startsWith("连接成功") ? "ok-text" : "error-text"}`}>{testResult}</span>}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-head"><span>访问口令（可选）</span></div>
        <div className="pad col gap">
          <p className="muted small">如果服务端 config.web.access_token 有值，需要在此填入相同口令才能访问 API。口令仅保存在本浏览器。</p>
          <div className="row gap">
            <input className="input flex" type="password" placeholder="访问口令" value={token} onChange={(e) => setTokenValue(e.target.value)} />
            <button className="btn" onClick={saveToken}>保存口令</button>
          </div>
        </div>
      </div>
    </div>
  );
}
