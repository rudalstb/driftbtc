"""운영자 청산 기록 보관: 비트겟은 최근 90일까지만 주므로 매시간 받아 계속 쌓아 둔다.

Vercel 중계(api/positions)의 ?history=all 에서 청산 기록을 받아, 출입증이 필요한 보관본
(`/api/acct?file=trades`, Redis)을 읽어 거래 번호(id) 기준으로 합친 뒤 다시 저장한다.
한 번 저장된 기록은 지우지 않는다.

2026-12-08 부로 보관본은 저장소 파일(acct/data/trades.json)이 아니라 Redis 다. 저장소가 public 이라
파일로 두면 raw.githubusercontent.com 으로 그대로 열렸기 때문이다. 읽기·쓰기 모두 출입증(Bearer)이 필요하다.

출입증은 Vercel 환경 변수와 같은 값(WALLET_PASSWORD)을 이 스크립트의 환경 변수로 넣어 주면
스스로 로그인해서 받는다 (GitHub Actions 라면 저장소 Secret 에 같은 이름으로 넣으면 된다).
그 secret 이 없으면 두 주소 모두 401 이고, 이 스크립트는 경고만 남기고 조용히 끝난다(다른 단계를 깨뜨리지 않는다).
비트겟 키는 Vercel 에만 있고 여기서는 쓰지 않는다.

사용법:
    python trades.py
"""
from __future__ import annotations

import json
import os
import sys

import requests

BASE = "https://driftbtc.vercel.app/api/positions"
ACCT = "https://driftbtc.vercel.app/api/acct"
SOURCE = BASE + "?history=all"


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
    headers = {}
    t = token()
    if t:
        headers["authorization"] = f"Bearer {t}"
    try:
        r = requests.get(SOURCE, headers=headers, timeout=30)
        d = r.json()
        if r.status_code != 200 or "history" not in d:
            raise RuntimeError(d.get("error", r.status_code))
    except Exception as e:  # 중계 서버 문제로 예측 갱신까지 멈추지 않도록 경고만 남긴다
        print(f"청산 기록을 받지 못했어요 (기존 기록 유지): {e}")
        return 0

    # 보관본(Redis) 읽기. 아직 한 건도 없으면 404 이고, 그때는 빈 기록에서 시작한다.
    # 읽지 못했는데(401·5xx) 저장하면 옛 기록을 통째로 잃으므로 그때는 아무것도 하지 않는다.
    old = {"trades": []}
    try:
        ra = requests.get(ACCT, params={"file": "trades"}, headers=headers, timeout=30)
        if ra.status_code == 200:
            old = ra.json()
        elif ra.status_code != 404:
            raise RuntimeError(ra.json().get("error", ra.status_code))
    except Exception as e:
        print(f"보관본을 읽지 못해 저장하지 않았어요 (기존 기록 유지): {e}")
        return 0

    merged = {t["id"]: t for t in old.get("trades", []) if t.get("id")}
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
    payload = json.dumps({"since": since, "count": len(trades), "trades": trades}, ensure_ascii=False)

    try:
        rs = requests.post(
            ACCT,
            params={"action": "save", "file": "trades"},
            data=payload.encode("utf-8"),
            headers={**headers, "content-type": "application/json; charset=utf-8"},
            timeout=30,
        )
        if rs.status_code != 200:
            raise RuntimeError(rs.json().get("error", rs.status_code))
    except Exception as e:
        print(f"청산 기록을 저장하지 못했어요 (기존 기록 유지): {e}")
        return 0
    print(f"청산 기록: 받은 {len(d['history'])}건, 새로 추가 {added}건, 보관 총 {len(trades)}건 (Redis 저장)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
