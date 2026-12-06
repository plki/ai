import { useEffect, useState } from "react";
import { Cpu, Download, HardDrive, Loader2, RefreshCw, Search } from "lucide-react";
import { api } from "../api";
import type { DownloadState, ModelInfo, RecommendedModel } from "../types";

export default function ModelsView() {
  const [provider, setProvider] = useState("");
  const [current, setCurrent] = useState("");
  const [remote, setRemote] = useState<Array<{ name: string }>>([]);
  const [downloaded, setDownloaded] = useState<ModelInfo[]>([]);
  const [recommended, setRecommended] = useState<RecommendedModel[]>([]);
  const [keyword, setKeyword] = useState("");
  const [jobs, setJobs] = useState<Record<string, DownloadState>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const [m, rec] = await Promise.all([api.models(), api.recommended(keyword)]);
      setProvider(m.provider);
      setCurrent(m.current);
      setRemote(m.remote);
      setDownloaded(m.downloaded);
      setRecommended(rec.models);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const pollJobs = async () => {
    try {
      const res = await api.jobs();
      setJobs((prev) => {
        const next = { ...prev };
        for (const job of res.jobs) next[job.id] = job;
        return next;
      });
      if (res.jobs.length === 0) {
        const finished = Object.values(jobs);
        if (finished.length) void load();
      }
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    const timer = setInterval(() => {
      if (Object.values(jobs).some((j) => j.status === "running")) {
        void pollJobs();
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [jobs]);

  const pull = async (name: string) => {
    setError("");
    try {
      const res = await api.pullModel(name);
      setJobs((prev) => ({ ...prev, [res.job.id]: res.job }));
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const download = async (name: string) => {
    setError("");
    try {
      const res = await api.downloadModel(name);
      setJobs((prev) => ({ ...prev, [res.job.id]: res.job }));
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const refreshPoll = async () => {
    try {
      const res = await api.jobs();
      const next: Record<string, DownloadState> = { ...jobs };
      for (const job of res.jobs) next[job.id] = job;
      setJobs(next);
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="view">
      <header className="view-header">
        <div>
          <h2>模型管理</h2>
          <p className="muted small">当前提供方：{provider || "-"} · 当前模型：{current || "未配置"}</p>
        </div>
        <button className="btn ghost" onClick={() => void load()} disabled={loading}>
          {loading ? <Loader2 className="spin" size={15} /> : <RefreshCw size={15} />} 刷新
        </button>
      </header>
      {error && <div className="banner error">{error}</div>}

      <div className="card">
        <div className="card-head"><span><Cpu size={15} /> 可用模型</span></div>
        <div className="list">
          {remote.map((m) => (
            <div className="list-item" key={m.name}>
              <span>{m.name}</span>
              <button className="btn ghost" onClick={() => void pull(m.name)}>拉取</button>
            </div>
          ))}
          {remote.length === 0 && <div className="muted pad">没有可用模型，请检查设置或启动 Ollama</div>}
        </div>
      </div>

      {Object.values(jobs).length > 0 && (
        <div className="card">
          <div className="card-head"><span>下载进度</span><button className="icon-btn" onClick={() => void refreshPoll()}><RefreshCw size={14} /></button></div>
          <div className="list">
            {Object.values(jobs).map((job) => (
              <div className="list-item col" key={job.id}>
                <div className="row between">
                  <span>{job.name}</span>
                  <span className={`tag ${job.status === "success" ? "ok" : job.status === "error" ? "bad" : "info"}`}>{job.message}</span>
                </div>
                <div className="progress"><div className="progress-bar" style={{ width: `${job.percent}%` }} /></div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-head"><span><HardDrive size={15} /> 已下载模型</span></div>
        <div className="list">
          {downloaded.map((m) => (
            <div className="list-item" key={m.name}>
              <span>{m.name}</span>
              <span className="muted small">{m.sizeText} · {m.status}</span>
            </div>
          ))}
          {downloaded.length === 0 && <div className="muted pad">暂无已下载模型</div>}
        </div>
      </div>

      <div className="card">
        <div className="card-head"><span><Download size={15} /> 推荐模型</span></div>
        <div className="toolbar pad">
          <input className="input flex" placeholder="搜索推荐模型..." value={keyword} onChange={(e) => setKeyword(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void load()} />
          <button className="btn" onClick={() => void load()}><Search size={15} /> 搜索</button>
        </div>
        <div className="list">
          {recommended.map((m, i) => (
            <div className="list-item" key={m.name}>
              <div className="list-main">
                <span>{m.name} <span className="muted small">{m.size}</span></span>
                <span className="muted small">{m.desc}</span>
              </div>
              <button className="btn primary" onClick={() => void download(String(i + 1))}><Download size={15} /> 下载</button>
            </div>
          ))}
          {recommended.length === 0 && <div className="muted pad">没有匹配的推荐模型</div>}
        </div>
      </div>
    </div>
  );
}
