// 🔒 비공개 계좌 보관본(청산 기록·입출금 기록) — 2026-12-08 부로 저장소 파일이 아니라 Redis 에 있다.
//
// 왜: 저장소가 public 이라 `acct/data/*.json` 을 커밋하면 raw.githubusercontent.com 으로 그대로 열린다
// (과거 커밋 38개에도 같은 데이터가 남아 있다 — 그건 경민 님이 수용하기로 했다). 앞으로 다시는
// 저장소에 커밋되지 않도록 값을 Redis 로 옮겼다. 키 이름은 방문 집계(lib/routes/visit.js)의 `acct:` 관례를 따른다.
//
//   acct:data:trades → 예전 trades.json 과 똑같은 JSON 문자열 ({"since","count","trades"})
//   acct:data:flows  → 예전 flows.json  과 똑같은 JSON 문자열 ({"updated","records"})
//
// 값을 가공하지 않는다. 쓰는 쪽(trades.py·flows.py)이 만든 문자열을 그대로 넣고 그대로 돌려준다.
// 출입증(Bearer)이 있는 lib/routes/acct.js 만 읽고 쓰며(api/router.js 가 부른다), 계좌 조회
// (lib/routes/positions.js)는 ?history=all 응답에 이 보관본의 옛 기록을 합친다.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { redisConfig, redis } from "./redis.js";

// ?file= 값 → 키 이름 (이 표에 없는 이름은 읽지도 쓰지도 않는다)
export const FILES = { trades: "trades.json", flows: "flows.json" };
export const KEY = (name) => `acct:data:${name}`;

// 저장 본문 상한 — 지금 청산 기록이 22KB·입출금이 5KB 라 2MB 면 충분히 넉넉하다
export const MAX_BYTES = 2 * 1024 * 1024;

// JSON 모양 확인 — 파일 때와 같은 모양이어야 화면이 그대로 읽는다
export function parseShape(name, text) {
  let d;
  try {
    d = JSON.parse(text);
  } catch (e) {
    throw new Error("JSON 이 아니에요");
  }
  if (name === "trades") {
    if (!d || !Array.isArray(d.trades)) throw new Error("trades 배열이 없어요");
    if (d.count != null && Number(d.count) !== d.trades.length) throw new Error("count 와 건수가 달라요");
    const ids = new Set();
    for (const t of d.trades) {
      if (!t || t.id == null) throw new Error("거래 번호(id)가 없는 기록이 있어요");
      if (ids.has(String(t.id))) throw new Error("거래 번호가 겹쳐요");
      ids.add(String(t.id));
    }
    return d;
  }
  if (!d || !Array.isArray(d.records)) throw new Error("records 배열이 없어요");
  for (const r of d.records) if (!r || typeof r !== "object") throw new Error("기록 모양이 이상해요");
  return d;
}

// 건수·최신 시각만 (내용은 돌려주지 않는다 — 옮긴 결과를 확인할 때만 쓴다)
export function summarize(name, text) {
  const d = parseShape(name, text);
  if (name === "trades") {
    const closed = d.trades.map((t) => (t.closed == null ? 0 : Number(t.closed))).filter((v) => v > 0);
    return { count: d.trades.length, latest: closed.length ? Math.max(...closed) : null, since: d.since ?? null };
  }
  const ts = d.records.map((r) => (r.t == null ? 0 : Number(r.t))).filter((v) => v > 0);
  return { count: d.records.length, latest: ts.length ? Math.max(...ts) : null, updated: d.updated ?? null };
}

// 저장소에 남아 있던 파일 (옮기기 전 배포에서만 존재한다). 다음 커밋에서 이 함수째 빠진다
function bundled(name) {
  try {
    return readFileSync(join(process.cwd(), "acct", "data", FILES[name]), "utf8");
  } catch (e) {
    return null;
  }
}

// Redis 에서 읽는다. 아직 옮기지 않은 배포라 키가 비어 있으면, 저장소 파일 내용을 한 번 넣고 그대로 쓴다.
// 키가 있을 때는 절대 파일로 덮어쓰지 않는다(SET NX). Redis 오류 때도 파일로 대신하지 않는다 —
// 옛 파일 값으로 최신 보관본을 갈아치울 수 있기 때문이다.
export async function readData(name) {
  if (!FILES[name]) return null;
  const cfg = redisConfig();
  if (!cfg) return null;
  let value = null;
  try {
    const [v] = await redis(cfg, [["GET", KEY(name)]]);
    value = typeof v === "string" && v ? v : null;
  } catch (e) {
    return null;
  }
  if (value) return value;
  const seed = bundled(name);
  if (!seed) return null;
  try {
    await saveIfEmpty(name, seed);
  } catch (e) {
    // 모양이 깨졌거나 Redis 가 막혔으면 파일 내용이라도 돌려준다(화면이 비지 않게)
  }
  return seed;
}

// 비어 있을 때만 넣는다 (SET NX). 이미 값이 있으면 손대지 않고 false 를 돌려준다.
// 옮기기 전 저장소 파일을 한 번 넣는 길과, 읽을 때 스스로 채우는 길이 같이 쓴다.
export async function saveIfEmpty(name, text) {
  if (!FILES[name]) return false;
  const cfg = redisConfig();
  if (!cfg) {
    const e = new Error("Redis 연결 정보가 없어요");
    e.status = 502;
    throw e;
  }
  parseShape(name, text);
  const [r] = await redis(cfg, [["SET", KEY(name), text, "NX"]]);
  return r === "OK";
}

// 보관본 저장 — Actions(trades.py·flows.py)가 출입증을 붙여 밀어 넣는다
export async function saveData(name, text) {
  if (!FILES[name]) {
    const e = new Error("알 수 없는 보관본");
    e.status = 400;
    throw e;
  }
  const cfg = redisConfig();
  if (!cfg) {
    const e = new Error("Redis 연결 정보가 없어요");
    e.status = 502;
    throw e;
  }
  let d;
  try {
    d = parseShape(name, text);
  } catch (e) {
    e.status = 400;
    throw e;
  }
  try {
    await redis(cfg, [["SET", KEY(name), text]]);
  } catch (e) {
    const err = new Error("Redis 에 저장하지 못했어요: " + (e.message || e));
    err.status = 502;
    throw err;
  }
  return name === "trades" ? d.trades.length : d.records.length;
}

// 계좌 조회(lib/routes/positions.js)의 ?history=all 응답(최근 90일)에 보관본의 옛 청산 기록을 합친다.
// 비트겟은 최근 90일까지만 주므로, 그 밖의 기록은 보관본에만 있다. 같은 거래(id)는 지금 받은 값이 이긴다.
export async function mergeArchivedHistory(body) {
  let d;
  try {
    d = JSON.parse(body);
  } catch (e) {
    return body;
  }
  if (!Array.isArray(d.history)) return body;
  const raw = await readData("trades");
  if (!raw) return body;
  let archived;
  try {
    archived = JSON.parse(raw).trades;
  } catch (e) {
    return body;
  }
  if (!Array.isArray(archived)) return body;
  const all = new Map();
  for (const t of archived) if (t && t.id) all.set(t.id, t);
  for (const t of d.history) if (t) all.set(t.id || `${t.symbol}-${t.closed}`, t);
  const history = [...all.values()].sort((a, b) => (b.closed || 0) - (a.closed || 0));
  return JSON.stringify({ ...d, count: history.length, history });
}
