// BTC Agent 포지션 중계 Cloudflare Worker
//
// 비트겟 "조회 전용" API 키로 USDT-M 선물 포지션 / 자산 / 최근 청산 기록을 읽어
// 사이트가 쓰는 공통 형식으로 정리해 돌려준다. 키는 Worker 의 Secret 에만 있고
// 응답에는 절대 포함하지 않는다.
//
// 필요한 Secret (Cloudflare 대시보드 → Worker → Settings → Variables and Secrets):
//   BITGET_API_KEY, BITGET_API_SECRET, BITGET_PASSPHRASE
// 선택 Secret (있으면 바이낸스 USD-M 선물 계좌도 함께 보여준다, 조회 전용 키만):
//   BINANCE_API_KEY, BINANCE_API_SECRET
// 선택 변수:
//   ALLOW_ORIGIN  (기본값 https://rudalstb.github.io)
//
// 통합 계정(UTA, v3 API)과 기존 계정(Classic, v2 API)을 자동으로 구분한다.

const HOST = "https://api.bitget.com";
const CACHE_MS = 10000; // 방문자가 많아도 비트겟 호출은 10초에 한 번 (계좌 페이지는 30초 폴링)
let cache = { at: 0, body: null };
const HISTORY_CACHE_MS = 60000; // 90일 전체 기록은 1분에 한 번만 새로 받는다
let historyCache = { at: 0, body: null };
let mode = null; // "uta" | "classic"

const num = (v) => (v === "" || v == null ? null : Number(v));
const sum = (...vs) => vs.reduce((a, v) => a + (num(v) || 0), 0);

async function sign(secret, message) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return btoa(String.fromCharCode(...new Uint8Array(sig)));
}

async function get(env, path, params = {}) {
  const query = new URLSearchParams(params).toString();
  const ts = Date.now().toString();
  const prehash = ts + "GET" + path + (query ? "?" + query : "");
  const res = await fetch(HOST + path + (query ? "?" + query : ""), {
    headers: {
      "ACCESS-KEY": env.BITGET_API_KEY,
      "ACCESS-SIGN": await sign(env.BITGET_API_SECRET, prehash),
      "ACCESS-TIMESTAMP": ts,
      "ACCESS-PASSPHRASE": env.BITGET_PASSPHRASE,
      "Content-Type": "application/json",
      locale: "en-US",
    },
  });
  const text = await res.text();
  let body = {};
  try { body = JSON.parse(text); } catch {}
  if (body.code !== "00000") {
    // 원인 파악용: HTTP 상태, 비트겟 코드/메시지, (JSON 이 아니면) 응답 앞부분. 키 값은 들어가지 않는다
    const detail = body.code ? `${body.code} ${body.msg || ""}` : text.replace(/\s+/g, " ").slice(0, 160);
    const err = new Error(`${path}: HTTP ${res.status} ${detail}`.trim());
    err.code = body.code;
    throw err;
  }
  return body.data;
}

const roe = (upnl, margin, fallbackRate) =>
  margin > 0 ? (upnl / margin) * 100 : fallbackRate != null ? fallbackRate * 100 : null;
const liq = (v) => (num(v) > 0 ? num(v) : null);
// 수수료·펀딩은 비트겟이 '빠져나간 금액'을 음수로 준다 → 비용(양수)으로 바꾼다
const cost = (...vs) => -sum(...vs);

const histUta = (h) => ({
  exchange: "bitget",
  id: h.positionId, symbol: h.symbol, side: h.posSide, entry: num(h.openPriceAvg), exit: num(h.closePriceAvg),
  size: num(h.closeTotalPos), pnl: num(h.cumRealisedPnl), net: num(h.netProfit),
  fees: cost(h.openFeeTotal, h.closeFeeTotal, h.totalFunding),
  opened: num(h.createdTime), closed: num(h.updatedTime),
});
const histClassic = (h) => ({
  exchange: "bitget",
  id: h.positionId, symbol: h.symbol, side: h.holdSide, entry: num(h.openAvgPrice), exit: num(h.closeAvgPrice),
  size: num(h.closeTotalPos), pnl: num(h.pnl), net: num(h.netProfit),
  fees: cost(h.openFee, h.closeFee, h.totalFunding),
  opened: num(h.ctime), closed: num(h.utime),
});

// 종목별로 설정해 둔 배율 (청산 기록에는 배율이 없어서 ROE 를 낼 때 쓴다). 10분 보관, 실패하면 빈 값
let levCache = { at: 0, map: {} };
async function symbolLeverage(env) {
  if (Date.now() - levCache.at < 10 * 60 * 1000) return levCache.map;
  try {
    const d = await get(env, "/api/v3/account/settings");
    const map = {};
    for (const c of d?.symbolConfigList || []) {
      if (c.category !== "USDT-FUTURES") continue;
      const lev = num(c.leverage) || num(c.longLeverage) || num(c.shortLeverage);
      if (lev) map[c.symbol] = lev;
    }
    levCache = { at: Date.now(), map };
  } catch (e) {}
  return levCache.map;
}

