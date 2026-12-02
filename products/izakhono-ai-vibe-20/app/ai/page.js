'use client';

import { useEffect, useState } from 'react';

export default function AIWorkspace() {
  const [account, setAccount] = useState(null);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [status, setStatus] = useState('Checking account and AI runtime…');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch('/api/auth/me', { cache: 'no-store' }).then(async (r) => {
      const data = await r.json();
      if (!r.ok || !data.ok) { window.location.href = '/'; return; }
      setAccount(data.account);
      setStatus('Account verified. AI availability is checked when you send a message.');
    }).catch(() => { window.location.href = '/'; });
  }, []);

  async function send(event) {
    event.preventDefault();
    const content = draft.trim();
    if (!content || busy) return;
    const next = [...messages, { role: 'user', content }];
    setMessages(next); setDraft(''); setBusy(true); setStatus('Sending to IZAKHONO AI…');
    try {
      const response = await fetch('/api/ai/chat', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ messages: next })
      });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || 'AI request failed');
      setMessages([...next, { role: 'assistant', content: data.answer }]);
      setStatus('Connected · ' + (data.model || 'IZAKHONO AI') + ' · owned route');
    } catch (error) { setStatus(error.message); }
    finally { setBusy(false); }
  }

  return <main className="shell">
    <header className="topbar"><a className="brand" href="/">IZAKHONO <span>AI 20.0</span></a><nav className="nav"><a href="/vibe">VIBE 20.0</a><a href="/">Home</a></nav></header>
    <div className="pagehead"><div><div className="eyebrow">Intelligence workspace</div><h1>What are we building today?</h1><p className="muted">Authenticated AI chat through the IZAKHONO gateway. No external model route is accepted by this app.</p></div><span className="pill">{account?.handle ? '@'+account.handle : 'Checking account'}</span></div>
    <div className="status">{status}</div>
    <section className="chat">
      {messages.length === 0 && <div className="card"><h2>Start with an idea</h2><p className="muted">Ask for research, a plan, a draft, an explanation or help building something. The current MVP keeps this conversation in page memory only.</p></div>}
      {messages.map((m,i)=><div key={i} className={'message '+m.role}><b>{m.role === 'user' ? 'You' : 'IZAKHONO AI'}</b><div>{m.content}</div></div>)}
      <form className="composer" onSubmit={send}><textarea value={draft} onChange={e=>setDraft(e.target.value)} placeholder="Ask IZAKHONO AI…" maxLength={8000} /><button className="primary" disabled={busy || !draft.trim()}>{busy ? 'Working…' : 'Send'}</button></form>
    </section>
  </main>;
}