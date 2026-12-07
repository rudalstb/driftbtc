// 🔒 계좌 데이터 보관본(비공개): 인증 없이 부르면 401 을 돌려준다.
//
//   GET  ?file=trades (Authorization: Bearer 출입증) → 청산 기록 보관본 ({"since","count","trades"})
//   GET  ?file=flows  (같은 출입증)                 → 입출금 기록 보관본 ({"updated","records"})
//   POST ?action=save&file=trades|flows (같은 출입증) → 그 본문을 보관본으로 저장 (Actions 의 trades.py·flows.py 가 쓴다)
//
// 출입증은 api/positions.js 와 같은 것(lib/positions-auth.js, Vercel 환경 변수 WALLET_PASSWORD)을 쓴다.
// 원래 site/data/trades.json · site/data/flows.json 으로 인증 없이 공개돼 있던 파일이고, 2026-12-07 에
// 공개 경로 밖(acct/data/)으로 옮겼다가, 2026-12-08 에 저장소(public)에서 아예 빼고 Redis 로 옮겼다.
// 사이트 어디에도 링크하지 않고 noindex 로 둔다.
//
// 저장(POST) 규칙: 출입증 필수 · 출처(Origin)는 btc.rudals.app 만 · 본문 2MB 까지 · 모양 검사 후 그대로 저장.
// Origin 헤더가 아예 없으면(서버끼리 부르는 Actions·curl) 통과한다. 브라우저는 늘 Origin 을 붙인다.
import { createHash } from "node:crypto";
import { readData, saveData, saveIfEmpty, summarize, FILES, MAX_BYTES } from "../acct-data.js";
import { bearer, validToken, configured, json, headers } from "../positions-auth.js";

const ALLOWED_ORIGIN = "https://btc.rudals.app";

// ⏳ 옮기기 전 한 번만: 저장소에 남아 있던 파일과 '바이트까지 똑같은 본문'일 때만 넣는다(SET NX).
// 본문 해시를 코드에 박아 두어, 넣을 수 있는 값은 이미 공개된 그 파일 내용 하나로 좁힌다.
// 다음 커밋에서 이 표와 분기(seed)를 통째로 지운다.
const SEEDS = {
  trades: "005a71e76d9ca18ed316b0b6616e1ded8de7bcf7d123d3fd4575bc3d4ea041e9",
  flows: "15dfda95ce014d4850527462ffca3bdf04ac3f10c79c5c20f3bc7f7c8ab1bb67",
};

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
  const action = url.searchParams.get("action") || "";

  if (action === "seed") {
    if (!FILES[name]) return json({ error: "알 수 없는 요청" }, 400);
    const text = await bodyOf(request);
    if (text.error) return text.error;
    const want = SEEDS[name];
    if (!want || createHash("sha256").update(text.body).digest("hex") !== want) {
      return json({ error: "옮길 내용이 아니에요" }, 403);
    }
    try {
      const wrote = await saveIfEmpty(name, text.body);
      return json({ ok: true, file: name, wrote, ...summarize(name, text.body) });
    } catch (e) {
      return json({ error: e.message || "넣지 못했어요" }, e.status || 502);
    }
  }

  if (action !== "save") return json({ error: "알 수 없는 요청" }, 400);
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