async function readUta(env) {
  const [assets, cur, hist] = await Promise.all([
    get(env, "/api/v3/account/assets"),
    get(env, "/api/v3/position/current-position", { category: "USDT-FUTURES" }),
    get(env, "/api/v3/position/history-position", { category: "USDT-FUTURES", limit: "20" }),
  ]);
  const usdt = (assets.assets || []).find((a) => a.coin === "USDT") || {};
  return {
    account: {
      equity: num(assets.accountEquity),
      available: num(usdt.available),
      unrealized_pnl: num(assets.unrealisedPnl),
    },
    positions: (cur?.list || []).map((p) => ({
      symbol: p.symbol, side: p.posSide, size: num(p.total), leverage: num(p.leverage),
      margin_mode: p.marginMode, entry: num(p.avgPrice), mark: num(p.markPrice), liq: liq(p.liquidationPrice),
      margin: num(p.positionBalance), upnl: num(p.unrealisedPnl),
      roe_pct: roe(num(p.unrealisedPnl), num(p.positionBalance), num(p.profitRate)),
      opened: num(p.createdTime),
    })),
    history: (hist?.list || []).map(histUta),
    leverage: await symbolLeverage(env),
  };
}

async function readClassic(env) {
  const [accounts, cur, hist] = await Promise.all([
    get(env, "/api/v2/mix/account/accounts", { productType: "USDT-FUTURES" }),
    get(env, "/api/v2/mix/position/all-position", { productType: "USDT-FUTURES", marginCoin: "USDT" }),
    get(env, "/api/v2/mix/position/history-position", { productType: "USDT-FUTURES", limit: "20" }),
  ]);
  const acc = (accounts || []).find((a) => a.marginCoin === "USDT") || {};
  const positions = (cur || []).map((p) => ({
    symbol: p.symbol, side: p.holdSide, size: num(p.total), leverage: num(p.leverage),
    margin_mode: p.marginMode, entry: num(p.openPriceAvg), mark: num(p.markPrice), liq: liq(p.liquidationPrice),
    margin: num(p.marginSize), upnl: num(p.unrealizedPL),
    roe_pct: roe(num(p.unrealizedPL), num(p.marginSize)),
    opened: num(p.cTime),
  }));
  return {
    account: {
      equity: num(acc.accountEquity),
      available: num(acc.available),
      // 문서 예시에서 unrealizedPL 이 빈 문자열인 경우가 있어 포지션 합계로 대신한다
      unrealized_pnl: num(acc.unrealizedPL) ?? positions.reduce((a, p) => a + (p.upnl || 0), 0),
    },
    positions,
    history: (hist?.list || []).map(histClassic),
  };
}

// 최근 90일 청산 기록 전체 (월별 성적용)
// 통합 계정: 한 번에 최대 30일 구간, 100건씩 cursor 로 이어 받기
// 기존 계정: 최근 3개월을 100건씩 idLessThan 으로 이어 받기
const DAY = 86400000;

async function historyUtaAll(env) {
  const out = [];
  const now = Date.now();
  for (let end = now; end > now - 89 * DAY; end -= 29 * DAY) {
    const start = Math.max(end - 29 * DAY, now - 89 * DAY);
    let cursor = "";
    for (let page = 0; page < 20; page++) {
      const params = { category: "USDT-FUTURES", startTime: String(start), endTime: String(end), limit: "100" };
      if (cursor) params.cursor = cursor;
      const d = await get(env, "/api/v3/position/history-position", params);
      const list = d?.list || [];
      out.push(...list.map(histUta));
      if (list.length < 100 || !d.cursor || d.cursor === cursor) break;
      cursor = d.cursor;
    }
  }
  return out;
}

async function historyClassicAll(env) {
  const out = [];
  const now = Date.now();
  let idLessThan = "";
  for (let page = 0; page < 30; page++) {
    const params = { productType: "USDT-FUTURES", startTime: String(now - 89 * DAY), endTime: String(now), limit: "100" };
    if (idLessThan) params.idLessThan = idLessThan;
    const d = await get(env, "/api/v2/mix/position/history-position", params);
    const list = d?.list || [];
    out.push(...list.map(histClassic));
    if (list.length < 100 || !d.endId || d.endId === idLessThan) break;
    idLessThan = d.endId;
  }
  return out;
}

async function readHistoryAll(env) {
  if (!mode) await read(env); // 계정 종류부터 확인
  const list = mode === "uta" ? await historyUtaAll(env) : await historyClassicAll(env);
  // 구간 경계에서 겹친 기록 제거 후 최신순 정렬
  const seen = new Set();
  return list
    .filter((h) => (h.id ? !seen.has(h.id) && seen.add(h.id) : true))
    .sort((a, b) => (b.closed || 0) - (a.closed || 0));
}

// 카피트레이딩 팔로워 계좌: 프로젝트(따라 하는 트레이더)마다 잔고와 포지션을 일반 키로 읽는다
// current-positions 는 마크가격·미실현손익을 주지 않아 공개 시세로 직접 계산한다
// 💸 입금·출금 누계: 비트겟 지갑 기록 + 바이낸스 지갑 기록을 같은 기간 되짚어 거래소별로 더한다.
// 1시간에 한 번만 새로 받는다. 기록마다 exchange 를 붙여 화면에서 나눠 보여준다.
const FLOWS_CACHE_MS = 60 * 60 * 1000;
let flowsCache = { at: 0, data: null };
const STABLE = new Set(["USDT", "USDC", "USD"]);

