import {
  AlertCircle,
  Check,
  Clipboard,
  Copy,
  Download,
  Film,
  Link2,
  Loader2,
  Music,
  Play,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  api,
  detectPlatform,
  formatBytes,
  formatDuration,
  thumbnailSrc,
} from './api';

function PlatformTag({ platform }) {
  if (platform === 'x') {
    return (
      <span className="platform-badge x" aria-label="X">
        𝕏 <span style={{ fontWeight: 500 }}>X</span>
      </span>
    );
  }
  if (platform === 'facebook') {
    return (
      <span className="platform-badge facebook" aria-label="Facebook">
        f <span>Facebook</span>
      </span>
    );
  }
  return null;
}

export default function App() {
  const [urlInput, setUrlInput] = useState('');
  const [inspecting, setInspecting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null);
  const [selectedQuality, setSelectedQuality] = useState('best');

  const [clips, setClips] = useState([]);
  const [totalSize, setTotalSize] = useState(0);
  const [filterPlatform, setFilterPlatform] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loadingClips, setLoadingClips] = useState(true);

  const [playingClip, setPlayingClip] = useState(null);
  const [copiedId, setCopiedId] = useState(null);
  const [toast, setToast] = useState(null);

  const detected = detectPlatform(urlInput);

  const showToast = (message, isError = false) => {
    setToast({ message, isError });
  };

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  const loadClips = async (platform = filterPlatform, q = searchQuery) => {
    try {
      const res = await api.getClips({ platform, q });
      setClips(res.clips || []);
      setTotalSize(res.totalSize || 0);
    } catch {
      // ignore transient error
    } finally {
      setLoadingClips(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => loadClips(filterPlatform, searchQuery), 120);
    return () => clearTimeout(timer);
  }, [filterPlatform, searchQuery]);

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setUrlInput(text.trim());
        setError('');
      }
    } catch {
      showToast('Clipboard access blocked—paste with Ctrl+V / Cmd+V.', true);
    }
  };

  const handleInspect = async (e) => {
    e.preventDefault();
    const cleaned = urlInput.trim();
    if (!cleaned) return;
    setError('');
    setPreview(null);
    setInspecting(true);
    try {
      const res = await api.inspect(cleaned);
      setPreview(res.video);
      setSelectedQuality(
  res.video?.qualities?.find(q => q.id === 'h480')?.id ||
  res.video?.qualities?.[0]?.id ||
  'best'
);
    } catch (err) {
      setError(err.message);
    } finally {
      setInspecting(false);
    }
  };

  const handleSave = async (downloadToDevice = false) => {
    if (!preview) return;
    setError('');
    setDownloading(true);
    try {
      const res = await api.download(preview.sourceUrl, selectedQuality, preview);
      const savedClip = res.clip;
      setPreview(null);
      setUrlInput('');
      await loadClips(filterPlatform, searchQuery);
      showToast(`Saved "${savedClip.title.slice(0, 42)}" to your library.`);
      if (downloadToDevice) {
        const a = document.createElement('a');
        a.href = `/api/clips/${savedClip.id}/download`;
        a.download = '';
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloading(false);
    }
  };

  const handleDelete = async (clip) => {
    try {
      await api.deleteClip(clip.id);
      if (playingClip?.id === clip.id) setPlayingClip(null);
      await loadClips(filterPlatform, searchQuery);
      showToast('Removed clip from library.');
    } catch (err) {
      showToast(err.message, true);
    }
  };

  const handleCopySource = async (clip) => {
    try {
      await navigator.clipboard.writeText(clip.sourceUrl);
      setCopiedId(clip.id);
      setTimeout(() => setCopiedId(null), 1600);
      showToast('Original link copied.');
    } catch {
      showToast('Could not copy link.', true);
    }
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="container topbar-inner">
          <div className="brand">
            <span className="brand-icon" aria-hidden="true">
              <Download size={17} strokeWidth={2.4} />
            </span>
            <span>ClipVault</span>
          </div>
          <div className="platform-pills">
            <PlatformTag platform="x" />
            <PlatformTag platform="facebook" />
          </div>
        </div>
      </header>

      <main className="main">
        <div className="container">
          <section className="capture-panel" aria-labelledby="capture-heading">
            <h1 id="capture-heading" className="capture-title">
              Save videos from X &amp; Facebook
            </h1>
            <p className="capture-sub">
              Paste a public post link to preview the video, choose MP4 resolution or audio-only,
              and keep it in your personal library.
            </p>

            <form className="url-form" onSubmit={handleInspect}>
              <div className="url-input-wrap">
                <Link2 size={17} color="#6f7685" style={{ flexShrink: 0 }} />
                <input
                  id="video-url-input"
                  type="url"
                  inputMode="url"
                  placeholder="https://x.com/user/status/... or https://www.facebook.com/watch/?v=..."
                  value={urlInput}
                  onChange={(e) => {
                    setUrlInput(e.target.value);
                    if (error) setError('');
                  }}
                />
                {detected && <PlatformTag platform={detected} />}
                {urlInput ? (
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => {
                      setUrlInput('');
                      setPreview(null);
                      setError('');
                    }}
                    aria-label="Clear link"
                  >
                    <X size={16} />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={handlePaste}
                  >
                    <Clipboard size={14} /> Paste
                  </button>
                )}
              </div>

              <button
                id="fetch-video-btn"
                type="submit"
                className="btn btn-dark"
                disabled={inspecting || downloading || !urlInput.trim()}
              >
                {inspecting ? (
                  <>
                    <Loader2 size={16} className="spin" /> Fetching…
                  </>
                ) : (
                  'Fetch video'
                )}
              </button>
            </form>

            <div className="helper-row">
              <span>Supported: x.com, twitter.com, facebook.com, fb.watch</span>
              <span>Publicly accessible posts only · Powered by yt-dlp &amp; ffmpeg</span>
            </div>

            {error && (
              <div className="error-box" role="alert">
                <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>{error}</span>
              </div>
            )}

            {preview && (
              <div className="preview-card" id="video-preview-card">
                <div className="preview-thumb">
                  {preview.thumbnailUrl ? (
                    <img src={thumbnailSrc(preview.thumbnailUrl)} alt={preview.title} />
                  ) : (
                    <div className="thumb-placeholder">
                      <Film size={32} />
                    </div>
                  )}
                  {preview.durationSec ? (
                    <span className="duration-tag">{formatDuration(preview.durationSec)}</span>
                  ) : null}
                </div>

                <div className="preview-meta">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <PlatformTag platform={preview.platform} />
                    {preview.author && <span className="preview-author">{preview.author}</span>}
                  </div>
                  <h2 className="preview-title">{preview.title}</h2>

                  <div>
                    <div
                      style={{
                        fontSize: '0.78rem',
                        fontWeight: 600,
                        color: 'var(--ink-muted)',
                        marginBottom: 8,
                        textTransform: 'uppercase',
                        letterSpacing: '0.05em',
                      }}
                    >
                      Choose format &amp; quality
                    </div>
                    <div className="quality-group">
                      {preview.qualities.map((q) => (
                        <button
                          key={q.id}
                          type="button"
                          className={`quality-btn ${selectedQuality === q.id ? 'active' : ''}`}
                          onClick={() => setSelectedQuality(q.id)}
                        >
                          <span className="quality-btn-label">{q.label}</span>
                          <span className="quality-btn-detail">{q.detail}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="preview-actions">
                    <button
                      id="save-and-download-btn"
                      type="button"
                      className="btn btn-accent"
                      disabled={downloading}
                      onClick={() => handleSave(true)}
                    >
                      {downloading ? (
                        <>
                          <Loader2 size={16} className="spin" /> Saving video…
                        </>
                      ) : (
                        <>
                          <Download size={16} /> Save &amp; download
                        </>
                      )}
                    </button>
                    <button
                      id="save-only-btn"
                      type="button"
                      className="btn btn-secondary"
                      disabled={downloading}
                      onClick={() => handleSave(false)}
                    >
                      Save to library
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>

          <section aria-labelledby="library-heading">
            <div className="library-head">
              <div className="library-title-wrap">
                <h2 id="library-heading" className="library-title">
                  Saved library
                </h2>
                <span className="library-stats">
                  {clips.length} {clips.length === 1 ? 'clip' : 'clips'} · {formatBytes(totalSize)}
                </span>
              </div>

              <div className="library-controls">
                <div className="segmented" role="tablist" aria-label="Filter by platform">
                  {[
                    { id: 'all', label: 'All' },
                    { id: 'x', label: 'X' },
                    { id: 'facebook', label: 'Facebook' },
                  ].map((item) => (
                    <button
                      key={item.id}
                      id={`filter-${item.id}`}
                      type="button"
                      role="tab"
                      aria-selected={filterPlatform === item.id}
                      className={filterPlatform === item.id ? 'active' : ''}
                      onClick={() => setFilterPlatform(item.id)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                <div className="search-box">
                  <Search size={15} />
                  <input
                    id="library-search"
                    type="search"
                    placeholder="Filter saved clips…"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>
              </div>
            </div>

            {loadingClips ? (
              <div className="empty-state">
                <p className="empty-copy">Loading library…</p>
              </div>
            ) : clips.length === 0 ? (
              <div className="empty-state">
                <div className="empty-icon">
                  <Film size={22} />
                </div>
                <h3 className="empty-title">No saved clips yet</h3>
                <p className="empty-copy">
                  Paste any public X or Facebook video URL above to fetch, pick a quality, and save
                  it here for offline playback and download.
                </p>
              </div>
            ) : (
              <div className="clips-grid">
                {clips.map((clip) => (
                  <article key={clip.id} className="clip-card">
                    <div
                      className="clip-media"
                      onClick={() => setPlayingClip(clip)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') setPlayingClip(clip);
                      }}
                    >
                      {clip.thumbnailUrl ? (
                        <img src={thumbnailSrc(clip.thumbnailUrl)} alt={clip.title} />
                      ) : (
                        <div className="thumb-placeholder">
                          {clip.isAudio ? <Music size={30} /> : <Film size={30} />}
                        </div>
                      )}
                      <div className="play-overlay">
                        <span className="play-circle">
                          <Play size={19} fill="currentColor" style={{ marginLeft: 2 }} />
                        </span>
                      </div>
                      <div className="clip-platform-corner">
                        <PlatformTag platform={clip.platform} />
                      </div>
                      {clip.durationSec ? (
                        <span className="duration-tag">{formatDuration(clip.durationSec)}</span>
                      ) : null}
                    </div>

                    <div className="clip-body">
                      <h3 className="clip-title" title={clip.title}>
                        {clip.title}
                      </h3>
                      <div className="clip-meta">
                        {clip.author && <span>{clip.author}</span>}
                        <span className="mono">{clip.qualityLabel}</span>
                        <span className="mono">{formatBytes(clip.fileSize)}</span>
                      </div>

                      <div className="clip-actions">
                        <a
                          href={`/api/clips/${clip.id}/download`}
                          className="btn btn-secondary btn-sm btn-download"
                          download
                        >
                          <Download size={14} /> Download
                        </a>
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => handleCopySource(clip)}
                          title="Copy original post link"
                          aria-label="Copy original post link"
                        >
                          {copiedId === clip.id ? <Check size={15} color="#0f766e" /> : <Copy size={15} />}
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger-ghost btn-sm"
                          style={{ padding: '7px 9px' }}
                          onClick={() => handleDelete(clip)}
                          title="Delete clip"
                          aria-label="Delete clip"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      </main>

      <footer className="footer">
        <div className="container footer-inner">
          <span>
            <strong>ClipVault</strong> — save only videos you have permission to download.
          </span>
          <span>SQLite library · Local file storage</span>
        </div>
      </footer>

      {playingClip && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPlayingClip(null);
          }}
        >
          <div className="player-modal">
            <div className="player-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                <PlatformTag platform={playingClip.platform} />
                <span className="player-title">{playingClip.title}</span>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setPlayingClip(null)}
                aria-label="Close player"
              >
                <X size={18} />
              </button>
            </div>

            <div className="player-stage">
              {playingClip.isAudio ? (
                <div className="audio-stage">
                  <Music size={42} opacity={0.7} />
                  <audio controls autoPlay src={`/api/clips/${playingClip.id}/stream`} />
                </div>
              ) : (
                <video
                  controls
                  autoPlay
                  playsInline
                  poster={playingClip.thumbnailUrl ? thumbnailSrc(playingClip.thumbnailUrl) : undefined}
                  src={`/api/clips/${playingClip.id}/stream`}
                />
              )}
            </div>

            <div className="player-foot">
              <span className="clip-meta">
                {playingClip.author && <span>{playingClip.author}</span>}
                <span className="mono">{playingClip.qualityLabel}</span>
                <span className="mono">{formatBytes(playingClip.fileSize)}</span>
              </span>
              <a
                href={`/api/clips/${playingClip.id}/download`}
                className="btn btn-accent btn-sm"
                download
              >
                <Download size={14} /> Download file
              </a>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className={`toast ${toast.isError ? 'error' : ''}`} role="status">
          {toast.message}
        </div>
      )}
    </div>
  );
}
