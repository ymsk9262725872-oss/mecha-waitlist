import React, {useEffect, useMemo, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {createClient} from '@supabase/supabase-js';
import {Ticket, Users, Megaphone, CheckCircle2, XCircle, LogIn, LogOut, RefreshCw, Leaf, BookOpen} from 'lucide-react';
import './style.css';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
const supabase = url && key ? createClient(url, key) : null;

function App(){
  const [mode,setMode]=useState('guest');
  const [rows,setRows]=useState([]);
  const [settings,setSettings]=useState({max_waiting:50});
  const [myNo,setMyNo]=useState(()=>Number(localStorage.getItem('mecha_ticket')||0));
  const [session,setSession]=useState(null);
  const [email,setEmail]=useState('');
  const [password,setPassword]=useState('');
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const [limit,setLimit]=useState('50');
  const [configured,setConfigured]=useState(!!supabase);
  const [now,setNow]=useState(Date.now());

  const load=async()=>{
    if(!supabase)return;
    const [{data:ticketData,error:e1},{data:settingData,error:e2}] = await Promise.all([
      supabase.from('tickets').select('ticket_no,status,created_at').order('ticket_no'),
      supabase.from('queue_settings').select('max_waiting').eq('id',1).single()
    ]);
    if(e1) setNotice(e1.message);
    else setRows(ticketData||[]);
    if(!e2 && settingData){setSettings(settingData);setLimit(String(settingData.max_waiting));}
  };
  useEffect(()=>{
    if(!supabase)return;
    load();
    supabase.auth.getSession().then(({data})=>setSession(data.session));
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,s)=>setSession(s));
    const channel=supabase.channel('queue-live')
      .on('postgres_changes',{event:'*',schema:'public',table:'tickets'},load)
      .on('postgres_changes',{event:'*',schema:'public',table:'queue_settings'},load)
      .subscribe();
    const timer=setInterval(()=>setNow(Date.now()),1000);
    return()=>{subscription.unsubscribe();supabase.removeChannel(channel);clearInterval(timer);};
  },[]);
  const waiting=rows.filter(x=>x.status==='waiting');
  const called=rows.filter(x=>x.status==='called').sort((a,b)=>a.ticket_no-b.ticket_no);
  const current=called.length?called[called.length-1].ticket_no:0;
  const mine=rows.find(x=>x.ticket_no===myNo);
  const myAhead=mine?waiting.filter(x=>x.ticket_no<myNo).length:0;

  const run=async(fn)=>{
    if(!supabase){setNotice('먼저 Supabase 설정을 완료해야 해요.');return;}
    setBusy(true);setNotice('');
    try{await fn();await load();}catch(e){setNotice(e.message||'요청을 처리하지 못했어요.');}
    finally{setBusy(false);}
  };
  const issue=()=>run(async()=>{
    const ownerToken=crypto.randomUUID();
    const {data,error}=await supabase.rpc('issue_ticket',{p_owner_token:ownerToken});
    if(error)throw error;
    setMyNo(data);localStorage.setItem('mecha_ticket',String(data));localStorage.setItem('mecha_ticket_token',ownerToken);
    setNotice(`대기표 NO. ${String(data).padStart(3,'0')} 발급 완료!`);
  });
  const cancel=()=>run(async()=>{
    const ownerToken=localStorage.getItem('mecha_ticket_token');
    const {error}=await supabase.rpc('cancel_my_ticket',{p_ticket_no:myNo,p_owner_token:ownerToken});
    if(error)throw error;
    localStorage.removeItem('mecha_ticket');localStorage.removeItem('mecha_ticket_token');setMyNo(0);setNotice('대기표가 취소되었어요.');
  });
  const callNext=()=>run(async()=>{
    const {error}=await supabase.rpc('call_next');
    if(error)throw error;
    setNotice('다음 대기 번호를 호출했어요.');
  });
  const setStatus=(no,status)=>run(async()=>{
    const {error}=await supabase.rpc('admin_set_ticket_status',{p_ticket_no:no,p_status:status});
    if(error)throw error;
  });
  const saveLimit=()=>run(async()=>{
    const n=Number(limit);
    if(!Number.isInteger(n)||n<1||n>10000)throw new Error('대기 인원은 1명부터 10,000명 사이의 정수로 입력해 주세요.');
    const {error}=await supabase.rpc('admin_set_limit',{p_limit:n});
    if(error)throw error;
    setNotice('대기 인원 제한을 저장했어요.');
  });
  const login=()=>run(async()=>{
    const {data,error}=await supabase.auth.signInWithPassword({email,password});
    if(error)throw error;setSession(data.session);setPassword('');
  });
  const logout=()=>run(async()=>{const {error}=await supabase.auth.signOut();if(error)throw error;setSession(null);setMode('guest');});
  const statusLabel=s=>({waiting:'대기 중',called:'호출됨',done:'입장 완료',cancelled:'취소됨'}[s]||s);

  return <main className="shell">
    <header className="hero">
      <div className="topline"><span>상상도서관 · FESTIVAL</span><span className="live"><i/> LIVE QUEUE</span></div>
      <div className="heroBody">
        <div className="mascot" aria-hidden="true">🦎</div>
        <div><p className="eyebrow">WELCOME TO THE LIBRARY</p><h1>메챠읽어보라멜레온</h1><h2>대기소</h2><p className="heroSub">책장을 넘기듯, 차례를 기다려 주세요!</p></div>
      </div>
      <div className="leaf leaf1">✦</div><div className="leaf leaf2">✿</div>
    </header>
    <nav className="tabs">
      <button className={mode==='guest'?'active':''} onClick={()=>setMode('guest')}><Ticket size={17}/> 방문객</button>
      <button className={mode==='admin'?'active':''} onClick={()=>setMode('admin')}><Users size={17}/> 운영진</button>
    </nav>
    {!configured&&<section className="notice warning">아직 서버 연결 전이에요. 아래 안내에 따라 Supabase 환경변수를 설정해 주세요.</section>}
    {notice&&<section className="notice">{notice}</section>}
    {mode==='guest'?<section className="content">
      <div className="sectionTitle"><div><p className="eyebrow">YOUR PLACE IN LINE</p><h3>나의 대기표</h3></div><span className="roundIcon"><Ticket/></span></div>
      <div className="currentCard"><p>현재 호출 번호</p><strong>{current?`NO. ${String(current).padStart(3,'0')}`:'아직 호출 전이에요'}</strong><div className="stats"><span>대기 중 <b>{waiting.length}명</b></span><span>접수 한도 <b>{settings.max_waiting}명</b></span></div></div>
      {mine?.status==='waiting'?<div className="ticketCard"><span className="pill green">대기 중</span><p className="ticketLabel">나의 번호</p><div className="ticketNo">NO. {String(myNo).padStart(3,'0')}</div><p className="ahead">내 앞에 <b>{myAhead}명</b>이 기다리고 있어요.</p><button className="button danger ghost full" disabled={busy} onClick={cancel}><XCircle size={17}/> 대기 취소</button></div>
      :mine?.status==='called'?<div className="ticketCard called"><span className="pill purple">호출 완료</span><div className="ticketNo">NO. {String(myNo).padStart(3,'0')}</div><h3>지금 입장해 주세요!</h3><p>운영진에게 번호를 보여주세요.</p></div>
      :mine?.status==='done'?<div className="ticketCard"><span className="pill green">입장 완료</span><div className="ticketNo">NO. {String(myNo).padStart(3,'0')}</div><p>이용해 주셔서 감사합니다!</p></div>
      :mine?.status==='cancelled'?<div className="notice">이전 대기표는 취소되었어요. 새 번호표를 발급받을 수 있어요.</div>:null}
      <button className="button primary full big" disabled={busy||waiting.length>=settings.max_waiting||(mine&&['waiting','called'].includes(mine.status))} onClick={issue}><Ticket size={19}/>{busy?'처리 중…':waiting.length>=settings.max_waiting?'대기 접수 마감':'번호표 발급받기'}</button>
      <p className="smallNote">※ 대기표 번호는 발급 순서대로 자동 부여됩니다. 이 기기에서 발급한 번호표를 다시 확인할 수 있어요.</p>
    </section>:<section className="content">
      {!session?<div className="loginCard"><div className="sectionTitle"><div><p className="eyebrow">STAFF ONLY</p><h3>운영진 로그인</h3></div><span className="roundIcon"><LogIn/></span></div><p className="smallNote">관리자 계정으로 로그인해야 대기열을 관리할 수 있어요.</p><label>이메일<input value={email} onChange={e=>setEmail(e.target.value)} type="email" placeholder="관리자 이메일"/></label><label>비밀번호<input value={password} onChange={e=>setPassword(e.target.value)} type="password" placeholder="비밀번호"/></label><button className="button primary full" disabled={busy||!email||!password} onClick={login}>로그인</button></div>
      :<><div className="sectionTitle"><div><p className="eyebrow">QUEUE CONTROL</p><h3>운영진 관리</h3></div><button className="iconButton" onClick={logout}><LogOut size={17}/> 로그아웃</button></div>
        <div className="adminStats"><div><Users/><strong>{waiting.length}</strong><span>대기 인원</span></div><div><Megaphone/><strong>{current?String(current).padStart(3,'0'):'-'}</strong><span>마지막 호출</span></div></div>
        <div className="settingsCard"><h4>대기 인원 제한</h4><div className="limitRow"><input type="number" min="1" max="10000" value={limit} onChange={e=>setLimit(e.target.value)}/><button className="button secondary" disabled={busy} onClick={saveLimit}>저장</button></div><p className="smallNote">1~10,000명 범위에서 설정할 수 있어요.</p></div>
        <button className="button primary full big" disabled={busy||waiting.length===0} onClick={callNext}><Megaphone size={18}/> 다음 대기자 호출</button>
        <div className="listHeader"><h4>전체 대기표</h4><button className="iconButton" onClick={load}><RefreshCw size={16}/> 새로고침</button></div>
        <div className="ticketList">{rows.length===0?<p className="empty">아직 발급된 번호표가 없어요.</p>:rows.map(t=><div className="ticketRow" key={t.ticket_no}><div><b>NO. {String(t.ticket_no).padStart(3,'0')}</b><span className={`status ${t.status}`}>{statusLabel(t.status)}</span></div><div className="rowActions">{t.status==='called'&&<button className="mini success" onClick={()=>setStatus(t.ticket_no,'done')}>입장 완료</button>}{t.status==='waiting'&&<button className="mini danger" onClick={()=>setStatus(t.ticket_no,'cancelled')}>취소</button>}</div></div>)}</div>
      </>}
    </section>}
    <footer><div><Leaf size={15}/> 상상도서관 축제</div><span>메챠읽어보라멜레온 · WAITLIST</span></footer>
  </main>
}
createRoot(document.getElementById('root')).render(<App/>);
