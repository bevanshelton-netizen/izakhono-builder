'use client';

import { useState } from 'react';

export default function Home() {
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ email: '', password: '', handle: '', displayName: '' });
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const change = (key) => (event) => setForm((old) => ({ ...old, [key]: event.target.value }));

  async function submit(event) {
    event.preventDefault();
    setBusy(true); setStatus('');
    try {
      const response = await fetch('/api/auth/' + mode, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(form)
      });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || 'Account request failed');
      window.location.href = '/ai';
    } catch (error) { setStatus(error.message); }
    finally { setBusy(false); }
  }

  return <main className="shell">
    <header className="topbar"><div className="brand">IZAKHONO <span>20.0</span></div><nav className="nav"><a href="/ai">AI 20.0</a><a href="/vibe">VIBE 20.0</a></nav></header>
    <section className="hero"><div className="eyebrow">Built by IZAKHONO</div><h1>Think bigger.<br/>Create freely.<br/><span style={{color:'var(--teal)'}}>Share your world.</span></h1><p>Two distinct experiences connected by one creator-first ecosystem: IZAKHONO AI for thinking and building, and IZAKHONO VIBE for short video and community.</p></section>
    <section className="grid">
      <article className="card"><div className="eyebrow">Intelligence workspace</div><h2>IZAKHONO AI 20.0</h2><p>Research, reason, write, plan and create with an AI workspace routed through the IZAKHONO AI gateway. Your account access is checked before inference.</p><div className="actions"><a href="/ai"><button className="primary">Open AI workspace</button></a></div></article>
      <article className="card"><div className="eyebrow">Creator community</div><h2>IZAKHONO VIBE 20.0</h2><p>A vertical video community with creator uploads, a chronological feed, likes and comments. New uploads remain private to their creator until media moderation approves them.</p><div className="actions"><a href="/vibe"><button className="primary">Open VIBE</button></a></div></article>
    </section>
    <div className="divider"></div>
    <section className="card" style={{maxWidth:650,margin:'0 auto'}}>
      <div className="eyebrow">IZAKHONO account</div><h2>{mode === 'login' ? 'Welcome back' : 'Create your account'}</h2>
      <p className="muted">Sign in with your existing CONNECTA account. The same IZAKHONO identity and safety controls are reused; your password is sent only to the CONNECTA authentication service.</p>
      <form onSubmit={submit} className="formgrid">
        {mode === 'register' && <><div><label>Display name</label><input required value={form.displayName} onChange={change('displayName')} /></div><div><label>Username</label><input required value={form.handle} onChange={change('handle')} /></div></>}
        <div className="full"><label>Email</label><input type="email" required value={form.email} onChange={change('email')} autoComplete="email" /></div>
        <div className="full"><label>Password</label><input type="password" required value={form.password} onChange={change('password')} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /></div>
        <div className="full"><button className="primary" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}</button></div>
      </form>
      {status && <div className="status">{status}</div>}
      <p className="small">{mode === 'login' ? 'New to IZAKHONO? ' : 'Already registered? '}<button type="button" onClick={() => {setMode(mode === 'login' ? 'register' : 'login');setStatus('');}}>{mode === 'login' ? 'Create an account' : 'Sign in'}</button></p>
    </section>
    <p className="small" style={{textAlign:'center',marginTop:24}}>Private beta foundation. Payments, creator payouts, livestreaming and public launch remain disabled pending their separate approval gates.</p>
  </main>;
}