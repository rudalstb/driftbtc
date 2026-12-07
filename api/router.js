// 🧭 모든 API 주소를 받는 서버 함수 하나 (Vercel Hobby 플랜은 배포마다 함수 12개까지).
//
// Vercel 은 `api/` 바로 아래 파일 하나를 함수 하나로 센다. 그래서 실제 처리기는 `lib/routes/<이름>.js`
// 에 두고(함수로 세지 않는다), 이 파일 하나만 함수로 남긴다. vercel.json 의 rewrites 가
//   /api/positions → /api/router?fn=positions
// 처럼 넘겨 주므로 주소(/api/positions, /api/fx …)는 이전과 똑같고, 이 파일이 이름에 맞는 처리기를 부른다.
//
// 유일한 예외는 wallet(운영자 지갑 페이지)이다. HTML 파일(lib/wallet.html)을 함께 묶어야 해서
// 예전처럼 api/wallet.js 로 따로 둔다 (함수 2개).
//
// 처리기는 예전 그대로 각자 GET·POST·OPTIONS 를 내보내고 응답 헤더(CORS·no-store·noindex·캐시)도
// 각자 만든다. 여기서는 "어느 처리기를 부를지"만 정한다. 지원하지 않는 메서드는 예전처럼 405 다.
import * as acct from "../lib/routes/acct.js";
import * as flows from "../lib/routes/flows.js";
import * as fx from "../lib/routes/fx.js";
import * as news from "../lib/routes/news.js";
import * as nq from "../lib/routes/nq.js";
import * as positions from "../lib/routes/positions.js";
import * as push from "../lib/routes/push.js";
import * as say from "../lib/routes/say.js";
import * as snap from "../lib/routes/snap.js";
import * as upbit from "../lib/routes/upbit.js";
import * as visit from "../lib/routes/visit.js";
import * as week from "../lib/routes/week.js";

const ROUTES = { acct, flows, fx, news, nq, positions, push, say, snap, upbit, visit, week };

const notFound = () =>
  new Response(JSON.stringify({ error: "없는 주소예요" }), {
    status: 404,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

// ?fn=이름 (rewrites 가 붙여 준다) → 없으면 /api/<이름> 처럼 경로 끝의 이름
function routeOf(request) {
  const url = new URL(request.url);
  const fn = url.searchParams.get("fn");
  if (fn && ROUTES[fn]) return ROUTES[fn];
  const last = url.pathname.split("/").filter(Boolean).pop();
  return (last && ROUTES[last]) || null;
}

async function handle(request, method) {
  const route = routeOf(request);
  if (!route) return notFound();
  const handler = route[method];
  // 그 처리기가 지원하지 않는 메서드면 Vercel 이 직접 답하던 것과 같이 405 (예: GET 만 있는 /api/fx 로 PUT)
  if (typeof handler !== "function") return new Response(null, { status: 405 });
  return handler(request);
}

export const GET = (request) => handle(request, "GET");
export const POST = (request) => handle(request, "POST");
export const OPTIONS = (request) => handle(request, "OPTIONS");
