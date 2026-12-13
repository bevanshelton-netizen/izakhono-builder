'use client';

import { useEffect, useState } from 'react';

export default function Vibe() {
  const [account, setAccount] = useState(null);
  const [videos, setVideos] = useState([]);
  const [file, setFile] = useState(null);
  const [caption, setCaption] = useState('');
  const [mediaId, setMediaId] = useState('');
  const [status, setStatus] = useState('Loading VIBE…');
  const [busy, setBusy] = useState(false);

  async function api(path, init={}) {
    const response = await fetch('/api/vibe/' + path, { cache: 'no-store', ...init });
    const type = response.headers.get('content-type') || '';
    if (type.includes('application/json')) {
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || 'VIBE request failed');
      return data;
    }
    if (!response.ok) throw new Error('VIBE media request failed');
    return response;
  }

  async function refresh() {
    const me = await fetch('/api/auth/me', { cache: 'no-store' }).then(r=>r.json());
    if (!me.ok) { window.location.href='/'; return; }
    setAccount(me.account);
    const data = await api('vibe/feed');
    setVideos(data.videos || []);
    setStatus('Connected · ' + (data.videos || []).length + ' published videos');
  }

  useEffect(() => { refresh().catch(e=>setStatus(e.message)); }, []);

  async function upload(event) {
    event.preventDefault();
    if (!file || busy) return;
    if (!['video/mp4','video/webm'].includes(file.type)) { setStatus('Choose an MP4 or WebM video.'); return; }
    if (file.size > 25 * 1024 * 1024) { setStatus('Maximum upload size is 25 MB for this MVP.'); return; }
    setBusy(true); setStatus('Creating private media record…');
    try {
      const created = await api('media', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({mediaType:'video',mimeType:file.type}) });
      setStatus('Uploading video…');
      await api('media/'+created.media.id+'/content', { method:'PUT', headers:{'content-type':file.type}, body:file });
      setMediaId(created.media.id);
      setStatus('Upload received. It is private and awaiting moderation before publishing.');
    } catch(e) { setStatus(e.message); }
    finally { setBusy(false); }
  }

  async function publish(event) {
    event.preventDefault();
    if (!mediaId || busy) return;
    setBusy(true); setStatus('Checking moderation and publishing…');
    try {
      await api('vibe/videos', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({mediaId,caption,visibility:'public'}) });
      setMediaId(''); setCaption(''); setFile(null);
      await refresh();
      setStatus('Video published.');
    } catch(e) { setStatus(e.message); }
    finally { setBusy(false); }
  }

  async function like(video) {
    try {
      await api('vibe/videos/'+video.id+'/likes', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({active:!video.viewer_liked}) });
      await refresh();
    } catch(e) { setStatus(e.message); }
  }

  return <main className="shell">
    <header className="topbar"><a className="brand" href="/">IZAKHONO <span>VIBE 20.0</span></a><nav className="nav"><a href="/ai">AI 20.0</a><a href="/">Home</a></nav></header>
    <div className="pagehead"><div><div className="eyebrow">Creator community</div><h1>Your world. Your voice.</h1><p className="muted">Short video, creator profiles and community discovery. Chronological feed; no covert behavioural profiling.</p></div><span className="pill">{account?.handle ? '@'+account.handle : 'Checking account'}</span></div>
    <div className="card">
      <h2>Upload an original video</h2><p className="muted">MP4 or WebM · maximum 25 MB in this MVP. Uploads are held for moderation; they cannot appear publicly until approved.</p>
      <form onSubmit={upload} className="upload"><input type="file" accept="video/mp4,video/webm" onChange={e=>setFile(e.target.files?.[0] || null)} /><button className="primary" disabled={busy || !file}>{busy ? 'Working…' : 'Upload privately'}</button></form>
      {mediaId && <form onSubmit={publish} style={{marginTop:14}}><label>Caption</label><textarea value={caption} onChange={e=>setCaption(e.target.value)} maxLength={1200} placeholder="Tell the community about your video…" /><button className="primary" disabled={busy}>Publish after moderation approval</button><p className="small">Media reference: {mediaId}</p></form>}
    </div>
    <div className="status">{status}</div>
    <section style={{marginTop:26}}><div className="eyebrow">Explore</div><h2>Latest videos</h2>
      {videos.length === 0 && <p className="muted">No approved videos are available yet. Be the first to upload an original video.</p>}
      {videos.map(video=><article className="video-card" key={video.id}>
        <video controls playsInline preload="metadata" src={'/api/vibe/media/'+video.media_id+'/content'} />
        <div className="video-meta"><div><b>{video.display_name || video.handle}</b><div className="small">@{video.handle}</div></div><button onClick={()=>like(video)}>{video.viewer_liked ? '♥' : '♡'} {video.like_count}</button></div>
        {video.caption && <p>{video.caption}</p>}
        <div className="small">{video.comment_count} comments · {new Date(video.created_at).toLocaleString()}</div>
      </article>)}
    </section>
  </main>;
}