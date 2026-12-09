# 최저가 레이더 (Fare Radar)

항공권 조건을 한 번 정해두면 실시간 가격을 바로 보여주고, 원하는 금액까지 내려오면 이메일·카카오톡으로 알려주는 셀프호스팅 최저가 추적기.

![인천 → 오사카 간사이 검색 결과](docs/screenshot.png)

## 기능

- **바로 검색**: 노선·날짜·시간대·항공사·가격 범위로 Google Flights 실시간 운임을 항공편별로 나열
  - 정렬 탭: 추천(가격·비행시간·경유·시간대 종합) / 최저가 / 최단시간
  - 목록에 운임이 없는 항공편은 0원이 아니라 "가격 미제공"으로 따로 묶어 표시
- **예약**: '예약하기'를 누르면 앱 안의 내장 브라우저(실제 Chromium, noVNC)에서 해당 항공편의 판매처 목록이 열림
  - 판매처별 가격을 읽어와 정렬해 보여주고, "이 판매처로 계속"으로 바로 이동
  - 결제는 사용자가 내장 브라우저에서 직접 진행
- **알림 추적**: '알림 받기'를 켜면 같은 조건을 백엔드가 주기적으로(1분~6시간) 확인
  - 목표 범위에 들어오면 이메일 / 카카오톡 "나에게 보내기"로 발송
  - 같은 가격은 24시간에 한 번, 더 내려가면 즉시 재알림
- **배경**: 블록 여객기를 뒤에서 따라가는 3인칭 시점으로, 부루마블식 링 보드(40칸)를 돌며 나라별 랜드마크(콜로세움·에펠탑·하버브리지·예수상·타지마할 등 17곳)를 지나감. 높이맵 복셀 렌더러를 Canvas 2D로 직접 구현해 Web Worker에서 그림 (WebGL·three.js 없음)

## 실행

Docker만 있으면 됩니다.

```bash
cp .env.example .env              # 비워둬도 실행됨
docker compose up -d --build
```

- 앱: http://localhost:8787
- 내장 브라우저 화면(noVNC): http://127.0.0.1:8788 — 로컬에서만 열림

## 설정

`.env` 또는 화면 우측 상단 **알림 설정**에서 입력합니다. 화면에서 저장한 값이 우선합니다.

| 변수 | 설명 |
| --- | --- |
| `PROVIDER` | 비우면 Google Flights(무료·키 없음). `demo`는 가짜 시세 |
| `SKYSCANNER_API_KEY` | Skyscanner Partners API 키가 있으면 이걸 우선 사용 |
| `SMTP_HOST` `SMTP_PORT` `SMTP_USER` `SMTP_PASSWORD` `SMTP_FROM` | 메일 알림. Gmail은 `smtp.gmail.com` / `587` / 앱 비밀번호 |
| `KAKAO_REST_API_KEY` `KAKAO_CLIENT_SECRET` `KAKAO_REDIRECT_URI` | 카카오톡 알림 |

**카카오톡 연결**
1. [developers.kakao.com](https://developers.kakao.com)에서 앱을 만듭니다.
2. 카카오 로그인을 켜고, `talk_message` 동의항목을 설정합니다.
3. Redirect URI에 `http://localhost:8787/api/kakao/callback`을 등록합니다.
4. 앱에서 REST API 키를 넣고 "카카오 계정 연결"을 누릅니다.

## 구조

```
backend/    FastAPI + SQLite, 앱 내부 스케줄러(20초 tick)
  app.py        API, 감시 목록, 알림 판정
  providers.py  Google Flights 결과 페이지 파싱(parse_google), 항공편별 예약 링크 생성
  browser.py    내장 브라우저를 CDP로 이동·판매처 읽기
  notify.py     SMTP, 카카오 OAuth·메시지
  test_core.py  자체 검사 (python test_core.py → ok)
frontend/   React + Vite. 배경: skyWorld.js(월드·랜드마크) → skyWorker.js(렌더러, Worker) → Sky.jsx
browser/    Chromium + Xvfb + x11vnc + noVNC 컨테이너
```

## 한계

- 시세는 Google Flights 결과 페이지의 데이터 블록을 직접 파싱합니다. 구글이 구조를 바꾸면 '확인 실패'로 표시되니 `providers.parse_google`을 고치면 됩니다.
- 개인 용도 기준으로 만들었습니다. 확인 주기를 너무 짧게 두면 구글이 요청을 막을 수 있습니다.
- 판매처 가격은 구글의 봇 방지 토큰이 필요해서 서버에서 직접 받지 않습니다. 사용자가 보는 내장 브라우저 화면에서 읽어옵니다.
- 화면에서 입력한 SMTP 비밀번호와 카카오 토큰은 로컬 SQLite(`tracker-data` 볼륨)에 평문으로 저장됩니다.
- noVNC에는 비밀번호가 없습니다. 그래서 `127.0.0.1`에만 바인딩했습니다. 외부에 노출하지 마세요.
