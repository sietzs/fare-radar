"""Flight price sources. Each returns a list of flight dicts:
{price, airline, airline_code, dep, arr, ret_dep, ret_arr, link}   (times are "HH:MM")
"""
import asyncio
import base64
import json
import hashlib
import os
import random
import re
from datetime import date, datetime

from urllib.parse import urlencode

import httpx

AIRLINES = {
    "KE": "대한항공", "OZ": "아시아나항공", "7C": "제주항공", "LJ": "진에어", "TW": "티웨이항공",
    "ZE": "이스타항공", "BX": "에어부산", "RS": "에어서울", "JL": "일본항공", "NH": "전일본공수",
    "MM": "피치항공", "YP": "에어프레미아", "ZG": "ZIPAIR", "CX": "캐세이퍼시픽", "SQ": "싱가포르항공", "VJ": "비엣젯항공", "DL": "델타항공",
}

API = "https://partners.api.skyscanner.net/apiservices/v3/flights/live/search"


def skyscanner_link(origin: str, dest: str, depart: str, ret: str | None) -> str:
    d = lambda s: datetime.strptime(s, "%Y-%m-%d").strftime("%y%m%d")
    path = f"{origin.lower()}/{dest.lower()}/{d(depart)}/" + (f"{d(ret)}/" if ret else "")
    return f"https://www.skyscanner.co.kr/transport/flights/{path}?adultsv2=1&cabinclass=economy"


def _leg(origin, dest, day):
    y, m, d = map(int, day.split("-"))
    return {"originPlaceId": {"iata": origin}, "destinationPlaceId": {"iata": dest},
            "date": {"year": y, "month": m, "day": d}}


def _hhmm(dt):
    return f"{dt['hour']:02d}:{dt['minute']:02d}"


def _amount(price):
    div = {"PRICE_UNIT_MILLI": 1000, "PRICE_UNIT_CENTI": 100}.get(price.get("unit"), 1)
    return int(int(price["amount"]) / div)


def parse_results(results: dict) -> list[dict]:
    legs, carriers = results.get("legs", {}), results.get("carriers", {})
    flights = []
    for it in results.get("itineraries", {}).values():
        opts = [o for o in it.get("pricingOptions", []) if o.get("price", {}).get("amount")]
        if not opts:
            continue
        best = min(opts, key=lambda o: _amount(o["price"]))
        out = legs.get(it["legIds"][0])
        if not out:
            continue
        back = legs.get(it["legIds"][1]) if len(it["legIds"]) > 1 else None
        carrier = carriers.get((out.get("marketingCarrierIds") or [""])[0], {})
        flights.append({
            "price": _amount(best["price"]),
            "airline": carrier.get("name", "?"),
            "airline_code": carrier.get("iata") or carrier.get("displayCode") or "",
            "dep": _hhmm(out["departureDateTime"]), "arr": _hhmm(out["arrivalDateTime"]),
            "ret_dep": _hhmm(back["departureDateTime"]) if back else None,
            "ret_arr": _hhmm(back["arrivalDateTime"]) if back else None,
            "link": (best.get("items") or [{}])[0].get("deepLink"),
        })
    return flights


async def search_skyscanner(w: dict, key: str) -> list[dict]:
    legs = [_leg(w["origin"], w["destination"], w["depart_date"])]
    if w.get("return_date"):
        legs.append(_leg(w["destination"], w["origin"], w["return_date"]))
    body = {"query": {"market": "KR", "locale": "ko-KR", "currency": "KRW", "queryLegs": legs,
                      "adults": 1, "cabinClass": "CABIN_CLASS_ECONOMY"}}
    async with httpx.AsyncClient(timeout=30, headers={"x-api-key": key}) as c:
        r = await c.post(f"{API}/create", json=body)
        r.raise_for_status()
        data = r.json()
        for _ in range(8):  # poll until the search is complete
            if data.get("status") == "RESULT_STATUS_COMPLETE":
                break
            await asyncio.sleep(2)
            r = await c.post(f"{API}/poll/{data['sessionToken']}")
            r.raise_for_status()
            data = r.json()
    return parse_results(data.get("content", {}).get("results", {}))


