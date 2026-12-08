import asyncio
import json
import logging
import os
import re
import sqlite3
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta
from pathlib import Path
from urllib.parse import quote

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator, model_validator

import browser
import notify
import providers

log = logging.getLogger("tracker")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")

DB_PATH = os.getenv("DB_PATH", str(Path(__file__).parent / "data.db"))
DIST = Path(os.getenv("FRONTEND_DIST", Path(__file__).parent.parent / "frontend" / "dist"))
TICK_SECONDS = 20
REALERT_AFTER = timedelta(hours=24)

db = sqlite3.connect(DB_PATH, check_same_thread=False)
db.row_factory = sqlite3.Row
db.executescript("""
CREATE TABLE IF NOT EXISTS watches (
  id INTEGER PRIMARY KEY, origin TEXT, destination TEXT, depart_date TEXT, return_date TEXT,
  dep_from TEXT, dep_to TEXT, arr_from TEXT, arr_to TEXT, airlines TEXT,
  price_min INTEGER, price_max INTEGER, notify_email INTEGER, email TEXT, notify_kakao INTEGER,
  interval_minutes INTEGER, active INTEGER DEFAULT 1, created_at TEXT,
  last_checked TEXT, last_status TEXT, last_best TEXT, last_alert_price INTEGER, last_alert_at TEXT);
CREATE TABLE IF NOT EXISTS checks (
  id INTEGER PRIMARY KEY, watch_id INTEGER, checked_at TEXT, source TEXT,
  best_price INTEGER, matched INTEGER, total INTEGER, filtered INTEGER);
CREATE TABLE IF NOT EXISTS alerts (
  id INTEGER PRIMARY KEY, watch_id INTEGER, sent_at TEXT, channel TEXT, ok INTEGER, price INTEGER, detail TEXT);
CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT);
""")


def provider_name() -> str:
    return "skyscanner" if os.getenv("SKYSCANNER_API_KEY") else ("demo" if os.getenv("PROVIDER") == "demo" else "google")


def min_interval() -> int:
    return {"skyscanner": 15, "google": 1, "demo": 1}[provider_name()]


HHMM = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


class SearchIn(BaseModel):
    origin: str
    destination: str
    depart_date: date
    return_date: date | None = None
    dep_from: str = "00:00"
    dep_to: str = "23:59"
    arr_from: str = "00:00"
    arr_to: str = "23:59"
    airlines: list[str] = []          # empty = 상관없음

    @field_validator("origin", "destination")
    @classmethod
    def iata(cls, v):
        v = v.strip().upper()
        if not re.fullmatch(r"[A-Z]{3}", v):
            raise ValueError("공항 코드는 영문 3자리 (예: ICN)")
        return v

    @field_validator("dep_from", "dep_to", "arr_from", "arr_to")
    @classmethod
    def hhmm(cls, v):
        if not HHMM.match(v):
            raise ValueError("시간은 HH:MM 형식")
        return v

    @field_validator("airlines")
    @classmethod
    def codes(cls, v):
        return [c.strip().upper() for c in v if c.strip()]

    @model_validator(mode="after")
    def check_route(self):
        if self.origin == self.destination:
            raise ValueError("출발지와 도착지가 같습니다")
        if self.depart_date < date.today():
            raise ValueError("출발일이 지났습니다")
        if self.return_date and self.return_date < self.depart_date:
            raise ValueError("도착일(오는 날)이 출발일보다 빠릅니다")
        return self

    def as_row(self) -> dict:
        d = self.model_dump()
        d.update(depart_date=self.depart_date.isoformat(), return_date=self.return_date and self.return_date.isoformat(),
                 airlines=",".join(self.airlines))
        return d


