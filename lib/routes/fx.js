// 달러→원화 환율 + 나스닥100 선물(그리고 예전 호환용 업비트 원화 가격) 중계.
//
// 메인 화면(site/app.js)은 업비트 원화 시세(KRW-BTC·KRW-ETH)를 브라우저에서 업비트 공개 웹소켓에 직접 붙어 받는다.
// 그래서 이 함수는 CORS 로 브라우저가 직접 못 부르는 환율·나스닥 선물만 ?lite=1 로 돌려주고,
// 응답을 Vercel CDN 에 60초 담아(s-maxage=60) 실제 함수 실행을 분당 1번 이하로 줄인다.
// ?lite=1 이 없는 예전 호출(또는 웹소켓이 끊겼을 때의 폴백)은 예전처럼 업비트 가격까지 함께 돌려준다.
//
// 환율 1순위: 야후 파이낸스 USD/KRW (1분 단위), 2순위: open.er-api.com (하루 1번) — 1분 동안 재사용
// 업비트: KRW-BTC·KRW-ETH 현재가 — 3초 동안 재사용
// 나스닥100 선물(NQ=F): 야후 파이낸스 (약 10분 지연) — 30초 동안 재사용

// 허용하는 사이트 주소들 (옛 깃허브 주소 + 새 도메인). 요청한 곳이 목록에 있으면 그 주소를 그대로 돌려준다
const ORIGINS = ["https://rudalstb.github.io", "https://btc.rudals.app"];
const pickOrigin = (request) => { const o = request?.headers?.get("origin"); return ORIGINS.includes(o) ? o : ORIGINS[0]; };
const CACHE_MS = 60 * 1000;
let cache = { at: 0, fx: null };
const UPBIT_MS = 3000;
let upbitCache = { at: 0, price: null, eth: null };

async function upbitPrice() {
  if (Date.now() - upbitCache.at < UPBIT_MS && upbitCache.price) return upbitCache.price;
  try {
    const r = await fetch("https://api.upbit.com/v1/ticker?markets=KRW-BTC,KRW-ETH");
    const list = await r.json();
    const price = list?.find((x) => x.market === "KRW-BTC")?.trade_price;
    const eth = list?.find((x) => x.market === "KRW-ETH")?.trade_price;
    if (price) upbitCache = { at: Date.now(), price, eth };
  } catch (e) {}
  return upbitCache.price;
}

const NQ_MS = 30 * 1000;
let nqCache = { at: 0, nq: null };

async function nasdaq() {
  if (Date.now() - nqCache.at < NQ_MS && nqCache.nq) return nqCache.nq;
  try {
    const r = await fetch("https://query1.finance.yahoo.com/v8/finance/chart/NQ%3DF?interval=1m&range=1d", {
      headers: { "User-Agent": "Mozilla/5.0" },
    });
    const m = (await r.json())?.chart?.result?.[0]?.meta;
    if (m?.regularMarketPrice && m?.chartPreviousClose) {
      nqCache = {
        at: Date.now(),
        nq: { price: m.regularMarketPrice, prev: m.chartPreviousClose, time: m.regularMarketTime * 1000 },
      };
    }
  } catch (e) {}
  return nqCache.nq;
}

const baseHeaders = {
  "Access-Control-Allow-Methods": "GET",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};

async function yahoo() {
  const r = await fetch("https://query1.finance.yahoo.com/v8/finance/chart/KRW=X?interval=1m&range=1d", {
    headers: { "User-Agent": "Mozilla/5.0" },
  });
  const m = (await r.json())?.chart?.result?.[0]?.meta;
  if (!m?.regularMarketPrice) throw new Error("야후 응답 없음");
  return { rate: m.regularMarketPrice, time: m.regularMarketTime * 1000, source: "yahoo" };
}

async function erApi() {
  const r = await fetch("https://open.er-api.com/v6/latest/USD");
  const j = await r.json();
  if (!j?.rates?.KRW) throw new Error("환율 응답 없음");
  return { rate: j.rates.KRW, time: j.time_last_update_unix * 1000, source: "er-api" };
}

export async function GET(request) {
  const headers = { ...baseHeaders, "Access-Control-Allow-Origin": pickOrigin(request) };
  if (!cache.fx || Date.now() - cache.at > CACHE_MS) {
    for (const f of [yahoo, erApi]) {
      try {
        cache = { at: Date.now(), fx: await f() };
        break;
      } catch (e) {}
    }
  }
  const lite = new URL(request.url).searchParams.get("lite") === "1";
  if (lite) {
    // ?lite=1: 환율·나스닥 선물만 (업비트 가격은 브라우저가 업비트 웹소켓에서 직접 받는다)
    // 60초 담아 두어 방문자가 여러 명이어도 함수는 분당 1번 이하로만 돈다. 허용 주소가 요청한 곳마다 달라서 Vary: Origin
    const nq = await nasdaq();
    if (!cache.fx && !nq) return new Response(JSON.stringify({ error: "환율과 나스닥 시세를 받지 못했어요" }), { status: 502, headers });
    return new Response(JSON.stringify({ ...(cache.fx || {}), nq }), {
      headers: { ...headers, "Vercel-CDN-Cache-Control": "public, s-maxage=60, stale-while-revalidate=60", Vary: "Origin" },
    });
  }
  const [upbit, nq] = await Promise.all([upbitPrice(), nasdaq()]);
  if (!cache.fx && !upbit) return new Response(JSON.stringify({ error: "환율과 업비트 가격을 받지 못했어요" }), { status: 502, headers });
  // 예전 호출(모든 필드)은 10초 담아 방문자끼리 나눠 쓴다. 허용 주소가 요청한 곳마다 달라서 Vary: Origin
  return new Response(JSON.stringify({ ...(cache.fx || {}), upbit, upbit_eth: upbitCache.eth, nq }), {
    headers: { ...headers, "Vercel-CDN-Cache-Control": "public, s-maxage=10, stale-while-revalidate=30", Vary: "Origin" },
  });
}
