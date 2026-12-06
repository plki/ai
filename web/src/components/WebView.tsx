import { useEffect, useState } from "react";
import { Download, Globe, Loader2, Search } from "lucide-react";
import { api } from "../api";
import type { FetchResult, SearchResult } from "../types";

export default function WebView() {
  const [url, setUrl] = useState("");
  const [keyword, setKeyword] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResult[] | null>(null);
  const [page, setPage] = useState<FetchResult | null>(null);
  const [downloads, setDownloads] = useState<Array<{ name: string; sizeText: string; modified: string }>>([]);
  const [loading, setLoading] = useState("");
  const [error, setError] = useState("");

  const loadDownloads = async () => {
    try {
      const res = await api.downloads();
      setDownloads(res.files);
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    void loadDownloads();
  }, []);

  const doSearch = async () => {
    if (!keyword.trim()) return;
    setLoading("search");
    setError("");
    setPage(null);
    try {
      const res = await api.search(keyword.trim());
      setSearchResults(res.data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading("");
    }
  };

  const doFetch = async (target?: string) => {
    const link = target || url.trim();
    if (!link) return;
    setLoading("fetch");
    setError("");
    try {
      const res = await api.fetchUrl(link);
      setPage(res.data);
      setUrl(res.data.finalUrl);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading("");
    }
  };

  const doDownload = async (link: string) => {
    setLoading(`download:${link}`);
    setError("");
    try {
      const res = await api.download(link);
      await loadDownloads();
      alert(`下载完成：${res.data.sizeText}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading("");
    }
  };

  return (
    <div className="view">
      <header className="view-header">
        <div>
          <h2>网络工具</h2>
          <p className="muted small">搜索网页、抓取内容、下载文件</p>
        </div>
      </header>
      {error && <div className="banner error">{error}</div>}

      <div className="card">
        <div className="card-head"><span><Search size={15} /> 网页搜索</span></div>
        <div className="toolbar pad">
          <input className="input flex" placeholder="搜索关键词" value={keyword} onChange={(e) => setKeyword(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void doSearch()} />
          <button className="btn primary" onClick={() => void doSearch()} disabled={loading === "search"}>
            {loading === "search" ? <Loader2 className="spin" size={15} /> : <Search size={15} />} 搜索
          </button>
        </div>
      </div>

      {searchResults && (
        <div className="card">
          <div className="card-head"><span>搜索结果 ({searchResults.length})</span></div>
          <div className="list">
            {searchResults.map((r, i) => (
              <div className="list-item" key={`${r.url}-${i}`}>
                <div className="list-main">
                  <button className="link" onClick={() => void doFetch(r.url)}>{r.title}</button>
                  <div className="muted small">{r.url}</div>
                  {r.snippet && <div className="small">{r.snippet}</div>}
                </div>
                <button className="icon-btn" onClick={() => void doFetch(r.url)} title="抓取"><Globe size={15} /></button>
              </div>
            ))}
            {searchResults.length === 0 && <div className="muted pad">未找到结果</div>}
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-head"><span><Globe size={15} /> 抓取网页</span></div>
        <div className="toolbar pad">
          <input className="input flex" placeholder="网页地址" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void doFetch()} />
          <button className="btn primary" onClick={() => void doFetch()} disabled={loading === "fetch"}>
            {loading === "fetch" ? <Loader2 className="spin" size={15} /> : <Globe size={15} />} 抓取
          </button>
        </div>
        {page && (
          <div className="pad col gap">
            <div className="row between">
              <strong>{page.title}</strong>
              <span className="muted small">{page.links.length} 个链接</span>
            </div>
            <pre className="output page-text">{page.text}</pre>
            {page.downloads.length > 0 && (
              <div>
                <div className="muted small">发现可下载资源</div>
                {page.downloads.slice(0, 10).map((d) => (
                  <div className="list-item" key={d.url}>
                    <span className="small truncate">{d.name}</span>
                    <button className="icon-btn" onClick={() => void doDownload(d.url)} title="下载"><Download size={15} /></button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-head"><span><Download size={15} /> 下载记录</span><span className="muted small">{downloads.length} 个文件</span></div>
        <div className="list">
          {downloads.map((d) => (
            <div className="list-item" key={d.name}>
              <div className="list-main">
                <span>{d.name}</span>
                <span className="muted small">{d.sizeText} · {new Date(d.modified).toLocaleString("zh-CN", { hour12: false })}</span>
              </div>
            </div>
          ))}
          {downloads.length === 0 && <div className="muted pad">暂无下载</div>}
        </div>
      </div>
    </div>
  );
}