class WatchIn(SearchIn):
    price_min: int = Field(0, ge=0)
    price_max: int = Field(0, ge=0)
    notify_email: bool = False
    email: str | None = None
    notify_kakao: bool = False
    interval_minutes: int = 30

    @model_validator(mode="after")
    def check_watch(self):
        if self.price_max <= 0:
            raise ValueError("목표 금액 최대값을 입력하세요")
        if self.price_max < self.price_min:
            raise ValueError("목표 금액 상한이 하한보다 작습니다")
        if not (self.notify_email or self.notify_kakao):
            raise ValueError("알림 방법을 하나 이상 선택하세요")
        if self.notify_email and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", self.email or ""):
            raise ValueError("이메일 주소를 확인하세요")
        if self.interval_minutes < min_interval():
            raise ValueError(f"확인 주기는 최소 {min_interval()}분")
        return self


def in_window(t: str | None, start: str, end: str) -> bool:
    if t is None:
        return True
    return start <= t <= end if start <= end else (t >= start or t <= end)  # overnight window


def filter_flights(w: dict, flights: list[dict]) -> list[dict]:
    codes = set(filter(None, (w["airlines"] or "").split(",")))
    return sorted((f for f in flights
                   if in_window(f["dep"], w["dep_from"], w["dep_to"])
                   and in_window(f["arr"], w["arr_from"], w["arr_to"])
                   and (not codes or codes & set(f.get("airline_codes") or [f["airline_code"]]))),   # any operated leg
                  key=lambda f: (f["price"] is None, f["price"] or 0))   # priceless flights last


def should_alert(w: dict, price: int, now: datetime) -> bool:
    if not (w["price_min"] <= price <= w["price_max"]):
        return False
    if w["last_alert_price"] is None or price < w["last_alert_price"]:
        return True
    return now - datetime.fromisoformat(w["last_alert_at"]) >= REALERT_AFTER


def kakao_tokens() -> dict:
    row = db.execute("SELECT v FROM kv WHERE k='kakao'").fetchone()
    return json.loads(row["v"]) if row else {}


def save_kakao_tokens(t: dict) -> None:
    db.execute("INSERT OR REPLACE INTO kv VALUES ('kakao', ?)", (json.dumps(t),))
    db.commit()


# Notification settings: saved from the UI (kv 'settings'), env vars as fallback.
# ponytail: secrets sit in the local SQLite file in plain text; fine for a single-user box, encrypt if shared.
SETTING_ENV = {"smtp_host": "SMTP_HOST", "smtp_port": "SMTP_PORT", "smtp_user": "SMTP_USER", "smtp_password": "SMTP_PASSWORD",
               "smtp_from": "SMTP_FROM", "kakao_rest_key": "KAKAO_REST_API_KEY", "kakao_client_secret": "KAKAO_CLIENT_SECRET"}
SECRETS = {"smtp_password", "kakao_client_secret"}


def settings() -> dict:
    row = db.execute("SELECT v FROM kv WHERE k='settings'").fetchone()
    saved = json.loads(row["v"]) if row else {}
    return {k: saved.get(k) or os.getenv(env, "") for k, env in SETTING_ENV.items()}


def row_out(r) -> dict:
    d = dict(r)
    d["airlines"] = [c for c in (d["airlines"] or "").split(",") if c]
    d["last_best"] = json.loads(d["last_best"]) if d["last_best"] else None
    d["link"] = providers.skyscanner_link(d["origin"], d["destination"], d["depart_date"], d["return_date"])
    return d


async def send_alerts(w: dict, best: dict, link: str) -> list[dict]:
    route = f"{w['origin']}→{w['destination']} {w['depart_date']}" + (f" ~ {w['return_date']}" if w["return_date"] else "")
    text = (f"[항공권 목표가 도달] {route}\n{best['airline']} {best['dep']}→{best['arr']}\n"
            f"{best['price']:,}원 (목표 {w['price_min']:,}~{w['price_max']:,}원)")
    jobs = []
    if w["notify_email"]:
        jobs.append(("email", asyncio.to_thread(notify.send_email, settings(), w["email"], text.split("\n")[0] + f" {best['price']:,}원", f"{text}\n\n{link}")))
    if w["notify_kakao"]:
        jobs.append(("kakao", asyncio.to_thread(notify.send_kakao, settings(), kakao_tokens(), text, link, save_kakao_tokens)))
    results = []
    for channel, job in jobs:
        try:
            await job
            results.append({"channel": channel, "ok": True, "detail": text})
        except Exception as e:  # keep checking other channels/watches
            log.warning("alert %s failed: %s", channel, e)
            results.append({"channel": channel, "ok": False, "detail": f"{type(e).__name__}: {e}"})
    return results


