import { AlertCircle, CheckCircle2, Clipboard, Download, Film, Link2, Loader2, Music, Search, Trash2, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, detectPlatform, fileUrl, formatBytes, formatDuration } from './api';
import { PlatformIcon, PLATFORM_NAMES } from './icons';

const STANDARD = [1080, 720, 480, 360];
const HISTORY_KEY = 'clipvault.files';

function readHistory() {
  try {
    const list = JSON.parse(localStorage.getItem(HISTORY_KEY));
    return Array.isArray(list) ? list.filter((f) => f.expiresAt > Date.now()) : [];
  } catch {
    return [];
  }
}

function saveToDevice(id) {
  const a = document.createElement('a');
  a.href = fileUrl(id);
  a.download = '';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Starts a job and follows it until the server says done or error. */
function useJob(onDone) {
  const [job, setJob] = useState(null);
  const [error, setError] = useState('');
  const run = useRef(0);

  useEffect(() => () => { run.current++; }, []);

  async function start(create) {
    const mine = ++run.current;
    setError('');
    setJob({ status: 'starting', progress: 0 });
    try {
      let current = await create((progress) => mine === run.current && setJob({ status: 'uploading', progress }));
      let failures = 0;
      while (mine === run.current) {
        setJob(current);
        if (current.status === 'done') return onDone(current);
        if (current.status === 'error') throw new Error(current.error);
        await new Promise((r) => setTimeout(r, 700));
        try {
          current = await api.job(current.id);
          failures = 0;
        } catch (err) {
          if (err.status === 404 || ++failures > 8) throw err;
        }
      }
    } catch (err) {
      if (mine !== run.current) return;
      setJob(null);
      setError(err.message);
    }
  }

  const reset = () => { run.current++; setJob(null); setError(''); };
  return { job, error, start, reset, busy: Boolean(job) && job.status !== 'done' };
}

const STAGES = {
  starting: 'Starting',
  uploading: 'Uploading',
  queued: 'Waiting for a free slot',
  downloading: 'Downloading',
  merging: 'Merging video and sound',
  converting: 'Converting',
  done: 'Ready',
};

function ErrorBox({ message }) {
  if (!message) return null;
  return (
    <div className="error" role="alert">
      <AlertCircle size={18} />
      <span>{message}</span>
    </div>
  );
}

function Progress({ job }) {
  if (!job) return null;
  const done = job.status === 'done';
  return (
    <div className="progress" aria-live="polite">
      <div className="progress-head">
        <span>
          {done ? <CheckCircle2 size={16} /> : <Loader2 size={16} className="spin" />}
          {STAGES[job.status]}
        </span>
        <span>{job.progress}%</span>
      </div>
      <div className="track" role="progressbar" aria-valuenow={job.progress} aria-valuemin="0" aria-valuemax="100">
        <div style={{ width: `${job.progress}%` }} />
      </div>
      {done && (
        <div className="result">
          <span>
            {job.choice === 'mp3' ? 'MP3 audio' : `MP4 · ${job.file.width}×${job.file.height}`} · {formatBytes(job.file.size)} ·{' '}
            {job.file.hasAudio ? 'with sound' : 'no sound in the original'}
          </span>
          <a className="btn secondary" href={fileUrl(job.id)} download>
            <Download size={16} /> Save file
          </a>
        </div>
      )}
    </div>
  );
}

function LinkDownloader({ onFile }) {
  const [url, setUrl] = useState('');
  const [video, setVideo] = useState(null);
  const [choice, setChoice] = useState('');
  const [inspecting, setInspecting] = useState(false);
  const [error, setError] = useState('');
  const [thumbFailed, setThumbFailed] = useState(false);
  const { job, error: jobError, start, reset, busy } = useJob((done) => { onFile(done); saveToDevice(done.id); });
  const input = useRef(null);
  const platform = detectPlatform(url);

  function change(value) {
    setUrl(value);
    setError('');
    setVideo(null);
    reset();
  }

  async function paste() {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) return setError('Your clipboard is empty.');
      change(text);
    } catch {
      input.current.focus();
      setError('Your browser blocked clipboard access. Press Ctrl+V (⌘V on Mac) or long-press the box to paste.');
    }
  }

  async function inspect(event) {
    event.preventDefault();
    change(url);
    setThumbFailed(false);
    setInspecting(true);
    try {
      const found = await api.inspect(url);
      setVideo(found);
      setChoice((found.qualities.find((q) => q.id === '720') || found.qualities[0]).id);
    } catch (err) {
      setError(err.message);
    } finally {
      setInspecting(false);
    }
  }

  // The standard sizes are always listed; ones this video does not have are disabled.
  const options = video && [...new Set([...STANDARD, ...video.qualities.map((q) => Number(q.id))])]
    .sort((a, b) => b - a)
    .map((tier) => ({ tier, found: video.qualities.find((q) => q.id === String(tier)) }));

  return (
    <>
      <form onSubmit={inspect} className="url-form">
        <div className="url-box">
          {platform ? <PlatformIcon platform={platform} size={22} /> : <Link2 size={20} />}
          <input
            ref={input}
            aria-label="Video link"
            type="text"
            inputMode="url"
            autoComplete="off"
            spellCheck="false"
            placeholder="Paste a Facebook or X video link"
            value={url}
            disabled={inspecting}
            onChange={(e) => change(e.target.value)}
          />
          {url && (
            <button type="button" className="icon-btn" aria-label="Clear link" onClick={() => change('')}>
              <X size={16} />
            </button>
          )}
          <button type="button" className="btn secondary" onClick={paste}>
            <Clipboard size={15} /> Paste
          </button>
        </div>
        <button className="btn primary" disabled={!url.trim() || inspecting || busy}>
          {inspecting ? <Loader2 size={17} className="spin" /> : <Search size={17} />}
          {inspecting ? 'Inspecting…' : 'Inspect Video'}
        </button>
      </form>

      <ErrorBox message={error} />

      {video && (
        <div className="preview">
          <div className="thumb">
            {video.thumbnail && !thumbFailed ? (
              <img src={video.thumbnail} alt="" onError={() => setThumbFailed(true)} />
            ) : (
              <Film size={34} />
            )}
            {video.duration && <span className="duration">{formatDuration(video.duration)}</span>}
          </div>
          <div className="details">
            <div className="source">
              <PlatformIcon platform={video.platform} size={18} />
              {PLATFORM_NAMES[video.platform]}
              {video.duration && <span>· {formatDuration(video.duration)}</span>}
            </div>
            <h2>{video.title}</h2>

            {!video.hasAudio && <p className="note">The original post has no sound, so the download will be silent.</p>}

            <fieldset disabled={busy}>
              <legend>Choose quality</legend>
              <div className="options">
                {options.map(({ tier, found }) => (
                  <label key={tier} className={`option ${choice === String(tier) ? 'selected' : ''} ${found ? '' : 'missing'}`}>
                    <input
                      type="radio"
                      name="quality"
                      value={tier}
                      disabled={!found}
                      checked={choice === String(tier)}
                      onChange={() => { setChoice(String(tier)); reset(); }}
                    />
                    <strong>{tier}p</strong>
                    <small>{found ? `MP4 · ${found.width}×${found.height}` : 'Not in this video'}</small>
                  </label>
                ))}
                <label className={`option audio ${choice === 'mp3' ? 'selected' : ''} ${video.hasAudio ? '' : 'missing'}`}>
                  <input
                    type="radio"
                    name="quality"
                    value="mp3"
                    disabled={!video.hasAudio}
                    checked={choice === 'mp3'}
                    onChange={() => { setChoice('mp3'); reset(); }}
                  />
                  <strong><Music size={15} /> MP3</strong>
                  <small>{video.hasAudio ? 'Audio only' : 'No sound'}</small>
                </label>
              </div>
            </fieldset>

            <button className="btn primary wide" disabled={busy} onClick={() => start(() => api.createJob(video.id, choice))}>
              <Download size={17} />
              {busy ? 'Preparing…' : `Download ${choice === 'mp3' ? 'MP3' : `${choice}p MP4`}`}
            </button>
            <Progress job={job} />
            <ErrorBox message={jobError} />
          </div>
        </div>
      )}
    </>
  );
}

