import { useEffect, useState } from 'react'

const INTERVALS = [1, 2, 5, 10, 15, 30, 60, 180, 360]
const SMTP_PRESETS = {
  Gmail: { smtp_host: 'smtp.gmail.com', smtp_port: '587' },
  네이버: { smtp_host: 'smtp.naver.com', smtp_port: '587' },
  다음: { smtp_host: 'smtp.daum.net', smtp_port: '465' },
}

async function api(path, opts = {}) {
  const r = await fetch(`/api${path}`, { headers: { 'Content-Type': 'application/json' }, ...opts })
  const data = await r.json().catch(() => ({}))
  if (!r.ok) {
    const d = data.detail
    throw new Error(Array.isArray(d) ? d.map((e) => e.msg.replace(/^Value error, /, '')).join(' · ') : d || `요청 실패 (${r.status})`)
  }
  return data
}

// Inline body of the 알림 받기 accordion: channels + interval, and a collapsible 연결 설정 (SMTP / Kakao login).
export default function NotifyInline({ tab: initialTab, flash: initialFlash, form, setForm, meta, onSaved }) {
  const [tab, setTab] = useState(initialTab || (meta?.email_ready || !form.notify_kakao ? 'email' : 'kakao'))
  const [connOpen, setConnOpen] = useState(Boolean(initialFlash))
  const [cfg, setCfg] = useState(null)
  const [msg, setMsg] = useState(null)   // {tone, text}
  const [busy, setBusy] = useState('')

  useEffect(() => {
    api('/settings').then(setCfg).catch((e) => setMsg({ tone: 'bad', text: e.message }))
  }, [])
  useEffect(() => {   // back from Kakao login
    if (!initialFlash) return
    setTab(initialTab || 'kakao')
    setMsg(initialFlash)
    setConnOpen(true)
    api('/settings').then(setCfg)
  }, [initialTab, initialFlash])

  const needsSetup = (form.notify_email && !meta?.email_ready) || (form.notify_kakao && !meta?.kakao_connected)

  const f = (k) => ({ value: cfg?.[k] ?? '', onChange: (e) => setCfg((c) => ({ ...c, [k]: e.target.value })) })
  const setF = (k) => (e) => setForm((s) => ({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))

  const run = async (label, fn, ok) => {
    setBusy(label)
    setMsg(null)
    try {
      await fn()
      setMsg({ tone: 'ok', text: ok })
    } catch (e) {
      setMsg({ tone: 'bad', text: e.message })
    } finally {
      setBusy('')
    }
  }
  const save = () => run('save', async () => {
    const { smtp_host, smtp_port, smtp_user, smtp_password, smtp_from, kakao_rest_key, kakao_client_secret } = cfg
    setCfg(await api('/settings', { method: 'PUT', body: JSON.stringify({ smtp_host, smtp_port, smtp_user, smtp_password, smtp_from, kakao_rest_key, kakao_client_secret }) }))
    onSaved()
  }, '저장했어요.')
  const test = (channel) => run(`test-${channel}`, async () => {
    await api('/notify/test', { method: 'POST', body: JSON.stringify({ channel, email: form.email }) })
  }, channel === 'email' ? `${form.email} 로 테스트 메일을 보냈어요. 받은편지함(스팸함 포함)을 확인하세요.` : '카카오톡 "나와의 채팅"으로 테스트 메시지를 보냈어요.')
  const disconnect = () => run('disc', async () => {
    await api('/kakao/disconnect', { method: 'POST' })
    setCfg(await api('/settings'))
    onSaved()
  }, '카카오 연결을 해제했어요.')
  const copy = (t) => navigator.clipboard?.writeText(t).then(() => setMsg({ tone: 'ok', text: '복사했어요.' }))

  return (
    <div className="alert-body">
            <div className="notify">
              <label className={`toggle ${form.notify_email ? 'on' : ''}`}><input type="checkbox" checked={form.notify_email} onChange={setF('notify_email')} /> 이메일</label>
              <label className={`toggle ${form.notify_kakao ? 'on' : ''}`}><input type="checkbox" checked={form.notify_kakao} onChange={setF('notify_kakao')} /> 카카오톡</label>
            </div>
            {form.notify_email && (
              <label className="field"><span>받을 이메일</span>
                <input type="email" value={form.email} onChange={setF('email')} placeholder="me@example.com" autoComplete="email" />
              </label>
            )}
            <label className="field"><span>확인 주기</span>
              <select value={form.interval_minutes} onChange={setF('interval_minutes')}>
                {INTERVALS.filter((m) => !meta || m >= meta.min_interval).map((m) => (
                  <option key={m} value={m}>{m < 60 ? `${m}분마다` : `${m / 60}시간마다`}</option>
                ))}
              </select>
            </label>
            {Number(form.interval_minutes) <= 2 && <p className="hint warn">1~2분 주기는 구글에서 잠시 차단될 수 있어요. 차단되면 '확인 실패'로 표시되고 다음 주기에 다시 시도해요.</p>}

          <details className="conn" open={connOpen || needsSetup} onToggle={(e) => setConnOpen(e.currentTarget.open)}>
            <summary>
              <span>메일·카톡 연결 설정</span>
              <span className="conn-state"><i className={meta?.email_ready ? 'ok' : 'warn'} />메일 {meta?.email_ready ? '준비됨' : '미설정'}
                <i className={meta?.kakao_connected ? 'ok' : 'warn'} />카톡 {meta?.kakao_connected ? '연결됨' : '미연결'}</span>
            </summary>
            <div className="tabs" role="tablist">
              <button type="button" role="tab" aria-selected={tab === 'email'} className={tab === 'email' ? 'on' : ''} onClick={() => { setTab('email'); setMsg(null) }}>
                <i className={meta?.email_ready ? 'ok' : 'warn'} />이메일 (SMTP)
              </button>
              <button type="button" role="tab" aria-selected={tab === 'kakao'} className={tab === 'kakao' ? 'on' : ''} onClick={() => { setTab('kakao'); setMsg(null) }}>
                <i className={meta?.kakao_connected ? 'ok' : 'warn'} />카카오톡
              </button>
            </div>

            {!cfg ? <p className="hint">불러오는 중…</p> : tab === 'email' ? (
              <div className="tabpane">
                <div className="chips small">
                  <span className="hint" style={{ margin: 0, alignSelf: 'center' }}>빠른 입력</span>
                  {Object.entries(SMTP_PRESETS).map(([name, p]) => (
                    <button type="button" key={name} className={`chip ${cfg.smtp_host === p.smtp_host ? 'on' : ''}`} onClick={() => setCfg((c) => ({ ...c, ...p }))}>{name}</button>
                  ))}
                </div>
                <div className="row">
                  <label className="field" style={{ flex: 3 }}><span>SMTP 서버</span><input {...f('smtp_host')} placeholder="smtp.gmail.com" /></label>
                  <label className="field" style={{ flex: 1 }}><span>포트</span><input {...f('smtp_port')} placeholder="587" inputMode="numeric" /></label>
                </div>
                <label className="field"><span>보내는 계정 (로그인 아이디)</span><input {...f('smtp_user')} placeholder="myaccount@gmail.com" autoComplete="off" /></label>
                <label className="field"><span>앱 비밀번호</span>
                  <input {...f('smtp_password')} type="password" autoComplete="new-password" placeholder={cfg.smtp_password_set ? '저장됨 · 바꿀 때만 입력' : '16자리 앱 비밀번호'} />
                </label>
                <label className="field"><span>보내는 사람 표시 (선택)</span><input {...f('smtp_from')} placeholder="비우면 보내는 계정 사용" /></label>
                <details className="guide">
                  <summary>Gmail / 네이버 SMTP 설정 방법</summary>
                  <ol>
                    <li><b>Gmail</b>: Google 계정 → 보안 → <b>2단계 인증</b> 켜기 → <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer">앱 비밀번호</a>에서 새로 만들기 → 나온 16자리를 위 '앱 비밀번호'에 입력 (서버 smtp.gmail.com, 포트 587).</li>
                    <li><b>네이버</b>: 네이버 메일 → 환경설정 → <b>POP3/IMAP 설정</b>에서 SMTP 사용함 → 2단계 인증을 쓰면 '애플리케이션 비밀번호'를 만들어 입력 (서버 smtp.naver.com, 포트 587, 아이디는 전체 메일 주소).</li>
                    <li>저장 후 <b>테스트 발송</b>으로 위 '받을 이메일'에 실제로 오는지 확인하세요.</li>
                  </ol>
                </details>
                <div className="modal-actions">
                  <button type="button" className="btn" onClick={save} disabled={!!busy}>{busy === 'save' ? '저장 중…' : '저장'}</button>
                  <button type="button" className="btn ghost" onClick={() => test('email')} disabled={!!busy || !meta?.email_ready}>{busy === 'test-email' ? '보내는 중…' : '테스트 발송'}</button>
                </div>
              </div>
            ) : (
              <div className="tabpane">
                <ol className="guide-steps">
                  <li><a href="https://developers.kakao.com/console/app" target="_blank" rel="noreferrer">Kakao Developers</a>에 로그인 → <b>애플리케이션 추가</b>.</li>
                  <li>앱 키에서 <b>REST API 키</b>를 복사해 아래에 붙여넣기.</li>
                  <li><b>카카오 로그인</b> 활성화 ON, <b>Redirect URI</b>에 아래 주소 등록:
                    <span className="copyline"><code>{cfg.kakao_redirect_uri}</code><button type="button" className="chip" onClick={() => copy(cfg.kakao_redirect_uri)}>복사</button></span>
                  </li>
                  <li><b>동의항목</b>에서 '카카오톡 메시지 전송(talk_message)'을 선택 동의로 설정.</li>
                  <li>보안 탭에서 Client Secret을 켰다면 그 값도 입력. 저장 → <b>카카오 로그인</b> → 테스트 발송.</li>
                </ol>
                <label className="field"><span>REST API 키</span><input {...f('kakao_rest_key')} placeholder="32자리 REST API 키" autoComplete="off" /></label>
                <label className="field"><span>Client Secret (선택)</span>
                  <input {...f('kakao_client_secret')} type="password" autoComplete="new-password" placeholder={cfg.kakao_client_secret_set ? '저장됨 · 바꿀 때만 입력' : '사용하지 않으면 비워두기'} />
                </label>
                <div className="kakao-status">
                  <span className={`pill ${cfg.kakao_connected ? 'good' : 'warn'}`}>{cfg.kakao_connected ? '카카오 계정 연결됨' : '카카오 계정 미연결'}</span>
                </div>
                <div className="modal-actions">
                  <button type="button" className="btn" onClick={save} disabled={!!busy}>{busy === 'save' ? '저장 중…' : '저장'}</button>
                  {cfg.kakao_connected ? (
                    <>
                      <button type="button" className="btn ghost" onClick={() => test('kakao')} disabled={!!busy}>{busy === 'test-kakao' ? '보내는 중…' : '테스트 발송'}</button>
                      <button type="button" className="btn ghost danger" onClick={disconnect} disabled={!!busy}>연결 해제</button>
                    </>
                  ) : (
                    <a className={`kakao ${meta?.kakao_ready ? '' : 'disabled'}`} href={meta?.kakao_ready ? '/api/kakao/login' : undefined}
                      title={meta?.kakao_ready ? '' : 'REST API 키를 먼저 저장하세요'}>카카오 로그인</a>
                  )}
                </div>
              </div>
            )}
            {msg && <p className={`flash ${msg.tone}`} role="status">{msg.text}</p>}
          </details>
    </div>
  )
}
