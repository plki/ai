import { useCallback, useEffect, useState } from "react";
import { Menu } from "lucide-react";
import { api } from "./api";
import type { Status } from "./types";
import Sidebar, { type ViewKey } from "./components/Sidebar";
import ChatView from "./components/ChatView";
import FilesView from "./components/FilesView";
import TasksView from "./components/TasksView";
import WebView from "./components/WebView";
import ModelsView from "./components/ModelsView";
import BackupsView from "./components/BackupsView";
import SchedulesView from "./components/SchedulesView";
import RelayView from "./components/RelayView";
import PluginsView from "./components/PluginsView";
import SettingsView from "./components/SettingsView";

const VIEW_LABELS: Record<ViewKey, string> = {
  chat: "AI 对话",
  files: "文件管理",
  tasks: "任务自动化",
  web: "网络工具",
  models: "模型管理",
  backups: "备份恢复",
  schedules: "定时任务",
  relay: "API 中转",
  plugins: "插件",
  settings: "设置",
};

export default function App() {
  const [view, setView] = useState<ViewKey>("chat");
  const [status, setStatus] = useState<Status | null>(null);
  const [navOpen, setNavOpen] = useState(false);

  const refreshStatus = useCallback(async () => {
    try {
      const res = await api.status();
      setStatus(res);
    } catch {
      /* keep previous */
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
    const timer = setInterval(() => void refreshStatus(), 20000);
    return () => clearInterval(timer);
  }, [refreshStatus]);

  const selectView = (key: ViewKey) => {
    setView(key);
    setNavOpen(false);
  };

  return (
    <div className={`app ${navOpen ? "nav-open" : ""}`}>
      <Sidebar active={view} onChange={selectView} status={status} />
      <button className="nav-backdrop" aria-label="关闭菜单" onClick={() => setNavOpen(false)} />
      <header className="mobile-bar">
        <button className="icon-btn" aria-label="打开菜单" onClick={() => setNavOpen((value) => !value)}>
          <Menu size={18} />
        </button>
        <div className="mobile-bar-title">
          <strong>{VIEW_LABELS[view]}</strong>
          <span className="muted small">{status?.model || "未配置模型"}</span>
        </div>
        <span className={`dot ${status?.model ? "online" : "offline"}`} />
      </header>
      <main className="main">
        {view === "chat" && <ChatView status={status} />}
        {view === "files" && <FilesView />}
        {view === "tasks" && <TasksView />}
        {view === "web" && <WebView />}
        {view === "models" && <ModelsView />}
        {view === "backups" && <BackupsView />}
        {view === "schedules" && <SchedulesView />}
        {view === "relay" && <RelayView />}
        {view === "plugins" && <PluginsView />}
        {view === "settings" && <SettingsView status={status} onSaved={() => void refreshStatus()} />}
      </main>
    </div>
  );
}