async function walletRecords(env, kind, windows = 16) {
  // v2 지갑 기록 (통합 계정도 지갑 API 는 같다). 실패하면 v3 이름으로 한 번 더
  const paths = kind === "withdraw"
    ? ["/api/v3/account/withdrawal-records", "/api/v2/spot/wallet/withdrawal-records"]
    : ["/api/v3/account/deposit-records", "/api/v2/spot/wallet/deposit-records"];
  const now = Date.now();
  let lastErr = null;
  for (const path of paths) {
    if (mode === "uta" && path.includes("/v2/")) continue;
    try {
      const out = [], winErrors = [];
      // 통합 계정(v3)은 한 번에 30일까지만 → 29일 단위로 2년치(25구간). 다음 쪽은 cursor 또는 idLessThan
      // 한 구간이 실패해도 받은 기록은 버리지 않는다 (전부 실패했을 때만 오류로 올린다)
      for (let end = now, i = 0; i < windows; i++, end -= 29 * DAY) {
        const start = end - 29 * DAY;
        let next = "";
        try {
          for (let page = 0; page < 10; page++) {
            const params = { startTime: String(start), endTime: String(end), limit: "100" };
            if (next) params[path.includes("/v3/") ? "cursor" : "idLessThan"] = next;
            const d = await getRetry(env, path, params, 4);
            await sleep(250); // 지갑 기록 API 는 호출 제한이 빡빡하다
            const list = Array.isArray(d) ? d : d?.list || [];
            out.push(...list);
            const more = d?.cursor || list[list.length - 1]?.orderId || list[list.length - 1]?.id;
            if (list.length < 100 || !more || more === next) break;
            next = more;
          }
        } catch (e) { winErrors.push(String(e.message || e)); }
      }
      if (winErrors.length === windows && !out.length) throw new Error(winErrors[0]);
      return { list: out, errors: winErrors };
    } catch (e) {
      lastErr = lastErr ? new Error(`${lastErr.message} | ${e.message}`) : e;
    }
  }
  throw lastErr;
}

const ok = (r) => !r.status || /success|succ|done|complete/i.test(String(r.status));

// 시작일(ms) 이후 기록만으로 요약을 다시 만든다 (운영자가 "이 날부터 새 시드"라고 정한 경우)
const emptyFlow = () => ({ deposits_usd: 0, withdrawals_usd: 0, deposit_n: 0, withdrawal_n: 0, other_n: 0, last_deposit: null, last_withdrawal: null });
function summarizeFlows(f, sinceMs) {
  const recs = sinceMs ? f.records.filter((r) => r.t && r.t >= sinceMs) : f.records;
  const out = { ...f, deposits_usd: 0, withdrawals_usd: 0, deposit_n: 0, withdrawal_n: 0, other: [], last_deposit: null, last_withdrawal: null, since: sinceMs || f.since, records: recs, by_exchange: { bitget: emptyFlow(), binance: emptyFlow() } };
  for (const r of recs) {
    const ex = out.by_exchange[r.exchange] || (out.by_exchange[r.exchange] = emptyFlow());
    if (!STABLE.has(r.coin)) { out.other.push(r); ex.other_n++; continue; }
    if (r.kind === "deposit") {
      out.deposits_usd += r.size; out.deposit_n++; out.last_deposit = Math.max(out.last_deposit || 0, r.t || 0);
      ex.deposits_usd += r.size; ex.deposit_n++; ex.last_deposit = Math.max(ex.last_deposit || 0, r.t || 0);
    } else {
      out.withdrawals_usd += r.size; out.withdrawal_n++; out.last_withdrawal = Math.max(out.last_withdrawal || 0, r.t || 0);
      ex.withdrawals_usd += r.size; ex.withdrawal_n++; ex.last_withdrawal = Math.max(ex.last_withdrawal || 0, r.t || 0);
    }
  }
  return out;
}

