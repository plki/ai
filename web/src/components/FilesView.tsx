import { useEffect, useState } from "react";
import { ArrowUp, FilePlus2, FileText, Folder, Loader2, RefreshCw, Save, Search, Wand2, X } from "lucide-react";
import { api } from "../api";
import type { DirListing, FileEntry, FindResult } from "../types";

export default function FilesView() {
  const [pathInput, setPathInput] = useState(".");
  const [listing, setListing] = useState<DirListing | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [keyword, setKeyword] = useState("");
  const [findResult, setFindResult] = useState<FindResult | null>(null);
  const [preview, setPreview] = useState<{ path: string; content: string; truncated: boolean } | null>(null);
  const [editPath, setEditPath] = useState("");
  const [editContent, setEditContent] = useState("");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorError, setEditorError] = useState("");
  const [editLoading, setEditLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = async (target: string) => {
    setLoading(true);
    setError("");
    try {
      const res = await api.files(target);
      setListing(res.data);
      setPathInput(res.data.path);
      setFindResult(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(".");
  }, []);

  const openEntry = async (entry: FileEntry) => {
    if (entry.isDir) {
      await load(entry.path);
      return;
    }
    try {
      const res = await api.readFile(entry.path);
      setPreview({ path: res.data.path, content: res.data.content, truncated: res.data.truncated });
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const up = async () => {
    if (!listing) return;
    const parent = listing.path.replace(/[\\/][^\\/]+$/, "") || "/";
    await load(parent);
  };

  const runFind = async () => {
    if (!keyword.trim()) return;
    setLoading(true);
    setError("");
    try {
      const res = await api.findFiles(keyword.trim(), listing?.path || ".");
      setFindResult(res.data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const sort = async () => {
    if (!listing) return;
    setLoading(true);
    setError("");
    try {
      const res = await api.sortFiles(listing.path);
      setError("");
      alert(`已移动 ${res.data.moved} 个文件`);
      await load(listing.path);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const openEditor = (target = "", content = "") => {
    setEditPath(target);
    setEditContent(content);
    setEditorError("");
    setEditorOpen(true);
  };

  const startEdit = async (entry: FileEntry) => {
    openEditor(entry.path, "");
    setEditLoading(true);
    try {
      const res = await api.readFile(entry.path);
      setEditContent(res.data.content);
    } catch (err) {
      setEditorError((err as Error).message);
    } finally {
      setEditLoading(false);
    }
  };

  const closeEditor = () => {
    if (saving) return;
    setEditorOpen(false);
    setEditorError("");
  };

  const saveFile = async () => {
    if (!editPath.trim() || saving) return;
    setSaving(true);
    setEditorError("");
    try {
      await api.writeFile(editPath.trim(), editContent);
      setEditorOpen(false);
      setEditPath("");
      setEditContent("");
      if (listing) await load(listing.path);
    } catch (err) {
      setEditorError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const entries = findResult ? findResult.results : listing?.entries || [];

  return (
    <div className="view">
      <header className="view-header">
        <div>
          <h2>文件管理</h2>
          <p className="muted small">浏览、搜索、整理与编辑工作区文件</p>
        </div>
        <button className="btn primary" onClick={() => openEditor()}>
          <FilePlus2 size={15} /> 写入文件
        </button>
      </header>
      {error && <div className="banner error">{error}</div>}

      <div className="toolbar">
        <button className="btn ghost" onClick={() => void up()} title="上级目录"><ArrowUp size={15} /></button>
        <input className="input flex" value={pathInput} onChange={(e) => setPathInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void load(pathInput)} />
        <button className="btn" onClick={() => void load(pathInput)}>打开</button>
        <button className="btn ghost" onClick={() => void load(pathInput)} title="刷新"><RefreshCw size={15} /></button>
        <button className="btn ghost" onClick={() => void sort()} title="按类型整理"><Wand2 size={15} /></button>
      </div>

      <div className="toolbar">
        <input className="input flex" placeholder="搜索文件名关键词..." value={keyword} onChange={(e) => setKeyword(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void runFind()} />
        <button className="btn" onClick={() => void runFind()}><Search size={15} /> 搜索</button>
        {findResult && <button className="btn ghost" onClick={() => setFindResult(null)}>清除</button>}
      </div>

      <div className="card">
        <div className="card-head">
          <span>{findResult ? `搜索结果 (${findResult.results.length}${findResult.truncated ? "+" : ""})` : listing?.path || "目录"}</span>
          {loading && <Loader2 className="spin" size={16} />}
          {listing && !findResult && <span className="muted small">{listing.dirCount} 个目录 · {listing.fileCount} 个文件</span>}
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>名称</th>
                <th>大小</th>
                <th>修改时间</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {entries.length === 0 && (
                <tr><td colSpan={4} className="muted center pad">暂无内容</td></tr>
              )}
              {entries.map((entry) => (
                <tr key={entry.path} className="clickable" onClick={() => void openEntry(entry)}>
                  <td className="name-cell">
                    {entry.isDir ? <Folder size={16} className="icon-folder" /> : <FileText size={16} className="icon-file" />}
                    <span>{entry.name}</span>
                  </td>
                  <td className="muted">{entry.isDir ? "-" : entry.sizeText}</td>
                  <td className="muted">{entry.modified ? new Date(entry.modified).toLocaleString("zh-CN", { hour12: false }) : "-"}</td>
                  <td>
                    {!entry.isDir && (
                      <button
                        className="icon-btn"
                        title="编辑"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          void startEdit(entry);
                        }}
                      >
                        <FileText size={14} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {editorOpen && (
        <div className="modal-backdrop" onClick={closeEditor}>
          <div className="modal editor-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <div className="modal-title">写入文件</div>
                <div className="muted small">保存到工作区，相对路径以 data 目录为基准</div>
              </div>
              <button className="icon-btn" onClick={closeEditor} disabled={saving} aria-label="关闭">
                <X size={16} />
              </button>
            </div>
            <div className="editor-body">
              <div className="field">
                <label>文件路径</label>
                <input
                  className="input mono"
                  placeholder="例如 data/notes.txt"
                  value={editPath}
                  onChange={(e) => setEditPath(e.target.value)}
                />
              </div>
              <div className="field">
                <label>
                  文件内容
                  {editLoading && <Loader2 className="spin" size={14} />}
                </label>
                <textarea
                  className="input mono editor-textarea"
                  rows={12}
                  placeholder="在此输入文件内容..."
                  value={editContent}
                  onChange={(e) => setEditContent(e.target.value)}
                />
              </div>
              {editorError && <div className="banner error">{editorError}</div>}
            </div>
            <div className="modal-actions">
              <button className="btn ghost" onClick={closeEditor} disabled={saving}>取消</button>
              <button className="btn primary" onClick={() => void saveFile()} disabled={saving || !editPath.trim()}>
                {saving ? <Loader2 className="spin" size={15} /> : <Save size={15} />} 保存
              </button>
            </div>
          </div>
        </div>
      )}

      {preview && (
        <div className="modal-backdrop" onClick={() => setPreview(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <span className="mono small">{preview.path}</span>
              <button className="icon-btn" onClick={() => setPreview(null)}><X size={16} /></button>
            </div>
            <pre className="preview">{preview.content}{preview.truncated ? "\n\n...(已截断)" : ""}</pre>
          </div>
        </div>
      )}
    </div>
  );
}