async def run_check(watch_id: int) -> dict:
    w = dict(db.execute("SELECT * FROM watches WHERE id=?", (watch_id,)).fetchone())
    now = datetime.now()
    try:
        source, flights = await providers.search(w)
    except Exception as e:
        log.warning("search failed for %s: %s", watch_id, e)
        db.execute("UPDATE watches SET last_checked=?, last_status=? WHERE id=?",
                   (now.isoformat(timespec="seconds"), f"error: {e}"[:300], watch_id))
        db.commit()
        return row_out(db.execute("SELECT * FROM watches WHERE id=?", (watch_id,)).fetchone())

    matches = filter_flights(w, flights)
    best = next((f for f in matches if f["price"]), None)
    alert = bool(best) and should_alert(w, best["price"], now)
    status = "no_match" if not best else ("alerted" if alert else ("in_range" if w["price_min"] <= best["price"] <= w["price_max"] else "watching"))
    db.execute("INSERT INTO checks (watch_id, checked_at, source, best_price, matched, total, filtered) VALUES (?,?,?,?,?,?,?)",
               (watch_id, now.isoformat(timespec="seconds"), source, best and best["price"], int(alert), len(flights), len(matches)))
    db.execute("UPDATE watches SET last_checked=?, last_status=?, last_best=? WHERE id=?",
               (now.isoformat(timespec="seconds"), status, json.dumps(best, ensure_ascii=False) if best else None, watch_id))
    if alert:
        link = best.get("link") or providers.skyscanner_link(w["origin"], w["destination"], w["depart_date"], w["return_date"])
        for r in await send_alerts(w, best, link):
            db.execute("INSERT INTO alerts (watch_id, sent_at, channel, ok, price, detail) VALUES (?,?,?,?,?,?)",
                       (watch_id, now.isoformat(timespec="seconds"), r["channel"], int(r["ok"]), best["price"], r["detail"]))
        db.execute("UPDATE watches SET last_alert_price=?, last_alert_at=? WHERE id=?",
                   (best["price"], now.isoformat(timespec="seconds"), watch_id))
    db.commit()
    return row_out(db.execute("SELECT * FROM watches WHERE id=?", (watch_id,)).fetchone())


async def scheduler():
    # ponytail: one in-process loop, checks run sequentially; move to a job queue if hundreds of watches
    while True:
        try:
            now = datetime.now()
            db.execute("UPDATE watches SET active=0, last_status='expired' WHERE active=1 AND depart_date < ?",
                       (date.today().isoformat(),))
            db.commit()
            for w in db.execute("SELECT id, interval_minutes, last_checked FROM watches WHERE active=1").fetchall():
                if not w["last_checked"] or now - datetime.fromisoformat(w["last_checked"]) >= timedelta(minutes=w["interval_minutes"]):
                    await run_check(w["id"])
        except Exception:
            log.exception("scheduler tick failed")
        await asyncio.sleep(TICK_SECONDS)


@asynccontextmanager
async def lifespan(_):
    task = asyncio.create_task(scheduler())
    yield
    task.cancel()


app = FastAPI(title="Flight price tracker", lifespan=lifespan)


@app.get("/api/meta")
def meta():
    return {
        "provider": provider_name(),
        "min_interval": min_interval(),
        "airlines": providers.AIRLINES,
        "email_ready": bool(settings()["smtp_host"]),
        "kakao_ready": bool(settings()["kakao_rest_key"]),
        "kakao_connected": bool(kakao_tokens().get("access_token")),
        "browser_view": os.getenv("BROWSER_VIEW", "http://localhost:8788/vnc.html?autoconnect=1&resize=scale&reconnect=1&show_dot=1"),
    }


