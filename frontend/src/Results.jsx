import { useState } from 'react'

const won = (n) => (n == null || !(n > 0) ? '가격 미제공' : `${Number(n).toLocaleString('ko-KR')}원`)
const dur = (m) => (m ? `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}` : '')
const mins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))

// Benchmarked on Skyscanner/Kayak "Best · Cheapest · Fastest" tabs. 추천 blends price, flight time, stops and
// how civilised the times are (red-eye departures / late-night arrivals cost points). Lower score = better.
// ponytail: fixed weights; expose as user preferences if people disagree with the ranking.
function timePenalty(f) {
  const d = mins(f.dep), a = mins(f.arr)
  return (d < 360 ? 1 : d < 420 ? 0.4 : 0) + (a >= 23 * 60 || a < 300 ? 0.7 : 0)
}
function ranker(list) {
  const minP = Math.min(...list.map((f) => f.price))
  const durs = list.map((f) => f.duration).filter(Boolean)
  const minD = durs.length ? Math.min(...durs) : 1, maxD = durs.length ? Math.max(...durs) : 1
  return (f) => (f.price / minP) * 0.55 + ((f.duration || maxD) / minD) * 0.3 + f.stops * 0.15 + timePenalty(f) * 0.1
}
const TABS = [
  ['best', '추천', '가격·비행시간·경유·시간대 종합'],
  ['cheap', '최저가', '가격이 가장 싼 순서'],
  ['fast', '최단시간', '비행시간이 짧은 순서'],
]

