import { useCallback, useEffect, useRef, useState } from 'react'
import NotifyInline from './NotifySettings.jsx'
import Booking from './Booking.jsx'
import Results from './Results.jsx'
import Sky from './Sky.jsx'

const AIRPORTS = {
  ICN: '서울 인천', GMP: '서울 김포', PUS: '부산 김해', CJU: '제주', TAE: '대구', CJJ: '청주',
  NRT: '도쿄 나리타', HND: '도쿄 하네다', KIX: '오사카 간사이', NGO: '나고야', FUK: '후쿠오카', CTS: '삿포로', OKA: '오키나와',
  TPE: '타이베이', HKG: '홍콩', MFM: '마카오', PVG: '상하이 푸둥', PEK: '베이징',
  BKK: '방콕', HKT: '푸껫', DAD: '다낭', CXR: '나트랑', PQC: '푸꾸옥', SGN: '호치민', HAN: '하노이',
  MNL: '마닐라', CEB: '세부', SIN: '싱가포르', BKI: '코타키나발루', DPS: '발리', GUM: '괌', SPN: '사이판',
  HNL: '호놀룰루', LAX: '로스앤젤레스', SFO: '샌프란시스코', JFK: '뉴욕', YVR: '밴쿠버', SYD: '시드니',
  DXB: '두바이', IST: '이스탄불', CDG: '파리', LHR: '런던', FRA: '프랑크푸르트', FCO: '로마', BCN: '바르셀로나',
}
const PRESETS = [['전체', '00:00', '23:59'], ['새벽', '00:00', '06:00'], ['오전', '06:00', '12:00'], ['오후', '12:00', '18:00'], ['저녁', '18:00', '23:59']]
const PROVIDERS = { google: 'Google Flights', skyscanner: 'Skyscanner API', demo: 'Demo' }
const STATUS = {
  alerted: ['목표가 도달 · 알림 보냄', 'good'], in_range: ['목표 범위 안 · 알림 완료', 'good'],
  watching: ['목표가 대기 중', 'idle'], no_match: ['조건에 맞는 항공편 없음', 'warn'], expired: ['출발일 지남', 'off'],
}

const day = (offset) => new Date(Date.now() + offset * 864e5 - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10)
const won = (n) => (n == null ? '-' : `${Number(n).toLocaleString('ko-KR')}원`)  // watch/alert prices are always real fares
const digits = (s) => s.replace(/[^\d]/g, '')
const fmt = (s) => (s ? Number(s).toLocaleString('ko-KR') : '')
const pad = (n) => String(n).padStart(2, '0')

async function api(path, opts = {}) {
  const r = await fetch(`/api${path}`, { headers: { 'Content-Type': 'application/json' }, ...opts })
  if (r.status === 204) return null
  const data = await r.json().catch(() => ({}))
  if (!r.ok) {
    const d = data.detail
    throw new Error(Array.isArray(d) ? d.map((e) => e.msg.replace(/^Value error, /, '')).join(' · ') : d || `요청 실패 (${r.status})`)
  }
  return data
}

const initial = {
  origin: 'ICN', destination: '', depart_date: day(30), return_date: day(34), roundtrip: true,
  dep_from: '00:00', dep_to: '23:59', arr_from: '00:00', arr_to: '23:59', airlines: [],
  price_min: '', price_max: '', notify_email: true, email: '', notify_kakao: false, interval_minutes: 30,
}

