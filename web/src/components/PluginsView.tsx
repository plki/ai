import { useCallback, useEffect, useMemo, useState } from "react";
import { Blocks, ChevronDown, FlaskConical, RefreshCw, ChevronRight } from "lucide-react";
import { api } from "../api";
import type { PluginInfo, ToolInfo } from "../types";

const EXAMPLE_CODE = `// plugins/my-plugin.mjs
export default {
  id: "my-plugin",            // 小写字母/数字/下划线
  name: "我的插件",
  version: "1.0.0",
  description: "插件说明",
  author: "me",
  tools: [
    {
      name: "greet",          // 最终工具名: my-plugin_greet（AI 看到的名称）
      description: "向某人打招呼",
      parameters: {
        type: "object",
        properties: { who: { type: "string", description: "对方名字" } },
        required: ["who"],
      },
      confirm: false,         // true = 每次调用都需要用户确认
      async run(args, ctx) {
        // ctx.root 项目根目录  ctx.dataDir 数据目录
        // ctx.fetch  全局 fetch  ctx.log.info/warn
        return "你好，" + String(args.who ?? "世界");
      },
    },
  ],
};`;

function PluginCard({ plugin, onToggle }: { plugin: PluginInfo; onToggle: (id: string, enabled: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const statusTag = plugin.status === "error"
    ? <span className="tag bad">加载失败</span>
    : plugin.enabled
      ? <span className="tag ok">已启用</span>
      : <span className="tag">已停用</span>;
  return (
    <div className="card plugin-card">
      <div className="card-head">
        <span>
          <Blocks size={15} /> {plugin.name}
          <span className="muted small">v{plugin.version}</span>
          {statusTag}
        </span>
        <label className="switch" title={plugin.enabled ? "停用插件" : "启用插件"}>
          <input
            type="checkbox"
            checked={plugin.enabled}
            disabled={plugin.status === "error"}
            onChange={(e) => onToggle(plugin.id, e.target.checked)}
          />
          <span className="small">{plugin.enabled ? "已启用" : "已停用"}</span>
        </label>
      </div>
      <div className="plugin-body">
        {plugin.description && <p className="muted plugin-desc">{plugin.description}</p>}
        <div className="muted small">
          {plugin.author ? `作者: ${plugin.author} · ` : ""}ID: <code>{plugin.id}</code> · 文件: <code>{plugin.file}</code>
        </div>
        {plugin.error && <div className="banner error">{plugin.error}</div>}
        {plugin.warnings.map((w, i) => (
          <div key={i} className="banner">{w}</div>
        ))}
        {plugin.tools.length > 0 && (
          <>
            <button className="link plugin-toggle" onClick={() => setOpen((v) => !v)}>
              {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />} {plugin.tools.length} 个工具
            </button>
            {open && (
              <ul className="plugin-tools">
                {plugin.tools.map((t) => (
                  <li key={t.name}>
                    <code>{t.name}</code>
                    {t.confirm && <span className="tag warn">需确认</span>}
                    <span className="muted small">{t.description}</span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export default function PluginsView() {
  const [plugins, setPlugins] = useState<PluginInfo[]>([]);
  const [directory, setDirectory] = useState("");
  const [tools, setTools] = useState<ToolInfo[]>([]);
  const [error, setError] = useState("");
  const [reloading, setReloading] = useState(false);
  const [notice, setNotice] = useState("");

  const [testTool, setTestTool] = useState("");
  const [testArgs, setTestArgs] = useState("{}");
  const [testRunning, setTestRunning] = useState(false);
  const [testOutput, setTestOutput] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const [p, t] = await Promise.all([api.plugins(), api.tools()]);
      setPlugins(p.plugins);
      setDirectory(p.directory);
      setTools(t.tools);
      setTestTool((prev) => prev || t.tools[0]?.name || "");
      setError("");
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const reload = async () => {
    setReloading(true);
    setNotice("");
    try {
      const res = await api.reloadPlugins();
      setPlugins(res.plugins);
      const t = await api.tools();
      setTools(t.tools);
      setNotice("插件已重新加载");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setReloading(false);
    }
  };

  const toggle = async (id: string, enabled: boolean) => {
    try {
      const res = await api.togglePlugin(id, enabled);
      setPlugins(res.plugins);
      const t = await api.tools();
      setTools(t.tools);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const runTest = async () => {
    if (!testTool) return;
    let args: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(testArgs || "{}");
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) args = parsed as Record<string, unknown>;
      else throw new Error("参数必须是 JSON 对象");
    } catch (err) {
      setTestOutput({ ok: false, text: `参数 JSON 解析失败: ${(err as Error).message}` });
      return;
    }
    setTestRunning(true);
    setTestOutput(null);
    try {
      const res = await api.testTool(testTool, args);
      setTestOutput({ ok: true, text: `${res.result.text}\n\n(${res.ms} ms)` });
    } catch (err) {
      setTestOutput({ ok: false, text: (err as Error).message });
    } finally {
      setTestRunning(false);
    }
  };

  const builtinTools = useMemo(() => tools.filter((t) => t.source === "builtin"), [tools]);
  const pluginTools = useMemo(() => tools.filter((t) => t.source === "plugin"), [tools]);

  return (
    <div className="view">
      <header className="view-header">
        <div>
          <h2>插件</h2>
          <p className="muted small">扩展 AI 可调用的工具；插件在服务器进程内执行，请仅安装可信代码</p>
        </div>
        <button className="btn" onClick={reload} disabled={reloading}>
          <RefreshCw size={15} className={reloading ? "spin" : ""} /> 重新加载
        </button>
      </header>
      {error && <div className="banner error">{error}</div>}
      {notice && <div className="banner ok">{notice}</div>}

      <div className="banner neutral muted small">
        插件目录：<code>{directory}</code>（将 <code>*.mjs</code> 文件放入该目录后点击“重新加载”）
      </div>

      {plugins.length === 0 ? (
        <div className="card"><div className="empty-state"><h3>还没有插件</h3><p>参考下方“开发插件”创建一个 .mjs 文件并放入插件目录。</p></div></div>
      ) : (
        <div className="grid cards">
          {plugins.map((p) => (
            <PluginCard key={p.id} plugin={p} onToggle={toggle} />
          ))}
        </div>
      )}

      <div className="card">
        <div className="card-head"><span><FlaskConical size={15} /> 工具测试台</span></div>
        <div className="plugin-test">
          <div className="toolbar">
            <select className="input" value={testTool} onChange={(e) => setTestTool(e.target.value)}>
              <optgroup label={`内置工具 (${builtinTools.length})`}>
                {builtinTools.map((t) => <option key={t.name} value={t.name}>{t.label}（{t.name}）</option>)}
              </optgroup>
              {pluginTools.length > 0 && (
                <optgroup label={`插件工具 (${pluginTools.length})`}>
                  {pluginTools.map((t) => <option key={t.name} value={t.name}>{t.label}（{t.name}）</option>)}
                </optgroup>
              )}
            </select>
            <button className="btn primary" onClick={runTest} disabled={testRunning || !testTool}>
              {testRunning ? "执行中…" : "执行"}
            </button>
          </div>
          <label className="small muted" htmlFor="tool-args">参数（JSON 对象）</label>
          <textarea id="tool-args" className="input mono" rows={3} value={testArgs} onChange={(e) => setTestArgs(e.target.value)} spellCheck={false} />
          {testOutput && <pre className={`output plugin-output ${testOutput.ok ? "" : "error-text"}`}>{testOutput.text}</pre>}
        </div>
      </div>

      <details className="card plugin-guide">
        <summary><ChevronRight size={14} /> 开发插件</summary>
        <div className="plugin-guide-body">
          <p className="muted small">在插件目录新建 <code>my-plugin.mjs</code>，导出默认对象。保存后点击“重新加载”即可生效。AI 对话将自动获得插件工具；工具名自动加上<code>插件 id_</code>前缀。</p>
          <pre className="output">{EXAMPLE_CODE}</pre>
          <ul className="muted small plugin-notes">
            <li><code>parameters</code> 为 JSON Schema，AI 会据此生成参数。</li>
            <li><code>run(args, ctx)</code> 支持异步；返回字符串直接作为结果，返回 <code>{"{ text, data }"}</code> 可附带结构化数据。</li>
            <li><code>confirm: true</code> 表示每次调用前都要求用户确认（推荐用于有副作用的工具）。</li>
            <li><code>ctx.root</code> 项目根目录、<code>ctx.dataDir</code> 数据目录、<code>ctx.fetch</code> 全局 fetch、<code>ctx.log</code> 日志。</li>
            <li>工具执行超时 60 秒；出错会作为工具结果返回给 AI，不会中断对话。</li>
          </ul>
        </div>
      </details>
    </div>
  );
}