def search_demo(w: dict, now: datetime | None = None) -> list[dict]:
    """Deterministic fake market: same route + 10-minute bucket -> same prices."""
    now = now or datetime.now()
    route = f"{w['origin']}{w['destination']}{w['depart_date']}{w.get('return_date')}"
    base = 90_000 + int(hashlib.md5(route.encode()).hexdigest(), 16) % 400_000
    rng = random.Random(f"{route}{now:%Y%m%d%H}{now.minute // 10}")
    days_out = max((date.fromisoformat(w["depart_date"]) - now.date()).days, 0)
    codes = list(AIRLINES)[:10]
    flights = []
    for _ in range(14):
        code = rng.choice(codes)
        dep_m = rng.randrange(6 * 60, 23 * 60, 5)
        arr_m = (dep_m + rng.randrange(90, 300, 5)) % (24 * 60)
        price = base * rng.uniform(0.6, 1.5) * (1.25 if days_out < 14 else 1)
        if code in ("KE", "OZ"):
            price *= 1.3
        hm = lambda m: f"{m // 60:02d}:{m % 60:02d}"
        rdep = rng.randrange(7 * 60, 22 * 60, 5)
        flights.append({
            "price": int(price) // 100 * 100, "airline": AIRLINES[code], "airline_code": code,
            "dep": hm(dep_m), "arr": hm(arr_m),
            "ret_dep": hm(rdep) if w.get("return_date") else None,
            "ret_arr": hm((rdep + 150) % 1440) if w.get("return_date") else None,
            "link": None,
        })
    return flights


GOOGLE = "https://www.google.com/travel/flights/search"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
DS1 = re.compile(r'<script class="ds:1"[^>]*>(.*?)</script>', re.S)


def google_query(w: dict):
    from fast_flights import FlightQuery, Passengers, create_query  # only used to build the ?tfs= protobuf
    legs = [FlightQuery(date=w["depart_date"], from_airport=w["origin"], to_airport=w["destination"])]
    if w.get("return_date"):
        legs.append(FlightQuery(date=w["return_date"], from_airport=w["destination"], to_airport=w["origin"]))
    return create_query(flights=legs, trip="round-trip" if w.get("return_date") else "one-way",
                        passengers=Passengers(adults=1), language="ko", currency="KRW")


# --- Google Flights ?tfs= encoder with a selected flight (protobuf, hand-rolled: fast-flights has no field for it).
# FlightData field 4 = selected segment {1 from, 2 date, 3 to, 5 airline, 6 flight number}; verified by opening
# /travel/flights/booking with it, which lands on that flight's booking options.
def _varint(n: int) -> bytes:
    out = b""
    while True:
        b, n = n & 0x7F, n >> 7
        out += bytes([b | (0x80 if n else 0)])
        if not n:
            return out


def _fld(num: int, val) -> bytes:
    if isinstance(val, int):
        return _varint(num << 3) + _varint(val)
    val = val.encode() if isinstance(val, str) else val
    return _varint(num << 3 | 2) + _varint(len(val)) + val


def _leg(day: str, o: str, d: str, segments=()) -> bytes:
    b = _fld(2, day) + _fld(13, _fld(2, o)) + _fld(14, _fld(2, d))
    for s in segments:
        b += _fld(4, _fld(1, s["from"]) + _fld(2, s["date"]) + _fld(3, s["to"]) + _fld(5, s["airline"]) + _fld(6, s["number"]))
    return b


def flight_link(w: dict, segments: list[dict]) -> str:
    """One-way: that flight's booking page. Round trip: outbound fixed, Google shows the return choices."""
    legs = [_leg(w["depart_date"], w["origin"], w["destination"], segments)]
    if w.get("return_date"):
        legs.append(_leg(w["return_date"], w["destination"], w["origin"]))
    info = b"".join(_fld(3, x) for x in legs) + _fld(8, 1) + _fld(9, 1) + _fld(19, 1 if w.get("return_date") else 2)
    page = "search" if w.get("return_date") else "booking"
    # standard base64 (URL-quoted): the urlsafe variant gets a 302 from Google
    return f"https://www.google.com/travel/flights/{page}?" + urlencode({"tfs": base64.b64encode(info).decode(), "hl": "ko", "gl": "KR", "curr": "KRW"})


def _gtime(v) -> str:
    # Google omits zero parts: [19] = 19:00, [None, 31] = 00:31
    h, m = ([*(v or []), None, None])[:2]
    return f"{h or 0:02d}:{m or 0:02d}"