export default function App() {
  const [meta, setMeta] = useState(null)
  const [watches, setWatches] = useState([])
  const [alerts, setAlerts] = useState([])
  const [form, setForm] = useState(initial)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [alertOn, setAlertOn] = useState(false)     // 알림 받기 toggle: off = search only, on = search + track
  const [kakaoBack, setKakaoBack] = useState(null)  // result of the Kakao login redirect
  const [rightTab, setRightTab] = useState('results')
  const [result, setResult] = useState(null)        // {q, data}
  const [booking, setBooking] = useState(null)      // {q, flight} shown in the 예약 tab
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e }))

  const refresh = useCallback(async () => {
    const [w, a] = await Promise.all([api('/watches'), api('/alerts')])
    setWatches(w)
    setAlerts(a)
  }, [])

  const loadMeta = useCallback(() => api('/meta').then((m) => {
    setMeta(m)
    setForm((f) => ({ ...f, interval_minutes: Math.max(f.interval_minutes, m.min_interval) }))
  }), [])

  useEffect(() => {
    loadMeta()
    // back from Kakao login: reopen the settings on the Kakao tab with the result
    const q = new URLSearchParams(location.search)
    if (q.get('kakao')) {
      const ok = q.get('kakao') === 'connected'
      setAlertOn(true)
      setKakaoBack({ tab: 'kakao', flash: { tone: ok ? 'ok' : 'bad', text: ok ? '카카오 계정이 연결됐어요. 테스트 발송으로 확인해 보세요.' : `카카오 연결 실패: ${q.get('msg') || ''}` } })
      if (ok) setForm((f) => ({ ...f, notify_kakao: true }))
      history.replaceState(null, '', '/')
    }
    refresh()
    const id = setInterval(refresh, 15000)
    return () => clearInterval(id)
  }, [refresh, loadMeta])

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      const { roundtrip, ...rest } = form
      const q = { origin: form.origin, destination: form.destination, depart_date: form.depart_date, return_date: roundtrip ? form.return_date : null,
        dep_from: form.dep_from, dep_to: form.dep_to, arr_from: form.arr_from, arr_to: form.arr_to, airlines: form.airlines }
      setRightTab('results')
      const data = await api('/search', { method: 'POST', body: JSON.stringify(q) })
      setResult({ q: { ...q, origin: q.origin.toUpperCase(), destination: q.destination.toUpperCase(), price_min: form.price_min, price_max: form.price_max }, data })
      if (!alertOn) return
      await api('/watches', {
        method: 'POST',
        body: JSON.stringify({
          ...rest, return_date: roundtrip ? form.return_date : null,
          price_min: Number(form.price_min || 0), price_max: Number(form.price_max || 0),
          interval_minutes: Number(form.interval_minutes),
        }),
      })
      await refresh()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const toggleAirline = (code) =>
    setForm((f) => ({ ...f, airlines: f.airlines.includes(code) ? f.airlines.filter((c) => c !== code) : [...f.airlines, code] }))

  const act = async (fn) => {
    try { await fn(); await refresh() } catch (err) { alert(err.message) }
  }

  const active = watches.filter((w) => w.active).length
  // open the flight in the in-app browser; fall back to a normal tab if it isn't running
  const book = async (flight) => {
    setBooking({ q: result.q, flight })
    setRightTab('booking')
    try {
      await api('/browser/open', { method: 'POST', body: JSON.stringify({ url: flight.link }) })
    } catch {
      window.open(flight.link, '_blank', 'noopener')
    }
  }
  const goAlert = () => requestAnimationFrame(() => document.getElementById('sec-alert')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  // from a search result row: turn alerts on with that price as the ceiling
  const alertFrom = (price) => {
    setAlertOn(true)
    setForm((f) => ({ ...f, price_max: String(price) }))
    setError('')
    goAlert()
  }

  return (
    <>
      <Sky />
      <div className="page">
        <header className="top">
          <div className="hud-group">
            <span className="hud brand"><b>FARE RADAR</b> 최저가 레이더</span>
            <span className="hud hide-sm">목표가 도달 시 알림</span>
          </div>
          <div className="hud-group">
            {meta && <span className={`hud dot ${meta.provider}`}>DATA {PROVIDERS[meta.provider]}</span>}
            <span className="hud">TRACK <b>{pad(active)}</b></span>
            <span className="hud">ALERT <b>{pad(alerts.filter((a) => a.ok).length)}</b></span>
            <button type="button" className="hud hud-btn" onClick={() => { setAlertOn(true); goAlert() }}>⚙ 알림 설정</button>
          </div>
        </header>

        <main className={`grid ${(alertOn || watches.length) && rightTab !== 'booking' ? '' : 'searching'} ${rightTab === 'booking' ? 'booking-mode' : ''}`}>
          <form className="panel form" onSubmit={submit} noValidate>
            <div className="panel-head">
              <h2><span className="mfd-id">MFD 1</span>항공권 검색</h2>
              <span className="tag">{alertOn ? 'SEARCH + TRACK' : 'LIVE SEARCH'}</span>
            </div>
            <div className="panel-body">
              <Section n="01" title="노선" en="ROUTE">
                <div className="route">
                  <AirportPicker label="출발지 공항" value={form.origin} onChange={set('origin')} />
                  <button type="button" className="swap" aria-label="출발지와 도착지 바꾸기"
                    onClick={() => setForm((f) => ({ ...f, origin: f.destination, destination: f.origin }))}>
                    <span aria-hidden="true">✈</span><small>SWAP</small>
                  </button>
                  <AirportPicker label="도착지 공항" value={form.destination} onChange={set('destination')} exclude={form.origin} />
                </div>
              </Section>

              <Section n="02" title="여정 · 날짜" en="TRIP">
                <div className="seg" role="radiogroup" aria-label="여정">
                  {[[true, '왕복'], [false, '편도']].map(([v, name]) => (
                    <button type="button" key={name} role="radio" aria-checked={form.roundtrip === v} className={form.roundtrip === v ? 'on' : ''}
                      onClick={() => setForm((f) => ({ ...f, roundtrip: v }))}>{name}</button>
                  ))}
                </div>
                <div className="row">
                  <Field label="출발일 (가는 날)">
                    <input type="date" value={form.depart_date} min={day(0)} onChange={set('depart_date')} required />
                  </Field>
                  {form.roundtrip && (
                    <Field label="도착일 (오는 날)">
                      <input type="date" value={form.return_date} min={form.depart_date} onChange={set('return_date')} />
                    </Field>
                  )}
                </div>
              </Section>

              <Section n="03" title="시간대" en="TIME WINDOW">
                <TimeRange label="출발 시간대" from={form.dep_from} to={form.dep_to}
                  onChange={(a, b) => setForm((f) => ({ ...f, dep_from: a, dep_to: b }))} />
                <TimeRange label="도착 시간대" from={form.arr_from} to={form.arr_to}
                  onChange={(a, b) => setForm((f) => ({ ...f, arr_from: a, arr_to: b }))} />
                <p className="hint">가는 편 기준. 끝 시각이 더 이르면 자정을 넘기는 범위예요 (예: 22:00~02:00).</p>
              </Section>

              <Section n="04" title="항공사" en="CARRIER" id="sec-carrier">
                <div className="chips">
                  <button type="button" className={`chip ${form.airlines.length === 0 ? 'on' : ''}`} onClick={() => set('airlines')([])}>상관없음</button>
                  {meta && Object.entries(meta.airlines).map(([code, name]) => (
                    <button type="button" key={code} className={`chip ${form.airlines.includes(code) ? 'on' : ''}`} onClick={() => toggleAirline(code)}>{name}</button>
                  ))}
                </div>
              </Section>

              <Section n="05" title={alertOn ? '목표 금액' : '가격 범위'} en={alertOn ? 'TARGET · 1인 KRW' : '선택 · 1인 KRW'}>
                <div className="row price">
                  <Field label="최소">
                    <div className="won"><input inputMode="numeric" value={fmt(form.price_min)} onChange={(e) => set('price_min')(digits(e.target.value))} placeholder="0" /></div>
                  </Field>
                  <span className="tilde">~</span>
                  <Field label="최대">
                    <div className="won"><input inputMode="numeric" value={fmt(form.price_max)} onChange={(e) => set('price_max')(digits(e.target.value))} placeholder={alertOn ? '250,000' : '제한 없음'} /></div>
                  </Field>
                </div>
                <p className="hint">{alertOn
                  ? '조건에 맞는 최저가가 이 범위에 들어오면 알려요. 같은 가격은 하루 한 번, 더 내려가면 즉시.'
                  : '비워두면 전체 가격을 보여줘요. 정하면 이 범위의 항공편만 결과에 나와요.'}</p>
              </Section>

              <fieldset className={`section alert-sec ${alertOn ? 'on' : ''}`} id="sec-alert">
                <legend><span className="n">06</span>알림 받기<span className="en">NOTIFY</span></legend>
                <button type="button" role="switch" aria-checked={alertOn} className="switch-row" onClick={() => { setError(''); if (!alertOn) goAlert(); setAlertOn(!alertOn) }}>
                  <span className="sw" aria-hidden="true"><i /></span>
                  <span className="sw-text">
                    <b>{alertOn ? '목표가 알림 켜짐' : '목표가 알림 꺼짐'}</b>
                    <span>{alertOn ? '검색과 함께 이 조건을 계속 추적하고, 목표 금액에 들어오면 메일·카톡으로 알려요.' : '켜면 이 조건을 계속 추적하다가 목표 금액이 되면 알려드려요.'}</span>
                  </span>
                </button>
                {alertOn && <NotifyInline key={kakaoBack ? 'back' : 'init'} {...(kakaoBack || {})} form={form} setForm={setForm} meta={meta} onSaved={loadMeta} />}
              </fieldset>
            </div>
            <div className="panel-foot">
              {error && <p className="error" role="alert">{error}</p>}
              <button className="primary" disabled={busy}>
                <span>{busy ? '검색 중…' : alertOn ? '검색 + 알림 시작' : '항공권 검색'}</span>
                <small>{busy ? 'SCANNING' : alertOn ? 'SEARCH · TRACK' : 'SEARCH'}</small>
              </button>
            </div>
          </form>

          <div className="hud-view" aria-hidden="true">
            <div className="frame" />
            <div className="tape" />
            <div className="cap"><span className="rec">Chase cam</span><span>Fare Radar World Tour</span></div>
          </div>

          <section className="panel watch-panel">
            <div className="panel-head">
              <div className="tabs head-tabs" role="tablist">
                <button type="button" role="tab" aria-selected={rightTab === 'results'} className={rightTab === 'results' ? 'on' : ''} onClick={() => setRightTab('results')}>
                  검색 결과{result ? ` ${result.data.flights.length}` : ''}
                </button>
                <button type="button" role="tab" aria-selected={rightTab === 'booking'} className={rightTab === 'booking' ? 'on' : ''} onClick={() => setRightTab('booking')}>
                  예약
                </button>
                <button type="button" role="tab" aria-selected={rightTab === 'watches'} className={rightTab === 'watches' ? 'on' : ''} onClick={() => setRightTab('watches')}>
                  추적 중 {active}
                </button>
              </div>
              <span className="tag">{{ results: 'LIVE FARES', booking: 'BOOKING' }[rightTab] || `TARGETS ${pad(active)}`}</span>
            </div>
            <div className="panel-body">
              {rightTab === 'results' && <Results result={result} busy={busy} onAlert={alertFrom} onBook={book} />}
              {rightTab === 'booking' && <Booking booking={booking} viewUrl={meta?.browser_view} />}
              {rightTab === 'watches' && watches.length === 0 && (
                <div className="empty">
                  <div className="radar" aria-hidden="true" />
                  <b>NO TARGET LOCKED</b>
                  <span>아직 추적 중인 노선이 없어요.</span>
                  <ol className="steps">
                    <li data-n="01">노선·날짜·시간대·항공사를 고르고</li>
                    <li data-n="02">목표 금액 범위와 알림 방법을 정한 뒤</li>
                    <li data-n="03">추적 시작 → 도달하면 메일·카톡으로 알려드려요</li>
                  </ol>
                </div>
              )}
              {rightTab === 'watches' && (
                <ul className="watches">
                  {watches.map((w) => <WatchCard key={w.id} w={w} act={act} />)}
                </ul>
              )}
            </div>
          </section>

          <section className="panel log-panel">
            <div className="panel-head">
              <h2>알림 기록</h2>
              <span className="tag">LOG</span>
            </div>
            <div className="panel-body">
              {alerts.length === 0 && <p className="hint">목표가에 도달하면 여기에 남아요.</p>}
              <ul className="alerts">
                {alerts.map((a) => (
                  <li key={a.id} className={a.ok ? '' : 'fail'}>
                    <span className="sq" aria-hidden="true" />
                    <span className="when">{a.sent_at.replace('T', ' ').slice(5, 16)}</span>
                    <span>{a.origin}→{a.destination} · {won(a.price)}</span>
                    <span className="ch">{a.channel === 'email' ? '메일' : '카톡'} {a.ok ? '발송' : '실패'}</span>
                    {!a.ok && <span className="why">{a.detail}</span>}
                  </li>
                ))}
              </ul>
            </div>
          </section>
        </main>
      </div>
    </>
  )
}

