// 🔒 비트겟 계좌 조회 (비공개): 인증 없이 부르면 401 을 돌려준다.
//
//   POST {action:"login", password}            → 30일짜리 출입증(token). 비밀번호는 Vercel 환경 변수 WALLET_PASSWORD
//   GET  ?data=1  (Authorization: Bearer 출입증) → 총 자산·사용 가능·미실현 손익·포지션·최근 청산 기록
//   GET  ?history=all (같은 출입증)              → 청산 기록 전체: 최근 90일(비트겟) + 보관본의 옛 기록
//
// 비공개 페이지는 https://btc.rudals.app/account/ 이다. 사이트 어디에도 링크하지 않고 noindex 로 둔다.
// 비트겟 키는 여전히 Vercel 환경 변수에만 있고(lib/bitget-env.js), 응답에 키는 들어가지 않는다.
import worker from "../../worker/positions.js";
import { env } from "../bitget-env.js";
import { redisConfig, redis } from "../redis.js";
import { mergeArchivedHistory } from "../acct-data.js";
import { bearer, validToken, passwordOk, configured, makeToken, clientIp, sha, json, headers } from "../positions-auth.js";

const MAX_FAILS = 5, LOCK_SEC = 15 * 60;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: headers() });
}

// 비밀번호 확인 → 출입증. 여러 번 틀리면 잠시 잠근다 (api/wallet.js 와 같은 방식)
export async function POST(request) {
  let body = {};
  try {
    body = await request.json();
  } catch (e) {
    return json({ error: "형식 오류" }, 400);
  }
  if (body.action !== "login") return json({ error: "알 수 없는 요청" }, 400);
  if (!configured()) return json({ error: "Vercel 에 비밀번호(WALLET_PASSWORD)가 아직 없어요" }, 503);

  const cfg = redisConfig();
  const key = "acct:fail:" + sha(clientIp(request)).slice(0, 20);
  const fails = cfg ? Number((await redis(cfg, [["GET", key]]))[0] || 0) : 0;
  if (fails >= MAX_FAILS) return json({ error: "여러 번 틀려서 15분 동안 잠겼어요" }, 429);
  if (!passwordOk(body.password)) {
    if (cfg) await redis(cfg, [["INCR", key], ["EXPIRE", key, LOCK_SEC]]);
    await sleep(600);
    return json({ error: `비밀번호가 틀렸어요 (${MAX_FAILS - fails - 1}번 남음)` }, 401);
  }
  if (cfg) await redis(cfg, [["DEL", key]]);
  return json({ token: makeToken() });
}

// 출입증이 있어야만 계좌 데이터를 돌려준다
export async function GET(request) {
  if (!configured()) return json({ error: "Vercel 에 비밀번호(WALLET_PASSWORD)가 아직 없어요" }, 503);
  if (!validToken(bearer(request))) return json({ error: "login" }, 401);

  const url = new URL(request.url);
  const all = url.searchParams.get("history") === "all";
  try {
    const target = "https://btc.rudals.app/__account" + (all ? "?history=all" : "");
    const res = await worker.fetch(new Request(target, { headers: { origin: "https://btc.rudals.app" } }), env());
    const text = await res.text();
    // 90일 밖 옛 기록은 보관본(Redis, lib/acct-data.js)에만 있어서 여기서 합쳐 준다 (비공개 페이지·보관 스크립트가 이걸 쓴다)
    if (all && res.ok) return new Response(await mergeArchivedHistory(text), { status: 200, headers: headers() });
    return new Response(text, { status: res.status, headers: headers() });
  } catch (e) {
    return json({ error: "계좌를 불러오지 못했어요: " + (e.message || e) }, 502);
  }
}
