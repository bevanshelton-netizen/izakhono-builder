'use client';

import { useState } from 'react';
import { RefreshCw, ShieldCheck, Users, CreditCard, Activity, Package } from 'lucide-react';

type Metrics = {
  generated_at?: string;
  totals: {
    paid_customers: number; paid_orders: number; selected_orders:number; active_customers: number;
    customers_used_system: number; used_workspaces: number; usage_events: number;
    verified_initial_value_zar: number;
  };
  packages: Array<{package:string;selected_orders:number;paid_orders:number;paid_customers:number;active_customers:number;verified_initial_value_zar:number}>;
  usage: Array<{event_type:string;events:number;workspaces:number;last_used_at:string}>;
};
const money = (n:number) => new Intl.NumberFormat('en-ZA',{style:'currency',currency:'ZAR',maximumFractionDigits:0}).format(n||0);
const labels:Record<string,string> = {
  growth_plan_generated:'Growth plans generated',lead_captured:'Leads captured',crm_record_created:'CRM records created',
  booking_requested:'Booking requests',booking_confirmed:'Bookings confirmed',
  reception_conversation_handled:'Receptionist conversations',website_published:'Websites published',campaign_published:'Campaigns published'
};

export default function OwnerMetricsPage(){
  const [secret,setSecret]=useState('');
  const [metrics,setMetrics]=useState<Metrics|null>(null);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(false);
  async function load(){
    setLoading(true);setError('');
    try{
      const response=await fetch('/api/owner-metrics',{headers:{'x-business-engine-owner-key':secret},cache:'no-store'});
      const data=await response.json();
      if(!response.ok)throw new Error(data.error||'Unable to load owner metrics.');
      setMetrics(data.metrics);
    }catch(e){setError(e instanceof Error?e.message:'Unable to load metrics.');setMetrics(null);}
    finally{setLoading(false);}
  }
  return <main style={{minHeight:'100vh',background:'#f5f7f8',color:'#172127',padding:'28px',fontFamily:'Arial,sans-serif'}}>
    <div style={{maxWidth:1100,margin:'0 auto'}}>
      <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:16,flexWrap:'wrap'}}>
        <div><div style={{fontSize:11,letterSpacing:2,fontWeight:800,color:'#6d8d26'}}>IZAKHONO BUSINESS ENGINE</div><h1 style={{fontSize:30,margin:'8px 0'}}>Customer & Revenue Counter</h1><p style={{color:'#69777d',fontSize:14}}>Verified payments, package selection and real product usage.</p></div>
        <div style={{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap'}}><input aria-label="Owner access key" type="password" value={secret} onChange={e=>setSecret(e.target.value)} placeholder="Owner access key" style={{padding:12,border:'1px solid #d9e0e3',borderRadius:8,minWidth:210}}/><button onClick={load} disabled={loading||!secret} style={{padding:'12px 16px',border:0,borderRadius:8,background:'#a6ce39',fontWeight:800,cursor:'pointer'}}>{loading?'Loading…':'Unlock counter'}</button></div>
      </div>
      {error&&<p role="alert" style={{padding:12,background:'#fff1f0',color:'#a42e25',borderRadius:8}}>{error}</p>}
      {!metrics?<section style={{marginTop:24,padding:22,background:'#fff',border:'1px solid #e3e8ea',borderRadius:14}}><ShieldCheck size={22}/><h2 style={{fontSize:18}}>Owner-only reporting</h2><p style={{fontSize:13,color:'#69777d',lineHeight:1.6}}>Enter the server-configured BUSINESS_ENGINE_METRICS_SECRET. It is held only in this page's current memory and is not saved. The counter will show data after the database migration is applied and usage events begin recording.</p></section>:<>
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',margin:'22px 0 12px'}}><b>Verified customer totals</b><button onClick={load} disabled={loading} style={{border:'1px solid #d9e0e3',background:'#fff',padding:9,borderRadius:8,cursor:'pointer'}}><RefreshCw size={15}/></button></div>
        <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(180px,1fr))',gap:12}}>
          {[
            ['Paid customers',metrics.totals.paid_customers,Users],
            ['Packages selected',metrics.totals.selected_orders,Package],
            ['Paid orders',metrics.totals.paid_orders,CreditCard],
            ['Active customers',metrics.totals.active_customers,ShieldCheck],
            ['Customers who used system',metrics.totals.customers_used_system,Activity],
            ['Usage events',metrics.totals.usage_events,Package],
            ['Verified initial order value',money(metrics.totals.verified_initial_value_zar),CreditCard]
          ].map(([label,value,Icon]:any)=><div key={label} style={{background:'#fff',border:'1px solid #e3e8ea',borderRadius:13,padding:18}}><Icon size={19} color="#789c28"/><div style={{fontSize:12,color:'#69777d',marginTop:12}}>{label}</div><strong style={{display:'block',fontSize:27,marginTop:5}}>{value}</strong></div>)}
        </div>
        <section style={{marginTop:22,background:'#fff',border:'1px solid #e3e8ea',borderRadius:13,padding:18,overflowX:'auto'}}><h2 style={{fontSize:18}}>Packages selected and paid</h2><table style={{width:'100%',borderCollapse:'collapse',fontSize:13,minWidth:620}}><thead><tr>{['Package','Selected orders','Paid orders','Paid customers','Active customers','Verified initial value'].map(x=><th key={x} style={{textAlign:'left',padding:12,borderBottom:'1px solid #e3e8ea',color:'#69777d'}}>{x}</th>)}</tr></thead><tbody>{metrics.packages.map(p=><tr key={p.package}>{[p.package,p.selected_orders,p.paid_orders,p.paid_customers,p.active_customers,money(p.verified_initial_value_zar)].map((x,i)=><td key={i} style={{padding:12,borderBottom:'1px solid #edf0f2'}}>{x}</td>)}</tr>)}</tbody></table></section>
        <section style={{marginTop:22,background:'#fff',border:'1px solid #e3e8ea',borderRadius:13,padding:18,overflowX:'auto'}}><h2 style={{fontSize:18}}>What customers actually use</h2><table style={{width:'100%',borderCollapse:'collapse',fontSize:13,minWidth:520}}><thead><tr>{['Feature','Events','Workspaces','Last used'].map(x=><th key={x} style={{textAlign:'left',padding:12,borderBottom:'1px solid #e3e8ea',color:'#69777d'}}>{x}</th>)}</tr></thead><tbody>{metrics.usage.map(u=><tr key={u.event_type}><td style={{padding:12,borderBottom:'1px solid #edf0f2'}}>{labels[u.event_type]||u.event_type}</td><td style={{padding:12,borderBottom:'1px solid #edf0f2'}}>{u.events}</td><td style={{padding:12,borderBottom:'1px solid #edf0f2'}}>{u.workspaces}</td><td style={{padding:12,borderBottom:'1px solid #edf0f2'}}>{u.last_used_at?new Date(u.last_used_at).toLocaleString():'—'}</td></tr>)}</tbody></table></section>
        <p style={{fontSize:11,color:'#78858a',marginTop:18}}>Generated {metrics.generated_at?new Date(metrics.generated_at).toLocaleString():'just now'}. Payment counts use verified gateway-activated orders only. Value shown is the verified initial order value, not recurring revenue.</p>
      </>}
    </div>
  </main>;
}
