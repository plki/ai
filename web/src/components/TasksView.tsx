import { useEffect, useState } from "react";
import { AlertTriangle, Loader2, Play, Plus, Trash2, X } from "lucide-react";
import { api } from "../api";
import type { TaskDef, TaskResult } from "../types";

export default function TasksView() {
  const [tasks, setTasks] = useState<TaskDef[]>([]);
  const [result, setResult] = useState<TaskResult | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ name: "", description: "", command: "" });

  const load = async () => {
    try {
      const res = await api.tasks();
      setTasks(res.tasks);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const run = async (task: TaskDef) => {
    let confirmFlag = false;
    if (task.destructive) {
      confirmFlag = window.confirm(`任务「${task.name}」具有破坏性，确定执行吗？`);
      if (!confirmFlag) return;
    }
    setRunning(task.name);
    setError("");
    setResult(null);
    try {
      const res = await api.runTask(task.name, confirmFlag);
      setResult(res.result);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setRunning(null);
    }
  };

  const add = async () => {
    if (!form.name.trim() || !form.command.trim()) return;
    try {
      await api.addTask(form.name.trim(), form.description.trim(), form.command.trim());
      setForm({ name: "", description: "", command: "" });
      setShowAdd(false);
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const remove = async (index: number) => {
    if (!window.confirm("确定删除该任务吗？")) return;
    try {
      await api.removeTask(index + 1);
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="view">
      <header className="view-header">
        <div>
          <h2>任务自动化</h2>
          <p className="muted small">运行内置任务或添加自定义命令任务</p>
        </div>
        <button className="btn primary" onClick={() => setShowAdd((v) => !v)}>
          <Plus size={15} /> 新建任务
        </button>
      </header>
      {error && <div className="banner error">{error}</div>}

      {showAdd && (
        <div className="card">
          <div className="card-head"><span>新建命令任务</span><button className="icon-btn" onClick={() => setShowAdd(false)}><X size={15} /></button></div>
          <div className="pad col gap">
            <input className="input" placeholder="任务名称" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <input className="input" placeholder="任务描述" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            <input className="input mono" placeholder="要执行的命令" value={form.command} onChange={(e) => setForm({ ...form, command: e.target.value })} />
            <div className="row end"><button className="btn primary" onClick={() => void add()}>保存任务</button></div>
          </div>
        </div>
      )}

      <div className="grid cards">
        {tasks.map((task, index) => (
          <div className="card task-card" key={`${task.name}-${index}`}>
            <div className="task-top">
              <div>
                <div className="task-name">
                  {task.name}
                  {task.destructive && <span title="破坏性操作"><AlertTriangle size={14} className="warn-icon" /></span>}
                </div>
                <div className="muted small">{task.description}</div>
              </div>
              <span className={`tag ${task.type === "builtin" ? "info" : "neutral"}`}>{task.type === "builtin" ? "内置" : "命令"}</span>
            </div>
            {task.command && <code className="code-line">{task.command}</code>}
            <div className="row gap end">
              <button className="icon-btn danger" onClick={() => void remove(index)} title="删除"><Trash2 size={14} /></button>
              <button className="btn primary" onClick={() => void run(task)} disabled={running !== null}>
                {running === task.name ? <Loader2 className="spin" size={15} /> : <Play size={15} />} 运行
              </button>
            </div>
          </div>
        ))}
        {tasks.length === 0 && <div className="muted pad">暂无任务</div>}
      </div>

      {result && (
        <div className="card">
          <div className="card-head">
            <span>{result.task} <span className={`tag ${result.ok ? "ok" : "bad"}`}>{result.ok ? "成功" : "失败"}</span></span>
          </div>
          <pre className="output">{result.output}</pre>
        </div>
      )}
    </div>
  );
}
