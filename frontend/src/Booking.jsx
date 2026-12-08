import { useCallback, useEffect, useRef, useState } from 'react'

const won = (n) => (n > 0 ? `${Number(n).toLocaleString('ko-KR')}원` : null)

async function api(path, opts = {}) {
  const r = await fetch(`/api${path}`, { headers: { 'Content-Type': 'application/json' }, ...opts })
  const data = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(data.detail || `요청 실패 (${r.status})`)
  return data
}

// In-app booking: a real Chromium (browser container) streamed via noVNC that the user drives,
// plus the vendor rows read from that same screen so they can compare and continue from here.
export default function Booking({ booking, viewUrl }) {
  const [state, setState] = useState({ loading: true, vendors: [], lowest: null, error: '' })
  const [msg, setMsg] = useState('')
  const tries = useRef(0)

  const read = useCallback(async () => {
    try {
      const v = await api('/browser/vendors')
      setState({ loading: !v.vendors.length, vendors: v.vendors, lowest: v.lowest, error: '' })
      return v.vendors.length > 0
    } catch (e) {
      setState((s) => ({ ...s, loading: false, error: e.message }))
      return true
    }
  }, [])

  useEffect(() => {
    if (!booking) return
    let stop = false
    tries.current = 0
    setMsg('')
    setState({ loading: true, vendors: [], lowest: null, error: '' })
    const tick = async () => {
      if (stop) return
      const done = await read()
      if (!done && ++tries.current < 15) setTimeout(tick, 1500)
      else if (!done) setState((s) => ({ ...s, loading: false }))
    }
    setTimeout(tick, 2500)   // give the page a moment to load its vendor list
    return () => { stop = true }
  }, [booking, read])

  if (!booking) {
    return (
      <div className="empty">
        <div className="radar" aria-hidden="true" />
        <b>NO FLIGHT SELECTED</b>
        <span>검색 결과에서 '예약하기'를 누르면 여기서 판매처별 가격을 비교하고 바로 예약할 수 있어요.</span>
      </div>
    )
  }

  const choose = async (v) => {
    setMsg('')
    try {
      await api('/browser/choose', { method: 'POST', body: JSON.stringify({ name: v.name }) })
      setMsg(`${v.name} 예약 화면으로 넘어가는 중이에요. 아래 브라우저에서 이어서 진행하세요.`)
    } catch (e) {
      setMsg(e.message)
    }
  }
  const sorted = [...state.vendors].sort((a, b) => (a.price ?? 1e12) - (b.price ?? 1e12))
  const cheapest = sorted.find((v) => v.price)?.price
  const f = booking.flight

  return (
    <div className="booking">
      <div className="bk-head">
        <div>
          <b className="res-route">{booking.q.origin} ✈ {booking.q.destination}</b>
          <span className="res-meta">{f.airline} {f.flight_no} · {f.dep}→{f.arr} · {booking.q.return_date ? '왕복' : '편도'} · 목록가 {won(f.price) || '가격 미제공'}</span>
        </div>
        <div className="bk-actions">
          <button type="button" className="btn ghost" onClick={() => { setState((s) => ({ ...s, loading: true })); read() }}>판매처 다시 읽기</button>
          <a className="btn ghost" href={f.link} target="_blank" rel="noreferrer" title="내 브라우저 새 탭에서 열기">새 탭 ↗</a>
        </div>
      </div>

      <div className="vendors">
        {state.error && <p className="hint warn">{state.error}</p>}
        {state.loading && <p className="hint">판매처 가격을 불러오는 중이에요…</p>}
        {!state.loading && !state.error && !sorted.length && (
          <p className="hint">{booking.q.return_date ? '왕복은 아래 화면에서 오는 편을 먼저 고르면 판매처 목록이 나와요. 고른 뒤 "판매처 다시 읽기"를 누르세요.' : '판매처 목록을 찾지 못했어요. 아래 화면을 확인한 뒤 "판매처 다시 읽기"를 눌러 주세요.'}</p>
        )}
        {sorted.length > 0 && (
          <ul className="vendor-list">
            {sorted.map((v) => (
              <li key={v.name} className={v.price && v.price === cheapest ? 'best' : ''}>
                <span className="v-name">{v.name}{v.notes.includes('항공사') ? <em>항공사 직판</em> : null}</span>
                <span className="v-note">{v.notes.filter((n) => n !== '항공사').join(' · ')}</span>
                <span className="v-price">{won(v.price) || <i>사이트에서 가격 확인</i>}</span>
                <button type="button" className="btn" onClick={() => choose(v)}>이 판매처로 계속 ›</button>
              </li>
            ))}
          </ul>
        )}
        {msg && <p className="flash ok">{msg}</p>}
      </div>

      <div className="rb-frame">
        <span className="rb-label">내장 브라우저 · 직접 클릭해서 조작할 수 있어요</span>
        <iframe title="예약 브라우저" src={viewUrl} />
      </div>
    </div>
  )
}
