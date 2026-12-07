// 🔒 계좌 데이터 보관본(비공개): 인증 없이 부르면 401 을 돌려준다.
//
//   GET  ?file=trades (Authorization: Bearer 출입증) → 청산 기록 보관본 ({"since","count","trades"})
//   GET  ?file=flows  (같은 출입증)                 → 입출금 기록 보관본 ({"updated","records"})
//   POST ?action=save&file=trades|flows (같은 출입증) → 그 본문을 보관본으로 저장 (Actions 의 trades.py·flows.py 가 쓴다)
//
// 출입증은 api/positions.js 와 같은 것(lib/positions-auth.js, Vercel 환경 변수 WALLET_PASSWORD)을 쓴다.
// 원래 site/data/trades.json · site/data/flows.json 으로 인증 없이 공개돼 있던 파일이고, 2026-12-07 에
// 공개 경로 밖(acct/data/)으로 옮겼다가, 2026-12-08 에 저장소(public)에서 아예 빼고 Redis 로 옮겼다
// (저장소에 커밋된 파일은 raw.githubusercontent.com 으로 그대로 열렸다).
// 사이트 어디에도 링크하지 않고 noindex 로 둔다.
//
// 저장(POST) 규칙: 출입증 필수 · 출처(Origin)는 btc.rudals.app 만 · 본문 2MB 까지 · 모양 검사 후 그대로 저장.
// Origin 헤더가 아예 없으면(서버끼리 부르는 Actions·curl) 통과한다. 브라우저는 늘 Origin 을 붙인다.
import { readData, saveData, FILES, MAX_BYTES } from "../acct-data.js";
import { bearer, validToken, configured, json, headers } from "../positions-auth.js";

const ALLOWED_ORIGIN = "https://btc.rudals.app";

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: headers() });
}

export async function GET(request) {
  if (!configured()) return json({ error: "Vercel 에 비밀번호(WALLET_PASSWORD)가 아직 없어요" }, 503);
  if (!validToken(bearer(request))) return json({ error: "login" }, 401);

  const name = new URL(request.url).searchParams.get("file") || "";
  if (!FILES[name]) return json({ error: "알 수 없는 요청" }, 400);

  const body = await readData(name);
  if (body == null) return json({ error: "보관본이 아직 없어요" }, 404);
  return new Response(body, { status: 200, headers: headers() });
}

export async function POST(request) {
  if (!configured()) return json({ error: "Vercel 에 비밀번호(WALLET_PASSWORD)가 아직 없어요" }, 503);

  const url = new URL(request.url);
  const name = url.searchParams.get("file") || "";
  if (url.searchParams.get("action") !== "save") return json({ error: "알 수 없는 요청" }, 400);
  if (!validToken(bearer(request))) return json({ error: "login" }, 401);
  if (!FILES[name]) return json({ error: "알 수 없는 요청" }, 400);
  const origin = request.headers.get("origin");
  if (origin && origin !== ALLOWED_ORIGIN) return json({ error: "허용되지 않은 출처예요" }, 403);

  const text = await bodyOf(request);
  if (text.error) return text.error;
  try {
    const count = await saveData(name, text.body);
    return json({ ok: true, file: name, count, bytes: Buffer.byteLength(text.body, "utf8") });
  } catch (e) {
    return json({ error: e.message || "저장하지 못했어요" }, e.status || 502);
  }
}

// 본문을 읽되 2MB 를 넘으면 받지 않는다
async function bodyOf(request) {
  const len = Number(request.headers.get("content-length") || 0);
  if (len > MAX_BYTES) return { error: json({ error: "본문이 너무 커요" }, 413) };
  let body;
  try {
    body = await request.text();
  } catch (e) {
    return { error: json({ error: "본문을 읽지 못했어요" }, 400) };
  }
  if (!body || !body.trim()) return { error: json({ error: "본문이 비어 있어요" }, 400) };
  if (Buffer.byteLength(body, "utf8") > MAX_BYTES) return { error: json({ error: "본문이 너무 커요" }, 413) };
  return { body };
}