@app.post("/api/search")
async def search_now(q: SearchIn):
    w = q.as_row()
    try:
        source, flights = await providers.search(w)
    except Exception as e:
        raise HTTPException(502, f"시세 조회 실패: {e}")
    matches = filter_flights(w, flights)
    link = (matches or flights or [{}])[0].get("link") or providers.skyscanner_link(
        w["origin"], w["destination"], w["depart_date"], w["return_date"])
    return {"source": source, "total": len(flights), "flights": matches, "link": link,
            "searched_at": datetime.now().isoformat(timespec="seconds")}


@app.get("/api/watches")
def list_watches():
    return [row_out(r) for r in db.execute("SELECT * FROM watches ORDER BY id DESC")]


@app.post("/api/watches", status_code=201)
async def create_watch(w: WatchIn):
    cur = db.execute(
        """INSERT INTO watches (origin, destination, depart_date, return_date, dep_from, dep_to, arr_from, arr_to,
           airlines, price_min, price_max, notify_email, email, notify_kakao, interval_minutes, created_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
        (w.origin, w.destination, w.depart_date.isoformat(), w.return_date and w.return_date.isoformat(),
         w.dep_from, w.dep_to, w.arr_from, w.arr_to, ",".join(w.airlines), w.price_min, w.price_max,
         int(w.notify_email), w.email if w.notify_email else None, int(w.notify_kakao), w.interval_minutes,
         datetime.now().isoformat(timespec="seconds")))
    db.commit()
    return await run_check(cur.lastrowid)


def _get(watch_id: int):
    r = db.execute("SELECT * FROM watches WHERE id=?", (watch_id,)).fetchone()
    if not r:
        raise HTTPException(404, "추적 항목 없음")
    return r


class Toggle(BaseModel):
    active: bool


@app.patch("/api/watches/{watch_id}")
def toggle_watch(watch_id: int, body: Toggle):
    _get(watch_id)
    db.execute("UPDATE watches SET active=? WHERE id=?", (int(body.active), watch_id))
    db.commit()
    return row_out(_get(watch_id))


@app.delete("/api/watches/{watch_id}", status_code=204)
def delete_watch(watch_id: int):
    _get(watch_id)
    for t in ("checks", "alerts"):
        db.execute(f"DELETE FROM {t} WHERE watch_id=?", (watch_id,))
    db.execute("DELETE FROM watches WHERE id=?", (watch_id,))
    db.commit()


@app.post("/api/watches/{watch_id}/check")
async def check_now(watch_id: int):
    _get(watch_id)
    return await run_check(watch_id)


@app.get("/api/watches/{watch_id}/history")
def history(watch_id: int):
    return [dict(r) for r in db.execute(
        "SELECT checked_at, best_price, source FROM checks WHERE watch_id=? ORDER BY id DESC LIMIT 50", (watch_id,))][::-1]


@app.get("/api/alerts")
def alerts():
    return [dict(r) for r in db.execute(
        """SELECT a.*, w.origin, w.destination, w.depart_date FROM alerts a JOIN watches w ON w.id=a.watch_id
           ORDER BY a.id DESC LIMIT 30""")]


def _kakao_redirect(req: Request) -> str:
    return os.getenv("KAKAO_REDIRECT_URI") or str(req.url_for("kakao_callback"))


@app.get("/api/settings")
def get_settings(req: Request):
    cfg = settings()
    out = {k: ("" if k in SECRETS else v) for k, v in cfg.items()}
    out.update({f"{k}_set": bool(cfg[k]) for k in SECRETS})
    out["kakao_connected"] = bool(kakao_tokens().get("access_token"))
    out["kakao_redirect_uri"] = _kakao_redirect(req)
    return out


class SettingsIn(BaseModel):
    smtp_host: str = ""
    smtp_port: str = "587"
    smtp_user: str = ""
    smtp_password: str = ""      # empty = keep the saved one
    smtp_from: str = ""
    kakao_rest_key: str = ""
    kakao_client_secret: str = ""  # empty = keep the saved one


@app.put("/api/settings")
def put_settings(body: SettingsIn, req: Request):
    if body.smtp_port and not body.smtp_port.isdigit():
        raise HTTPException(422, "SMTP 포트는 숫자")
    row = db.execute("SELECT v FROM kv WHERE k='settings'").fetchone()
    saved = json.loads(row["v"]) if row else {}
    new = {k: v.strip() for k, v in body.model_dump().items()}
    for k in SECRETS:
        if not new[k]:
            new[k] = saved.get(k, "")
    if new["kakao_rest_key"] != saved.get("kakao_rest_key", ""):
        save_kakao_tokens({})  # tokens belong to the old app key
    db.execute("INSERT OR REPLACE INTO kv VALUES ('settings', ?)", (json.dumps(new),))
    db.commit()
    return get_settings(req)


class TestIn(BaseModel):
    channel: str
    email: str | None = None


@app.post("/api/notify/test")
async def notify_test(body: TestIn):
    text = "[최저가 레이더] 테스트 알림입니다. 목표가에 도달하면 이렇게 알려드려요."
    try:
        if body.channel == "email":
            if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", body.email or ""):
                raise RuntimeError("받을 이메일 주소를 확인하세요")
            await asyncio.to_thread(notify.send_email, settings(), body.email, "[최저가 레이더] 테스트 알림", text)
        elif body.channel == "kakao":
            await asyncio.to_thread(notify.send_kakao, settings(), kakao_tokens(), text, "https://www.google.com/travel/flights", save_kakao_tokens)
        else:
            raise RuntimeError("알 수 없는 채널")
    except Exception as e:
        raise HTTPException(400, f"{type(e).__name__}: {e}")
    return {"ok": True}


class OpenIn(BaseModel):
    url: str


@app.post("/api/browser/open")
async def browser_open(body: OpenIn):
    try:
        await browser.open_url(body.url)
    except ValueError as e:
        raise HTTPException(400, str(e))
    except Exception as e:
        raise HTTPException(503, f"내장 브라우저에 연결하지 못했어요: {e}")
    return {"ok": True}


@app.get("/api/browser/vendors")
async def browser_vendors():
    try:
        return await browser.vendors()
    except Exception as e:
        raise HTTPException(503, f"내장 브라우저에 연결하지 못했어요: {e}")


class ChooseIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)


@app.post("/api/browser/choose")
async def browser_choose(body: ChooseIn):
    try:
        ok = await browser.choose(body.name)
    except Exception as e:
        raise HTTPException(503, f"내장 브라우저에 연결하지 못했어요: {e}")
    if not ok:
        raise HTTPException(404, "그 판매처 버튼을 찾지 못했어요. 브라우저 화면에서 직접 눌러 주세요.")
    return {"ok": True}


@app.get("/api/kakao/login")
def kakao_login(req: Request):
    try:
        return RedirectResponse(notify.kakao_authorize_url(settings(), _kakao_redirect(req)))
    except RuntimeError as e:
        raise HTTPException(400, str(e))


@app.get("/api/kakao/callback", name="kakao_callback")
def kakao_callback(req: Request, code: str | None = None, error: str | None = None, error_description: str | None = None):
    if not code:
        return RedirectResponse(f"/?kakao=error&msg={quote(error_description or error or 'cancelled')}")
    try:
        t = notify.kakao_exchange_code(settings(), code, _kakao_redirect(req))
    except RuntimeError as e:
        return RedirectResponse(f"/?kakao=error&msg={quote(str(e))}")
    save_kakao_tokens({"access_token": t["access_token"], "refresh_token": t.get("refresh_token")})
    return RedirectResponse("/?kakao=connected")


@app.post("/api/kakao/disconnect")
def kakao_disconnect():
    try:
        notify.kakao_unlink(kakao_tokens())
    finally:
        save_kakao_tokens({})
    return {"ok": True}


if DIST.exists():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        f = DIST / path
        if path and f.is_file():
            return FileResponse(f)
        # index.html must not be cached, or an open tab keeps running an old bundle against a newer API
        return FileResponse(DIST / "index.html", headers={"Cache-Control": "no-cache"})