// windows: 29일 구간 수 (기본 16 ≈ 15개월, 최대 40 ≈ 3년)
async function readFlows(env, windows = 16) {
  if (windows === 16 && flowsCache.data && Date.now() - flowsCache.at < FLOWS_CACHE_MS) return flowsCache.data;
  const out = { deposits_usd: 0, withdrawals_usd: 0, deposit_n: 0, withdrawal_n: 0, other: [], errors: [], since: null, last_withdrawal: null, last_deposit: null, records: [], binance_source: null, binance_error: null };
  const tally = (list, key, nKey, lastKey) => {
    const seen = new Set();
    for (const r of list) {
      const id = r.orderId || r.id || `${r.coin}-${r.cTime}-${r.size}`;
      if (seen.has(id) || !ok(r)) continue;
      seen.add(id);
      const coin = String(r.coin || "").toUpperCase();
      const size = Math.abs(num(r.size) || 0);
      const t = num(r.cTime) || num(r.createdTime) || num(r.uTime) || num(r.updatedTime);
      out.records.push({ exchange: "bitget", kind: key === "deposits_usd" ? "deposit" : "withdraw", coin, size, fee: num(r.fee), t, type: r.dest || r.type || r.transferType || null, status: r.status || null, chain: r.chain || null });
      if (STABLE.has(coin)) {
        out[key] += size;
        out[nKey]++;
        if (!out[lastKey] || t > out[lastKey]) out[lastKey] = t;
      } else if (size) {
        out.other.push({ exchange: "bitget", kind: key === "deposits_usd" ? "deposit" : "withdraw", coin, size, t });
      }
      if (t && (!out.since || t < out.since)) out.since = t;
    }
  };
  for (const [kind, key, nKey, lastKey, label] of [["deposit", "deposits_usd", "deposit_n", "last_deposit", "입금"], ["withdraw", "withdrawals_usd", "withdrawal_n", "last_withdrawal", "출금"]]) {
    try {
      const r = await walletRecords(env, kind, windows);
      tally(r.list, key, nKey, lastKey);
      if (r.errors.length) out.errors.push(`비트겟 ${label} 기록 일부 구간 실패 (${r.errors.length}/${windows}): ` + r.errors[0]);
    } catch (e) { out.errors.push(`비트겟 ${label} 기록: ` + String(e.message || e)); }
  }
  // 바이낸스: 현물 지갑 입출금 기록. 키가 없으면 건너뛰고, 조회가 막히면 선물 이체 기록으로 대신한다
  if (env.BINANCE_API_KEY && env.BINANCE_API_SECRET) {
    try {
      const bn = await binanceWalletFlows(env, windows * 29);
      out.binance_source = bn.source;
      out.binance_debug = bn.debug || null;
      if (bn.wallet_error) out.binance_error = bn.wallet_error;
      for (const r of bn.records) {
        out.records.push(r);
        if (STABLE.has(r.coin)) {
          if (r.kind === "deposit") { out.deposits_usd += r.size; out.deposit_n++; out.last_deposit = Math.max(out.last_deposit || 0, r.t || 0); }
          else { out.withdrawals_usd += r.size; out.withdrawal_n++; out.last_withdrawal = Math.max(out.last_withdrawal || 0, r.t || 0); }
        } else if (r.size) out.other.push(r);
        if (r.t && (!out.since || r.t < out.since)) out.since = r.t;
      }
    } catch (e) {
      out.binance_error = String(e.message || e).slice(0, 200);
      out.errors.push("바이낸스 입출금 기록: " + out.binance_error);
    }
  } else {
    out.binance_error = "바이낸스 키가 서버에 없어요";
    out.errors.push("바이낸스 입출금 기록: " + out.binance_error);
  }
  out.records.sort((a, b) => (b.t || 0) - (a.t || 0));
  out.updated = Date.now();
  // 권한이 없어 둘 다 실패한 경우는 캐시하지 않고(권한 추가 즉시 반영되게) 짧게만 보관
  if (windows === 16) flowsCache = { at: !out.records.length && out.errors.length ? Date.now() - FLOWS_CACHE_MS + 60000 : Date.now(), data: out };
  return out;
}

const COPY_CACHE_MS = 20000; // 포지션 조회가 초당 1회 제한이라 카피 정보는 20초에 한 번만
let copyCache = { at: 0, data: null };
const lastGood = new Map(); // 프로젝트별 마지막 성공 값 (일시적인 호출 제한 때 대신 보여줌)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 호출 제한(429)이면 잠깐 기다렸다가 다시 시도
async function getRetry(env, path, params, tries = 3) {
  for (let i = 0; ; i++) {
    try {
      return await get(env, path, params);
    } catch (e) {
      if (i + 1 >= tries || !/429/.test(String(e.message))) throw e;
      await sleep(1200 * (i + 1));
    }
  }
}

async function markPrices() {
  const res = await fetch(HOST + "/api/v2/mix/market/tickers?productType=USDT-FUTURES");
  const body = await res.json().catch(() => ({}));
  const map = {};
  for (const t of body.data || []) map[t.symbol] = num(t.markPrice) ?? num(t.lastPr);
  return map;
}

async function readCopy(env) {
  const projects = env.COPY_PROJECTS || [];
  if (!projects.length) return null;
  if (copyCache.data && Date.now() - copyCache.at < COPY_CACHE_MS) return copyCache.data;
  const marks = await markPrices().catch(() => ({}));
  const out = { equity: 0, available: 0, unrealized_pnl: 0, projects: [], positions: [], errors: [] };
  for (const [i, id] of projects.entries()) {
    let project, positions;
    try {
      const c = (await getRetry(env, "/api/v3/copy/futures/current-copy", { projectId: id })) || {};
      if (i) await sleep(1100); // current-positions: 초당 1회 제한
      const cp = await getRetry(env, "/api/v3/copy/futures/current-positions", { projectId: id });
      project = {
        id, trader: c.eliteTrader, value: num(c.estValue), available: num(c.available),
        net_profit: num(c.estNetProfit), investment: num(c.currentInvestment), profit_share: num(c.profitShare),
      };
      positions = (cp?.list || []).map((p) => {
        const size = num(p.total), entry = num(p.avgPrice), lev = num(p.leverage) || 1;
        const mark = marks[p.symbol] ?? null;
        const dir = p.posSide === "short" ? -1 : 1;
        const upnl = mark != null && size != null && entry != null ? (mark - entry) * size * dir : null;
        const margin = size != null && entry != null ? (entry * size) / lev : null;
        return {
          source: "copy", trader: c.eliteTrader, symbol: p.symbol, side: p.posSide, size, leverage: lev,
          margin_mode: p.marginMode, entry, mark, liq: null, margin, upnl,
          roe_pct: upnl != null && margin ? (upnl / margin) * 100 : null, opened: num(p.createdTime),
        };
      });
      lastGood.set(id, { project, positions });
    } catch (e) {
      out.errors.push(`${id}: ${String(e.message || e).slice(0, 120)}`);
      // 일시적인 실패면 마지막으로 성공한 값을 대신 쓴다 (팔로우를 끊은 경우엔 이전 값이 없어 건너뜀)
      const prev = lastGood.get(id);
      if (!prev) continue;
      project = { ...prev.project, stale: true };
      positions = prev.positions;
    }
    out.equity += project.value || 0;
    out.available += project.available || 0;
    out.projects.push(project);
    for (const p of positions) {
      if (p.upnl != null) out.unrealized_pnl += p.upnl;
      out.positions.push(p);
    }
  }
  copyCache = { at: Date.now(), data: out };
  return out;
}


