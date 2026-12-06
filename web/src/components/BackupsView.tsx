import { useEffect, useState } from "react";
import { Archive, Loader2, RotateCcw, Trash2 } from "lucide-react";
import { api } from "../api";
import type { BackupEntry } from "../types";

export default function BackupsView() {
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [path, setPath] = useState("data");
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = async () => {
    try {
      const res = await api.backups();
      setBackups(res.backups);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const create = async () => {
    if (!path.trim()) return;
    setLoading(true);
    setError("");
    try {
      await api.createBackup(path.trim(), name.trim() || undefined);
      setName("");
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const restore = async (entry: BackupEntry, index: number) => {
    const dest = window.prompt(`恢复到目录（留空则恢复到原目录 ${entry.source}）`, "");
    if (dest === null) return;
    if (!window.confirm("恢复会覆盖目标目录中的同名文件，确定继续吗？")) return;
    setLoading(true);
    setError("");
    try {
      const res = await api.restoreBackup(index, dest || undefined);
      alert(`恢复完成：${res.data.extracted} 个文件 -> ${res.data.dest}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const remove = async (index: number) => {
    if (!window.confirm("确定删除该备份文件吗？")) return;
    try {
      await api.deleteBackup(index);
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="view">
      <header className="view-header">
        <div>
          <h2>备份与恢复</h2>
          <p className="muted small">把目录压缩为 zip，安全恢复（已做路径穿越防护）</p>
        </div>
      </header>
      {error && <div className="banner error">{error}</div>}

      <div className="card">
        <div className="card-head"><span><Archive size={15} /> 新建备份</span></div>
        <div className="toolbar pad">
          <input className="input flex" placeholder="要备份的目录，例如 data" value={path} onChange={(e) => setPath(e.target.value)} />
          <input className="input" placeholder="备份名称（可选）" value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn primary" onClick={() => void create()} disabled={loading}>
            {loading ? <Loader2 className="spin" size={15} /> : <Archive size={15} />} 备份
          </button>
        </div>
      </div>

      <div className="card">
        <div className="card-head"><span>备份列表</span><span className="muted small">{backups.length} 个</span></div>
        <div className="list">
          {backups.map((b, i) => (
            <div className="list-item" key={b.backup_path}>
              <div className="list-main">
                <span>{b.name} <span className="muted small">{b.sizeText} · {b.files_count} 个文件</span></span>
                <span className="muted small">{b.source}</span>
                <span className="muted small">{b.timestamp}</span>
              </div>
              <div className="row gap">
                <button className="btn ghost" onClick={() => void restore(b, backups.length - i)}><RotateCcw size={14} /> 恢复</button>
                <button className="icon-btn danger" onClick={() => void remove(backups.length - i)}><Trash2 size={14} /></button>
              </div>
            </div>
          ))}
          {backups.length === 0 && <div className="muted pad">暂无备份</div>}
        </div>
      </div>
    </div>
  );
}
