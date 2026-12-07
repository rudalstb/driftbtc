# 비트겟 포지션 중계

> ⚠️ 비트겟은 Cloudflare Worker 에서 오는 요청을 `{"cloudflare":"block"}` 으로 차단한다 (2026-10 확인).
> 그래서 실제 운영은 Vercel 서버리스 함수(서울 리전)에서 이 파일의 로직을 불렀다.
>
> 🔒 2026-12-07: 계좌·포지션·청산 기록이 인증 없이 열려 있어 출입증(Bearer) 없이는 401 을 돌려준다
> (사이트의 '실전 계좌 공개' 카드도 삭제). 보는 곳은 비공개 페이지 `https://btc.rudals.app/account/`
> (사이트에 링크 없음 · noindex). 키 전달은 `lib/bitget-env.js`, 출입증 검사는 `lib/positions-auth.js`.

## (참고) Cloudflare Worker 방식

사이트의 "📊 운영자 실전 포지션" 카드에 비트겟 USDT-M 선물 포지션을 실시간으로 보여준다.
API 키는 Cloudflare Worker 의 Secret 에만 저장하고, 저장소와 사이트에는 절대 넣지 않는다.

## 1. 비트겟 API 키 만들기 (조회 전용)

1. 비트겟 → 프로필 → **API 관리** → **API 키 생성** → 시스템 생성(HMAC)
2. 이름: `driftbtc`, 패스프레이즈는 직접 정해서 따로 적어 둔다
3. 권한: **읽기(Read-only)만** 켠다. 거래·이체·출금은 모두 끈다
4. 발급된 **API Key / Secret Key / Passphrase** 를 안전한 곳에 적어 둔다 (채팅·코드에 붙여 넣지 않기)

## 2. Cloudflare Worker 만들기

1. https://dash.cloudflare.com 가입 (무료)
2. **Workers & Pages** → **Create** → **Create Worker** → 이름 `driftbtc-positions` → **Deploy**
3. **Edit code** → 기존 코드를 모두 지우고 `worker/positions.js` 내용을 붙여 넣기 → **Deploy**
4. Worker → **Settings** → **Variables and Secrets** → **Add** (Type: **Secret**) 로 3개 추가
   - `BITGET_API_KEY`
   - `BITGET_API_SECRET`
   - `BITGET_PASSPHRASE`
5. Worker 주소(`https://driftbtc-positions.<아이디>.workers.dev`)를 브라우저로 열어
   `{"updated":..., "mode":"uta" 또는 "classic", ...}` 가 나오면 성공

## 3. 사이트에 연결

`site/config.js` 의 `window.POSITIONS_URL` 에 Worker 주소를 넣고 커밋하면 카드가 나타난다.

## 동작

- 통합 계정(UTA, v3)과 기존 계정(Classic, v2)을 자동 구분
- 비트겟 호출은 3초에 한 번으로 제한 (방문자가 많아도 동일), 사이트는 5초마다 조회
- 다른 사이트에서 호출하지 못하도록 `https://rudalstb.github.io` 만 허용 (변수 `ALLOW_ORIGIN` 으로 변경 가능)

---

# ⚡ 실시간 감시 (watch.js) — 1분마다 급변을 텔레그램으로

GitHub 작업은 1시간에 1번만 돌아 급변 알림이 늦다. `worker/watch.js` 는 Cloudflare 에서 1분마다 돌며
5분 ±1% 급변, 1시간·1일 예측 95% 범위 이탈이 "처음" 생긴 순간에만 바로 보낸다.

1. Cloudflare → **Workers & Pages** → **Create** → **Create Worker** → 이름 `driftbtc-watch` → **Deploy**
2. **Edit code** → 기존 코드를 지우고 `worker/watch.js` 내용을 붙여 넣기 → **Deploy**
3. **Settings** → **Variables and Secrets** → **Add** (Type: **Secret**) 2개
   - `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` (GitHub 에 넣은 것과 같은 값)
4. **Settings** → **Trigger Events** → **Add** → **Cron Triggers** → `* * * * *` (1분마다)
5. Worker 주소를 브라우저로 열어 `"telegram_set": true`, `"ok": true` 가 보이면 끝
- 기준을 바꾸려면 일반 변수(Text) `MOVE_PCT`(기본 1 = ±1%), `MOVE_MIN`(기본 5분)을 추가
