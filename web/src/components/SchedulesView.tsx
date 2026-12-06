import { useEffect, useState } from "react";
import { CalendarClock, Play, Plus, Square, Trash2 } from "lucide-react";
import { api } from "../api";
import type { ScheduleTask } from "../types";

export default function SchedulesView() {
  const [tasks, setTasks] = useState<ScheduleTask[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState({ name: "", type: "command", cron: "1h", source: "", command: "" });

  const load = async () => {
    try {
      const res = await api.schedules();
      setTasks(res.tasks);
      setRunning(res.running);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const add = async () => {
    if (!form.name.trim()) return;
    const config: Record<string, string> = {};
    if (form.type === "backup") config.source = form.source || "data";
    if (form.type === "command") config.command = form.command;
    try {
      await api.addSchedule({ name: form.name.trim(), type: form.type, cron: form.cron.trim(), config });
      setForm({ name: "", type: "command", cron: "1h", source: "", command: "" });
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const remove = async (id: number) => {
    if (!window.confirm("确定删除该定时任务吗？")) return;
    try {
      await api.removeSchedule(id);
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const toggle = async (task: ScheduleTask) => {
    try {
      await api.toggleSchedule(task.id, !task.enabled);
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const startStop = async () => {
    try {
      if (running) await api.stopScheduler();
      else await api.startScheduler();
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="view">
      <header className="view-header">
        <div>
          <h2>定时任务</h2>
          <p className="muted small">周期支持 30m（分钟）/ 2h（小时）/ 1d（天）</p>
        </div>
        <button className={`btn ${running ? "danger" : "primary"}`} onClick={() => void startStop()}>
          {running ? <><Square size={15} /> 停止调度器</> : <><Play size={15} /> 启动调度器</>}
        </button>
      </header>
      {error && <div className="banner error">{error}</div>}

      <div className="card">
        <div className="card-head"><span><Plus size={15} /> 新建定时任务</span></div>
        <div className="pad col gap">
          <div className="row gap">
            <input className="input flex" placeholder="任务名称" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <select className="input" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              <option value="command">执行命令</option>
              <option value="backup">备份目录</option>
              <option value="cleanup">清理临时文件</option>
            </select>
            <input className="input" placeholder="周期，如 1h" value={form.cron} onChange={(e) => setForm({ ...form, cron: e.target.value })} />
          </div>
          {form.type === "backup" && (
            <input className="input" placeholder="备份目录，如 data" value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} />
          )}
          {form.type === "command" && (
            <input className="input mono" placeholder="要执行的命令" value={form.command} onChange={(e) => setForm({ ...form, command: e.target.value })} />
          )}
          <div className="row end"><button className="btn primary" onClick={() => void add()}>添加</button></div>
        </div>
      </div>

      <div className="card">
        <div className="card-head"><span><CalendarClock size={15} /> 任务列表</span><span className="muted small">{tasks.length} 个</span></div>
        <div className="list">
          {tasks.map((task) => (
            <div className="list-item" key={task.id}>
              <div className="list-main">
                <span>{task.name} <span className={`tag ${task.enabled ? "ok" : "neutral"}`}>{task.enabled ? "启用" : "禁用"}</span></span>
                <span className="muted small">周期 {task.cron} · 类型 {task.type} · 上次 {task.last_run ? new Date(task.last_run).toLocaleString("zh-CN", { hour12: false }) : "从未运行"}</span>
                {task.last_result && <span className="muted small">{task.last_result}</span>}
              </div>
              <div className="row gap">
                <button className="btn ghost" onClick={() => void toggle(task)}>{task.enabled ? "禁用" : "启用"}</button>
                <button className="icon-btn danger" onClick={() => void remove(task.id)}><Trash2 size={14} /></button>
              </div>
            </div>
          ))}
          {tasks.length === 0 && <div className="muted pad">暂无定时任务</div>}
        </div>
      </div>
    </div>
  );
}
