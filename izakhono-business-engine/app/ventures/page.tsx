'use client';

import { useState } from 'react';
import { ArrowLeft, CheckCircle2, Circle, ShieldCheck, Sparkles } from 'lucide-react';

type Task = { id: string; title: string; state: string; requiresApproval: boolean; prerequisites: string[]; outputs: string[] };
type Plan = { id: string; status: string; brief: { ventureName: string; jurisdiction: string }; tasks: Task[]; guardrails: string[] };

export default function VenturesPage() {
  const [ventureName, setVentureName] = useState('');
  const [description, setDescription] = useState('');
  const [ownerId, setOwnerId] = useState('');
  const [email, setEmail] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function preview() {
    setBusy(true); setError(''); setPlan(null);
    try {
      const response = await fetch('/api/venture-plan', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ventureName, description, ownerId, jurisdiction: 'ZA', paymentProvider: 'ikhokha' }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not prepare venture plan.');
      setPlan(result.plan);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not prepare venture plan.'); }
    finally { setBusy(false); }
  }

  async function createWorkspace() {
    if (!plan) return;
    setBusy(true); setError('');
    try {
      const response = await fetch('/api/venture-workspaces', {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + accessToken },
        body: JSON.stringify({ ventureName, description, jurisdiction: 'ZA', paymentProvider: 'ikhokha' }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Workspace creation failed.');
      setError('Workspace created. Execution remains approval-gated; no external filings, payments or publication were triggered.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Workspace creation failed.'); }
    finally { setBusy(false); }
  }

  return <main style={{minHeight:'100vh',background:'#090b10',color:'#f4f5f7',padding:'28px 18px',fontFamily:'Arial,sans-serif'}}>
    <div style={{maxWidth:900,margin:'0 auto'}}>
      <a href="/" style={{color:'#c9a96e',textDecoration:'none',display:'inline-flex',gap:8,alignItems:'center'}}><ArrowLeft size={16}/> Business Engine</a>
      <div style={{marginTop:30,display:'flex',alignItems:'center',gap:12}}><Sparkles color="#c9a96e"/><span style={{letterSpacing:2,fontSize:12,color:'#c9a96e'}}>IZAKHONO BUSINESS ENGINE</span></div>
      <h1 style={{fontSize:36,margin:'12px 0'}}>Venture Control Centre</h1>
      <p style={{color:'#a7acb8',lineHeight:1.6}}>Prepare a South African business workspace and its complete, approval-gated construction plan.</p>
      <section style={{background:'#121722',border:'1px solid #293142',borderRadius:16,padding:22,marginTop:24}}>
        <h2 style={{fontSize:19,marginTop:0}}>Venture brief</h2>
        <div style={{display:'grid',gap:12}}>
          <input aria-label="Business name" placeholder="Business or venture name" value={ventureName} onChange={e=>setVentureName(e.target.value)} style={field}/>
          <textarea aria-label="Description" placeholder="What will this business do?" value={description} onChange={e=>setDescription(e.target.value)} style={{...field,minHeight:90}}/>
          <input aria-label="Owner ID" placeholder="Authenticated owner ID" value={ownerId} onChange={e=>setOwnerId(e.target.value)} style={field}/>
          <input aria-label="Business email" type="email" placeholder="Business email (must match verified owner)" value={email} onChange={e=>setEmail(e.target.value)} style={field}/>
          <input aria-label="Supabase access token" type="password" autoComplete="off" placeholder="Supabase owner access token (not saved)" value={accessToken} onChange={e=>setAccessToken(e.target.value)} style={field}/>
          <button disabled={busy} onClick={preview} style={primary}>{busy?'Preparing…':'Generate venture plan'}</button>
        </div>
        {error && <p role="status" style={{color:'#e8c98d',lineHeight:1.5}}>{error}</p>}
      </section>
      {plan && <section style={{marginTop:24,background:'#121722',border:'1px solid #293142',borderRadius:16,padding:22}}>
        <div style={{display:'flex',justifyContent:'space-between',gap:12,flexWrap:'wrap'}}><div><span style={{color:'#c9a96e',fontSize:11,letterSpacing:2}}>CONSTRUCTION ROADMAP</span><h2 style={{margin:'8px 0'}}>{plan.brief.ventureName}</h2></div><span style={{color:'#a7acb8'}}>9 stages · South Africa</span></div>
        <div style={{display:'grid',gap:10,marginTop:20}}>
          {plan.tasks.map((task,index)=><div key={task.id} style={{display:'flex',gap:12,alignItems:'flex-start',padding:'12px 0',borderTop:'1px solid #293142'}}>
            {task.state==='ready'?<CheckCircle2 color="#c9a96e"/>:<Circle color="#6d7482"/>}
            <div style={{flex:1}}><b>{index+1}. {task.title}</b><div style={{fontSize:12,color:'#a7acb8',marginTop:5}}>{task.state.replace('_',' ')} · {task.requiresApproval?'Owner approval required':'No separate approval required'}</div></div>
          </div>)}
        </div>
        <div style={{marginTop:18,padding:14,background:'#0c111a',borderRadius:10}}><div style={{display:'flex',gap:8,alignItems:'center',color:'#c9a96e'}}><ShieldCheck size={17}/> FORTRESS safeguards</div>{plan.guardrails.map(g=><p key={g} style={{fontSize:12,color:'#a7acb8',lineHeight:1.5,margin:'8px 0 0'}}>• {g}</p>)}</div>
        <button disabled={busy||!email.includes('@')||!accessToken.trim()} onClick={createWorkspace} style={{...primary,marginTop:18,width:'100%'}}>{busy?'Creating…':'Create workspace and approval queue'}</button>
        <p style={{fontSize:11,color:'#858d9c',lineHeight:1.5}}>Workspace creation writes to the configured database. Do not use this endpoint in a public deployment until the authentication gateway is enforced.</p>
      </section>}
    </div>
  </main>;
}

const field: React.CSSProperties = {width:'100%',boxSizing:'border-box',background:'#0b1018',border:'1px solid #333d4f',borderRadius:9,padding:'13px 14px',color:'#f4f5f7',fontSize:14};
const primary: React.CSSProperties = {background:'#c9a96e',color:'#111',border:0,borderRadius:9,padding:'13px 18px',fontWeight:700,cursor:'pointer'};