// Shows the full list on focus (native <datalist> hides it once the value matches), filters by code or city name,
// and still accepts any 3-letter IATA code that isn't in the list.
function AirportPicker({ label, value, onChange, exclude }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const input = useRef(null)
  const q = query.trim().toUpperCase()
  const options = Object.entries(AIRPORTS).filter(([c, n]) => c !== exclude && (!q || c.startsWith(q) || n.includes(query.trim())))
  const listId = `ap-${label}`

  const pick = (code) => {
    onChange(code)
    setOpen(false)
    setQuery('')
    input.current?.blur()
  }
  const commitTyped = () => {
    if (/^[A-Z]{3}$/.test(q)) onChange(q)
    setOpen(false)
    setQuery('')
  }
  const onKey = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setOpen(true)
      setActive((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % Math.max(options.length, 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (open && options[active]) pick(options[active][0])
      else commitTyped()
    } else if (e.key === 'Escape') {
      setOpen(false)
      setQuery('')
    }
  }

  return (
    <div className={`airport ${open ? 'open' : ''}`} onClick={() => input.current?.focus()}>
      <span className="lbl">{label}</span>
      <input ref={input} role="combobox" aria-label={label} aria-expanded={open} aria-controls={listId} autoComplete="off"
        value={open ? query : value} placeholder={value || '선택'}
        onFocus={() => { setOpen(true); setQuery(''); setActive(0) }}
        onBlur={commitTyped}
        onChange={(e) => { setQuery(e.target.value); setActive(0); setOpen(true) }}
        onKeyDown={onKey} />
      <span className="city">{AIRPORTS[value] || (value ? '공항 코드' : '도시나 코드로 검색')}</span>
      {open && (
        <ul className="ap-list" id={listId} role="listbox">
          {options.length === 0 && <li className="ap-empty">{/^[A-Z]{3}$/.test(q) ? `Enter로 ${q} 사용` : '검색 결과 없음 · 공항 코드 3자리 입력 가능'}</li>}
          {options.map(([c, n], i) => (
            <li key={c} role="option" aria-selected={c === value} className={`${i === active ? 'active' : ''} ${c === value ? 'sel' : ''}`}
              onMouseDown={(e) => { e.preventDefault(); pick(c) }} onMouseEnter={() => setActive(i)}>
              <b>{c}</b><span>{n}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Section({ n, title, en, id, children }) {
  return (
    <fieldset className="section" id={id}>
      <legend><span className="n">{n}</span>{title}<span className="en">{en}</span></legend>
      {children}
    </fieldset>
  )
}

function Field({ label, children }) {
  return <label className="field"><span>{label}</span>{children}</label>
}

function TimeRange({ label, from, to, onChange }) {
  return (
    <div className="timerange">
      <span className="tl">{label}</span>
      <div className="row tight">
        <input type="time" value={from} onChange={(e) => onChange(e.target.value, to)} aria-label={`${label} 시작`} />
        <span className="tilde">~</span>
        <input type="time" value={to} onChange={(e) => onChange(from, e.target.value)} aria-label={`${label} 끝`} />
      </div>
      <div className="chips small">
        {PRESETS.map(([name, a, b]) => (
          <button type="button" key={name} className={`chip ${from === a && to === b ? 'on' : ''}`} onClick={() => onChange(a, b)}>{name}</button>
        ))}
      </div>
    </div>
  )
}

function WatchCard({ w, act }) {
  const [hist, setHist] = useState([])
  useEffect(() => { api(`/watches/${w.id}/history`).then(setHist) }, [w.id, w.last_checked])
  const [label, tone] = w.last_status?.startsWith('error') ? ['확인 실패', 'bad'] : STATUS[w.last_status] || ['대기', 'idle']
  const best = w.last_best
  const gap = best ? best.price - w.price_max : null
  return (
    <li className={`watch ${w.active ? '' : 'paused'} ${tone}`}>
      <div className="wtop">
        <strong className="wroute">{w.origin}<i>✈</i>{w.destination}</strong>
        <span className={`pill ${tone}`} title={w.last_status}>{w.active ? label : '일시정지'}</span>
      </div>
      <p className="wmeta">
        {w.depart_date}{w.return_date ? ` ~ ${w.return_date}` : ' 편도'} · 출발 {w.dep_from}~{w.dep_to} · 도착 {w.arr_from}~{w.arr_to}
        {' · '}{w.airlines.length ? w.airlines.join(', ') : '항공사 무관'}
      </p>
      <div className="wprice">
        <div>
          <span className="big">{best ? won(best.price) : '—'}</span>
          {best && <span className="sub">{best.airline} {best.dep}→{best.arr}{best.stops ? ` · 경유 ${best.stops}` : ' · 직항'}</span>}
        </div>
        <div className="target">
          <span>목표 {won(w.price_min)} ~ {won(w.price_max)}</span>
          {gap != null && <span className={gap <= 0 ? 'ok' : 'far'}>{gap <= 0 ? '목표 범위 도달' : `${won(gap)} 더 내려야 함`}</span>}
        </div>
      </div>
      <Gauge price={best?.price} min={w.price_min} max={w.price_max} />
      <Spark points={hist.map((h) => h.best_price).filter((p) => p != null)} max={w.price_max} />
      <div className="wfoot">
        <span>{w.last_checked ? `마지막 확인 ${w.last_checked.replace('T', ' ').slice(5, 16)} · ${w.interval_minutes}분 주기` : '확인 전'}</span>
        <div className="actions">
          <button onClick={() => act(() => api(`/watches/${w.id}/check`, { method: 'POST' }))} disabled={!w.active}>지금 확인</button>
          <button onClick={() => act(() => api(`/watches/${w.id}`, { method: 'PATCH', body: JSON.stringify({ active: !w.active }) }))}>{w.active ? '일시정지' : '재개'}</button>
          <a href={best?.link || w.link} target="_blank" rel="noreferrer">항공권 보기</a>
          <button className="danger" onClick={() => confirm('이 추적을 삭제할까요?') && act(() => api(`/watches/${w.id}`, { method: 'DELETE' }))}>삭제</button>
        </div>
      </div>
    </li>
  )
}

// target-lock style bar: green band = goal range, square = current best price
function Gauge({ price, min, max }) {
  const top = Math.max(max * 1.6, price || 0) || 1
  const pos = (v) => `${Math.min(100, (v / top) * 100)}%`
  return (
    <div className="gauge" aria-hidden="true">
      <span className="band" style={{ left: pos(min), width: `calc(${pos(max)} - ${pos(min)})` }} />
      {price != null && <span className={`mark ${price <= max && price >= min ? 'in' : ''}`} style={{ left: pos(price) }} />}
    </div>
  )
}

function Spark({ points, max }) {
  if (points.length < 2) return null
  const W = 300, H = 34
  const lo = Math.min(...points, max), hi = Math.max(...points, max)
  const y = (p) => H - 3 - ((p - lo) / (hi - lo || 1)) * (H - 6)
  const d = points.map((p, i) => `${(i / (points.length - 1)) * W},${y(p)}`).join(' ')
  return (
    <svg className="spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`최근 ${points.length}회 최저가 추이`}>
      <line x1="0" x2={W} y1={y(max)} y2={y(max)} className="goal" />
      <polyline points={d} />
    </svg>
  )
}