export default function Results({ result, busy, onAlert, onBook }) {
  const [sort, setSort] = useState('best')
  if (busy && !result) return <div className="empty"><div className="radar" aria-hidden="true" /><b>SCANNING</b><span>실시간 항공권을 찾는 중이에요…</span></div>
  if (!result) {
    return (
      <div className="empty">
        <div className="radar" aria-hidden="true" />
        <b>READY TO SCAN</b>
        <span>왼쪽에서 노선과 날짜를 고르고 검색하면 항공편별 가격이 여기 쫙 나와요.</span>
      </div>
    )
  }
  const { q, data } = result
  const lo = Number(q.price_min || 0), hi = Number(q.price_max || 0)
  const priced = data.flights.filter((f) => f.price > 0)
  const inRange = priced.filter((f) => f.price >= lo && (!hi || f.price <= hi))
  const score = inRange.length ? ranker(inRange) : () => 0
  const cmp = {
    best: (a, b) => score(a) - score(b),
    cheap: (a, b) => a.price - b.price || score(a) - score(b),
    fast: (a, b) => (a.duration || 1e9) - (b.duration || 1e9) || a.price - b.price,
  }
  const top = Object.fromEntries(Object.entries(cmp).map(([k, c]) => [k, [...inRange].sort(c)[0]]))
  const flights = [...inRange].sort(cmp[sort])
  const priceless = data.flights.filter((f) => !(f.price > 0))
  const ranged = lo > 0 || hi > 0
  const cheapest = inRange.length ? Math.min(...inRange.map((f) => f.price)) : null
  return (
    <div className={`results ${busy ? 'stale' : ''}`}>
      <div className="res-head">
        <div>
          <b className="res-route">{q.origin} ✈ {q.destination}</b>
          <span className="res-meta">
            {q.depart_date}{q.return_date ? ` ~ ${q.return_date} 왕복` : ' 편도'} · {ranged ? `가격 범위 내 ${inRange.length}개 · ` : ''}조건 맞는 {data.flights.length}개 / 전체 {data.total}개
            {cheapest != null && <> · 최저 <em>{won(cheapest)}</em></>}
          </span>
        </div>
      </div>
      {inRange.length > 0 && (
        <div className="sort-tabs" role="tablist" aria-label="정렬">
          {TABS.map(([k, name, why]) => (
            <button type="button" key={k} role="tab" aria-selected={sort === k} className={sort === k ? 'on' : ''} onClick={() => setSort(k)} title={why}>
              <span className="st-name">{name}</span>
              <b>{won(top[k].price)}</b>
              <span className="st-sub">{dur(top[k].duration) || '-'}{top[k].stops ? ` · 경유 ${top[k].stops}` : ' · 직항'}</span>
            </button>
          ))}
        </div>
      )}
      {inRange.length > 0 && <p className="sort-why">{TABS.find(([k]) => k === sort)[2]}{sort === 'best' ? ' (새벽 6시 전 출발·밤 11시 이후 도착은 감점)' : ''}</p>}
      {flights.length === 0 && (
        <p className="hint warn">
          {ranged && priced.length ? `가격 범위(${lo ? won(lo) : '0원'} ~ ${hi ? won(hi) : '제한 없음'})에 맞는 항공편이 없어요. 범위 밖 최저가는 ${won(Math.min(...priced.map((f) => f.price)))}이에요.`
            : `조건에 맞는 가격 정보가 없어요. 시간대나 항공사 조건을 넓혀 보세요. (전체 ${data.total}개)`}
        </p>
      )}
      <ul className="flights">
        {flights.map((f, i) => (
          <li key={`${f.flight_no}-${f.dep}-${i}`} className={f === top[sort] ? 'best' : ''}>
            <div className="f-air">
              <b>{f.airline}</b>
              <span>{f.flight_no || f.airline_code}</span>
            </div>
            <div className="f-time">
              <span className="t">{f.dep}</span>
              <span className="line"><i>{dur(f.duration)}</i><s /><i>{f.stops ? `경유 ${f.stops}${f.via?.length ? ` · ${f.via.join(', ')}` : ''}` : '직항'}</i></span>
              <span className="t">{f.arr}</span>
            </div>
            <div className="f-price">
              <span className="badges">
                {f === top.best && <span className="badge-best rec">추천</span>}
                {f.price === cheapest && <span className="badge-best">최저가</span>}
                {f === top.fast && f.duration && <span className="badge-best fast">최단</span>}
              </span>
              <b>{won(f.price)}</b>
              <span>{q.return_date ? '왕복 1인' : '편도 1인'}</span>
              {f.price_note && <span className="note" title="목록에 가격이 없어 다음 단계 페이지에서 조회한 가격">{f.price_note}</span>}
            </div>
            <div className="f-act">
              <button type="button" className="btn" onClick={() => onBook(f)}>예약하기 ›</button>
              <button type="button" className="btn ghost" onClick={() => onAlert(f.price)} title="이 노선을 이 가격 이하로 내려가면 알림">이 가격 이하 알림</button>
            </div>
          </li>
        ))}
      </ul>
      {priceless.length > 0 && (
        <>
          <p className="group-title">가격 미제공 {priceless.length}개 · 구글 목록에 운임이 없는 항공편이에요. 판매처 화면에서 항공사·여행사 가격을 확인하세요.</p>
          <ul className="flights muted">
            {priceless.map((f, i) => (
              <li key={`np-${f.flight_no}-${i}`}>
                <div className="f-air"><b>{f.airline}</b><span>{f.flight_no || f.airline_code}</span></div>
                <div className="f-time">
                  <span className="t">{f.dep}</span>
                  <span className="line"><i>{dur(f.duration)}</i><s /><i>{f.stops ? `경유 ${f.stops}${f.via?.length ? ` · ${f.via.join(', ')}` : ''}` : '직항'}</i></span>
                  <span className="t">{f.arr}</span>
                </div>
                <div className="f-price"><b className="na">가격 미제공</b><span>{f.price_note || '항공사 사이트에서 가격을 확인하세요'}</span></div>
                <div className="f-act"><button type="button" className="btn ghost" onClick={() => onBook(f)}>판매처 가격 보기 ›</button></div>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="hint">가격·좌석은 실시간으로 바뀌어요. 예약하기를 누르면 '예약' 탭에서 판매처별 가격을 비교하고, 내장 브라우저로 바로 결제까지 이어갈 수 있어요.{q.return_date ? ' 왕복은 오는 편을 고르는 화면부터 열려요.' : ''}</p>
    </div>
  )
}
