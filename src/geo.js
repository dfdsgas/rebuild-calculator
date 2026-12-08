// =====================================================================
// 카카오맵 위치 찾기 — 단지·비교 신축단지 좌표 (카카오 로컬 검색 결과를 그대로 사용, 좌표를 지어내지 않음)
//  - 대상 단지: 지번 주소 검색(addressSearch) → 실패 시 키워드 검색
//  - 비교 신축단지: "법정동 + 단지명" 키워드 검색(keywordSearch), 아파트 분류·같은 동 결과 우선
//  - 결과는 이 브라우저에 저장(localStorage)해 다음 방문 때 다시 조회하지 않음
// =====================================================================
const CACHE_KEY = "rebuild-calculator-geo-v1";

// 기본 4개 단지 비교 신축단지의 소재 법정동 (국토부 실거래 응답의 법정동 기준)
export const COMP_DONG = {
  래미안원베일리: "서초구 반포동", 아크로리버파크: "서초구 반포동", 메이플자이: "서초구 잠원동", 아크로리버뷰신반포: "서초구 잠원동",
  청담르엘: "강남구 청담동", 래미안대치팰리스: "강남구 대치동", 디에이치자이개포: "강남구 일원동", 대치푸르지오써밋: "강남구 대치동", 대치르엘: "강남구 대치동",
  잠실르엘: "송파구 신천동", 잠실래미안아이파크: "송파구 신천동", 잠실엘스: "송파구 잠실동",
};

let cache = null;
const load = () => { if (cache) return cache; try { cache = JSON.parse(localStorage.getItem(CACHE_KEY) || "{}") || {}; } catch { cache = {}; } return cache; };
const save = () => { try { localStorage.setItem(CACHE_KEY, JSON.stringify(cache)); } catch { /* 저장 불가 환경은 무시 */ } };

export const sdkReady = () => !!(typeof window !== "undefined" && window.kakao && window.kakao.maps);
const svc = () => window.kakao && window.kakao.maps && window.kakao.maps.services;

function addressSearch(q) {
  return new Promise((res) => {
    const S = svc(); if (!S) return res(null);
    new S.Geocoder().addressSearch(q, (r, st) => {
      if (st === S.Status.OK && r && r.length) res({ lat: +r[0].y, lng: +r[0].x, label: r[0].address_name || q, how: "주소" });
      else res(null);
    });
  });
}
function keywordSearch(q, dong) {
  return new Promise((res) => {
    const S = svc(); if (!S) return res(null);
    new S.Places().keywordSearch(q, (r, st) => {
      if (st !== S.Status.OK || !r || !r.length) return res(null);
      const apt = r.filter((p) => /아파트|주거/.test(p.category_name || ""));
      const pool = apt.length ? apt : r;
      const best = (dong && pool.find((p) => (p.address_name || "").includes(dong))) || pool[0];
      res({ lat: +best.y, lng: +best.x, label: `${best.place_name} (${best.address_name})`, how: "키워드" });
    });
  });
}

// 대상 단지 검색어: addr(지번 주소) 우선 → 사용자 추가 단지는 구·동·지번 → 이름
export function complexQueries(c) {
  const qs = [];
  if (c.addr) qs.push(["addr", c.addr]);
  if (c.isCustom && c.jibun) qs.push(["addr", `서울 ${c.location} ${c.jibun}`]);
  qs.push(["kw", `${c.location} ${c.name}`]);
  return qs;
}
// 비교 신축단지 검색어
export function compQuery(c, comp) {
  const dong = comp.dong || (String(comp.note || "").match(/\(([가-힣0-9]+동\d*가?)\)/) || [])[1] || "";
  const known = COMP_DONG[comp.name];
  const gu = (c.location || "").split(" ")[0];
  const where = known || (dong ? `${gu} ${dong}` : gu);
  return { q: `${where} ${comp.name}`, dong: (known || dong).split(" ").pop() };
}

export async function locate(key, queries, dong) {
  const C = load();
  if (C[key]) return C[key];
  for (const [kind, q] of queries) {
    const r = kind === "addr" ? await addressSearch(q) : await keywordSearch(q, dong);
    if (r) { C[key] = r; save(); return r; }
  }
  return null;
}
export function clearGeoCache() { cache = {}; try { localStorage.removeItem(CACHE_KEY); } catch { /* 무시 */ } }

// 두 좌표 사이 직선거리(km)
export function distKm(a, b) {
  const R = 6371, toR = (d) => (d * Math.PI) / 180;
  const dLat = toR(b.lat - a.lat), dLng = toR(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a.lat)) * Math.cos(toR(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
