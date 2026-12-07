"""운영자 입금·출금 기록 보관: Vercel 중계(api/flows.js)에서 비트겟 지갑 기록(금액·코인·시각)을 받아
`acct/data/flows.json`(비공개 보관본, 공개 사이트 밖)에 저장한다.
(그 주소는 2026-12-07 부로 출입증이 있어야 답한다 — 없으면 경고만 남긴다)
화면은 이 파일 대신 출입증이 필요한 /api/flows 를 부른다. 받지 못하면 기존 파일을 그대로 둔다.

출입증은 Vercel 환경 변수와 같은 값(WALLET_PASSWORD)을 이 스크립트의 환경 변수로 넣자,
스스로 로그인해서 받는다 (GitHub Actions 라면 저장소 Secret 에 같은 이름으로).

사용법:
    python flows.py
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

import requests

BASE = "https://driftbtc.vercel.app/api"
PATH = Path(__file__).parent / "acct" / "data" / "flows.json"


def token() -> str:
    """WALLET_PASSWORD 가 있으면 출입증(30일짜리 토큰)을 받아 온다. 없으면 빈 문자열."""
    pw = os.environ.get("WALLET_PASSWORD")
    if not pw:
        return ""
    try:
        r = requests.post(BASE + "/positions", json={"action": "login", "password": pw}, timeout=20)
        return r.json().get("token", "") if r.status_code == 200 else ""
    except Exception:
        return ""


def main() -> int:
    try:
        headers = {}
        t = token()
        if t:
            headers["authorization"] = f"Bearer {t}"
        r = requests.get(BASE + "/flows", headers=headers, timeout=90)
        d = r.json()
        if r.status_code != 200 or "records" not in d:
            raise RuntimeError(d.get("error", r.status_code))
        if d.get("errors"):
            raise RuntimeError(" / ".join(d["errors"]))
    except Exception as e:  # 중계 서버 문제로 예측 갱신까지 멈추지 않도록 경고만 남긴다
        print(f"입출금 기록을 받지 못했어요 (기존 기록 유지): {e}")
        return 0
    out = {"updated": d.get("updated"), "records": d["records"]}
    PATH.parent.mkdir(parents=True, exist_ok=True)
    PATH.write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
    dep = sum(x["size"] for x in d["records"] if x["kind"] == "deposit" and x["coin"] in ("USDT", "USDC", "USD"))
    wd = sum(x["size"] for x in d["records"] if x["kind"] == "withdraw" and x["coin"] in ("USDT", "USDC", "USD"))
    print(f"입출금 기록 {len(d['records'])}건 저장 (입금 ${dep:,.0f} · 출금 ${wd:,.0f}, 전체 기간)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
