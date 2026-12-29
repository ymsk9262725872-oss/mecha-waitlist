import React, { useEffect, useState, useCallback } from 'react';
import { createRoot } from 'react-dom/client';
import { createClient } from '@supabase/supabase-js';
import {
  Ticket, Users, Megaphone, XCircle,
  LogIn, LogOut, RefreshCw, Leaf
} from 'lucide-react';
import './style.css';

const url = import.meta.env.VITE_SUPABASE_URL?.trim().replace(/\/+$/, '');
const key = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

let supabase = null;

try {
  if (url && key) supabase = createClient(url, key);
} catch (e) {
  console.error('Supabase 설정 오류:', e);
}

function App() {
  const [mode, setMode] = useState('guest');
  const [rows, setRows] = useState([]);
  const [settings, setSettings] = useState({ max_waiting: 50 });
  const [myNo, setMyNo] = useState(
    () => Number(localStorage.getItem('mecha_ticket') || 0)
  );
  const [session, setSession] = useState(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [limit, setLimit] = useState('50');

  const load = useCallback(async () => {
    if (!supabase) return;

    const [
      { data: ticketData, error: ticketError },
      { data: settingData, error: settingError }
    ] = await Promise.all([
      supabase.from('tickets')
        .select('ticket_no,status,created_at')
        .order('ticket_no'),
      supabase.from('queue_settings')
        .select('max_waiting')
        .eq('id', 1)
        .single()
    ]);

    if (ticketError) throw ticketError;
    if (settingError) throw settingError;

    setRows(ticketData || []);

    if (settingData) {
      setSettings(settingData);
      setLimit(String(settingData.max_waiting));
    }
  }, []);

  const checkAdmin = useCallback(async (currentSession) => {
    if (!supabase || !currentSession?.user?.id) {
      setIsAdmin(false);
      return false;
    }

    const { data, error } = await supabase
      .from('admins')
      .select('user_id')
      .eq('user_id', currentSession.user.id)
      .maybeSingle();

    if (error) throw error;

    const allowed = !!data;
    setIsAdmin(allowed);
    return allowed;
  }, []);

  useEffect(() => {
    if (!supabase) {
      setNotice('Supabase 환경변수를 확인해 주세요.');
      return;
    }

    let active = true;

    const start = async () => {
      try {
        await load();

        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;

        if (active && data.session) {
          setSession(data.session);
          await checkAdmin(data.session);
        }
      } catch (e) {
        if (active) setNotice(e.message);
      }
    };

    start();

    const { data: authData } = supabase.auth.onAuthStateChange(
      (_event, newSession) => {
        setSession(newSession);

        if (!newSession) {
          setIsAdmin(false);
          return;
        }

        Promise.resolve().then(() => checkAdmin(newSession))
          .catch(e => setNotice(e.message));
      }
    );

    const channel = supabase
      .channel('queue-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tickets' },
        () => load().catch(e => setNotice(e.message))
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'queue_settings' },
        () => load().catch(e => setNotice(e.message))
      )
      .subscribe();

    return () => {
      active = false;
      authData.subscription.unsubscribe();
      supabase.removeChannel(channel);
    };
  }, [load, checkAdmin]);

  const waiting = rows.filter(x => x.status === 'waiting');

  const called = rows
    .filter(x => x.status === 'called')
    .sort((a, b) => a.ticket_no - b.ticket_no);

  const current = called.length
    ? called[called.length - 1].ticket_no
    : 0;

  const mine = rows.find(x => x.ticket_no === myNo);

  const myAhead = mine
    ? waiting.filter(x => x.ticket_no < myNo).length
    : 0;

  const run = async (fn) => {
    if (!supabase) {
      setNotice('Supabase 연결을 확인해 주세요.');
      return;
    }

    setBusy(true);
    setNotice('');

    try {
      await fn();
      await load();
    } catch (e) {
      setNotice(e.message || '요청에 실패했어요.');
    } finally {
      setBusy(false);
    }
  };

  const issue = () => run(async () => {
    const ownerToken = crypto.randomUUID();

    const { data, error } = await supabase.rpc('issue_ticket', {
      p_owner_token: ownerToken
    });

    if (error) throw error;

    const ticketNo = Number(data);

    if (!Number.isFinite(ticketNo) || ticketNo <= 0) {
      throw new Error('번호표 발급 결과가 올바르지 않아요.');
    }

    localStorage.setItem('mecha_ticket', String(ticketNo));
    localStorage.setItem('mecha_ticket_token', ownerToken);
    setMyNo(ticketNo);
    setNotice(`NO. ${ticketNo} 발급 완료!`);
  });

  const cancel = () => run(async () => {
    const ownerToken = localStorage.getItem('mecha_ticket_token');

    if (!ownerToken) throw new Error('번호표 인증 정보를 찾을 수 없어요.');

    const { error } = await supabase.rpc('cancel_my_ticket', {
      p_ticket_no: myNo,
      p_owner_token: ownerToken
    });

    if (error) throw error;

    localStorage.removeItem('mecha_ticket');
    localStorage.removeItem('mecha_ticket_token');
    setMyNo(0);
    setNotice('대기표가 취소되었어요.');
  });

  const callNext = () => run(async () => {
    if (!isAdmin) throw new Error('운영진 권한이 필요해요.');

    const { error } = await supabase.rpc('call_next');
    if (error) throw error;

    setNotice('다음 대기자를 호출했어요.');
  });

  const setStatus = (no, status) => run(async () => {
    if (!isAdmin) throw new Error('운영진 권한이 필요해요.');

    const { error } = await supabase.rpc('admin_set_ticket_status', {
      p_ticket_no: no,
      p_status: status
    });

    if (error) throw error;
  });

  const saveLimit = () => run(async () => {
    if (!isAdmin) throw new Error('운영진 권한이 필요해요.');

    const n = Number(limit);

    if (!Number.isInteger(n) || n < 1 || n > 10000) {
      throw new Error('1~10,000명 사이로 입력해 주세요.');
    }

    const { error } = await supabase.rpc('admin_set_limit', {
      p_limit: n
    });

    if (error) throw error;

    setNotice('대기 인원 제한을 저장했어요.');
  });
