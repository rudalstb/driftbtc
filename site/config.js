// 📊 Google 애널리틱스(GA4, rudals.app 과 같은 속성). 로봇·http(로컬)·운영자 통계 페이지·관리자 키가 주소에 있을 때는 부르지 않는다.
// GA 는 page_view 에 주소창 주소(? 뒤 포함, # 뒤 제외)를 그대로 보낸다. ? 뒤에 비밀 값이 실리는 경우(admin)는 여기서 뺀다
(function () {
  if (window.__ga || location.protocol !== "https:" || navigator.webdriver) return;
  if (/stats\.html$/.test(location.pathname) || new URLSearchParams(location.search).has("admin")) return;
  window.__ga = 1;
  const GA = "G-Y894ZF86LJ";
  window.dataLayer = window.dataLayer || [];
  window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
  window.gtag("js", new Date());
  window.gtag("config", GA);
  const s = document.createElement("script");
  s.async = true;
  s.src = "https://www.googletagmanager.com/gtag/js?id=" + GA;
  document.head.appendChild(s);
})();

// 방문자 수 집계 주소 (Vercel 서버리스 함수, api/visit.js). 저장소(Upstash Redis)를 연결하기 전에는 표시되지 않는다
window.VISIT_URL = "https://driftbtc.vercel.app/api/visit";

// 달러→원화 환율·나스닥 선물 중계 주소 (Vercel 서버리스 함수, lib/routes/fx.js). 원화 표시·김치 프리미엄 계산에 쓴다
// 메인 화면은 ?lite=1 로 환율·나스닥만 60초마다 받고, 업비트 원화 시세는 업비트 웹소켓에서 브라우저가 직접 받는다
window.FX_URL = "https://driftbtc.vercel.app/api/fx";

// 오늘 한마디·롱/숏 투표 (Vercel 서버리스 함수, api/say.js). 비워 두면 카드가 "불러올 수 없어요"로 남는다
window.SAY_URL = "https://driftbtc.vercel.app/api/say";

// 이번 주 범위 맞히기 게임 (Vercel 서버리스 함수, api/week.js)
window.WEEK_URL = "https://driftbtc.vercel.app/api/week";

// 텔레그램 공개 채널 주소 (예: "https://t.me/driftbtc"). 비워 두면 버튼이 숨겨진다
window.TELEGRAM_URL = "";

// 나스닥100 선물 캔들 중계 (Vercel 서버리스 함수, api/nq.js). 야후 파이낸스라 약 10~15분 지연
window.NQ_URL = "https://driftbtc.vercel.app/api/nq";

// 한국어 코인 뉴스 중계 (Vercel 서버리스 함수, api/news.js) — 제목·링크·시각만
window.NEWS_URL = "https://driftbtc.vercel.app/api/news";

// 업비트 원화 시세 중계 (Vercel 서버리스 함수, api/upbit.js) — 업비트 거래내역 계산기의 평가손익용
window.UPBIT_URL = "https://driftbtc.vercel.app/api/upbit";

// 급변 푸시 알림 (Vercel 서버리스 함수, api/push.js) — 비워 두면 '급변 푸시 받기' 버튼이 숨겨진다
window.PUSH_URL = "https://driftbtc.vercel.app/api/push";
