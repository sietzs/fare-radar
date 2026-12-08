"""Drive the shared in-app browser (headed Chromium in the `browser` container) over CDP.
The user operates it through the embedded noVNC view; we only navigate it and read what it shows."""
import asyncio
import itertools
import json
import os
import socket
from urllib.parse import urlparse

import httpx
import websockets

CDP = os.getenv("BROWSER_CDP", "http://localhost:9223")
_ids = itertools.count(1)

# Reads the booking-options rows the user is looking at ("<vendor>에서 예약 … ₩123,000").
VENDORS_JS = r"""
(() => {
  const rows = [...document.querySelectorAll('div,li')].filter(e => {
    const t = e.innerText || '';
    return (t.match(/에서 예약/g) || []).length === 1 && (/₩\s?[\d,]+/.test(t) || /가격을 확인/.test(t)) && t.length < 400;
  });
  const leaf = rows.filter(e => !rows.some(o => o !== e && e.contains(o)));
  const seen = new Set();
  const out = [];
  for (const e of leaf) {
    const t = e.innerText.trim();
    const name = (t.match(/^(.*?)에서 예약/s) || [])[1]?.trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const price = t.match(/₩\s?([\d,]+)/);
    const notes = t.split('\n').map(s => s.trim()).filter(s => s && !s.includes('에서 예약') && !/^₩/.test(s) && !['계속', '옵션 보기'].includes(s));
    out.push({ name, price: price ? Number(price[1].replace(/,/g, '')) : null, notes, idx: out.length });
    e.setAttribute('data-radar-vendor', String(out.length - 1));
  }
  const total = (document.body.innerText.match(/₩\s?([\d,]+)\s*\n?\s*최저 총 가격/) || [])[1];
  return { url: location.href, title: document.title, vendors: out, lowest: total ? Number(total.replace(/,/g, '')) : null,
           ready: document.readyState === 'complete' };
})()
"""

CHOOSE_JS = r"""
((name) => {
  const label = (b) => (b.getAttribute('aria-label') || b.innerText || '').trim();
  const btns = [...document.querySelectorAll('button,a,[role=button],[role=link]')];
  // Google labels each continue button like "계속해서 <vendor> ... 예약 진행"
  let btn = btns.find(b => /계속/.test(label(b)) && label(b).includes(name));
  if (!btn) {  // fallback: nearest ancestor of the vendor row that holds exactly one vendor and a 계속 button
    let el = [...document.querySelectorAll('[data-radar-vendor]')].find(e => e.innerText.trim().startsWith(name));
    while (el && !btn && ((el.innerText.match(/에서 예약/g) || []).length <= 1)) {
      btn = [...el.querySelectorAll('button,a,[role=button],[role=link]')].find(b => /^계속/.test(label(b)));
      el = el.parentElement;
    }
  }
  if (!btn) return null;
  btn.scrollIntoView({ block: 'center' });
  const r = btn.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, visible: r.width > 0 && r.height > 0 };
})
"""

# "예약 옵션 N개 더보기" — extra vendors sit collapsed until this is pressed
MORE_JS = r"""
(() => {
  const b = [...document.querySelectorAll('button,[role=button]')].find(e => /더보기|more options/i.test(e.innerText || e.getAttribute('aria-label') || ''));
  if (!b) return null;
  b.scrollIntoView({ block: 'center' });
  const r = b.getBoundingClientRect();
  return r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
})()
"""


def _base() -> str:
    # Chrome only accepts an IP or "localhost" in the Host header of DevTools requests
    u = urlparse(CDP)
    return f"http://{socket.gethostbyname(u.hostname)}:{u.port}"


async def _page_ws() -> str:
    base = _base()
    async with httpx.AsyncClient(timeout=10) as c:
        pages = [t for t in (await c.get(f"{base}/json/list")).json() if t.get("type") == "page"]
        if not pages:
            pages = [(await c.put(f"{base}/json/new?about:blank")).json()]
    ws = pages[0]["webSocketDebuggerUrl"]
    return ws.replace(urlparse(ws).netloc, urlparse(base).netloc)


async def _call(method: str, params: dict | None = None):
    async with websockets.connect(await _page_ws(), max_size=2**24, open_timeout=10) as ws:
        mid = next(_ids)
        await ws.send(json.dumps({"id": mid, "method": method, "params": params or {}}))
        while True:
            msg = json.loads(await asyncio.wait_for(ws.recv(), 20))
            if msg.get("id") == mid:
                if "error" in msg:
                    raise RuntimeError(msg["error"].get("message"))
                return msg.get("result", {})


async def _eval(expr: str):
    r = await _call("Runtime.evaluate", {"expression": expr, "returnByValue": True, "awaitPromise": True})
    if r.get("exceptionDetails"):
        raise RuntimeError(r["exceptionDetails"].get("text", "script error"))
    return r.get("result", {}).get("value")


async def open_url(url: str) -> None:
    if urlparse(url).hostname not in ("www.google.com", "google.com"):
        raise ValueError("Google Flights 링크만 열 수 있어요")
    # close vendor tabs left over from the last booking so the view shows one page
    base = _base()
    async with httpx.AsyncClient(timeout=10) as c:
        pages = [t for t in (await c.get(f"{base}/json/list")).json() if t.get("type") == "page"]
        for t in pages[1:]:
            await c.get(f"{base}/json/close/{t['id']}")
        if pages:
            await c.get(f"{base}/json/activate/{pages[0]['id']}")
    await _call("Page.navigate", {"url": url})


async def vendors() -> dict:
    return await _eval(VENDORS_JS)


async def _click(pt: dict) -> None:
    for kind in ("mouseMoved", "mousePressed", "mouseReleased"):
        await _call("Input.dispatchMouseEvent", {"type": kind, "x": pt["x"], "y": pt["y"], "button": "left", "clickCount": 1})


async def choose(name: str) -> bool:
    """Press the vendor's 계속 button with a real mouse click (Google ignores script .click())."""
    find = f"{CHOOSE_JS}({json.dumps(name)})"
    pt = await _eval(find)
    if pt and not pt["visible"]:
        more = await _eval(MORE_JS)
        if more:
            await _click(more)
            await asyncio.sleep(0.8)
        pt = await _eval(find)
    if not pt or not pt["visible"]:
        return False
    await asyncio.sleep(0.4)  # let scrollIntoView settle, then re-measure
    pt = await _eval(find) or pt
    await _click(pt)
    return True


async def reachable() -> bool:
    try:
        async with httpx.AsyncClient(timeout=3) as c:
            return (await c.get(f"{_base()}/json/version")).status_code == 200
    except Exception:
        return False