// ── 바이낸스 USD-M 선물 (조회 전용) ─────────────────────────────
// 키가 없으면 { configured: false } 만 돌려주고, 오류가 나도 이 칸만 오류로 표시한다.
// 비트겟 응답 형식(account/positions)은 건드리지 않고 binance 필드로 따로 붙인다.
async function signHex(secret, message) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function binanceGet(env, path, params = {}) {
  const query = new URLSearchParams({ ...params, recvWindow: "10000", timestamp: String(Date.now()) }).toString();
  const signature = await signHex(env.BINANCE_API_SECRET, query);
  const res = await fetch(`https://fapi.binance.com${path}?${query}&signature=${signature}`, {
    headers: { "X-MBX-APIKEY": env.BINANCE_API_KEY },
  });
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch {}
  if (!res.ok || body?.code) {
    // 바이낸스 오류 코드/메시지만 담는다. 키·서명은 들어가지 않는다
    const detail = body?.code ? `${body.code} ${body.msg || ""}` : text.replace(/\s+/g, " ").slice(0, 160);
    throw new Error(`${path}: HTTP ${res.status} ${detail}`.trim());
  }
  return body;
}

// 바이낸스 현물 지갑 입금·출금 기록 (조회 전용 GET). 한 번에 89일 구간까지만 묻는다.
// 호스트가 지역/권한으로 막히면 대체 호스트를 차례로 시도하고, 그래도 안 되면
// 선물 계좌 이체 기록(income TRANSFER: +는 선물로 들어온 돈, -는 선물에서 나간 돈)으로 대신한다.
async function binanceWalletGet(env, path, params) {
  let lastErr = null;
  for (const host of ["https://api.binance.com", "https://api1.binance.com", "https://api-gcp.binance.com"]) {
    const query = new URLSearchParams({ ...params, recvWindow: "10000", timestamp: String(Date.now()) }).toString();
    const signature = await signHex(env.BINANCE_API_SECRET, query);
    try {
      const res = await fetch(`${host}${path}?${query}&signature=${signature}`, { headers: { "X-MBX-APIKEY": env.BINANCE_API_KEY } });
      const text = await res.text();
      let body = null;
      try { body = JSON.parse(text); } catch {}
      if (!res.ok || body?.code) {
        const detail = body?.code ? `${body.code} ${body.msg || ""}` : text.replace(/\s+/g, " ").slice(0, 120);
        const err = new Error(`${path}: HTTP ${res.status} ${detail}`.trim());
        // 키·권한 오류(-2015/-2014/-1022)는 호스트를 바꿔도 같다. 다른 호스트의
        // 404/451 로 진짜 원인이 가려지지 않게 바로 올리고, 조치법을 붙인다.
        // 선물 조회(fapi)가 되는데 지갑(sapi)만 -2015 면 키에 Enable Reading 이
        // 꺼져 있는 경우다 (Enable Futures 와 별개 권한).
        if ([-2015, -2014, -1022].includes(Number(body?.code))) {
          err.message += " — 바이낸스 API Management에서 이 키의 Enable Reading을 켜주세요 (Enable Withdrawals는 끄기)";
          throw err;
        }
        throw err;
      }
      return body;
    } catch (e) {
      if (/-2015|-2014|-1022/.test(String(e.message))) throw e;
      lastErr = e; // 지역(451)·일시 오류만 다음 호스트로
    }
  }
  throw lastErr;
}

// 선물 계좌 이체 기록 (income TRANSFER/INTERNAL_TRANSFER). 최근 3개월만 조회된다.
async function binanceFuturesTransfers(env, now, from) {
  const jobs = [];
  const incomeFrom = Math.max(from, now - 89 * DAY);
  for (const incomeType of ["TRANSFER", "INTERNAL_TRANSFER"])
    for (let end = now; end > incomeFrom; end -= 7 * DAY) jobs.push([incomeType, Math.max(end - 7 * DAY, incomeFrom), end]);
  const rows = [], errors = [];
  for (let i = 0; i < jobs.length; i += 4) {
    const batch = await Promise.all(jobs.slice(i, i + 4).map(([incomeType, start, end]) =>
      binanceGet(env, "/fapi/v1/income", { incomeType, startTime: String(start), endTime: String(end), limit: "1000" })
        .then((v) => ({ v }), (e) => ({ e }))));
    for (const x of batch) {
      if (Array.isArray(x.v)) rows.push(...x.v);
      else if (x.e) errors.push(String(x.e.message || x.e));
    }
  }
  const records = [], seen = new Set();
  for (const r of rows) {
    const amt = num(r.income) || 0;
    if (!amt || seen.has(r.tranId)) continue; seen.add(r.tranId);
    records.push({ exchange: "binance", kind: amt > 0 ? "deposit" : "withdraw", coin: String(r.asset || "").toUpperCase(), size: Math.abs(amt), fee: null, t: num(r.time), type: "futures-transfer", status: null, chain: null });
  }
  return { records, errors, jobs: jobs.length };
}

