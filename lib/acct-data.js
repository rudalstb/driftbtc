// 🔒 비공개 계좌 보관본(청산 기록·입출금 기록) 읽기 — 저장소 `acct/data/` 아래 파일.
// 공개 정적 경로(site/) 밖이라 GitHub Pages(btc.rudals.app)로는 내려가지 않고, Vercel 에서도
// vercel.json 의 routes 가 /acct/ 를 막아 두어 정적으로 받을 수 없다. 출입증(Bearer)이 있는
// lib/routes/acct.js (api/router.js 가 부른다) 만 이 파일을 읽는다. 파일은 vercel.json 의 includeFiles 로 함수 묶음에 들어간다.
import { readFileSync } from "node:fs";
import { join } from "node:path";

// ?file= 값 → 실제 파일 이름 (이 표에 없는 이름은 읽지 않는다)
export const FILES = { trades: "trades.json", flows: "flows.json" };

const cache = new Map(); // 배포마다 프로세스가 새로 뜨므로 배포 안에서는 한 번만 읽으면 된다

export const readData = (name) => {
  const file = FILES[name];
  if (!file) return null;
  if (cache.has(name)) return cache.get(name);
  try {
    const text = readFileSync(join(process.cwd(), "acct", "data", file), "utf8");
    cache.set(name, text);
    return text;
  } catch (e) {
    return null; // 아직 보관본이 없으면 부르는 쪽이 알아서 넘어간다
  }
};

// 계좌 조회(lib/routes/positions.js)의 ?history=all 응답(최근 90일)에 보관본의 옛 청산 기록을 합친다.
// 비트겟은 최근 90일까지만 주므로, 그 밖의 기록은 보관본에만 있다. 같은 거래(id)는 지금 받은 값이 이긴다.
export function mergeArchivedHistory(body) {
  let d;
  try {
    d = JSON.parse(body);
  } catch (e) {
    return body;
  }
  const raw = readData("trades");
  if (!raw || !Array.isArray(d.history)) return body;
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