function WhatsAppUpload({ onFile, maxMb }) {
  const [file, setFile] = useState(null);
  const [format, setFormat] = useState('mp4');
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const { job, error: jobError, start, reset, busy } = useJob(onFile);

  function pick(picked) {
    if (!picked || busy) return;
    reset();
    setError('');
    setFile(null);
    if (maxMb && picked.size > maxMb * 1024 * 1024) return setError(`That file is ${formatBytes(picked.size)}. The limit is ${maxMb} MB.`);
    setFile(picked);
  }

  return (
    <>
      <p className="hint">
        In WhatsApp, save or share the video to your device, then choose it here. WhatsApp links cannot be downloaded.
      </p>
      <label
        className={`drop ${dragging ? 'over' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); pick(e.dataTransfer.files[0]); }}
      >
        <input type="file" accept="video/*,.mp4,.3gp,.mov,.mkv,.webm,.avi" disabled={busy} onChange={(e) => { pick(e.target.files[0]); e.target.value = ''; }} />
        <Upload size={28} />
        <strong>{file ? file.name : 'Choose a WhatsApp video'}</strong>
        <small>{file ? formatBytes(file.size) : `or drop it here · up to ${maxMb || 200} MB`}</small>
      </label>

      <ErrorBox message={error} />

      {file && (
        <>
          <fieldset disabled={busy}>
            <legend>Save as</legend>
            <div className="options two">
              {[['mp4', 'MP4 video', 'Picture and sound'], ['mp3', 'MP3', 'Audio only']].map(([id, title, sub]) => (
                <label key={id} className={`option ${format === id ? 'selected' : ''}`}>
                  <input type="radio" name="format" checked={format === id} onChange={() => { setFormat(id); reset(); }} />
                  <strong>{title}</strong>
                  <small>{sub}</small>
                </label>
              ))}
            </div>
          </fieldset>
          <button className="btn primary wide" disabled={busy} onClick={() => start((onProgress) => api.upload(file, format, onProgress))}>
            <Upload size={17} /> {busy ? 'Working…' : 'Upload and save'}
          </button>
          <Progress job={job} />
          <ErrorBox message={jobError} />
        </>
      )}
    </>
  );
}

function SavedFiles({ files, onRemove }) {
  const [playing, setPlaying] = useState(null);
  const [error, setError] = useState('');
  if (!files.length) return null;

  async function remove(id) {
    setError('');
    try {
      await api.remove(id);
    } catch (err) {
      if (err.status !== 404) return setError(err.message);
    }
    onRemove(id);
  }

  return (
    <section className="card saved">
      <h2>Your saved videos</h2>
      <p className="hint">Only listed in this browser. Files are deleted from the server after 24 hours.</p>
      <ErrorBox message={error} />
      <ul>
        {files.map((f) => (
          <li key={f.id}>
            <div className="row">
              <PlatformIcon platform={f.platform} size={26} />
              <button className="title" onClick={() => setPlaying(playing === f.id ? null : f.id)} aria-expanded={playing === f.id}>
                <strong>{f.title}</strong>
                <small>{f.label} · {formatBytes(f.size)} · tap to play</small>
              </button>
              <a className="icon-btn" href={fileUrl(f.id)} download aria-label={`Save ${f.title}`}><Download size={17} /></a>
              <button className="icon-btn" onClick={() => remove(f.id)} aria-label={`Delete ${f.title}`}><Trash2 size={17} /></button>
            </div>
            {playing === f.id &&
              (f.label === 'MP3' ? (
                <audio controls src={`${fileUrl(f.id)}?inline=1`} />
              ) : (
                <video controls playsInline src={`${fileUrl(f.id)}?inline=1`} />
              ))}
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function App() {
  const [tab, setTab] = useState('link');
  const [files, setFiles] = useState(readHistory);
  const [maxMb, setMaxMb] = useState(null);

  useEffect(() => { api.health().then((h) => setMaxMb(h.maxUploadMb)).catch(() => {}); }, []);
  useEffect(() => {
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(files)); } catch { /* private mode */ }
  }, [files]);

  const addFile = (job) =>
    setFiles((list) => [{
      id: job.id,
      title: job.title,
      platform: job.platform,
      label: job.choice === 'mp3' ? 'MP3' : /^\d+$/.test(job.choice) ? `${job.choice}p` : 'MP4',
      size: job.file.size,
      expiresAt: job.expiresAt,
    }, ...list.filter((f) => f.id !== job.id)].slice(0, 20));

  return (
    <div className="shell">
      <header>
        <div className="brand">
          <span className="logo"><Download size={18} /></span>
          ClipVault
        </div>
        <div className="platforms">
          {['facebook', 'whatsapp', 'x'].map((p) => <PlatformIcon key={p} platform={p} size={28} />)}
        </div>
      </header>

      <main>
        <h1>Save videos, <span>with the sound</span></h1>
        <p className="lead">Download public Facebook and X videos as MP4 or MP3, or upload a WhatsApp video.</p>

        <section className="card">
          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={tab === 'link'} onClick={() => setTab('link')}>
              <Link2 size={16} /> Facebook / X link
            </button>
            <button role="tab" aria-selected={tab === 'upload'} onClick={() => setTab('upload')}>
              <PlatformIcon platform="whatsapp" size={17} /> WhatsApp upload
            </button>
          </div>
          {/* Both stay mounted so switching tabs does not lose a running download. */}
          <div hidden={tab !== 'link'}><LinkDownloader onFile={addFile} /></div>
          <div hidden={tab !== 'upload'}><WhatsAppUpload onFile={addFile} maxMb={maxMb} /></div>
        </section>

        <SavedFiles files={files} onRemove={(id) => setFiles((list) => list.filter((f) => f.id !== id))} />
      </main>

      <footer>Only download videos you own or have permission to save. Public posts only.</footer>
    </div>
  );
}