async function binanceWalletFlows(env, days) {
  const now = Date.now(), from = now - days * DAY;
  const spans = [];
  for (let end = now; end > from; end -= 89 * DAY) spans.push([Math.max(end - 89 * DAY, from), end]);
  const fetchAll = async (path) => {
    const out = [];
    for (const [start, end] of spans) {
      for (let offset = 0; offset < 5000; offset += 1000) {
        const list = await binanceWalletGet(env, path, { startTime: String(start), endTime: String(end), limit: "1000", offset: String(offset) });
        if (!Array.isArray(list)) break;
        out.push(...list);
        if (list.length < 1000) break;
      }
    }
    return out;
  };
  const depR = await fetchAll("/sapi/v1/capital/deposit/hisrec").then((v) => ({ v }), (e) => ({ e }));
  const wdR = await fetchAll("/sapi/v1/capital/withdraw/history").then((v) => ({ v }), (e) => ({ e }));
  // 한쪽만 실패하고 다른 쪽도 비어 있으면(권한 문제 등) 선물 이체 폴백으로 간다
  const walletEmpty = !(depR.v?.length || wdR.v?.length);
  if ((!depR.e && !wdR.e) || (!walletEmpty && (!depR.e || !wdR.e))) {
    const deps = depR.v || [], wds = wdR.v || [];
    const wallet_error = [depR.e, wdR.e].filter(Boolean).map((e) => String(e.message || e)).join(" | ").slice(0, 200) || null;
    const records = [], seen = new Set();
    for (const r of deps) {
      if (![1, 6].includes(Number(r.status))) continue; // 1 성공, 6 입금됐으나 출금 불가
      const id = `bn-dep-${r.txId || r.id || `${r.coin}-${r.insertTime}-${r.amount}`}`;
      if (seen.has(id)) continue; seen.add(id);
      records.push({ exchange: "binance", kind: "deposit", coin: String(r.coin || "").toUpperCase(), size: Math.abs(num(r.amount) || 0), fee: null, t: num(r.insertTime), type: r.transferType ?? null, status: r.status, chain: r.network || null });
    }
    for (const r of wds) {
      if (Number(r.status) !== 6) continue; // 6 완료만
      const id = `bn-wd-${r.id || r.txId || `${r.coin}-${r.applyTime}-${r.amount}`}`;
      if (seen.has(id)) continue; seen.add(id);
      const t = num(r.completeTime) || Date.parse(r.applyTime || "") || null;
      records.push({ exchange: "binance", kind: "withdraw", coin: String(r.coin || "").toUpperCase(), size: Math.abs(num(r.amount) || 0), fee: num(r.transactionFee), t, type: r.transferType ?? null, status: r.status, chain: r.network || null });
    }
    const debug = { dep_raw: deps.length, wd_raw: wds.length, kept: records.length };
    if (!records.length && !wallet_error) {
      // 지갑 조회는 성공했는데 0건: 온체인 입출금이 없는 계좌일 수 있다
      // (P2P·내부전송·페이로 들어온 돈은 capital 기록에 안 남는다).
      // 최근 3개월 선물 이체라도 있으면 그걸로 집계한다.
      const ft = await binanceFuturesTransfers(env, now, from).catch(() => null);
      if (ft?.records.length)
        return { source: "futures-transfer", records: ft.records, wallet_error: "지갑 입출금 기록 0건이라 최근 3개월 선물 이체로 집계했어", debug };
    }
    return { source: "wallet", records, wallet_error, debug };
  }
  {
    const walletErr = depR.e || wdR.e;
    const ft = await binanceFuturesTransfers(env, now, from);
    if (!ft.records.length && ft.errors.length === ft.jobs)
      throw new Error(`지갑: ${String(walletErr.message || walletErr).slice(0, 160)} | 선물 이체: ${ft.errors[0].slice(0, 120)}`);
    return { source: "futures-transfer", records: ft.records, wallet_error: String(walletErr.message || walletErr).slice(0, 200), debug: { dep_raw: depR.v?.length || 0, wd_raw: wdR.v?.length || 0, kept: ft.records.length } };
  }
}

// 바이낸스 청산 기록: 비트겟 같은 '닫힌 포지션' 조회가 없어서 실현손익 기록(income)으로
// 청산한 종목을 찾고, 그 종목 체결(userTrades)에서 실현손익이 붙은 청산 체결만 모아
// 주문 단위로 묶어 비트겟 기록과 같은 모양으로 만든다. 진입가는 청산가·수량·실현손익으로
// 역산하고, 진입 시각과 펀딩비는 알 수 없어 비워 둔다(순손익 = 실현손익 - 청산 수수료).
// 조회 전용 키로 GET 만 한다. 7일 단위로 끊어 묻고 1분 캐시한다.
const BN_HIST_CACHE_MS = 60000;
const bnHistCache = new Map(); // days -> { at, list }

