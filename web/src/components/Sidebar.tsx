import {
  Archive,
  Blocks,
  CalendarClock,
  Cpu,
  FolderOpen,
  Globe,
  ListChecks,
  MessageSquare,
  Server,
  Settings as SettingsIcon,
} from "lucide-react";
import type { Status } from "../types";

export type ViewKey = "chat" | "files" | "tasks" | "web" | "models" | "backups" | "schedules" | "relay" | "plugins" | "settings";

const ITEMS: Array<{ key: ViewKey; label: string; icon: typeof MessageSquare }> = [
  { key: "chat", label: "AI 对话", icon: MessageSquare },
  { key: "files", label: "文件管理", icon: FolderOpen },
  { key: "tasks", label: "任务自动化", icon: ListChecks },
  { key: "web", label: "网络工具", icon: Globe },
  { key: "models", label: "模型管理", icon: Cpu },
  { key: "backups", label: "备份恢复", icon: Archive },
  { key: "schedules", label: "定时任务", icon: CalendarClock },
  { key: "relay", label: "API 中转", icon: Server },
  { key: "plugins", label: "插件", icon: Blocks },
  { key: "settings", label: "设置", icon: SettingsIcon },
];

export default function Sidebar({ active, onChange, status }: { active: ViewKey; onChange: (key: ViewKey) => void; status: Status | null }) {
  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-logo">AI</div>
        <div>
          <div className="brand-name">智能桌面助手</div>
          <div className="brand-sub">TypeScript · Web UI</div>
        </div>
      </div>
      <nav className="nav">
        {ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <button key={item.key} className={`nav-item ${active === item.key ? "active" : ""}`} onClick={() => onChange(item.key)}>
              <Icon size={17} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
      <div className="sidebar-foot">
        <div className="dot-row">
          <span className={`dot ${status?.model ? "online" : "offline"}`} />
          <span className="small">{status ? (status.provider === "cloud" ? "云端" : "本地") : "未连接"}</span>
        </div>
        <div className="muted small truncate">{status?.model || "未配置模型"}</div>
      </div>
    </aside>
  );
}
