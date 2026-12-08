"""Alert channels: email (SMTP) and KakaoTalk "나에게 보내기".
`cfg` is the merged settings dict (saved in the app, falling back to env vars)."""
import json
import smtplib
from email.message import EmailMessage
from urllib.parse import urlencode

import httpx

KAUTH = "https://kauth.kakao.com/oauth"
MEMO_URL = "https://kapi.kakao.com/v2/api/talk/memo/default/send"
UNLINK_URL = "https://kapi.kakao.com/v1/user/unlink"


def send_email(cfg: dict, to: str, subject: str, body: str) -> None:
    host = cfg.get("smtp_host")
    if not host:
        raise RuntimeError("SMTP 서버 미설정 (알림 설정 > 이메일)")
    msg = EmailMessage()
    msg["Subject"], msg["To"] = subject, to
    msg["From"] = cfg.get("smtp_from") or cfg.get("smtp_user")
    msg.set_content(body)
    port = int(cfg.get("smtp_port") or 587)
    with (smtplib.SMTP_SSL if port == 465 else smtplib.SMTP)(host, port, timeout=20) as s:
        s.ehlo()
        if port != 465 and s.has_extn("starttls"):
            s.starttls()
            s.ehlo()
        if cfg.get("smtp_user"):
            s.login(cfg["smtp_user"], cfg.get("smtp_password") or "")
        s.send_message(msg)


def kakao_authorize_url(cfg: dict, redirect_uri: str) -> str:
    if not cfg.get("kakao_rest_key"):
        raise RuntimeError("카카오 REST API 키 미설정 (알림 설정 > 카카오톡)")
    return f"{KAUTH}/authorize?" + urlencode({"response_type": "code", "client_id": cfg["kakao_rest_key"],
                                              "redirect_uri": redirect_uri, "scope": "talk_message"})


def _token_request(cfg: dict, data: dict) -> dict:
    data["client_id"] = cfg.get("kakao_rest_key")
    if cfg.get("kakao_client_secret"):
        data["client_secret"] = cfg["kakao_client_secret"]
    r = httpx.post(f"{KAUTH}/token", data=data, timeout=20)
    if r.status_code >= 400:
        raise RuntimeError(f"카카오 토큰 발급 실패: {r.text[:200]}")
    return r.json()


def kakao_exchange_code(cfg: dict, code: str, redirect_uri: str) -> dict:
    return _token_request(cfg, {"grant_type": "authorization_code", "code": code, "redirect_uri": redirect_uri})


def kakao_unlink(tokens: dict) -> None:
    if tokens.get("access_token"):
        httpx.post(UNLINK_URL, headers={"Authorization": f"Bearer {tokens['access_token']}"}, timeout=20)


def send_kakao(cfg: dict, tokens: dict, text: str, url: str, save_tokens) -> None:
    """tokens: {access_token, refresh_token}. Refreshes once on 401 and persists via save_tokens."""
    if not tokens.get("access_token"):
        raise RuntimeError("카카오 계정 미연결 (알림 설정 > 카카오톡 > 카카오 로그인)")
    template = {"object_type": "text", "text": text[:200], "button_title": "항공권 보기",
                "link": {"web_url": url, "mobile_web_url": url}}

    def post():
        return httpx.post(MEMO_URL, headers={"Authorization": f"Bearer {tokens['access_token']}"},
                          data={"template_object": json.dumps(template, ensure_ascii=False)}, timeout=20)

    r = post()
    if r.status_code == 401 and tokens.get("refresh_token"):
        new = _token_request(cfg, {"grant_type": "refresh_token", "refresh_token": tokens["refresh_token"]})
        tokens = {**tokens, **{k: v for k, v in new.items() if k in ("access_token", "refresh_token")}}
        save_tokens(tokens)
        r = post()
    if r.status_code >= 400:
        raise RuntimeError(f"카카오 발송 실패 ({r.status_code}): {r.text[:200]}")