async function binanceChunks(env, path, params, days) {
  const now = Date.now(), from = now - days * DAY, jobs = [];
  for (let end = now; end > from; end -= 7 * DAY) {
    const start = Math.max(end - 7 * DAY, from);
    jobs.push(binanceGet(env, path, { ...params, startTime: String(start), endTime: String(end), limit: "1000" }));
  }
  return (await Promise.all(jobs)).flatMap((x) => (Array.isArray(x) ? x : []));
}

async function readBinanceHistory(env, days, levMap = {}) {
  const income = await binanceChunks(env, "/fapi/v1/income", { incomeType: "REALIZED_PNL" }, days);
  const symbols = [...new Set(income.map((x) => x.symbol).filter(Boolean))];
  if (!symbols.length) return [];
  let fills;
  try {
    fills = [];
    for (const symbol of symbols) fills.push(...await binanceChunks(env, "/fapi/v1/userTrades", { symbol }, days));
  } catch (e) {
    // 체결 조회가 막히면 실현손익 기록만이라도 남긴다 (종목·손익·시각)
    return income.map((x) => ({
      exchange: "binance", id: `bn-inc-${x.tranId}`, symbol: x.symbol, side: null,
      entry: null, exit: null, size: null, pnl: num(x.income), net: num(x.income),
      fees: 0, opened: null, closed: num(x.time), lev: levMap[x.symbol] || null,
    })).sort((a, b) => (b.closed || 0) - (a.closed || 0));
  }
  const groups = new Map();
  for (const f of fills) {
    const pnl = num(f.realizedPnl);
    if (!pnl) continue; // 진입 체결은 실현손익이 0
    const key = `${f.symbol}|${f.orderId}`;
    const g = groups.get(key) || {
      symbol: f.symbol, orderId: f.orderId, positionSide: f.positionSide, side: f.side,
      qty: 0, notional: 0, pnl: 0, fees: 0, closed: 0,
    };
    const qty = Math.abs(num(f.qty) || 0);
    g.qty += qty;
    g.notional += qty * (num(f.price) || 0);
    g.pnl += pnl;
    if (["USDT", "USDC"].includes(f.commissionAsset)) g.fees += Math.abs(num(f.commission) || 0);
    g.closed = Math.max(g.closed, num(f.time) || 0);
    groups.set(key, g);
  }
  return [...groups.values()].map((g) => {
    const side = g.positionSide === "LONG" ? "long" : g.positionSide === "SHORT" ? "short"
      : g.side === "SELL" ? "long" : "short";
    const exit = g.qty ? g.notional / g.qty : null;
    // 롱: 손익 = (청산가-진입가)*수량, 숏: 손익 = (진입가-청산가)*수량 → 진입가 역산
    const entry = exit != null && g.qty ? exit + (side === "long" ? -g.pnl / g.qty : g.pnl / g.qty) : null;
    return {
      exchange: "binance", id: `bn-${g.symbol}-${g.orderId}`, symbol: g.symbol, side,
      entry, exit, size: g.qty || null, pnl: g.pnl, net: g.pnl - g.fees, fees: g.fees,
      opened: null, closed: g.closed || null, lev: levMap[g.symbol] || null,
    };
  }).filter((h) => h.closed).sort((a, b) => b.closed - a.closed);
}

async function binanceHistory(env, days, levMap = {}) {
  if (!env.BINANCE_API_KEY || !env.BINANCE_API_SECRET) return [];
  const hit = bnHistCache.get(days);
  if (hit && Date.now() - hit.at < BN_HIST_CACHE_MS) return hit.list;
  const list = await readBinanceHistory(env, days, levMap);
  bnHistCache.set(days, { at: Date.now(), list });
  return list;
}

async function readBinance(env) {
  if (!env.BINANCE_API_KEY || !env.BINANCE_API_SECRET) return { configured: false };
  try {
    const [acc, risks] = await Promise.all([
      binanceGet(env, "/fapi/v2/account"),
      binanceGet(env, "/fapi/v2/positionRisk"),
    ]);
    const positions = (Array.isArray(risks) ? risks : [])
      .filter((p) => num(p.positionAmt))
      .map((p) => {
        const amt = num(p.positionAmt);
        const entry = num(p.entryPrice), size = Math.abs(amt), lev = num(p.leverage);
        const upnl = num(p.unRealizedProfit);
        const margin = num(p.isolatedMargin) || (entry && size && lev ? (entry * size) / lev : null);
        return {
          symbol: p.symbol, side: amt < 0 ? "short" : "long", size, leverage: lev,
          margin_mode: p.marginType === "isolated" ? "isolated" : "crossed",
          entry, mark: num(p.markPrice), liq: liq(p.liquidationPrice),
          margin, upnl, roe_pct: margin > 0 && upnl != null ? (upnl / margin) * 100 : null,
        };
      });
    const levMap = {};
    for (const p of Array.isArray(risks) ? risks : []) if (num(p.leverage)) levMap[p.symbol] = num(p.leverage);
    let history = [], history_error;
    try { history = (await binanceHistory(env, 30, levMap)).slice(0, 20); }
    catch (e) { history_error = String(e.message || e).slice(0, 200); }
    return {
      configured: true,
      history, history_error,
      account: {
        equity: num(acc.totalMarginBalance) ?? sum(acc.totalWalletBalance, acc.totalUnrealizedProfit),
        available: num(acc.availableBalance),
        unrealized_pnl: num(acc.totalUnrealizedProfit),
      },
      positions,
    };
  } catch (e) {
    return { configured: true, error: String(e.message || e).slice(0, 200) };
  }
}

