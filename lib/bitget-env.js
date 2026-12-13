// 비트겟 조회 전용 키를 Vercel 환경 변수에서 읽어 Worker 로직(worker/positions.js)에 넘긴다.
// 키는 저장소가 아니라 Vercel 프로젝트의 Environment Variables 에만 둔다:
//   BITGET_API_KEY, BITGET_API_SECRET, BITGET_PASSPHRASE
// 바이낸스 선물 조회 전용 키도 같은 방식으로 넘긴다 (없으면 바이낸스 칸만 안내 문구가 뜬다):
//   BINANCE_API_KEY, BINANCE_API_SECRET
// (예전 api/positions.js 가 내보내던 것을 옮겼다. 그 파일은 공개 응답을 닫으면서 삭제했다)
import copyProjects from "../copy-projects.js";

// 대시보드에 붙여 넣을 때 섞인 앞뒤 공백·줄바꿈·따옴표를 제거한다
const clean = (v) => v?.trim().replace(/^["']|["']$/g, "").trim();
// 복사할 때 앞의 "bg_" 가 빠져 32자리만 들어간 경우 보정한다
const apiKey = (v) => (/^[0-9a-f]{32}$/i.test(v || "") ? "bg_" + v : v);

export const env = () => ({
  BITGET_API_KEY: apiKey(clean(process.env.BITGET_API_KEY)),
  BITGET_API_SECRET: clean(process.env.BITGET_API_SECRET),
  BITGET_PASSPHRASE: clean(process.env.BITGET_PASSPHRASE),
  BINANCE_API_KEY: clean(process.env.BINANCE_API_KEY),
  BINANCE_API_SECRET: clean(process.env.BINANCE_API_SECRET),
  ALLOW_ORIGIN: clean(process.env.ALLOW_ORIGIN),
  // 카피트레이딩 팔로워 프로젝트 번호 목록 (copy-projects.js)
  COPY_PROJECTS: copyProjects,
});
