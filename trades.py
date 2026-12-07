"""운영자 청산 기록 보관: 비트겟은 최근 90일까지만 주므로 매시간 받아 저장소에 계속 쌓아 둔다.

Vercel 중계(api/positions.js)의 ?history=all 에서 청산 기록을 받아
`acct/data/trades.json`(비공개 보관본, 공개 사이트 밖)에 거래 번호(id) 기준으로 합친다.
한 번 저장된 기록은 지우지 않는다.

2026-12-07 부로 그 주소는 비밀번호(출입증)가 있어야 답한다. 출입증 없이 부르면 401 이고,
받지 못하면 경고만 남기고 기존 기록을 그대로 둔다 (그래서 기록은 더 쌓이지 않는다).
출입증은 Vercel 환경 변수와 같은 값(WALLET_PASSWORD)을 이 스크립트의 환경 변수로 넣어 주면
스스로 로그인해서 받는다 (GitHub Actions 라면 저장소 Secret 에 같은 이름으로 넣으면 된다).
비트겟 키는 Vercel 에만 있고 여기서는 쓰지 않는다.

사용법:
    python trades.py
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

import requests

BASE = "https://driftbtc.vercel.app/api/positions"
SOURCE = BASE + "?history=all"
PATH = Path(__file__).parent / "acct" / "data" / "trades.json"


def token() -> str:
    """WALLET_PASSWORD 가 있으면 출입증(30일짜리 토큰)을 받아 온다. 없으면 빈 문자열."""
    pw = os.environ.get("WALLET_PASSWORD")
    if not pw:
        return ""
    try:
        r = requests.post(BASE, json={"action": "login", "password": pw}, timeout=20)
        return r.json().get("token", "") if r.status_code == 200 else ""
    except Exception:
        return ""


def main() -> int:
    try:
        headers = {}
        t = token()
        if t:
            headers["authorization"] = f"Bearer {t}"
        r = requests.get(SOURCE, headers=headers, timeout=30)
        d = r.json()
        if r.status_code != 200 or "history" not in d:
            raise RuntimeError(d.get("error", r.status_code))
    except Exception as e:  # 중계 서버 문제로 예측 갱신까지 멈추지 않도록 경고만 남긴다
        print(f"청산 기록을 받지 못했어요 (기존 기록 유지): {e}")
        return 0

    old = json.loads(PATH.read_text(encoding="utf-8")) if PATH.exists() else {"trades": []}
    merged = {t["id"]: t for t in old["trades"] if t.get("id")}
    added = 0
    for t in d["history"]:
        if not t.get("id"):
            continue
        if t["id"] not in merged:
            added += 1
        merged[t["id"]] = t  # 같은 거래는 최신 값으로 덮어씀
    trades = sorted(merged.values(), key=lambda t: t.get("closed") or 0, reverse=True)
    # 비트겟이 아직 90일을 다 주던 시점부터 기록이 시작되므로, 가장 처음 받은 시점을 남겨 둔다
    since = old.get("since") or (min(t["closed"] for t in trades if t.get("closed")) if trades else None)
    PATH.parent.mkdir(parents=True, exist_ok=True)
    PATH.write_text(json.dumps({"since": since, "count": len(trades), "trades": trades}, ensure_ascii=False), encoding="utf-8")
    print(f"청산 기록: 받은 {len(d['history'])}건, 새로 추가 {added}건, 보관 총 {len(trades)}건")
    return 0


if __name__ == "__main__":
    sys.exit(main())