async function read(env) {
  let utaError = null;
  if (mode !== "classic") {
    try {
      const d = await readUta(env);
      mode = "uta";
      return d;
    } catch (e) {
      if (mode === "uta") throw e; // 통합 계정으로 확인된 뒤의 오류는 그대로 알린다
      utaError = e;
    }
  }
  try {
    const d = await readClassic(env);
    mode = "classic";
    return d;
  } catch (e) {
    // 두 방식 모두 실패하면 둘 다 보여준다
    throw new Error(utaError ? `[통합] ${utaError.message} | [기존] ${e.message}` : e.message);
  }
}

// 허용 주소: ALLOW_ORIGIN(쉼표로 여러 개) 또는 기본 목록. 요청한 곳이 목록에 있으면 그 주소를 돌려준다
const DEFAULT_ORIGINS = ["https://rudalstb.github.io", "https://btc.rudals.app"];
function pickOrigin(request, env) {
  // ALLOW_ORIGIN 이 있어도 기본 목록(새 도메인 포함)은 항상 허용
  const list = [...DEFAULT_ORIGINS, ...(env.ALLOW_ORIGIN ? env.ALLOW_ORIGIN.split(",").map((x) => x.trim()).filter(Boolean) : [])];
  const o = request.headers.get("origin");
  return list.includes(o) ? o : list[0];
}

export const corsHeaders = (request, env) => ({
  "Access-Control-Allow-Origin": pickOrigin(request, env),
  "Access-Control-Allow-Methods": "GET",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
});
export { readFlows, summarizeFlows, get as bitgetGet };

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    if (!env.BITGET_API_KEY || !env.BITGET_API_SECRET || !env.BITGET_PASSPHRASE) {
      return new Response(JSON.stringify({ error: "비트겟 키(Secret)가 설정되지 않았어요" }), { status: 500, headers: cors });
    }
    try {
      // ?history=all : 최근 90일 청산 기록 전체 (월별 성적 보관용)
      if (new URL(request.url).searchParams.get("history") === "all") {
        if (!historyCache.body || Date.now() - historyCache.at > HISTORY_CACHE_MS) {
          const [bitgetHist, bn] = await Promise.all([
            readHistoryAll(env),
            (async () => {
              let levMap = {};
              try {
                const risks = await binanceGet(env, "/fapi/v2/positionRisk");
                for (const x of Array.isArray(risks) ? risks : []) if (num(x.leverage)) levMap[x.symbol] = num(x.leverage);
              } catch (e) {}
              return { list: await binanceHistory(env, 90, levMap) };
            })().catch((e) => ({ list: [], error: String(e.message || e).slice(0, 200) })),
          ]);
          const seen = new Set();
          const history = [...bitgetHist, ...bn.list]
            .filter((h) => h && h.closed && !(h.id && seen.has(h.id)) && (h.id ? seen.add(h.id) : true))
            .sort((a, b) => b.closed - a.closed);
          historyCache = { at: Date.now(), body: JSON.stringify({ updated: Date.now(), mode, count: history.length, history, binance_history_error: bn.error }) };
        }
        return new Response(historyCache.body, { headers: cors });
      }
      // ?flows=all : 입금·출금 기록 상세 (운영자 확인용. 금액·코인·시각만 있고 주소·계정 정보는 없음)
      const sinceParam = 0;
      if (!cache.body || Date.now() - cache.at > CACHE_MS || cache.since !== sinceParam) {
        const [d, binance] = await Promise.all([read(env), readBinance(env)]);
        if (binance.history?.length) {
          const seen = new Set((d.history || []).map((h) => h.id));
          d.history = [...(d.history || []), ...binance.history.filter((h) => !seen.has(h.id))]
            .sort((a, b) => (b.closed || 0) - (a.closed || 0)).slice(0, 40);
        }
        let copy = null;
        try {
          copy = await readCopy(env);
        } catch (e) {
          copy = { errors: [String(e.message || e)], positions: [] };
        }
        if (copy) {
          d.positions = [...d.positions.map((p) => ({ source: "main", ...p })), ...copy.positions];
          // 총 자산 = 일반(통합) 계좌 + 카피트레이딩 계좌
          d.account.main_equity = d.account.equity;
          if (copy.projects.length) d.account.equity = (d.account.equity || 0) + copy.equity;
          d.account.unrealized_pnl = (d.account.unrealized_pnl || 0) + (copy.unrealized_pnl || 0);
        }
        cache = { at: Date.now(), since: sinceParam, body: JSON.stringify({ updated: Date.now(), mode, ...d, binance, copy: copy && { ...copy, positions: undefined } }) };
      }
      return new Response(cache.body, { headers: cors });
    } catch (e) {
      // 오류 메시지에는 비트겟 응답 코드만 담기고 키 값은 들어가지 않는다
      // 어느 지역 Cloudflare 서버에서 요청했는지도 함께 (지역 차단 여부 확인용)
      return new Response(JSON.stringify({ error: String(e.message || e), colo: request.cf?.colo, country: request.cf?.country }), { status: 502, headers: cors });
    }
  },
};
