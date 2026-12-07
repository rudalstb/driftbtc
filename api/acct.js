// 🔒 계좌 데이터 보관본(비공개): 인증 없이 부르면 401 을 돌려준다.
//
//   GET ?file=trades (Authorization: Bearer 출입증) → 청산 기록 보관본 ({"since","count","trades"})
//   GET ?file=flows  (같은 출입증)                 → 입출금 기록 보관본 ({"updated","records"})
//
// 출입증은 api/positions.js 와 같은 것(lib/positions-auth.js, Vercel 환경 변수 WALLET_PASSWORD)을 쓴다.
// 원래 site/data/trades.json · site/data/flows.json 으로 인증 없이 공개돼 있던 파일이고, 2026-12-07 에
// 공개 경로 밖(acct/data/)으로 옮기고 이 함수 뒤로 넣었다. 사이트 어디에도 링크하지 않고 noindex 로 둔다.
import { readData, FILES } from "../lib/acct-data.js";
import { bearer, validToken, configured, json, headers } from "../lib/positions-auth.js";

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: headers() });
}

export async function GET(request) {
  if (!configured()) return json({ error: "Vercel 에 비밀번호(WALLET_PASSWORD)가 아직 없어요" }, 503);
  if (!validToken(bearer(request))) return json({ error: "login" }, 401);

  const name = new URL(request.url).searchParams.get("file") || "";
  if (!FILES[name]) return json({ error: "알 수 없는 요청" }, 400);

  const body = readData(name);
  if (body == null) return json({ error: "보관본이 아직 없어요" }, 404);
  return new Response(body, { status: 200, headers: headers() });
}
