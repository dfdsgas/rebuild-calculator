import React, { useEffect, useRef, useState, useMemo } from 'react';
import { sdkReady, locate, complexQueries, compQuery, distKm, clearGeoCache } from './geo.js';

// =====================================================================
// 단지 위치·비교 신축단지 지도 (카카오맵)
//  - 비교 대상 단지를 시세 흐름 차트와 같은 색으로 표시
//  - 단지를 고르면 신축 시세 근거로 쓴 비교 신축단지를 점선으로 잇고 직선거리 표시
//  - 카카오맵 SDK는 index.html에서 불러옴(JavaScript 키 + 도메인 등록 필요). 없으면 안내만 표시하고 앱은 그대로 작동
// =====================================================================
const pct = (v) => (v > -5 ? `${(v * 100).toFixed(2)}%` : "-");

function compsOf(r) {
  const seen = new Set();
  return (r.comps || []).filter((c) => !c.isJeonse && !seen.has(c.name) && seen.add(c.name));
}
const cxKey = (c) => `cx:${c.id}:${c.addr || c.jibun || ""}:${c.name}`;
const cpKey = (q) => `cp:${q}`;

export default function KakaoMap({ list, colorOf, goDetail, stages }) {
  const box = useRef(null), map = useRef(null), drawn = useRef([]);
  const [status, setStatus] = useState(sdkReady() ? "loading" : "wait");
  const [pos, setPos] = useState({});
  const [sel, setSel] = useState(() => (list[0] ? list[0].id : null));
  const [showComps, setShowComps] = useState(true);
  const [fitAll, setFitAll] = useState(0);
  const [reload, setReload] = useState(0);
  const cur = list.find((r) => r.id === sel) || list[0];

  // 1) SDK 준비 확인 (index.html의 스크립트가 늦게 뜨는 경우 3초까지 기다림)
  useEffect(() => {
    let alive = true, n = 0;
    const tick = () => {
      if (!alive) return;
      if (sdkReady()) { window.kakao.maps.load(() => alive && setStatus("ok")); return; }
      if (++n > 15) { setStatus("nosdk"); return; }
      setTimeout(tick, 200);
    };
    tick();
    return () => { alive = false; };
  }, []);

  // 2) 지도 생성
  useEffect(() => {
    if (status !== "ok" || !box.current || map.current) return;
    const K = window.kakao.maps;
    map.current = new K.Map(box.current, { center: new K.LatLng(37.505, 127.05), level: 7 });
    if (K.ZoomControl) map.current.addControl(new K.ZoomControl(), K.ControlPosition.RIGHT);
  }, [status]);

  // 3) 위치 찾기: 대상 단지 + 각 단지의 비교 신축단지
  const jobs = useMemo(() => {
    const out = [];
    for (const c of list) {
      out.push({ key: cxKey(c), qs: complexQueries(c), dong: (c.location || "").split(" ")[1] });
      for (const cp of compsOf(c)) { const { q, dong } = compQuery(c, cp); out.push({ key: cpKey(q), qs: [["kw", q]], dong }); }
    }
    return out;
  }, [list]);
  useEffect(() => {
    if (status !== "ok") return;
    let alive = true;
    (async () => {
      for (const j of jobs) {
        if (!alive) return;
        if (pos[j.key] !== undefined) continue;
        const r = await locate(j.key, j.qs, j.dong);
        if (alive) setPos((p) => ({ ...p, [j.key]: r }));
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, jobs, reload]);

  // 4) 표시 (단지 마커, 비교단지 마커·점선)
  useEffect(() => {
    if (status !== "ok" || !map.current) return;
    const K = window.kakao.maps;
    drawn.current.forEach((o) => o.setMap(null)); drawn.current = [];
    const ll = (p) => new K.LatLng(p.lat, p.lng);
    const all = new K.LatLngBounds(), focus = new K.LatLngBounds();
    let nAll = 0, nFocus = 0, first = null;
    const pill = (html, style, onClick) => {
      const el = document.createElement("div");
      el.innerHTML = html; el.setAttribute("style", style);
      if (onClick) el.onclick = onClick;
      return el;
    };
    for (const c of list) {
      const p = pos[cxKey(c)]; if (!p) continue;
      const on = cur && c.id === cur.id, col = colorOf(c.id);
      const el = pill(`<b>${c.name}</b> <span style="opacity:.85">${pct(c.annualReturn)}</span>`,
        `background:${col};color:#fff;padding:${on ? "6px 11px" : "4px 9px"};border-radius:999px;font-size:${on ? 13 : 12}px;white-space:nowrap;cursor:pointer;box-shadow:0 1px 4px rgba(0,0,0,.35);${on ? "outline:3px solid #fff;" : ""}`,
        () => { setSel(c.id); setFitAll(0); });
      el.setAttribute("data-testid", `map-cx-${c.id}`);
      const o = new K.CustomOverlay({ position: ll(p), content: el, yAnchor: 0.5, zIndex: on ? 5 : 3 });
      o.setMap(map.current); drawn.current.push(o);
      all.extend(ll(p)); nAll++; if (!first) first = ll(p);
      if (on) { focus.extend(ll(p)); nFocus++; }
    }
    const cp = cur && pos[cxKey(cur)];
    if (showComps && cur && cp) {
      for (const comp of compsOf(cur)) {
        const { q } = compQuery(cur, comp); const p = pos[cpKey(q)]; if (!p) continue;
        const col = colorOf(cur.id), used = comp.weight > 0;
        const line = new K.Polyline({ path: [ll(cp), ll(p)], strokeWeight: 2, strokeColor: col, strokeOpacity: used ? 0.9 : 0.45, strokeStyle: used ? "dash" : "shortdot" });
        line.setMap(map.current); drawn.current.push(line);
        const el = pill(`${comp.name} <span style="color:#64748b">${(comp.ppp || 0).toLocaleString()}</span>`,
          `background:#fff;color:#0f172a;border:2px solid ${col};padding:2px 7px;border-radius:6px;font-size:11px;white-space:nowrap;${used ? "" : "opacity:.7;border-style:dashed;"}`);
        el.setAttribute("data-testid", "map-comp");
        const o = new K.CustomOverlay({ position: ll(p), content: el, yAnchor: 0.5, zIndex: 2 });
        o.setMap(map.current); drawn.current.push(o);
        focus.extend(ll(p)); nFocus++;
      }
    }
    if (fitAll || !(showComps && nFocus > 1)) { if (nAll > 1) map.current.setBounds(all); else if (first) map.current.setCenter(first); }
    else map.current.setBounds(focus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, pos, sel, showComps, list, fitAll]);

  const rows = cur ? compsOf(cur).map((comp) => {
    const { q } = compQuery(cur, comp); const p = pos[cpKey(q)], c0 = pos[cxKey(cur)];
    return { comp, p, d: p && c0 ? distKm(c0, p) : null };
  }) : [];
  const curPos = cur && pos[cxKey(cur)];
  const pending = status === "ok" && jobs.some((j) => pos[j.key] === undefined);
  const missing = status === "ok" && !pending ? list.filter((c) => pos[cxKey(c)] === null).map((c) => c.name) : [];

  return (
    <section id="map" data-testid="sec-map" className="bg-white rounded-2xl shadow-sm border border-slate-200 p-5 sm:p-8 scroll-mt-20">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between pb-5 border-b border-slate-100 gap-3">
        <div>
          <span className="text-xs font-black tracking-widest text-[#1F3864] uppercase">SECTION 03-2</span>
          <h2 className="text-2xl font-black text-slate-900 mt-0.5">단지 위치 · 비교 신축단지 지도</h2>
          <p className="text-xs text-slate-500 mt-1">단지를 고르면 신축 시세 근거로 쓴 비교 신축단지를 점선으로 잇고 거리를 보여 줍니다. 굵은 점선 = 시세 산정에 반영, 가는 점선 = 참고치(가중치 0).</p>
        </div>
        {status === "ok" && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="flex items-center gap-1 font-semibold text-slate-600"><input type="checkbox" data-testid="map-show-comps" checked={showComps} onChange={(e) => { setShowComps(e.target.checked); setFitAll(0); }} /> 비교 신축단지 표시</label>
            <button data-testid="map-fit-all" onClick={() => setFitAll((v) => v + 1)} className="px-2.5 py-1 rounded-lg border border-slate-300 font-semibold text-slate-600 hover:bg-slate-50">전체 단지 보기</button>
            <button onClick={() => { clearGeoCache(); setPos({}); setReload((v) => v + 1); }} className="px-2.5 py-1 rounded-lg border border-slate-300 text-slate-500 hover:bg-slate-50">위치 다시 찾기</button>
          </div>
        )}
      </div>

      {status === "nosdk" ? (
        <div data-testid="map-nosdk" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 leading-relaxed">
          <b>카카오맵을 불러오지 못했습니다.</b> 계산 기능은 그대로 쓸 수 있습니다.<br />
          · index.html의 카카오맵 스크립트에 <b>JavaScript 키</b>가 들어 있는지<br />
          · 카카오디벨로퍼스에 이 사이트 도메인(예: https://rebuild-calculator.vercel.app)이 등록돼 있는지<br />
          · 카카오맵 사용 설정이 켜져 있는지 확인하세요.
        </div>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap gap-1.5">
            {list.map((r) => (
              <button key={r.id} data-testid={`map-pick-${r.id}`} onClick={() => { setSel(r.id); setShowComps(true); setFitAll(0); }}
                className={`px-2.5 py-1 rounded-full border text-xs font-semibold flex items-center gap-1.5 ${cur && cur.id === r.id ? "bg-white shadow-sm" : "bg-slate-50 text-slate-500 border-slate-200"}`}
                style={cur && cur.id === r.id ? { borderColor: colorOf(r.id), color: colorOf(r.id) } : {}}>
                <span className="w-2.5 h-2.5 rounded-full" style={{ background: colorOf(r.id) }}></span>{r.name}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 mt-4">
            <div className="lg:col-span-2 relative">
              <div ref={box} data-testid="map-box" className="w-full h-[380px] sm:h-[460px] rounded-xl border border-slate-200 bg-slate-100"></div>
              {(status !== "ok" || pending) && <div className="absolute top-2 left-2 text-[11px] bg-white/90 rounded px-2 py-1 text-slate-600 shadow">{status !== "ok" ? "지도 불러오는 중…" : "단지 위치 찾는 중…"}</div>}
            </div>
            <div className="space-y-3 text-xs" data-testid="map-panel">
              {cur && (
                <div className="rounded-xl border border-slate-200 p-3">
                  <div className="font-black text-sm" style={{ color: colorOf(cur.id) }}>{cur.name}</div>
                  <div className="text-slate-500 mt-0.5">{curPos ? curPos.label : curPos === null ? "위치를 찾지 못함" : "위치 찾는 중…"}</div>
                  <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-slate-700">
                    <span>연환산 <b className="text-[#1F3864]">{pct(cur.annualReturn)}</b></span>
                    <span>단계 <b>{stages[cur.stageIdx]}</b></span>
                    <span>입주까지 <b>{cur.years.toFixed(1)}년</b></span>
                  </div>
                  <button onClick={() => goDetail(cur.id)} className="mt-2 font-semibold text-[#1F3864] hover:underline">근거 데이터 보기 ↓</button>
                </div>
              )}
              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <table className="w-full text-xs" data-testid="map-comp-table">
                  <thead className="bg-slate-50 text-slate-600"><tr><th className="p-2 text-left">비교 신축단지</th><th className="p-2 text-right">평당(만원)</th><th className="p-2 text-right">거리</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map(({ comp, p, d }) => (
                      <tr key={comp.name} className={comp.weight > 0 ? "" : "text-slate-400"}>
                        <td className="p-2"><b className={comp.weight > 0 ? "text-slate-800" : ""}>{comp.name}</b> <span className="text-[10px]">{comp.weight > 0 ? `반영 ${Math.round(comp.weight * 100)}%` : "참고"}</span>
                          {p === null && <div className="text-[10px] text-rose-500">위치 검색 실패</div>}</td>
                        <td className="p-2 text-right">{comp.ppp ? comp.ppp.toLocaleString() : "-"}</td>
                        <td className="p-2 text-right font-semibold" data-testid="map-dist">{d == null ? "-" : `${d.toFixed(1)}km`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                위치: 카카오 로컬 검색 결과(대상 단지는 지번 주소, 비교단지는 법정동 + 단지명). 거리는 두 지점 사이 직선거리. 검색 결과가 다른 단지로 잡히면 '위치 다시 찾기'를 누르거나 근거 데이터에서 단지를 확인하세요.
                {missing.length > 0 && <span className="block text-rose-600 mt-1">위치를 찾지 못한 단지: {missing.join(", ")}</span>}
              </p>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