const resetQueue = () => {
  const confirmed = window.confirm(
    '정말 전체 대기표를 초기화할까요?\n모든 대기표와 기록이 삭제되고 번호가 001부터 다시 시작됩니다.'
  );

  if (!confirmed) return;

  return run(async () => {
    if (!isAdmin) throw new Error('운영진 권한이 필요해요.');

    const { error } = await supabase.rpc('admin_reset_queue');

    if (error) throw error;

    localStorage.removeItem('mecha_ticket');
    localStorage.removeItem('mecha_ticket_token');

    setMyNo(0);
    setNotice('전체 대기열이 초기화되었어요. 다음 번호는 001입니다.');
  });
};
  const login = () => run(async () => {
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password
    });

    if (error) throw error;

    const allowed = await checkAdmin(data.session);

    if (!allowed) {
      await supabase.auth.signOut();
      throw new Error('등록되지 않은 운영진 계정이에요.');
    }

    setSession(data.session);
    setPassword('');
    setNotice('로그인 성공!');
  });

  const logout = () => run(async () => {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;

    setSession(null);
    setIsAdmin(false);
    setMode('guest');
    setNotice('로그아웃했어요.');
  });

  const statusLabel = s => ({
    waiting: '대기 중',
    called: '호출됨',
    done: '입장 완료',
    cancelled: '취소됨'
  }[s] || s);

  return (
    <main className="shell">
      <header className="hero">
        <div className="topline">
          <span>상상도서관 · FESTIVAL</span>
          <span className="live"><i /> LIVE QUEUE</span>
        </div>

        <div className="heroBody">
          <div className="mascot">🦎</div>
          <div>
            <p className="eyebrow">WELCOME TO THE LIBRARY</p>
            <h1>메챠읽어보라멜레온</h1>
            <h2>대기소</h2>
            <p className="heroSub">책장을 넘기듯, 차례를 기다려 주세요!</p>
          </div>
        </div>

        <div className="leaf leaf1">✦</div>
        <div className="leaf leaf2">✿</div>
      </header>

      <nav className="tabs">
        <button
          className={mode === 'guest' ? 'active' : ''}
          onClick={() => setMode('guest')}
        >
          <Ticket size={17} /> 방문객
        </button>

        <button
          className={mode === 'admin' ? 'active' : ''}
          onClick={() => setMode('admin')}
        >
          <Users size={17} /> 운영진
        </button>
      </nav>

      {notice && <section className="notice">{notice}</section>}

      {mode === 'guest' ? (
        <section className="content">
          <div className="sectionTitle">
            <div>
              <p className="eyebrow">YOUR PLACE IN LINE</p>
              <h3>나의 대기표</h3>
            </div>
            <span className="roundIcon"><Ticket /></span>
          </div>

          <div className="currentCard">
            <p>현재 호출 번호</p>
            <strong>
              {current ? `NO. ${String(current).padStart(3, '0')}` : '아직 호출 전이에요'}
            </strong>
            <div className="stats">
              <span>대기 중 <b>{waiting.length}명</b></span>
              <span>접수 한도 <b>{settings.max_waiting}명</b></span>
            </div>
          </div>

          {mine?.status === 'waiting' ? (
            <div className="ticketCard">
              <span className="pill green">대기 중</span>
              <p className="ticketLabel">나의 번호</p>
              <div className="ticketNo">NO. {String(myNo).padStart(3, '0')}</div>
              <p className="ahead">
                내 앞에 <b>{myAhead}명</b>이 기다리고 있어요.
              </p>
              <button
                className="button danger ghost full"
                disabled={busy}
                onClick={cancel}
              >
                <XCircle size={17} /> 대기 취소
              </button>
            </div>
          ) : mine?.status === 'called' ? (
            <div className="ticketCard called">
              <span className="pill purple">호출 완료</span>
              <div className="ticketNo">NO. {String(myNo).padStart(3, '0')}</div>
              <h3>지금 입장해 주세요!</h3>
              <p>운영진에게 번호를 보여주세요.</p>
            </div>
          ) : mine?.status === 'done' ? (
            <div className="ticketCard">
              <span className="pill green">입장 완료</span>
              <div className="ticketNo">NO. {String(myNo).padStart(3, '0')}</div>
              <p>이용해 주셔서 감사합니다!</p>
            </div>
          ) : mine?.status === 'cancelled' ? (
            <div className="notice">이전 대기표는 취소되었어요.</div>
          ) : null}

          <button
            className="button primary full big"
            disabled={
              busy ||
              waiting.length >= settings.max_waiting ||
              (mine && ['waiting', 'called'].includes(mine.status))
            }
            onClick={issue}
          >
            <Ticket size={19} />
            {busy ? '처리 중…' :
              waiting.length >= settings.max_waiting
                ? '대기 접수 마감'
                : '번호표 발급받기'}
          </button>

          <p className="smallNote">
            ※ 번호표는 발급 순서대로 자동 부여됩니다.
          </p>
        </section>
      ) : (
        <section className="content">
          {!session ? (
            <div className="loginCard">
              <div className="sectionTitle">
                <div>
                  <p className="eyebrow">STAFF ONLY</p>
                  <h3>운영진 로그인</h3>
                </div>
                <span className="roundIcon"><LogIn /></span>
              </div>

              <p className="smallNote">
                관리자 계정으로 로그인해야 대기열을 관리할 수 있어요.
              </p>

              <label>
                이메일
                <input
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  type="email"
                  placeholder="관리자 이메일"
                />
              </label>

              <label>
                비밀번호
                <input
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  type="password"
                  placeholder="비밀번호"
                />
              </label>

              <button
                className="button primary full"
                disabled={busy || !email || !password}
                onClick={login}
              >
                로그인
              </button>
            </div>
          ) : !isAdmin ? (
            <div className="notice">
              운영진 권한을 확인하고 있어요.
            </div>
          ) : (
            <>
              <div className="sectionTitle">
                <div>
                  <p className="eyebrow">QUEUE CONTROL</p>
                  <h3>운영진 관리</h3>
                </div>
                <button className="iconButton" onClick={logout}>
                  <LogOut size={17} /> 로그아웃
                </button>
              </div>

              <div className="adminStats">
                <div>
                  <Users />
                  <strong>{waiting.length}</strong>
                  <span>대기 인원</span>
                </div>
                <div>
                  <Megaphone />
                  <strong>{current || '-'}</strong>
                  <span>마지막 호출</span>
                </div>
              </div>

              <div className="settingsCard">
                <h4>대기 인원 제한</h4>
                <div className="limitRow">
                  <input
                    type="number"
                    min="1"
                    max="10000"
                    value={limit}
                    onChange={e => setLimit(e.target.value)}
                  />
                  <button
                    className="button secondary"
                    disabled={busy}
                    onClick={saveLimit}
                  >
                    저장
                  </button>
                </div>
                <p className="smallNote">
                  1~10,000명 범위에서 설정할 수 있어요.
                </p>
              </div>

              <button
                className="button primary full big"
                disabled={busy || waiting.length === 0}
                onClick={callNext}
              >
                <Megaphone size={18} /> 다음 대기자 호출
              </button>
              </button>

              <button
                className="button danger ghost full"
                disabled={busy}
                onClick={resetQueue}
              >
                <XCircle size={18} /> 전체 대기열 초기화
              </button>
              <div className="listHeader">
                <h4>전체 대기표</h4>
                <button
                  className="iconButton"
                  onClick={() => run(load)}
                >
                  <RefreshCw size={16} /> 새로고침
                </button>
              </div>

              <div className="ticketList">
                {rows.length === 0 ? (
                  <p className="empty">아직 발급된 번호표가 없어요.</p>
                ) : rows.map(t => (
                  <div className="ticketRow" key={t.ticket_no}>
                    <div>
                      <b>NO. {String(t.ticket_no).padStart(3, '0')}</b>
                      <span className={`status ${t.status}`}>
                        {statusLabel(t.status)}
                      </span>
                    </div>

                    <div className="rowActions">
                      {t.status === 'called' && (
                        <button
                          className="mini success"
                          disabled={busy}
                          onClick={() => setStatus(t.ticket_no, 'done')}
                        >
                          입장 완료
                        </button>
                      )}

                      {t.status === 'waiting' && (
                        <button
                          className="mini danger"
                          disabled={busy}
                          onClick={() => setStatus(t.ticket_no, 'cancelled')}
                        >
                          취소
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      <footer>
        <div><Leaf size={15} /> 상상도서관 축제</div>
        <span>메챠읽어보라멜레온 · WAITLIST</span>
      </footer>
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