def parse_google(html: str) -> list[dict]:
    m = DS1.search(html)
    if not m:
        raise RuntimeError("Google Flights 응답에서 결과 블록을 찾지 못함 (페이지 구조 변경 가능)")
    data = m.group(1).split("data:", 1)[1].rsplit(",", 1)[0]
    if data.endswith("errorHasStatus: true"):
        return []
    payload = json.loads(data)
    items = [it for block in (payload[2], payload[3]) if block and block[0] for it in block[0]]
    flights, seen = [], set()
    for it in items:
        info = it[0]
        try:
            price = it[1][0][1] or None
        except (IndexError, TypeError):
            price = None  # Google lists the flight but has no fare for it (check on the airline site)
        segs = []
        for sg in info[2] or []:
            try:
                segs.append({"from": sg[3], "to": sg[6], "date": "%04d-%02d-%02d" % tuple(sg[20]),
                             "airline": sg[22][0], "number": sg[22][1]})
            except (IndexError, TypeError):
                segs = []
                break
        f = {"price": int(price) if price else None, "airline": " · ".join(info[1] or ["?"]), "airline_code": info[0] or "",
             "airline_codes": sorted({x["airline"] for x in segs}) or [info[0] or ""],
             "dep": _gtime(info[5]), "arr": _gtime(info[8]), "ret_dep": None, "ret_arr": None, "link": None,
             "stops": max(len(info[2] or []) - 1, 0), "duration": info[9] if len(info) > 9 and isinstance(info[9], int) else None,
             "flight_no": " · ".join(f"{x['airline']}{x['number']}" for x in segs), "segments": segs,
             "via": [x["to"] for x in segs[:-1]]}
        key = f["flight_no"] or (f["airline_code"], f["dep"], f["arr"], f["price"])
        if key not in seen:
            seen.add(key)
            flights.append(f)
    return flights


async def search_google(w: dict) -> list[dict]:
    q = google_query(w)
    # follow_redirects: Google sometimes bounces through /sgsync (cookie sync) before serving results
    async with httpx.AsyncClient(timeout=30, follow_redirects=True, headers={"User-Agent": UA, "Accept-Language": "ko-KR,ko"}) as c:
        for attempt in range(2):  # Google occasionally serves a page without the results block; one retry fixes it
            r = await c.get(GOOGLE, params={**q.params(), "gl": "KR"})
            r.raise_for_status()
            if DS1.search(r.text) or attempt:
                break
            await asyncio.sleep(1.5)
        flights = parse_google(r.text)
        for f in flights:
            f["link"] = flight_link(w, f["segments"]) if f["segments"] else q.url()
            f["price_note"] = None
        await fill_missing_prices(c, w, flights)
    return flights


async def fill_missing_prices(c: httpx.AsyncClient, w: dict, flights: list[dict]) -> None:
    """Google's list sometimes has no fare for a flight (e.g. Aero K) but shows one a step deeper.
    Round trip: open the page with that outbound selected and take the cheapest return option.
    One-way: the fare only appears in the booking widget (loaded by script), so say where to check."""
    # ponytail: max 6 extra requests per search; raise if routes often have many priceless flights
    todo = [f for f in flights if not f["price"] and f["segments"]][:6]
    if not w.get("return_date"):
        for f in todo:
            f["price_note"] = "항공사 사이트에서 가격을 확인하세요"
        return

    async def one(f):
        try:
            r = await c.get(f["link"])
            options = [x for x in parse_google(r.text) if x["price"]]
        except Exception:
            options = []
        if options:
            best = min(options, key=lambda x: x["price"])
            f["price"] = best["price"]
            f["price_note"] = f"오는 편 {best['flight_no'] or best['airline']} {best['dep']} 포함 최저가"
        else:
            f["price_note"] = "항공사 사이트에서 가격을 확인하세요"

    await asyncio.gather(*(one(f) for f in todo))


async def search(w: dict) -> tuple[str, list[dict]]:
    key = os.getenv("SKYSCANNER_API_KEY")
    if key:
        return "skyscanner", await search_skyscanner(w, key)
    if os.getenv("PROVIDER") == "demo":
        return "demo", search_demo(w)
    return "google", await search_google(w)
