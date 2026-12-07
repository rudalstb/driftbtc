// 🔐 비공개 계좌 조회용 출입증 (비밀번호 → 30일짜리 토큰)
// lib/routes/wallet.js 와 '같은 규칙'으로 만든다: 같은 비밀번호(WALLET_PASSWORD)와 같은 서명 열쇠를 쓰므로
// 한쪽에서 받은 출입증을 다른 쪽에서도 그대로 쓸 수 있다.
// 값 자체(비밀번호)는 저장소에 없다. Vercel 환경 변수에만 있다.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const TOKEN_DAYS = 30;
export const sha = (s) => createHash("sha256").update(s).digest("hex");
const same = (a, b) => {
  const x = Buffer.from(sha(String(a)));
  const y = Buffer.from(sha(String(b)));
  return x.length === y.length && timingSafeEqual(x, y);
};
const secret = () => sha("wallet:" + (process.env.WALLET_PASSWORD || "") + ":" + (process.env.BITGET_API_SECRET || ""));

export const configured = () => Boolean(process.env.WALLET_PASSWORD);

export const makeToken = () => {
  const exp = Date.now() + TOKEN_DAYS * 86400e3;
  return `${exp}.${createHmac("sha256", secret()).update(String(exp)).digest("hex")}`;
};

export const bearer = (request) => (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");

export const validToken = (t) => {
  const [exp, sig] = String(t || "").split(".");
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  return same(sig, createHmac("sha256", secret()).update(exp).digest("hex"));
};

export const passwordOk = (p) => configured() && same(p || "", process.env.WALLET_PASSWORD);

export const clientIp = (request) => (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "?";

// 이 비공개 API 는 사이트 페이지(btc.rudals.app)에서만 부른다. 다른 사이트가 브라우저로 읽어 가지 못하게 막는다
export const CORS = {
  "Access-Control-Allow-Origin": "https://btc.rudals.app",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Access-Control-Max-Age": "600",
  Vary: "Origin",
};

export const headers = (extra = {}) => ({
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
  ...CORS,
  ...extra,
});

export const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: headers() });
