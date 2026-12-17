// 광고 자리: 기본은 쿠팡 파트너스 상품 추천 카드, 애드핏 코드는 지우지 않고 아래 AD_MODE 한 줄로 되돌린다
//
//   AD_MODE = "coupang" (기본) — [data-ad-slot] 자리마다 상품 사진(72×72)이 붙은 쿠팡 카드 1~3장 + 대가성 문구
//   AD_MODE = "adfit"           — 2026-12-15까지 쓰던 카카오 애드핏 그대로 (아래 UNITS·fill·load·watch·report 코드)
//   AD_MODE = "adsense"         — Google AdSense. 아래 ADSENSE_CLIENT·ADSENSE_SLOTS 를 채워야 동작하고, 비어 있으면 자리만 지운다(빈 칸을 남기지 않음)
//
// 카카오 애드핏 (AD_MODE = "adfit" 일 때)
// 화면 너비를 보고 휴대폰용·PC용 중 '하나만' 불러온다. 둘 다 넣고 하나를 숨기면 보이지 않는 광고가 되어 정책 위반이 될 수 있다.
// 자리: <div class="ad-slot" data-ad-slot="이름"></div>
//   article-mid : 가이드 글 중간 (이 파일이 두 번째 소제목 앞에 자동으로 만든다, 소제목 4개 미만 글은 없음)
//   article-end : 가이드 글·목록·소개 끝
//   app-bottom  : 메인 화면 맨 아래 (차트·예측·신호등 사이에는 넣지 않는다)
// 광고 칸 요청·채움 횟수만 rudals.app 공용 집계(/api/ad)로 보낸다: 앱 이름·자리·기기 종류·상태뿐.
(() => {
  if (location.hostname !== "btc.rudals.app") return; // 로컬·미리보기 주소에서는 광고를 부르지 않는다
  // 광고 방식 스위치. "adfit" 으로 바꾸면 애드핏 코드가 그대로 돌아간다
  const AD_MODE = "coupang"; // "coupang" | "adfit" | "adsense"
  // AdSense 승인 뒤 발급받은 값으로 채운다. 비어 있는 동안에는 adsense 모드여도 아무것도 불러오지 않는다.
  const ADSENSE_CLIENT = ""; // 예: "ca-pub-0000000000000000"
  const ADSENSE_SLOTS = { "article-mid": "", "article-end": "", "app-bottom": "" }; // 자리별 광고 단위 ID
  const PC = window.matchMedia("(min-width: 760px)").matches;
  const UNITS = {
    "article-mid": PC ? ["DAN-QKnefxDZP2HIWVqN", 300, 250] : ["DAN-gnULSc4AfIkijj4B", 320, 100],
    "article-end": ["DAN-nawuRXsR5yaK5dwz", 300, 250],
    "app-bottom": PC ? ["DAN-ieRs8ZDzCb2l2F49", 728, 90] : ["DAN-AdaQYd3JVEAaqKGe", 320, 100],
  };
  let loaded = false;
  const quiet = navigator.webdriver;
  const report = (slot, state) => {
    if (quiet) return;
    const q = new URLSearchParams({ app: "btc", slot, dev: PC ? "pc" : "m", state });
    fetch("https://rudals.app/api/ad?" + q, { cache: "no-store", keepalive: true, credentials: "omit" }).catch(() => {});
  };
  // 애드핏은 광고를 받으면 칸 안에 iframe 을 넣고 보이게 바꾼다. 20초 안에 그렇게 되면 '채움'
  const watch = (ins, slot) => {
    let tries = 0;
    const t = setInterval(() => {
      tries++;
      if (ins.querySelector("iframe") && ins.style.display !== "none") {
        clearInterval(t);
        report(slot, "fill");
      } else if (tries >= 20) clearInterval(t);
    }, 1000);
  };

  function fill(el) {
    const u = UNITS[el.dataset.adSlot];
    if (!u || el.dataset.filled) return;
    const ins = document.createElement("ins");
    ins.className = "kakao_ad_area";
    ins.style.display = "none";
    ins.setAttribute("data-ad-unit", u[0]);
    ins.setAttribute("data-ad-width", String(u[1]));
    ins.setAttribute("data-ad-height", String(u[2]));
    el.appendChild(ins);
    el.dataset.filled = "1";
    report(el.dataset.adSlot, "req");
    watch(ins, el.dataset.adSlot);
  }

  function load() {
    if (loaded) return;
    loaded = true;
    const s = document.createElement("script");
    s.src = "https://t1.kakaocdn.net/kas/static/ba.min.js";
    s.async = true;
    document.body.appendChild(s);
  }

  // 가이드 글 중간 자리 (애드핏·쿠팡 둘 다 같은 자리를 쓴다)
  const page = document.querySelector("main.page");
  if (page && /\/guide\/[^/]+\.html$/.test(location.pathname)) {
    const heads = page.querySelectorAll(":scope > h2");
    if (heads.length >= 4) {
      const slot = document.createElement("div");
      slot.className = "ad-slot";
      slot.dataset.adSlot = "article-mid";
      slot.setAttribute("aria-label", "광고");
      heads[1].before(slot);
    }
  }

  // ───────── 쿠팡 파트너스 상품 추천 (AD_MODE = "coupang") ─────────
  // 상품은 2026-12-15 쿠팡 파트너스 Open API(products/search)로 고른 로켓배송 상품이고,
  // 링크는 같은 API 의 deeplink 에 subId=driftbtc 로 만들어 302 이동까지 확인한 단축 링크다.
  // 사진은 그 상품의 productImage 주소(HTTP 200 확인)를 그대로 쓴다.
  // 가격은 그날 판매가라 바뀔 수 있다(카드 쪽 문구에 기준일을 적어 둔다).
  const COUPANG_ITEMS = [
    { name: "엘디엘마운트 서랍형 모니터 받침대", price: "23,900원", rocket: true, url: "https://link.coupang.com/a/juU6RchxgO", img: "https://ads-partners.coupang.com/image1/LmZvkrTt2wqACAeFLgsIajbunafXNKRRG0S3yA_xFhPZE61P0Y_nonHcSbsZ0OSQLLDbYcxkJcvEWy5hGgcFev_Xi7NKoCwwQ_6sE217zI6NNFyRlyXC-lGWXjoLd82L8Ze4lnlJNa3tqoQ_Z-3TYy1XTHa2QKi8x_7oz6HvFf-x2vZWXrbqa6WvmfrI8R4TU05dmVIj7p65BwIHeucdyCcUxi77JilgZeNu7ASjt9EEQzltt1GdRarDdrWlMx1STpUy1Am-pk8bziZiEeFJ3tnfa0_VROMRVb3r7SCVO8mLVXOqCJFP_sX2Xce2oMcH04_lo57PO2a2Z8KO-BLUB7XUGUqIYJRw6TDmZqNdF5da_hzerNpqbyWugEJV0WaZHbgWFYuDnCnJSy2H71VmCijeey_qMRC95CiR_91BR1ixOxDlaNc9l1w_R2V3e3Z2bif134OiDIpsh66hvih5xWTSg2EUMB7OhiDRrsaJaI1UNfip00QzcdaZMGgvY0MJ2xjHEcUTNg==" },
    { name: "픽셀아트 LED 모니터 스크린바", price: "16,900원", rocket: true, url: "https://link.coupang.com/a/juU6Rhivsa", img: "https://ads-partners.coupang.com/image1/jWOYapx_G13ZIvWajag16YLlcbs7t4OxtTqQDQKBFJw3Hl9iOybyj3OXABy3R9v6cPsQ9Iw9ubQTwp13iGHMC4dmhZWxB4oRVDTeeIY1uwR_Km4f8YkQMOhZ0Lk63dSSKfk3BkiwYu87jD4auKVC86ceM6MOkfgsSIYclBBF5EF9Wg3mX3WXPCWozvhq86yF-Fi_Ep7SUru6nDLliHxnm3ndGySxpFf0XTevCGjeAGEIr6ACIUu6I9GzXfzP_A8NZ3qTh__mXekfVAcm1iMN0AO56hvmCWFhDQYU4-tnYpizRx8NMcoH39qlxakxxgL5IzbVXw5WjVEywYCh5IDdTr6p0zddyIX8gsPVCOIHqM4W9_FKMwhg4w9k8G5t8ptPVBE0NfvmmnIjS4fDrGJxbgUgikVhGX63Y1_C1RNyCQa0xPQon5k0mpdfOTg9lR8V2UcPiTGwh_CXcmOwnzOnQJwEPzXG828f5B_pgIRay6OX3eglVmcR5l_uUA4R7KkK5CX3hDFj" },
    { name: "레드빈 무선 기계식 키보드 A1", price: "31,900원", rocket: true, url: "https://link.coupang.com/a/juU6Rm60zs", img: "https://ads-partners.coupang.com/image1/UHAlLyYgtAAtjOgJUDAgg4mOxD4GT_XLnZ7H0i93J2bEMDzPOUG_SjU1pNzp0FloBHcsRevYgIgP3btvmxg8YTXhJGyYgvL3OYNiNgRqhbERVk6S-LudV_OM4S0ahbAEWQNuxg8rHUx8fzHPZuI4QBZz0yrplGA3FQppTEBOga0WCB6qj0lOZAs6pVjhKlBaN45IuXgQN6_RXp86eaIzyQ1E5sow6rlNY8T1GNMjwXHv42i7yXvihJTMOLTI1Q9G-z3b-5FtOqJIii189i2c6UhKRVLRXhfI_rTCyjea5YjgVK8SLZq8Pl2P8ZTEpVzQs0IgALmHkPkIJsw16ljKpChxhTmq06RjblGZ5Fs4Y6Uc1kwkBjVuhwYA3IZIo_KiHDugvrUcUZpj9_YO8lrZXKzblxT9_UhNIFsSZZCPXiTsayyIaOgDn9Iuu94w2IOct6ACNvhsZRLQaDOldaGd7QomSPObTFr88WjS94tSwoO5nl03CnCOdOixLw8-PunxwecUigms9g==" },
    { name: "아이리버 무소음 무선 마우스 MVM2", price: "15,500원", rocket: true, url: "https://link.coupang.com/a/juU6Rtjs4H", img: "https://ads-partners.coupang.com/image1/nK-oHB1QplY1GefSnJBylh28Fhstq8hsDxeHqFCr_Q7GLHdN2Ozbl8qF1WsC1knO2ZUZJ3TUyNBaa87e1NijhEU1qh_m6SkJjwn6Y3g5ofidn2v8rKgQEYdwv0kDbkvKYJOy6JNVNjnBjemHkv5KNnvQxNUUl3oZRRS7YhUOwXIchX35N_kMIKX7bI1ILiSlpFPB1lCpbTbUO9UO-B33eXaF6chE-E_Lq1R37FIdtvM6g1t2n9gZ8DAkcADWK9TKNtXk6aeF_rfMdNr_sYZrbiEB_cHx9OWXGx2Gdrbmxjl0FfBYs9jaP7Wfx4xRYMiWXWmfW1V9Q5exvJwP3zchlZ-ErJzBh1-BDytUGymJ_9SQ1kPCL1Bxp3GF6EnSe0xaK0w_1QYNofWvkR3IHG5Z_4pF04y2Kmb6ftFVEzjpnfaDUajzCbdm32eih4r7g2j-q1oxg9-mnxjd9GGvYCbOZViOq5W7SLi5z8nlAMNjtZ5RRr_HbV2tpMHPbvxKjO2IL6d7lLViJNU=" },
    { name: "아이리버 8in1 C타입 멀티허브", price: "25,900원", rocket: true, url: "https://link.coupang.com/a/juU6RyKyT6", img: "https://ads-partners.coupang.com/image1/HRoOHw9PO8Gr1LL2HRBlG8zBdi36lWlv9q5A32gIkmrsd4KBFmnpykxM6oI8eYbfCPgO0YpqJiJotoz4ZEHy9C0jnP4U9paP8XXSikteVsO-LVBHsSLYUeWOrSNX3GZJjw96LXlu0rmOm6Eq9L4wyWiLyg_FPssBUAY48pNCqOPBROY8CB6kek23s-oJ-ahmTFOLRL_HEwfqLUljZMp4sezXs0BUeg5XoMLyQ2R1pJjRr4d7mQRFpUf2HX5JwVNXTBlHgkoSO_4HpgUhhcMK-noC16GYDuRJK9gXmJanEVhNDVr_hEs1EmRNWRwwo-qrX6gsxCYuaXcxMBQzcHcc81tqtPWQcYP4fy7VezQZb60NxaXcy7wuihVQG4m6MiOrDgjUyBQv5T8mkN51rbkEvlYE6ct3Vbbo4AwH4qFUNXzHuu-EqhDQX-dvFZqpzphYt3POnNZDJJg2eBBA3mYFgFb8zqQQMI2mIa87ZpjaDdsNT_n_QNkOwYJ4lXwbREAQgL4bWgrXIAM=" },
    { name: "야스트 가죽 데스크 매트", price: "9,700원", rocket: true, url: "https://link.coupang.com/a/juU6RB616G", img: "https://ads-partners.coupang.com/image1/BjAXlsi9BYPxLA2GBjCsQ7znd7Ei7G4TdlGgnkMOAH0Jz10TLn2t4s5nVjeYYVnXS1S9xaA3Xu-riXKvfjRSoUpBWhkovBqiZT-vvT7jS7-NYarXlvL2zLeoL0T5cNk9fHuaZuqvLAAaD5IhALw_pfS5wzmCW0_rcETa93HKYwTGIhIFV-ITaNRqTf6tvj8QrniNPobN4P2OEfIbbd058M1blTq7533cASz5yCmKe1HnsmaQZjLmNGMNmm-RnXLul69fm-s6YkMtkPZfhEsk3p1isjQE5b8rO06bipxs4W-OfIBBGjtBmmv1UpOw1EZzYx6_TYVhjUm6ToR5ZHfU89JfQXn48iCRa3CGYpzu44W3ALVqC8eWLFBIrTjd-hqkaNOYqdJ0P5aR6EYUAJ-wphkLBwfTX7eDC7QIvDAB1uxC0dVAN27vQFA_asQ3hnYl0kdarnVH6teyJJG9Krv16fNP8D6mw6ICAqMBnO2NKjl598IuKRIREG5ChXLryrXf51yWfAx4IBog4D50cUzGLD3c8MqmqdPZ8UmV2lyehAoUCK0=" },
    { name: "워키즈 팜레스트 손목 받침대 세트", price: "17,900원", rocket: true, url: "https://link.coupang.com/a/juU6RGQo9Y", img: "https://ads-partners.coupang.com/image1/YyyJ9QYhSWoXW9iHY1R2gEo7Ts0o5_KA98AMwo9CgHM88T_FiEvYj6kgTkUhDum6eQAwspKDhPQ0Fl3VUZHf0cHrEINWurSQUc7CkqeM4LbRr3ynvlFGIt2HZgq66FJk_z-WJE9ay0fQ6OdOUDYyLB6SnimRDZriVcYuvS_zCPSb8JtqKw6psQyfY7xffQTe1_CiuJFJtgp_y5K_kLlo9c7u_CfTDrqHon-fvOsr8gjvokLDrJ7xkjw6NXSGh-DdytsEG-oxhX_qJvizONyRk3q81EBtQoKG6hO8xYKsh-ghbfkR6bm9kPJlVfCPrvQEZGE0w1WUEwDJGg7VWblhbLZZKpUBdAlf_JI4tuVlGiqEdYE2wwbVEQ9-dWHXNXC7T6_OqiCc43srWpJhdjORN6jXoXsN1PeXumpgvtUftvRdMzxn6seMCrUxsn2CRudnSe9cLUNhscJvHEkafo2BBQh2phk7fDumWfSGBj0-ViaC9-dQrGi3zetgaObD02Ouj61QnlTfx4NeZy9SbMJxiCt9OjEHnFRt" },
    { name: "포베즈 메모리폼 허리 쿠션", price: "21,500원", rocket: true, url: "https://link.coupang.com/a/juU6RLQmtw", img: "https://ads-partners.coupang.com/image1/AVfZEAYDWkQA_-EEAQ6fsVVqUXrqqQr0qzx6a9Il_5g8mx8yy6WZReUkczk7RaUqJtoAC7QmZ3uZOjDmqYx7XLzMFk-nIFi8LHXCD0RXye__9xiA_zzQ3jsBz-ajJOdv2ohcQz7Ig1P6_8-3aUWMQiI3VmShDjbpAV0KFe4Nby44BFNyqIkoIdfg0sMucUVuPwFGGfiQxofDbsg8ov1Juvj7jUW_A34vGpnu0MqZDPqkBihyzqPr8Tvzl96RQu-dTpq28bdwDg7bWO5dRpg0WOPjfN-bjbcEbQWNA4wIpAQMLhHMzgj4E2z8XvwYAus8KIxApeO8nrtiRTFX4Q-lKZMgY9PYFNY3_BiB8wN2pGrZJyWW3BUfqT81cT4uUy1tRhaxuJv62AH2_Uq-Mr2WwxnXsK8Df7-8_UJbroHRl4X1Tfv1wSRXnHEo7xOEMg7O1E_qXS4rEJQA6yMwUmpLy3CprrXneTC94i2kX1oYw_rraycmq5o1yrkmRJ2vEDVU8g-dlVFQCDfoL-EMT4juj3zQn0p9zsfq" },
    { name: "스타벅스 네스프레소 하우스블렌드 캡슐", price: "32,200원", rocket: true, url: "https://link.coupang.com/a/juU6RUBFU4", img: "https://ads-partners.coupang.com/image1/pQq1PaBvTXLIz7PUpYu1mUe3bF9FDe3U9wVUaFpreqdDBbBkOL-9-lyu1GM8LZCiE9lTDEL3KnTYg211OA5WEzCsaKFZxQ6eMVxj2YZ1WwD7yGTKqkQSBK1JBJOW2-D1cwo35TCUCXycmYov7tKG-BvZjegzc6UR_TqyKjm9Mk5hKqVS9LlPsx55RnD-f-b7Hyc-1htXVKSH1Edqf0BDC69q4oYzBnfU-h6N7BTkCdztiuVMYsEEjq0NoAv6Wgmf6BVA-UY8ZS3utuAmnSbgMrmNcsR_jo3PV9QJgo_p8tkTZlWjPoPSos6c2WZ1qTfyIPvapUgfMlHgJaTi57aFKYmQwATMO--UFL9XWarM9sMSi27tKZ72VmMAnRoehErkFkDeFGliXF31DoKa0fg0S3yJKPiTCNQvzERig_YTLseNvlrFRsT0on4vFSmXWkXJRL_F3R-hgp0gU_y-YUc07N02j0hjTGPXsgHZsSH4RoVmPLbB_ndQYJYeQwRqtfeuOoLnFq8ieUuN107KKJ_L7go6YrM=" },
  ];
  const COUPANG_LABEL = "차트 보는 책상에 두면 좋은 것";
  const COUPANG_DISCLOSURE = "이 추천은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.";
  const COUPANG_PRICE_NOTE = "상품 가격은 2026년 12월 15일 기준이며 바뀔 수 있어요.";
  // 자리마다 꺼내 쓸 상품 수. 메인 아래 3장, 가이드 중간·끝 2장 — 한 페이지 안에서 같은 상품이 두 번 나오지 않는다.
  const SLOT_TAKE = { "app-bottom": 3, "article-mid": 2, "article-end": 2 };
  // 자리가 여럿이면 이 순서대로 상품을 나눠 준다(먼저 보이는 자리에 앞 상품)
  const SLOT_ORDER = ["app-bottom", "article-mid", "article-end"];

  // 페이지마다 다른 상품이 나오도록 경로로 시작 위치를 정한다(같은 페이지 안에서는 자리끼리 겹치지 않는다)
  let cursor = -1;
  const take = (n) => {
    if (cursor < 0) {
      let h = 7;
      for (const ch of location.pathname) h = (h * 31 + ch.charCodeAt(0)) % 9973;
      cursor = h % COUPANG_ITEMS.length;
    }
    const out = [];
    for (let i = 0; i < n; i++) out.push(COUPANG_ITEMS[(cursor + i) % COUPANG_ITEMS.length]);
    cursor += n;
    return out;
  };
  let disclosed = false;

  function disclosure(text) {
    const p = document.createElement("p");
    p.className = "coupang-disclosure";
    p.textContent = text;
    return p;
  }

  function card(item) {
    const li = document.createElement("li");
    li.className = "coupang-card";
    const a = document.createElement("a");
    a.href = item.url;
    a.target = "_blank";
    a.rel = "noopener noreferrer sponsored"; // 대가성 표시(rel=sponsored)
    a.className = "coupang-card-link";
    // 상품 사진 (쿠팡 파트너스 Open API 의 productImage). 사진이 없거나 내려가도 글자 카드로 그대로 보인다.
    if (item.img) {
      const img = document.createElement("img");
      img.className = "coupang-card-img";
      img.src = item.img;
      img.alt = ""; // 상품 이름이 바로 옆에 있어 화면 읽기 프로그램이 같은 말을 두 번 읽지 않게 비운다
      img.width = 72;
      img.height = 72;
      img.setAttribute("loading", "lazy"); // 화면에 가까워질 때 불러온다(한 페이지에 세 장까지라 낭비가 없다)
      img.decoding = "async";
      img.setAttribute("referrerpolicy", "no-referrer"); // btc.rudals.app 주소를 쿠팡 이미지 서버에 넘기지 않는다
      img.onerror = () => img.remove();
      a.appendChild(img);
    }
    const body = document.createElement("span");
    body.className = "coupang-card-body";
    const name = document.createElement("span");
    name.className = "coupang-card-name";
    name.textContent = item.name;
    const meta = document.createElement("span");
    meta.className = "coupang-card-meta";
    if (item.rocket) {
      const badge = document.createElement("span");
      badge.className = "coupang-badge";
      badge.textContent = "로켓배송";
      meta.appendChild(badge);
    }
    const price = document.createElement("span");
    price.className = "coupang-price";
    price.textContent = item.price;
    meta.appendChild(price);
    const cta = document.createElement("span");
    cta.className = "coupang-card-cta";
    cta.textContent = "쿠팡에서 보기 →";
    body.append(name, meta, cta);
    a.appendChild(body);
    li.appendChild(a);
    return li;
  }

  function coupangFill(el) {
    const slot = el.dataset.adSlot;
    const items = take(SLOT_TAKE[slot] || 2);
    if (!items.length) return el.remove();

    // 자리 엘리먼트(.ad-slot·data-ad-slot)는 남기지 않고 통째로 바꾼다. 그대로 두면
    // 광고 차단기(AdGuard·Safari 콘텐츠 차단)가 ##.ad-slot·##[data-ad-slot] 규칙으로 안에 든 쿠팡 카드까지 같이 숨긴다.
    const box = document.createElement("div");
    box.className = "coupang-slot";

    const label = document.createElement("p");
    label.className = "coupang-slot-label";
    label.textContent = COUPANG_LABEL;
    const ul = document.createElement("ul");
    // 한 장뿐인 자리는 2단 격자에서 반쪽만 차지하지 않게 한 줄짜리 넓은 카드로 그린다
    ul.className = items.length === 1 ? "coupang-cards coupang-cards-single" : "coupang-cards";
    items.forEach((it) => ul.appendChild(card(it)));
    box.append(label, ul);

    // 대가성 문구는 한 페이지에 한 번만
    if (!disclosed) {
      box.appendChild(disclosure(`${COUPANG_DISCLOSURE} ${COUPANG_PRICE_NOTE}`));
      disclosed = true;
    }

    box.setAttribute("aria-label", "쿠팡 파트너스 상품 추천");
    box.dataset.coupang = "1";
    box.dataset.slot = slot; // 어느 자리였는지 (개발자 도구 확인용)
    if (el.id) box.id = el.id; // 페이지가 id 로 자리를 찾아 쓸 수 있어 옮겨 둔다
    el.replaceWith(box);
  }

  function coupangMount() {
    // 채운 자리는 replaceWith 로 사라지므로 남은 [data-ad-slot] 만 채우면 된다(두 번 불러도 겹치지 않는다)
    const slots = [...document.querySelectorAll("[data-ad-slot]")];
    const rank = (el) => {
      const i = SLOT_ORDER.indexOf(el.dataset.adSlot);
      return i < 0 ? SLOT_ORDER.length : i;
    };
    slots.sort((a, b) => rank(a) - rank(b));
    slots.forEach(coupangFill);
  }

  // ───────── Google AdSense (AD_MODE = "adsense") ─────────
  function adsenseMount() {
    const slots = [...document.querySelectorAll("[data-ad-slot]")];
    if (!/^ca-pub-\d+$/.test(ADSENSE_CLIENT)) {
      slots.forEach((el) => el.remove()); // ID 미설정: 빈 광고 칸을 남기지 않는다
      return;
    }
    let used = false;
    slots.forEach((el) => {
      const slotId = ADSENSE_SLOTS[el.dataset.adSlot];
      if (!slotId) return el.remove();
      const box = document.createElement("div");
      box.className = "adsense-slot";
      box.setAttribute("aria-label", "광고");
      const label = document.createElement("p");
      label.className = "adsense-label";
      label.textContent = "광고";
      const ins = document.createElement("ins");
      ins.className = "adsbygoogle";
      ins.style.display = "block";
      ins.setAttribute("data-ad-client", ADSENSE_CLIENT);
      ins.setAttribute("data-ad-slot", slotId);
      ins.setAttribute("data-ad-format", "auto");
      ins.setAttribute("data-full-width-responsive", "true");
      box.append(label, ins);
      el.replaceWith(box);
      used = true;
      try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch (e) {}
    });
    if (used && !document.querySelector('script[src*="adsbygoogle.js"]')) {
      const s = document.createElement("script");
      s.async = true;
      s.src = "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=" + ADSENSE_CLIENT;
      s.crossOrigin = "anonymous";
      document.head.appendChild(s);
    }
  }

  if (AD_MODE === "coupang") {
    coupangMount();
  } else if (AD_MODE === "adsense") {
    adsenseMount();
  } else {
    document.querySelectorAll("[data-ad-slot]").forEach(fill);
    if (document.querySelector(".kakao_ad_area")) load();
  }
})();
