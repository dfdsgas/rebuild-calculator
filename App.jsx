import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  ResponsiveContainer, BarChart, Bar, LineChart, Line, XAxis, YAxis,
  Tooltip, Legend, ReferenceLine, Cell, CartesianGrid
} from 'recharts';
import {
  COMPLEXES, STAGES, PREMIUM, GRADE_NOTE, DEFAULT_COST, PYEONG_84, SCHEDULE_BASE,
  TRADE_PERIOD, TRADE_SOURCE, PRIVATE_SOURCE
} from './data.js';
import { deriveComplex, evaluate } from './engine.js';
import AddComplex from './AddComplex.jsx';
import PriceFlow from './PriceFlow.jsx';
import KakaoMap from './KakaoMap.jsx';
import { stageIdxOf, DATE_ROWS } from './projects.js';

// =====================================================================
// 재건축 수익계산기 v4
//  - 총투자금: 자체 산정(실거래 매수가 + 분담금 + 취득·보유비용) / 민간 분석값 전환
//  - 연환산 수익률(IRR) + 사업단계 요구수익률 + 위험조정 초과수익, 순위 기준 전환
//  - 단계별 기대가격 경로, 실투자금(갭), 신뢰도 등급, 토네이도·히트맵 민감도
//  - 신축 시세: 국토부 실거래가 API 실시간(/api/trades), 실패 시 2026.8 수집 고정값
// =====================================================================

const BASE_ADJ = { valueAdj: 0, yearAdj: 0, growth: 0.035 };
const GROWTH_PRESETS = [[0, "0%"], [0.02, "2.0%"], [0.035, "3.5%"], [0.053, "5.3%"]];
const COLORS = { sinbanpo2: "#0071E3", apgujeong5: "#FF9F0A", eunma: "#34C759", jamsil5: "#5E5CE6" };
const EXTRA_COLORS = ["#FF375F", "#30B0C7", "#BF5AF2", "#AC8E68", "#FF6961", "#64D2FF", "#FFCC00", "#8E8E93"];
const STORE_KEY = "rebuild-calculator-custom-v1";
const loadCustom = () => { try { const v = JSON.parse(window.localStorage.getItem(STORE_KEY) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
const HIDE_KEY = "rebuild-calculator-hidden-v1";
const loadHidden = () => { try { const v = JSON.parse(window.localStorage.getItem(HIDE_KEY) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
const saveHidden = (v) => { try { window.localStorage.setItem(HIDE_KEY, JSON.stringify(v)); } catch { /* 무시 */ } };
const saveCustom = (v) => { try { window.localStorage.setItem(STORE_KEY, JSON.stringify(v)); } catch { /* 저장 불가 환경 무시 */ } };
const GRADE_STYLE = { C: "bg-rose-100 text-rose-800", B: "bg-amber-100 text-amber-800", A: "bg-emerald-100 text-emerald-800", "A+": "bg-emerald-600 text-white" };

const fmtMoney = (v) => (v !== null && v !== undefined && !isNaN(v) ? `${Number(v).toFixed(1)}억` : "-");
const fmtVal = (v) => (v !== null && v !== undefined && !isNaN(v) ? `${Math.round(v * 100) / 100}억` : "-");
const fmtSigned = (v) => (v > 0.0001 ? `+${fmtMoney(v)}` : fmtMoney(v));
const fmtPct = (v, d = 2) => (v !== null && v !== undefined && !isNaN(v) && v > -5 ? `${(Number(v) * 100).toFixed(d)}%` : "-");
const fmtPp = (v) => { if (v === null || v === undefined || isNaN(v) || v <= -5) return "-"; const x = Math.round(v * 10000) / 100; return `${x >= 0 ? "+" : ""}${(x === 0 ? 0 : x).toFixed(2)}%p`; };
const fmtSignPct = (v) => { const p = Math.round(v * 1000) / 10; return p > 0 ? `+${p}%` : `${p}%`; };
const fmtSignYears = (v) => { const y = Math.round(v * 10) / 10; return y > 0 ? `+${y.toFixed(1)}년` : `${y.toFixed(1)}년`; };
const fmtDate = (d) => (d && d !== "-" ? `'${d.slice(2, 4)}.${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))}` : "-");
const fmtYM = (t) => { const tot = SCHEDULE_BASE.y * 12 + (SCHEDULE_BASE.m - 1) + Math.round(t * 12); return `'${String(Math.floor(tot / 12)).slice(2)}.${(tot % 12) + 1}`; };
const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;
const isBase = (a) => near(a.valueAdj, 0) && near(a.yearAdj, 0) && near(a.growth, BASE_ADJ.growth);

const TABS = [
  ["assume", "가정 설정", "신축 시세·사업기간·상승률을 단지별로 조정"],
  ["table", "비교표·차트", "총투자금부터 연환산 수익률까지 한 표로"],
  ["flow", "시세 흐름", "언제 역전되고 좁혀지는지 시점별로"],
  ["map", "위치 지도", "비교 신축단지와의 거리"],
  ["stage", "사업단계", "단계를 넘을 때마다 오르는 기대가격"],
  ["sens", "민감도", "결과를 좌우하는 변수 찾기"],
  ["evidence", "근거 데이터", "실거래·고시·재초환 산정 과정"],
  ["guide", "이용 방법", "처음 쓰는 분을 위한 안내"],
];
function ToolIcon({ k }) {
  const c = "#0071e3", P = { fill: "none", stroke: c, strokeWidth: 2.2, strokeLinecap: "round", strokeLinejoin: "round" };
  const g = {
    assume: <><line x1="6" y1="12" x2="38" y2="12" {...P} /><circle cx="16" cy="12" r="4" fill="#fff" {...P} /><line x1="6" y1="24" x2="38" y2="24" {...P} /><circle cx="30" cy="24" r="4" fill="#fff" {...P} /><line x1="6" y1="36" x2="38" y2="36" {...P} /><circle cx="21" cy="36" r="4" fill="#fff" {...P} /></>,
    table: <><rect x="5" y="7" width="34" height="30" rx="4" {...P} /><line x1="5" y1="16" x2="39" y2="16" {...P} /><line x1="17" y1="16" x2="17" y2="37" {...P} /></>,
    flow: <><polyline points="5,34 15,26 23,29 39,10" {...P} /><polyline points="5,38 17,33 27,22 39,20" {...P} strokeDasharray="3 4" /></>,
    map: <><path d="M22 39s12-11 12-20a12 12 0 0 0-24 0c0 9 12 20 12 20z" {...P} /><circle cx="22" cy="19" r="4" {...P} /></>,
    stage: <><polyline points="5,36 13,36 13,28 21,28 21,20 29,20 29,12 39,12" {...P} /></>,
    sens: <><line x1="22" y1="6" x2="22" y2="38" {...P} /><line x1="8" y1="12" x2="36" y2="12" {...P} /><line x1="12" y1="21" x2="33" y2="21" {...P} /><line x1="15" y1="30" x2="28" y2="30" {...P} /></>,
    evidence: <><path d="M10 5h17l8 8v26H10z" {...P} /><line x1="15" y1="21" x2="30" y2="21" {...P} /><line x1="15" y1="28" x2="30" y2="28" {...P} /></>,
    guide: <><circle cx="22" cy="22" r="16" {...P} /><path d="M17 17a5 5 0 1 1 7 4.6c-1.3.6-2 1.6-2 3v1" {...P} /><circle cx="22" cy="31" r="0.5" {...P} /></>,
  };
  return <svg viewBox="0 0 44 44" className="w-10 h-10">{g[k]}</svg>;
}
// 애플 스토어형 진열대: 화면 오른쪽 끝까지 이어지고, 왼쪽은 본문 줄에 맞춤
//  - 마우스: 카드 위에서 누른 채 좌우로 끌어서 넘김(놓으면 관성으로 미끄러진 뒤 카드 단위로 정렬)
//  - 터치·트랙패드: 기본 가로 스크롤 그대로
const SHELF_PAD = "max(16px, calc((100vw - 1260px) / 2 + 24px))";
function Shelf({ children, gap = 20, testid }) {
  const ref = useRef(null);
  const st = useRef({ down: false, moved: false, x: 0, left: 0, lastX: 0, lastT: 0, v: 0, raf: 0 });
  const [dragging, setDragging] = useState(false);
  const snapOn = (on) => { if (ref.current) ref.current.style.scrollSnapType = on ? "" : "none"; };
  const onDown = (e) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    e.preventDefault(); // 끄는 동안 글자 선택 방지
    const el = ref.current, s = st.current;
    cancelAnimationFrame(s.raf);
    Object.assign(s, { down: true, moved: false, x: e.clientX, left: el.scrollLeft, lastX: e.clientX, lastT: performance.now(), v: 0 });
  };
  const onMove = (e) => {
    const s = st.current, el = ref.current; if (!s.down) return;
    const dx = e.clientX - s.x;
    if (!s.moved && Math.abs(dx) > 5) { s.moved = true; setDragging(true); snapOn(false); try { el.setPointerCapture(e.pointerId); } catch { /* 무시 */ } }
    if (!s.moved) return;
    el.scrollLeft = s.left - dx;
    const now = performance.now(), dt = now - s.lastT;
    if (dt > 0) { s.v = 0.8 * ((s.lastX - e.clientX) / dt) + 0.2 * s.v; s.lastX = e.clientX; s.lastT = now; }
    e.preventDefault();
  };
  const onUp = () => {
    const s = st.current, el = ref.current; if (!s.down) return;
    s.down = false;
    if (!s.moved) return;
    setDragging(false);
    // 관성: 놓을 때 속도로 잠시 더 미끄러진 뒤 카드 단위 정렬을 되살림
    let v = s.v * 16;
    const step = () => {
      if (Math.abs(v) < 0.6) { snapOn(true); return; }
      el.scrollLeft += v; v *= 0.92; s.raf = requestAnimationFrame(step);
    };
    s.raf = requestAnimationFrame(step);
  };
  // 끌고 난 직후의 클릭(카드 버튼 눌림)은 막음
  const onClickCapture = (e) => { if (st.current.moved) { e.stopPropagation(); e.preventDefault(); st.current.moved = false; } };
  useEffect(() => () => cancelAnimationFrame(st.current.raf), []);
  return (
    <div className="relative w-screen left-1/2 -translate-x-1/2" data-testid={testid}>
      <div ref={ref} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={onUp}
        onClickCapture={onClickCapture} onDragStart={(e) => e.preventDefault()}
        className={`overflow-x-auto no-scrollbar snap-x snap-mandatory ${dragging ? "cursor-grabbing select-none" : "cursor-grab"}`}
        style={{ scrollPaddingLeft: SHELF_PAD }}>
        <div className="flex w-max pt-3 pb-10" style={{ gap, paddingLeft: SHELF_PAD, paddingRight: SHELF_PAD }}>{children}</div>
      </div>
    </div>
  );
}
function SrcBadge({ src, date }) {
  if (src === "snap") return <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-[10px] font-bold whitespace-nowrap">{date ? `${date.slice(2).replaceAll("-", ".")} 조회` : "추가 시 조회"}</span>;
  return src === "live"
    ? <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold whitespace-nowrap">실시간</span>
    : <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[10px] font-bold whitespace-nowrap">'26.8 수집</span>;
}
function GradeBadge({ g, testid }) {
  return <span data-testid={testid} title={GRADE_NOTE[g]} className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${GRADE_STYLE[g]}`}>신뢰도 {g}</span>;
}
function Chip({ active, onClick, children, testid }) {
  return (
    <button onClick={onClick} data-testid={testid}
      className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border transition ${active ? "bg-[#0071e3] text-white border-[#0071e3]" : "bg-white text-slate-600 border-slate-200 hover:bg-slate-100"}`}>
      {children}
    </button>
  );
}
function Toggle({ value, options, onChange, testid }) {
  return (
    <div className="inline-flex p-1 rounded-xl bg-slate-100 text-xs font-bold">
      {options.map(([v, label]) => (
        <button key={v} data-testid={`${testid}-${v}`} onClick={() => onChange(v)}
          className={`px-3 py-1.5 rounded-lg transition ${value === v ? "bg-white text-[#1d1d1f] shadow-sm" : "text-slate-600"}`}>{label}</button>
      ))}
    </div>
  );
}
function RangeRow({ label, valueText, valueClass = "text-slate-800", sub, min, max, step, value, onChange, testid, children }) {
  return (
    <div className="space-y-1.5">
      <div className="flex justify-between items-baseline gap-2">
        <label className="text-xs font-bold text-slate-700">{label}</label>
        <span className={`text-base font-bold ${valueClass}`}>{valueText}</span>
      </div>
      {sub && <div className="text-[11px] text-slate-500 text-right -mt-1">{sub}</div>}
      <input type="range" min={min} max={max} step={step} value={value} data-testid={testid}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-[#0071e3]" />
      {children && <div className="flex flex-wrap gap-1">{children}</div>}
    </div>
  );
}
function SectionHead({ no, title, desc, right }) {
  return (
    <div className="flex flex-col lg:flex-row lg:items-center justify-between pb-5 border-b border-slate-100 gap-4">
      <div>
        <h2 className="text-[28px] sm:text-[34px] leading-tight font-bold text-slate-900 mt-0.5">{title}</h2>
        {desc && <p className="text-xs text-slate-500 mt-1">{desc}</p>}
      </div>
      {right}
    </div>
  );
}
function ComplexSelect({ value, onChange, testid, list }) {
  return (
    <select data-testid={testid} value={value} onChange={(e) => onChange(e.target.value)}
      className="text-sm font-bold border border-slate-300 rounded-xl px-3 py-2 bg-white text-[#0071e3]">
      {list.map((c) => <option key={c.id} value={c.id}>{c.name}{c.isCustom ? " (추가)" : ""}</option>)}
    </select>
  );
}

export default function App() {
  const [custom, setCustom] = useState(loadCustom);
  const ALL = useMemo(() => [...COMPLEXES, ...custom], [custom]);
  const [adj, setAdj] = useState(() => Object.fromEntries([...COMPLEXES, ...loadCustom()].map((c) => [c.id, { ...BASE_ADJ }])));
  const [levy, setLevy] = useState(() => Object.fromEntries([...COMPLEXES, ...loadCustom()].map((c) => [c.id, 0])));
  const [showAdd, setShowAdd] = useState(false);
  useEffect(() => { saveCustom(custom); }, [custom]);
  const addCustom = (c) => {
    setAdj((p) => ({ ...p, [c.id]: { ...BASE_ADJ } })); setLevy((p) => ({ ...p, [c.id]: 0 }));
    setCustom((p) => [...p, c]); setShowAdd(false); setDetailId(c.id);
  };
  const [hidden, setHidden] = useState(loadHidden); // 기본 단지 숨기기(삭제 아님, 언제든 복원)
  const [confirmDel, setConfirmDel] = useState(null); // 삭제 확인 대기 단지 id
  useEffect(() => { saveHidden(hidden); }, [hidden]);
  const SHOWN = useMemo(() => ALL.filter((c) => !hidden.includes(c.id)), [ALL, hidden]);
  const removeCustom = (id) => {
    setCustom((p) => p.filter((c) => c.id !== id));
    setHidden((h) => h.filter((x) => x !== id));
    setConfirmDel(null);
  };
  const toggleHide = (id) => setHidden((h) => (h.includes(id) ? h.filter((x) => x !== id) : SHOWN.length <= 1 ? h : [...h, id]));
  const removeAllCustom = () => { setCustom([]); setHidden((h) => h.filter((x) => COMPLEXES.some((c) => c.id === x))); setConfirmDel(null); };
  const colorOf = (id) => COLORS[id] || EXTRA_COLORS[Math.max(0, custom.findIndex((c) => c.id === id)) % EXTRA_COLORS.length];
  const [mode, setMode] = useState("all");
  const [basis, setBasis] = useState("self");
  const [rankBy, setRankBy] = useState("annual");
  const [cost, setCost] = useState(DEFAULT_COST);
  const [levyMode, setLevyMode] = useState("auto"); // 재초환: auto 자동 추정 | manual 직접 입력 | off 미반영
  const [levyP, setLevyP] = useState({ rp: 0.69, normal: null, oneHouse: false });
  const [showAdv, setShowAdv] = useState(false);
  const [chartMode, setChartMode] = useState("annual");
  const [sensTab, setSensTab] = useState("tornado");
  const [sensId, setSensId] = useState("jamsil5");
  const [pathId, setPathId] = useState("jamsil5");
  const [detailId, setDetailId] = useState("jamsil5");
  const [tab, setTab] = useState("assume");
  const [showManage, setShowManage] = useState(false);
  const [live, setLive] = useState(null);
  const [liveStatus, setLiveStatus] = useState("loading");
  const [liveReason, setLiveReason] = useState("");
  const [dataMode, setDataMode] = useState("live");

  useEffect(() => {
    let alive = true;
    fetch("/api/trades")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((j) => {
        if (!alive) return;
        if (j && j.ok) { setLive(j); setLiveStatus("ok"); }
        else { setLiveStatus("fail"); setLiveReason((j && j.reason) || "응답 오류"); }
      })
      .catch(() => { if (alive) { setLiveStatus("fail"); setLiveReason("실거래가 서버에 연결하지 못했습니다"); } });
    return () => { alive = false; };
  }, []);

  // 정비사업 공식 현황(서울시 도시정비사업 통계): OpenAPI 실시간 → 실패 시 앱 내장 스냅샷
  const [proj, setProj] = useState({ rows: [], kind: "loading" });
  useEffect(() => {
    let alive = true;
    const snap = (reason) => fetch("/seoul_projects.json").then((r) => r.json())
      .then((j) => { if (alive) setProj({ rows: j.rows || [], kind: "snap", asOf: j.asOf, updated: j.updated, reason }); })
      .catch(() => { if (alive) setProj({ rows: [], kind: "none", reason: "정비사업 현황을 불러오지 못했습니다" }); });
    fetch("/api/projects")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((j) => { if (!alive) return; if (j && j.ok && j.rows && j.rows.length) setProj({ rows: j.rows, kind: "live", fetchedAt: j.fetchedAt }); else snap((j && j.reason) || "응답 오류"); })
      .catch(() => snap("정비사업 API 서버 미연결"));
    return () => { alive = false; };
  }, []);
  const projOf = (c) => (c && c.projCode ? proj.rows.find((r) => r.c === String(c.projCode)) : null) || null;
  const projText = proj.kind === "live" ? `서울 열린데이터광장 OpenAPI 실시간 조회(${new Date(proj.fetchedAt).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul" })})`
    : proj.kind === "snap" ? `앱 내장 스냅샷(통계 기준 ${proj.asOf ? proj.asOf.replace("-", ".") : "-"}, 데이터 갱신 ${proj.updated || "-"})` : "불러오는 중";

  const useLive = dataMode === "live" && liveStatus === "ok";
  const opt = useMemo(() => ({ basis, ...cost, levyMode, ...levyP }), [basis, cost, levyMode, levyP]);
  const ACTIVE = useMemo(() => ALL.map((c) => ({ ...deriveComplex(c, useLive && !c.isCustom ? live : null), levy: levy[c.id] || 0 })), [ALL, useLive, live, levy]);
  const fmtYm = (ym) => `${ym.slice(0, 4)}.${Number(ym.slice(4, 6))}`;
  const periodText = useLive ? `${fmtYm(live.period.from)} ~ ${fmtYm(live.period.to)} (최근 12개월, 실시간 조회)` : `${TRADE_PERIOD}, 2026.9 수집 고정값`;
  const fetchedText = useLive ? new Date(live.fetchedAt).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }) : "";

  const setAll = (key, val) => setAdj((p) => Object.fromEntries(Object.keys(p).map((id) => [id, { ...p[id], [key]: val }])));
  const setOne = (id, key, val) => setAdj((p) => ({ ...p, [id]: { ...p[id], [key]: val } }));
  const resetOne = (id) => setAdj((p) => ({ ...p, [id]: { ...BASE_ADJ } }));
  const applyPreset = (v, y, g) => setAdj(Object.fromEntries(ALL.map((c) => [c.id, { valueAdj: v, yearAdj: y, growth: g }])));
  const uniform = (key) => { const vs = ALL.map((c) => adj[c.id][key]); return vs.every((v) => near(v, vs[0])) ? vs[0] : null; };
  const avg = (key) => ALL.reduce((s, c) => s + adj[c.id][key], 0) / ALL.length;
  const uV = uniform("valueAdj"), uY = uniform("yearAdj"), uG = uniform("growth");
  const allUniform = uV !== null && uY !== null && uG !== null;

  const results = useMemo(() => ACTIVE.map((c) => evaluate(c, adj[c.id] || BASE_ADJ, opt)), [ACTIVE, adj, opt]);
  const shownRes = useMemo(() => results.filter((r) => !hidden.includes(r.id)), [results, hidden]);
  const ranked = useMemo(() => [...shownRes].sort((x, y) => (rankBy === "annual" ? y.annualReturn - x.annualReturn : y.riskAdj - x.riskAdj)), [shownRes, rankBy]);
  const rankOf = (id) => ranked.findIndex((c) => c.id === id) + 1;
  const byId = (id) => results.find((r) => r.id === id);
  const pick = (id) => shownRes.find((r) => r.id === id) || shownRes[0]; // 숨김·삭제된 단지 선택 시 첫 표시 단지로 대체
  const activeById = (id) => ACTIVE.find((c) => c.id === id);
  const d = pick(detailId);

  const openTab = (k) => { setTab(k); setTimeout(() => { const el = document.getElementById("panel"); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); }, 30); };
  const goDetail = (id) => { setDetailId(id); openTab("evidence"); };
  const focusCx = (id) => { setDetailId(id); setPathId(id); setSensId(id); };

  // 민감도: 상승률 추이
  const growthData = useMemo(() => {
    const out = [];
    for (let r = 0; r <= 7.05; r += 0.5) {
      const item = { growthRate: `${r.toFixed(1)}%` };
      ACTIVE.filter((c) => !hidden.includes(c.id)).forEach((c) => { const e = evaluate(c, { ...adj[c.id], growth: r / 100 }, opt); item[c.name] = e.isValid ? +(e.annualReturn * 100).toFixed(2) : null; });
      out.push(item);
    }
    return out;
  }, [ACTIVE, adj, opt, hidden]);

  // 민감도: 토네이도
  const tornado = useMemo(() => {
    const c = activeById(pick(sensId).id); const a = adj[c.id] || BASE_ADJ; const base = evaluate(c, a, opt).annualReturn;
    const f = (o) => (evaluate(c, { ...a, ...o }, opt).annualReturn - base) * 100;
    const rows = [
      { name: "신축 시세 ±10%", lo: f({ valueAdj: a.valueAdj - 0.1 }), hi: f({ valueAdj: a.valueAdj + 0.1 }) },
      { name: "사업기간 ±2년", lo: f({ yearAdj: a.yearAdj + 2 }), hi: f({ yearAdj: a.yearAdj - 2 }) },
      { name: "연 상승률 ±1%p", lo: f({ growth: Math.max(0, a.growth - 0.01) }), hi: f({ growth: a.growth + 0.01 }) },
    ];
    if (basis === "self" || c.privTotal == null) {
      rows.push({ name: "매수가 ±10%", lo: f({ buyAdj: 0.1 }), hi: f({ buyAdj: -0.1 }) });
      rows.push({ name: c.share >= 0 ? "분담금 ±30%" : "환급금 ±30%", lo: f({ shareAdj: c.share >= 0 ? 0.3 : -0.3 }), hi: f({ shareAdj: c.share >= 0 ? -0.3 : 0.3 }) });
    }
    return rows.map((r) => ({ ...r, lo: +r.lo.toFixed(2), hi: +r.hi.toFixed(2), width: Math.abs(r.hi - r.lo) })).sort((x, y) => y.width - x.width);
  }, [ACTIVE, adj, opt, sensId, basis, shownRes]);

  const heatYears = [-3, -2, -1, 0, 1, 2, 3, 5];
  const heatValues = [0.30, 0.20, 0.10, 0.05, 0.0, -0.05, -0.10, -0.20, -0.30];
  const heatColor = (v) => {
    if (v === null || isNaN(v)) return "bg-gray-100 text-gray-400";
    if (v < 0) return "bg-rose-100 text-rose-800";
    if (v < 0.02) return "bg-amber-50 text-amber-800";
    if (v < 0.04) return "bg-emerald-50 text-emerald-800";
    if (v < 0.06) return "bg-emerald-100 text-emerald-900";
    return "bg-emerald-300 text-emerald-950 font-bold";
  };

  const p = pick(pathId);
  const pathData = p.path.filter((s, k) => k >= p.stageIdx).map((s) => ({ ...s, label: s.k === p.stageIdx ? `현재(${STAGES[p.stageIdx]})` : s.stage, priceR: +s.price.toFixed(2) }));

  return (
    <div className="min-h-screen bg-[#f5f5f7] text-slate-800 pb-24">
      <header className="sticky top-0 z-50 bg-[rgba(251,251,253,0.8)] backdrop-blur-xl backdrop-saturate-150 border-b border-black/[0.06]">
        <div className="max-w-[1260px] mx-auto px-4 sm:px-6 h-12 flex items-center justify-between">
          <a href="#top" onClick={() => setTab("assume")} className="text-[17px] font-semibold tracking-tight text-[#1d1d1f]">재건축 수익계산기</a>
          <nav className="flex items-center gap-5 sm:gap-7 text-[12px] text-[#1d1d1f]/80">
            {TABS.filter((t) => t[0] !== "assume" && t[0] !== "guide").map(([k, l]) => <button key={k} onClick={() => openTab(k)} className="hidden md:inline hover:text-[#0071e3]">{l}</button>)}
            <button onClick={() => openTab("guide")} className="hover:text-[#0071e3]">이용 방법</button>
          </nav>
        </div>
      </header>

      {/* ===================== 스토어형 머리말 ===================== */}
      <section id="top" className="max-w-[1260px] mx-auto px-4 sm:px-6 pt-12 sm:pt-20 pb-4">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <h1 className="text-[44px] sm:text-[72px] leading-none font-semibold tracking-[-0.045em] text-[#1d1d1f]">재건축 수익계산기</h1>
          <div className="md:text-right">
            <p className="text-[21px] sm:text-[24px] leading-[1.25] font-semibold text-[#1d1d1f]">지금 사면 얼마 남을까?<br />단지별로 나란히 비교해 보세요.</p>
            <div className="mt-2 flex md:justify-end gap-4 text-[14px]">
              <button onClick={() => openTab("evidence")} className="text-[#0066cc] hover:underline">데이터 출처 보기 ↗</button>
              <button onClick={() => openTab("guide")} className="text-[#0066cc] hover:underline">이용 방법 ↗</button>
            </div>
          </div>
        </div>
        <div className="mt-6">
          <div className="inline-flex flex-col sm:flex-row items-start sm:items-center gap-2 sm:gap-3 bg-white rounded-2xl sm:rounded-full px-4 py-2 shadow-[0_1px_3px_rgba(0,0,0,0.06)]" data-testid="data-status">
            <span className="flex items-center gap-1.5 text-xs font-semibold">
              <span className={`w-2 h-2 rounded-full ${liveStatus === "ok" ? (useLive ? "bg-emerald-500" : "bg-slate-400") : liveStatus === "loading" ? "bg-amber-400 animate-pulse" : "bg-rose-500"}`}></span>
              {liveStatus === "loading" && "국토부 실거래가 조회 중…"}
              {liveStatus === "ok" && (useLive ? `실시간 실거래 반영 · ${fetchedText} 조회${live.partial ? " (일부 단지 조회 실패 → 고정값)" : ""}` : "고정 기준값 사용 중 (2026.8까지 거래)")}
              {liveStatus === "fail" && `실시간 연결 실패 → 고정 기준값 사용 (${liveReason})`}
            </span>
            <div className="inline-flex p-0.5 rounded-lg bg-slate-100 text-[11px] font-bold">
              <button data-testid="data-live" disabled={liveStatus !== "ok"} onClick={() => setDataMode("live")}
                className={`px-2.5 py-1 rounded-md ${useLive ? "bg-white text-[#1d1d1f] shadow-sm" : "text-slate-500"} disabled:opacity-40`}>실시간</button>
              <button data-testid="data-fixed" onClick={() => setDataMode("fixed")}
                className={`px-2.5 py-1 rounded-md ${!useLive ? "bg-white text-[#1d1d1f] shadow-sm" : "text-slate-500"}`}>고정 기준</button>
            </div>
          </div>
        </div>
      </section>

      {/* ===================== 단지 아이콘 줄 ===================== */}
      <section className="max-w-[1260px] mx-auto px-4 sm:px-6" data-testid="cx-nav">
        <div className="flex gap-4 sm:gap-7 overflow-x-auto no-scrollbar py-6">
          {ranked.map((c) => {
            const col = colorOf(c.id), on = d && d.id === c.id;
            return (
              <button key={c.id} data-testid={`nav-${c.id}`} onClick={() => focusCx(c.id)} className="shrink-0 w-[96px] flex flex-col items-center text-center group">
                <span className={`w-[84px] h-[84px] rounded-[22px] flex items-end justify-center gap-[5px] pb-3 transition group-hover:scale-[1.04] ${on ? "ring-2 ring-offset-2 ring-offset-[#f5f5f7]" : ""}`}
                  style={{ background: `linear-gradient(160deg, ${col}38, ${col}12)`, "--tw-ring-color": col }}>
                  {[26, 44, 34].map((h, k) => <span key={k} className="w-[12px] rounded-t-[3px]" style={{ height: h, background: col, opacity: k === 1 ? 1 : 0.55 }} />)}
                </span>
                <span className="mt-2.5 text-[13px] font-medium text-[#1d1d1f] leading-tight">{c.name}</span>
                <span className="text-[11px] text-[#6e6e73] mt-0.5">{fmtPct(c.annualReturn)} · {STAGES[c.stageIdx]}</span>
              </button>
            );
          })}
          <button data-testid="add-open" onClick={() => setShowAdd(!showAdd)} className="shrink-0 w-[96px] flex flex-col items-center text-center group">
            <span className="w-[84px] h-[84px] rounded-[22px] border-2 border-dashed border-[#c7c7cc] flex items-center justify-center text-[34px] font-light text-[#86868b] group-hover:border-[#0071e3] group-hover:text-[#0071e3] transition">+</span>
            <span className="mt-2.5 text-[13px] font-medium text-[#1d1d1f]">단지 추가</span>
            <span className="text-[11px] text-[#6e6e73] mt-0.5">서울 재건축 검색</span>
          </button>
        </div>
      </section>
      {showAdd && <div className="max-w-[1260px] mx-auto px-4 sm:px-6 pb-6"><AddComplex onAdd={addCustom} onClose={() => setShowAdd(false)} projects={proj.rows} projKind={proj.kind} /></div>}

      {/* ===================== 진열대 1: 수익률 순위 ===================== */}
      <section id="rank" data-testid="sec-rank" className="max-w-[1260px] mx-auto px-4 sm:px-6 pt-6 scroll-mt-16">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 mb-2">
          <h2 className="text-[24px] sm:text-[28px] leading-tight font-semibold tracking-[-0.03em]"><span className="text-[#1d1d1f]">수익률 순위.</span> <span className="text-[#6e6e73]">{rankBy === "annual" ? "연환산 수익률이 높은 순서예요." : "위험을 뺀 초과수익이 높은 순서예요."}</span></h2>
          <div className="flex items-center gap-4 text-[13px] text-[#6e6e73]">
            <span>총투자금 <b className="text-[#1d1d1f] font-medium">{basis === "self" ? "자체 산정" : "민간 분석값"}</b></span>
            <button onClick={() => setShowManage(!showManage)} data-testid="manage-open" className="text-[#0066cc] hover:underline">비교 대상 관리 {showManage ? "닫기" : "›"}</button>
          </div>
        </div>
        {showManage && <div className="mb-3">
          <div data-testid="manage-bar" className="bg-white rounded-xl border border-slate-200 p-3 flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-700">비교 대상 {SHOWN.length}개 <span className="font-normal text-slate-500">— 눌러서 표시/숨기기, 추가 단지는 ✕로 삭제</span></span>
              <div className="flex items-center gap-2 text-[11px]">
                {hidden.length > 0 && <button data-testid="show-all" onClick={() => setHidden([])} className="font-semibold text-[#0066cc] hover:underline">숨긴 단지 모두 표시</button>}
                {custom.length > 0 && (confirmDel === "__all__"
                  ? <span className="flex items-center gap-1"><span className="text-rose-600 font-bold">추가 단지 {custom.length}개 모두 삭제할까요?</span>
                      <button data-testid="del-all-yes" onClick={removeAllCustom} className="px-2 py-0.5 rounded bg-rose-600 text-white font-bold">삭제</button>
                      <button onClick={() => setConfirmDel(null)} className="px-2 py-0.5 rounded bg-slate-100 font-bold">취소</button></span>
                  : <button data-testid="del-all" onClick={() => setConfirmDel("__all__")} className="font-semibold text-rose-600 hover:underline">추가 단지 전체 삭제</button>)}
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {ALL.map((c) => {
                const on = !hidden.includes(c.id);
                return (
                  <span key={c.id} className={`inline-flex items-center rounded-full border text-xs font-semibold overflow-hidden ${on ? "border-[#0071e3] bg-indigo-50 text-[#0071e3]" : "border-slate-200 bg-slate-50 text-slate-400 line-through"}`}>
                    <button data-testid={`toggle-${c.id}`} onClick={() => toggleHide(c.id)} title={on ? "숨기기" : "다시 표시"} className="px-2.5 py-1">
                      {on ? "✓ " : ""}{c.name}{c.isCustom ? " (추가)" : ""}
                    </button>
                    {c.isCustom && (confirmDel === c.id
                      ? <span className="flex items-center gap-1 pr-1.5 no-underline"><button data-testid={`del-yes-${c.id}`} onClick={() => removeCustom(c.id)} className="px-1.5 rounded bg-rose-600 text-white">삭제</button><button onClick={() => setConfirmDel(null)} className="px-1.5 rounded bg-slate-200 text-slate-700">취소</button></span>
                      : <button data-testid={`del-${c.id}`} onClick={() => setConfirmDel(c.id)} title="삭제" className="pr-2 pl-0.5 text-slate-400 hover:text-rose-600">✕</button>)}
                  </span>
                );
              })}
            </div>
            {SHOWN.length <= 1 && <span className="text-[11px] text-amber-700">최소 1개 단지는 표시되어야 합니다.</span>}
          </div>

        </div>}
          {custom.length > 0 && (
            <p className="text-[11px] text-slate-500">· 기본 4개 단지는 고시·조합 자료로 정밀 검증한 사례, <span className="text-sky-700 font-bold">사용자 추가</span> 단지는 자동 조회 + 입력값 기반 추정입니다. 추가 단지는 이 브라우저에만 저장됩니다.</p>
          )}

        <Shelf gap={20} testid="rank-shelf">
            {ranked.map((c, idx) => {
              const col = colorOf(c.id); const top = c.ownTrades.find((t) => t.key === c.rep.key) || c.ownTrades[0];
              const ms = (c.repMonthly || []).map((m) => m[1]); const mn = Math.min(...ms), mx = Math.max(...ms);
              const spark = ms.length > 1 ? ms.map((v, k) => `${(k / (ms.length - 1)) * 116 + 2},${40 - (mx > mn ? (v - mn) / (mx - mn) : 0.5) * 34}`).join(" ") : null;
              return (
                <article key={c.id} data-testid={`card-${c.id}`} className="snap-start shrink-0 w-[300px] sm:w-[372px] rounded-[28px] bg-white shadow-[2px_4px_12px_rgba(0,0,0,0.08)] hover:shadow-[2px_4px_20px_rgba(0,0,0,0.16)] hover:-translate-y-0.5 transition overflow-hidden flex flex-col">
                  <div className="px-7 pt-7 pb-6" style={{ background: `linear-gradient(165deg, ${col}2E, ${col}08 75%)` }}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-semibold" style={{ color: col }}>{idx + 1}위 · {STAGES[c.stageIdx]}</span>
                      <div className="flex items-center gap-1">
                        {!isBase(c.a) && <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">가정 변경</span>}
                        <GradeBadge g={c.grade} testid={`grade-${c.id}`} />
                        {!c.isCustom && <button data-testid={`hide-${c.id}`} onClick={() => toggleHide(c.id)} disabled={SHOWN.length <= 1} title="이 단지 숨기기" className="ml-1 text-[#86868b] hover:text-[#1d1d1f] text-xs disabled:opacity-30">✕</button>}
                      </div>
                    </div>
                    <h3 className="mt-2 text-[28px] leading-tight font-semibold tracking-[-0.03em] text-[#1d1d1f]">{c.name}</h3>
                    <p className="text-[13px] text-[#6e6e73] mt-0.5">{c.location}{c.householdsBefore ? ` · ${c.householdsBefore.toLocaleString()}→${c.householdsAfter.toLocaleString()}세대` : c.buildYear ? ` · ${c.buildYear}년 준공` : ""}</p>
                    {c.isCustom && (
                      <div className="flex items-center justify-between mt-2 text-[10px]">
                        <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 font-semibold">사용자 추가 · 자동 추정</span>
                        {confirmDel === c.id
                          ? <span className="flex items-center gap-1"><button data-testid={`remove-yes-${c.id}`} onClick={() => removeCustom(c.id)} className="px-2 py-0.5 rounded bg-rose-600 text-white font-semibold">삭제 확인</button><button onClick={() => setConfirmDel(null)} className="px-2 py-0.5 rounded bg-white font-semibold text-slate-600">취소</button></span>
                          : <button data-testid={`remove-${c.id}`} onClick={() => setConfirmDel(c.id)} className="px-2 py-0.5 rounded border border-rose-200 text-rose-600 hover:bg-rose-50 font-semibold">삭제</button>}
                      </div>
                    )}
                    <div className="mt-6 flex items-end justify-between gap-3">
                      <div>
                        <div className="text-[12px] text-[#6e6e73] mb-1">연환산 수익률</div>
                        <div className={`text-[42px] sm:text-[52px] whitespace-nowrap leading-none font-semibold tracking-[-0.045em] ${!c.isValid ? "text-slate-400" : c.annualReturn >= 0 ? "text-[#1d1d1f]" : "text-rose-600"}`} data-testid={`annual-${c.id}`}>{fmtPct(c.annualReturn)}</div>
                      </div>
                      {spark && <svg viewBox="0 0 120 44" className="w-[84px] sm:w-[120px] h-[44px] shrink-0" aria-label="최근 12개월 실거래 월 중위가 추이"><polyline points={spark} fill="none" stroke={col} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" /></svg>}
                    </div>
                    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-[#6e6e73]">
                      <span>위험조정 <b className={`font-semibold ${c.riskAdj >= 0 ? "text-emerald-700" : "text-rose-600"}`} data-testid={`risk-${c.id}`}>{fmtPp(c.riskAdj)}</b></span>
                      <span>단계 요구 {fmtPct(c.req, 1)}</span>
                      <span>차익 <b className="font-semibold text-[#1d1d1f]">{fmtSigned(c.profit)}</b></span>
                    </div>
                  </div>
                  <div className="px-7 py-5 space-y-2.5 text-[13px] flex-1">
                    <div className="flex justify-between gap-2"><span className="text-[#6e6e73]">총투자 → 입주시 가치</span><span className="font-medium text-[#1d1d1f]">{fmtMoney(c.totalCost)} → {fmtMoney(c.VT)}</span></div>
                    {c.selfBasis && levyMode !== "off" && <div className="flex justify-between"><span className="text-[#6e6e73]">재초환 {levyMode === "auto" ? "추정" : "입력"}</span><span className="font-medium text-rose-600" data-testid={`levy-card-${c.id}`}>{fmtMoney(c.levy)}</span></div>}
                    <div className="flex justify-between"><span className="text-[#6e6e73]">실투자금(전세 끼고)</span><span className="font-medium text-[#1d1d1f]" data-testid={`gap-${c.id}`}>{c.gap === null ? "전세 미입력" : fmtMoney(c.gap)}</span></div>
                    <div className="flex justify-between gap-2"><span className="text-[#6e6e73]">적용 가정</span><span className="font-medium text-[#1d1d1f] text-right">{fmtVal(c.V0)} · {c.years.toFixed(1)}년 · 연 {(c.a.growth * 100).toFixed(1)}%</span></div>
                    <div className="flex justify-between gap-2"><span className="text-[#6e6e73] whitespace-nowrap">다음 단계 기대</span><span className="font-medium text-[#1d1d1f] text-right">{c.next ? `${c.next.stage}(${fmtYM(c.next.t)}) 연 ${fmtPct(c.nextReturn, 1)}` : "-"}</span></div>
                    <div className="pt-3 mt-1 border-t border-slate-100 text-[12px] leading-relaxed text-[#6e6e73] space-y-1">
                      <div>현재 실거래 {top.label} 중위 {top.median.toFixed(1)}억 ({top.count}건, 최근 {fmtDate(top.last)}) <SrcBadge src={top.src} date={c.snapDate} /></div>
                      <div>신축시세 근거 {c.compShort}</div>
                    </div>
                  </div>
                  <div className="px-7 pb-7 flex items-center gap-4">
                    <div className="flex-1">
                      <div className="flex justify-between text-[11px] text-[#86868b] mb-1"><span>사업단계 {c.stageIdx + 1}/{STAGES.length}</span><span>{STAGES[c.stageIdx]}</span></div>
                      <div className="w-full bg-[#e8e8ed] h-1 rounded-full overflow-hidden"><div className="h-full rounded-full" style={{ width: `${((c.stageIdx + 1) / STAGES.length) * 100}%`, background: col }} /></div>
                    </div>
                    <button onClick={() => goDetail(c.id)} data-testid={`evidence-link-${c.id}`} title="근거 데이터 보기" className="w-9 h-9 shrink-0 rounded-full bg-[#e8e8ed] hover:bg-[#d2d2d7] text-[#1d1d1f] text-[18px] leading-none flex items-center justify-center">›</button>
                  </div>
                </article>
              );
            })}
        </Shelf>
      </section>

      {/* ===================== 진열대 2: 분석 도구 ===================== */}
      <section className="max-w-[1260px] mx-auto px-4 sm:px-6" data-testid="tool-shelf">
        <h2 className="text-[24px] sm:text-[28px] leading-tight font-semibold tracking-[-0.03em] mb-2"><span className="text-[#1d1d1f]">더 깊이 보기.</span> <span className="text-[#6e6e73]">가정을 바꾸고, 흐름과 근거를 확인하세요.</span></h2>
        <Shelf gap={16} testid="tool-shelf-row">
            {TABS.map(([k, l, desc]) => (
              <button key={k} data-testid={`tool-${k}`} onClick={() => openTab(k)}
                className={`snap-start shrink-0 w-[200px] sm:w-[220px] h-[220px] rounded-[24px] bg-white p-6 text-left flex flex-col shadow-[2px_4px_12px_rgba(0,0,0,0.08)] hover:shadow-[2px_4px_20px_rgba(0,0,0,0.16)] hover:-translate-y-0.5 transition ${tab === k ? "ring-2 ring-[#0071e3]" : ""}`}>
                <ToolIcon k={k} />
                <span className="mt-auto text-[19px] font-semibold tracking-[-0.02em] text-[#1d1d1f]">{l}</span>
                <span className="mt-1 text-[13px] leading-snug text-[#6e6e73]">{desc}</span>
              </button>
            ))}
        </Shelf>
      </section>

      {/* ===================== 탭 메뉴 (애플 제품 페이지형) ===================== */}
      <div className="sticky top-12 z-40 bg-[rgba(245,245,247,0.85)] backdrop-blur-xl border-y border-black/[0.05]">
        <div className="max-w-[1260px] mx-auto px-4 sm:px-6 overflow-x-auto no-scrollbar">
          <div className="flex gap-1.5 py-2.5 w-max" data-testid="tabs">
            {TABS.map(([k, l]) => (
              <button key={k} data-testid={`tab-${k}`} onClick={() => openTab(k)}
                className={`px-4 py-1.5 rounded-full text-[13px] whitespace-nowrap transition ${tab === k ? "bg-[#1d1d1f] text-white" : "text-[#1d1d1f] hover:bg-black/[0.05]"}`}>{l}</button>
            ))}
          </div>
        </div>
      </div>

      <main id="panel" className="max-w-[1260px] mx-auto px-4 sm:px-6 pt-8 space-y-10 scroll-mt-24">
        {tab === "assume" && <>
        {/* ===================== 01 가정 ===================== */}
        <section data-testid="sec-assume" className="bg-white rounded-[28px] p-6 sm:p-10">
          <SectionHead no="01" title="핵심 가정 시뮬레이션"
            right={
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-slate-500 font-medium">전체 적용:</span>
                <button onClick={() => applyPreset(-0.10, 2.0, 0.02)} className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700">보수적</button>
                <button data-testid="preset-base" onClick={() => applyPreset(0, 0, 0.035)} className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[#0071e3]/10 hover:bg-[#0071e3]/20 text-[#0066cc]">기준값</button>
                <button onClick={() => applyPreset(0.10, -1.0, 0.053)} className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700">낙관적</button>
              </div>
            } />

          <div className="mt-5 grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="rounded-xl border border-slate-200 p-3">
              <div className="text-[11px] font-bold text-slate-500 mb-1.5">① 조정 방식</div>
              <Toggle testid="mode" value={mode} onChange={setMode} options={[["all", "전체 일괄"], ["each", "단지별 개별"]]} />
            </div>
            <div className="rounded-xl border border-slate-200 p-3">
              <div className="text-[11px] font-bold text-slate-500 mb-1.5">② 총투자금 기준</div>
              <Toggle testid="basis" value={basis} onChange={setBasis} options={[["self", "자체 산정"], ["private", "민간 분석값"]]} />
              <div className="text-[10px] text-slate-500 mt-1.5 leading-snug">
                {basis === "self" ? "실거래 매수가 + 분담금(고시·조합 발표) + 취득·보유비용 + 재초환" : "민간 분석 총투자금(매매가+분담금+재초환 추정) 고정값"}
              </div>
              {basis === "self" && (
                <div className="mt-2 flex items-center gap-2">
                  <span className="text-[11px] font-bold text-slate-500">재초환</span>
                  <Toggle testid="levy" value={levyMode} onChange={setLevyMode} options={[["auto", "자동 추정"], ["manual", "직접 입력"], ["off", "미반영"]]} />
                </div>
              )}
            </div>
            <div className="rounded-xl border border-slate-200 p-3">
              <div className="text-[11px] font-bold text-slate-500 mb-1.5">③ 순위 기준</div>
              <Toggle testid="rank" value={rankBy} onChange={setRankBy} options={[["annual", "연환산 수익률"], ["riskAdj", "위험조정 초과수익"]]} />
              <div className="text-[10px] text-slate-500 mt-1.5 leading-snug">위험조정 = 연환산 − (기준수익률 {fmtPct(cost.rf, 1)} + 사업단계 프리미엄)</div>
            </div>
          </div>

          {mode === "all" ? (
            <div className="mt-6">
              {!allUniform && (
                <div className="mb-4 text-xs bg-amber-50 border border-amber-200 text-amber-800 rounded-lg px-3 py-2">
                  현재 단지별로 가정이 다릅니다. 아래 슬라이더를 움직이면 해당 항목이 <strong>4개 단지 모두 같은 값</strong>으로 맞춰집니다.
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-100">
                  <RangeRow label="신축 시세 조정 (기준 대비)" testid="all-value" valueText={uV === null ? "단지별 상이" : fmtSignPct(uV)}
                    valueClass={uV > 0 ? "text-emerald-600" : uV < 0 ? "text-rose-600" : "text-slate-800"}
                    min="-0.30" max="0.30" step="0.05" value={uV ?? avg("valueAdj")} onChange={(v) => setAll("valueAdj", v)} />
                  <div className="text-[11px] text-slate-500 flex justify-between pt-2"><span>−3~7% 실거래 추정</span><span>0% 기준</span><span>+3~7% 민간분석</span></div>
                </div>
                <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-100">
                  <RangeRow label="사업기간 조정 (기준 대비)" testid="all-years" valueText={uY === null ? "단지별 상이" : fmtSignYears(uY)}
                    valueClass={uY > 0 ? "text-rose-600" : uY < 0 ? "text-emerald-600" : "text-slate-800"}
                    min="-3" max="5" step="0.5" value={uY ?? avg("yearAdj")} onChange={(v) => setAll("yearAdj", v)} />
                  <div className="text-[11px] text-slate-500 flex justify-between pt-2"><span>−2년 순조</span><span>0년 기준</span><span>+3년 지연</span></div>
                </div>
                <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-100">
                  <RangeRow label="신축 시세 연 상승률 (입주 시까지)" testid="all-growth" valueText={uG === null ? "단지별 상이" : `${(uG * 100).toFixed(1)}%`} valueClass="text-[#0071e3]"
                    min="0" max="0.07" step="0.005" value={uG ?? avg("growth")} onChange={(v) => setAll("growth", v)} />
                  <div className="text-[11px] text-slate-500 flex justify-between pt-2"><span>0% 정체</span><span>2% 보수</span><span>3.5% 기준</span><span>5.3% 낙관</span></div>
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-6">
              <p className="text-xs text-slate-500 mb-4">단지마다 가정을 따로 정합니다. 버튼으로 <strong>실거래 추정 / 기준 / 민간분석</strong> 값을 바로 불러올 수 있습니다.</p>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                {ACTIVE.filter((c) => !hidden.includes(c.id)).map((c) => {
                  const a = adj[c.id]; const r = byId(c.id);
                  const val = c.baseValue * (1 + a.valueAdj); const yrs = c.baseYears + a.yearAdj;
                  const vLow = c.valueLow / c.baseValue - 1, vHigh = c.valueHigh / c.baseValue - 1;
                  const yLow = c.yearsLow - c.baseYears, yHigh = c.yearsHigh - c.baseYears;
                  return (
                    <div key={c.id} data-testid={`panel-${c.id}`} className={`rounded-xl border p-4 space-y-4 ${isBase(a) ? "border-slate-200 bg-slate-50/60" : "border-[#0071e3]/40 bg-indigo-50/30"}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-900">{c.name}</div>
                          <div className="text-[11px] text-slate-500">{STAGES[c.stageIdx]} · 총투자 {fmtMoney(r.totalCost)}</div>
                        </div>
                        <div className="text-right">
                          <div className="text-lg font-bold text-[#1d1d1f]" data-testid={`panel-annual-${c.id}`}>{fmtPct(r.annualReturn)}</div>
                          <div className="text-[11px] text-slate-500">{rankOf(c.id)}위</div>
                        </div>
                      </div>
                      <RangeRow label="신축 시세 (전용84)" testid={`v-${c.id}`} valueText={fmtVal(val)}
                        sub={`기준 대비 ${fmtSignPct(a.valueAdj)} · 평당 ${(val / PYEONG_84).toFixed(2)}억`}
                        valueClass={a.valueAdj > 0.0001 ? "text-emerald-600" : a.valueAdj < -0.0001 ? "text-rose-600" : "text-slate-800"}
                        min="-0.30" max="0.30" step="0.01" value={a.valueAdj} onChange={(v) => setOne(c.id, "valueAdj", v)}>
                        <Chip active={near(a.valueAdj, vLow)} onClick={() => setOne(c.id, "valueAdj", vLow)}>실거래 {c.valueLow.toFixed(1)}</Chip>
                        <Chip active={near(a.valueAdj, 0)} onClick={() => setOne(c.id, "valueAdj", 0)}>기준 {Math.round(c.baseValue * 100) / 100}</Chip>
                        {!c.isCustom && <Chip active={near(a.valueAdj, vHigh)} onClick={() => setOne(c.id, "valueAdj", vHigh)}>민간 {c.valueHigh.toFixed(1)}</Chip>}
                      </RangeRow>
                      <RangeRow label="입주까지 기간" testid={`y-${c.id}`} valueText={`${yrs.toFixed(1)}년`} sub={`기준 대비 ${fmtSignYears(a.yearAdj)}`}
                        valueClass={a.yearAdj > 0.01 ? "text-rose-600" : a.yearAdj < -0.01 ? "text-emerald-600" : "text-slate-800"}
                        min="-3" max="5" step="0.1" value={a.yearAdj} onChange={(v) => setOne(c.id, "yearAdj", v)}>
                        {!c.isCustom && <Chip active={near(a.yearAdj, yLow)} onClick={() => setOne(c.id, "yearAdj", yLow)}>자체 {c.yearsLow}년</Chip>}
                        <Chip active={near(a.yearAdj, 0)} onClick={() => setOne(c.id, "yearAdj", 0)}>기준 {c.baseYears}년</Chip>
                        {!c.isCustom && <Chip active={near(a.yearAdj, yHigh)} onClick={() => setOne(c.id, "yearAdj", yHigh)}>민간 {c.yearsHigh}년</Chip>}
                      </RangeRow>
                      <RangeRow label="연 상승률" testid={`g-${c.id}`} valueText={`${(a.growth * 100).toFixed(1)}%`} valueClass="text-[#0071e3]"
                        min="0" max="0.07" step="0.005" value={a.growth} onChange={(v) => setOne(c.id, "growth", v)}>
                        {GROWTH_PRESETS.map(([g, t]) => <Chip key={t} active={near(a.growth, g)} onClick={() => setOne(c.id, "growth", g)}>{t}</Chip>)}
                      </RangeRow>
                      <div className="flex justify-between items-center pt-1">
                        <button onClick={() => goDetail(c.id)} className="text-[11px] font-semibold text-[#0066cc] hover:underline">근거 데이터 보기 ↓</button>
                        <button onClick={() => resetOne(c.id)} disabled={isBase(a)} className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 disabled:opacity-40">기준값으로</button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="mt-6 border-t border-slate-100 pt-4">
            <button data-testid="adv-toggle" onClick={() => setShowAdv(!showAdv)} className="text-xs font-bold text-slate-600 hover:text-[#0071e3]">
              {showAdv ? "▾" : "▸"} 고급 가정 (취득·보유비용, 기준수익률, 재초환)
            </button>
            {showAdv && (
              <div className="mt-4 grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <RangeRow label="취득부대비율" testid="acq" valueText={fmtPct(cost.acq, 1)} min="0" max="0.134" step="0.002" value={cost.acq} onChange={(v) => setCost({ ...cost, acq: v })} />
                  <RangeRow label="보유세(매수가 대비/년)" testid="hold" valueText={fmtPct(cost.hold, 2)} min="0" max="0.015" step="0.0005" value={cost.hold} onChange={(v) => setCost({ ...cost, hold: v })} />
                  <RangeRow label="기준수익률(무위험)" testid="rf" valueText={fmtPct(cost.rf, 1)} min="0.02" max="0.05" step="0.0025" value={cost.rf} onChange={(v) => setCost({ ...cost, rf: v })} />
                  <p className="sm:col-span-3 text-[11px] text-slate-500 leading-relaxed">
                    · 취득부대비 4%: 1주택 취득세·중개보수 수준 [가정] — 다주택 중과 시 상향<br />
                    · 보유세 0.4%/년: 재산세·종부세 평균치 [가정] · 기준수익률 3%: 국고채 10년물 수준 [확인필요]
                  </p>
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-700 mb-2">재건축부담금(재초환) — 자체 산정에만 적용, 입주 시 납부 · 현재 <span className="text-[#0071e3]">{levyMode === "auto" ? "자동 추정" : levyMode === "manual" ? "직접 입력" : "미반영"}</span></div>
                  {levyMode === "auto" && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-2">
                      <RangeRow label="공시가격 현실화율" testid="rp" valueText={fmtPct(levyP.rp, 0)} min="0.5" max="1" step="0.01" value={levyP.rp} onChange={(v) => setLevyP({ ...levyP, rp: v })} />
                      <div>
                        <RangeRow label="정상주택가격상승률(연)" testid="normal" valueText={levyP.normal == null ? "시세 상승률과 동일" : fmtPct(levyP.normal, 1)} min="0" max="0.07" step="0.005"
                          value={levyP.normal == null ? 0.035 : levyP.normal} onChange={(v) => setLevyP({ ...levyP, normal: v })} />
                        <label className="text-[11px] text-slate-600 flex items-center gap-1 mt-1"><input type="checkbox" checked={levyP.normal == null} onChange={(e) => setLevyP({ ...levyP, normal: e.target.checked ? null : 0.03 })} /> 단지별 시세 상승률 가정과 동일하게</label>
                      </div>
                      <label className="sm:col-span-2 text-xs text-slate-700 flex items-center gap-1.5"><input data-testid="one-house" type="checkbox" checked={levyP.oneHouse} onChange={(e) => setLevyP({ ...levyP, oneHouse: e.target.checked })} /> 1세대 1주택 장기보유 감면 적용 (지금 매수 → 보유기간 = 입주까지 기간, 6년 10% ~ 10년 50%)</label>
                      <p className="sm:col-span-2 text-[11px] text-slate-500 leading-relaxed">
                        · 초과이익(1인당) = 준공 시 신축 공시가격 − 분담금 − 개시시점 공시가격 − 정상상승분 → 8천만원 초과분 5천만원 구간별 10~50% 누진<br />
                        · 개시시점: 조합설립인가일, 부과기간 10년 초과 시 준공부터 역산 10년 · 현실화율 69%: 2025년 공동주택 적용률(이후 동결 기조) [확인필요]<br />
                        · 대표 평형 조합원 기준 개략치로, 실제 부담금은 조합 전체 평균·한국부동산원 조사가격·인정 개발비용으로 산정되어 크게 다를 수 있음
                      </p>
                    </div>
                  )}
                  {levyMode === "manual" && <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {SHOWN.map((c) => (
                      <label key={c.id} className="text-[11px] text-slate-600">
                        {c.name}
                        <div className="flex items-center gap-1 mt-0.5">
                          <input type="number" min="0" max="30" step="0.5" value={levy[c.id] || 0} data-testid={`levy-${c.id}`}
                            onChange={(e) => setLevy({ ...levy, [c.id]: Math.max(0, parseFloat(e.target.value) || 0) })}
                            className="w-full border border-slate-300 rounded-md px-2 py-1 text-xs" />
                          <span>억</span>
                        </div>
                      </label>
                    ))}
                  </div>}
                  {levyMode === "manual" && <p className="text-[11px] text-slate-500 mt-2 leading-relaxed">조합·구청 발표 예정액 등 알고 있는 값을 1인당 억원으로 입력합니다.</p>}
                  {levyMode === "off" && <p className="text-[11px] text-rose-600 leading-relaxed">재초환을 빼고 계산 중입니다. 고가 단지일수록 수익률이 과대평가됩니다.</p>}
                </div>
              </div>
            )}
          </div>
        </section>

        </>}
        {tab === "table" && <section data-testid="sec-table" className="space-y-6">
          {/* 비교표 */}
          <div className="bg-white rounded-[28px] p-6 sm:p-8">
            <h3 className="font-bold text-slate-900 text-lg mb-1">단지 비교표</h3>
            <p className="text-xs text-slate-500 mb-4">전용 84㎡ 1채 배정 기준, 금액 억원. 순위 순으로 정렬</p>
            <div className="overflow-x-auto">
              <table className="w-full text-xs min-w-[720px]" data-testid="compare-table">
                <thead><tr className="bg-slate-50 text-slate-600">
                  <th className="p-2.5 text-left font-bold">항목</th>
                  {ranked.map((c, i) => <th key={c.id} className="p-2.5 text-right font-bold">{i + 1}위 {c.name}</th>)}
                </tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {[
                    ["사업단계 / 신뢰도", (c) => `${STAGES[c.stageIdx]} / ${c.grade}`],
                    ...(basis === "self" ? [
                      ["매수가 (대표 평형 실거래 중위)", (c) => fmtVal(c.buy)],
                      ["+ 취득부대비", (c) => fmtMoney(c.acqCost)],
                      ["+ 분담금 (− 환급)", (c) => fmtSigned(c.share)],
                      ["+ 보유세 누계", (c) => fmtMoney(c.holdTotal)],
                      [levyMode === "auto" ? "+ 재초환 (자동 추정)" : levyMode === "manual" ? "+ 재초환 (직접 입력)" : "+ 재초환", (c) => (levyMode === "off" ? "미반영" : fmtMoney(c.levy))],
                      ...(levyMode === "auto" ? [["   └ 1인당 초과이익 추정", (c) => fmtMoney(c.levyCalc.excess)]] : []),
                    ] : [["민간 분석 총투자금", (c) => (c.privTotal == null ? "없음→자체 산정" : fmtMoney(c.privTotal))]]),
                    ["= 총투자금", (c) => fmtMoney(c.totalCost), true],
                    ["실투자금 (매수+취득 − 전세)", (c) => (c.gap === null ? "-" : fmtMoney(c.gap))],
                    ["신축 84㎡ 시세 (현재 / 평당)", (c) => `${fmtVal(c.V0)} / ${(c.V0 / PYEONG_84).toFixed(2)}억`],
                    ["입주까지 기간", (c) => `${c.years.toFixed(1)}년`],
                    ["입주시 가치", (c) => fmtMoney(c.VT)],
                    ["차익", (c) => fmtSigned(c.profit)],
                    ["연환산 수익률 (IRR)", (c) => fmtPct(c.annualReturn), true],
                    ["단계 요구수익률", (c) => fmtPct(c.req, 1)],
                    ["위험조정 초과수익", (c) => fmtPp(c.riskAdj), true],
                    ["다음 단계까지 기대 연환산", (c) => (c.nextReturn !== null ? fmtPct(c.nextReturn, 1) : "-")],
                  ].map(([label, fn, strong]) => (
                    <tr key={label} className={strong ? "bg-indigo-50/40 font-bold text-[#0071e3]" : ""}>
                      <td className="p-2.5 text-slate-600 whitespace-nowrap">{label}</td>
                      {ranked.map((c) => <td key={c.id} className="p-2.5 text-right whitespace-nowrap">{fn(c)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white rounded-[28px] p-6 sm:p-8">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between pb-4 mb-4 border-b border-slate-100 gap-3">
              <div>
                <h3 className="font-bold text-slate-900 text-lg">시각화 비교</h3>
                <p className="text-xs text-slate-500">연환산 수익률이 사업단계 요구수익률을 넘는지 확인하세요.</p>
              </div>
              <Toggle testid="chart" value={chartMode} onChange={setChartMode} options={[["annual", "연환산 vs 요구수익률"], ["costValue", "총투자금 vs 입주시가치"]]} />
            </div>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                {chartMode === "annual" ? (
                  <BarChart data={ranked.map((c) => ({ name: c.name, 연환산: +(c.annualReturn * 100).toFixed(2), 요구수익률: +(c.req * 100).toFixed(2) }))} margin={{ top: 20, right: 20, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e8e8ed" />
                    <XAxis dataKey="name" stroke="#86868b" fontSize={12} tickLine={false} />
                    <YAxis stroke="#86868b" fontSize={12} tickFormatter={(v) => `${v}%`} tickLine={false} />
                    <Tooltip formatter={(v, n) => [`${Number(v).toFixed(2)}%`, n]} />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <ReferenceLine y={0} stroke="#d2d2d7" />
                    <Bar dataKey="연환산" fill="#0071e3" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="요구수익률" fill="#d2d2d7" radius={[6, 6, 0, 0]} />
                  </BarChart>
                ) : (
                  <BarChart data={ranked.map((c) => ({ name: c.name, 총투자금: +c.totalCost.toFixed(1), 입주시가치: +c.VT.toFixed(1) }))} margin={{ top: 20, right: 20, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e8e8ed" />
                    <XAxis dataKey="name" stroke="#86868b" fontSize={12} tickLine={false} />
                    <YAxis stroke="#86868b" fontSize={12} tickFormatter={(v) => `${v}억`} tickLine={false} />
                    <Tooltip formatter={(v, n) => [`${Number(v).toFixed(1)}억원`, n]} />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar dataKey="총투자금" fill="#d2d2d7" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="입주시가치" fill="#0071e3" radius={[4, 4, 0, 0]} />
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>
          </div>
        </section>}
        {tab === "flow" && <>
        {/* ===================== 03-1 시세 흐름 비교 ===================== */}
        <PriceFlow list={shownRes} colorOf={colorOf} fmtYM={fmtYM}
          basisNote={basis === "private" ? "민간 분석값 기준이라 재초환은 경로에 별도 반영되지 않음(자체 산정으로 전환 권장)" : levyMode === "off" ? "재초환 미반영" : `재초환 ${levyMode === "auto" ? "자동 추정" : "직접 입력"} 반영`} />

        </>}
        {tab === "map" && <>
        {/* ===================== 03-2 단지 위치 지도 (카카오맵) ===================== */}
        <KakaoMap list={shownRes} colorOf={colorOf} goDetail={goDetail} stages={STAGES} />

        </>}
        {tab === "stage" && <>
        {/* ===================== 03 사업단계·시간가치 ===================== */}
        <section id="stage" data-testid="sec-stage" className="bg-white rounded-[28px] p-6 sm:p-10 scroll-mt-16">
          <SectionHead no="03" title="사업단계·시간가치 분석"
            desc="재건축 가격은 단계를 통과할 때마다 위험이 줄어 계단식으로 오릅니다. 단계가 이를수록 요구수익률이 높습니다."
            right={<div className="flex items-center gap-2"><span className="text-xs font-bold text-slate-700">경로 단지:</span><ComplexSelect list={SHOWN} testid="path-select" value={p.id} onChange={setPathId} /></div>} />

          <div className="mt-6 overflow-x-auto">
            <table className="w-full text-xs min-w-[860px] text-center" data-testid="stage-table">
              <thead><tr className="bg-slate-50 text-slate-600">
                <th className="p-2 text-left font-bold">단지</th>
                {STAGES.map((s, k) => <th key={s} className="p-2 font-bold">{s}<div className="text-[10px] font-medium text-slate-400">요구 {fmtPct(cost.rf + PREMIUM[k], 1)}</div></th>)}
                <th className="p-2 font-bold">신뢰도</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-100">
                {shownRes.map((c) => (
                  <tr key={c.id}>
                    <td className="p-2 text-left font-bold whitespace-nowrap">{c.name}</td>
                    {c.path.map((s) => (
                      <td key={s.k} className={`p-2 ${s.k === c.stageIdx ? "bg-[#0071e3] text-white font-bold rounded" : s.passed ? "text-emerald-700" : "text-slate-600"}`}>
                        {s.k === c.stageIdx ? "현재" : s.passed ? "✓" : fmtYM(s.t)}
                      </td>
                    ))}
                    <td className="p-2"><GradeBadge g={c.grade} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-[11px] text-slate-500 mt-2">예정 시점은 기준일(2026.9.30)부터의 자체 일정 가정을 현재 적용 기간에 맞춰 비례 조정한 값입니다 [가정]. 신뢰도: {Object.entries(GRADE_NOTE).map(([g, n]) => `${g} ${n}`).join(" / ")}</p>
          </div>

          <div className="mt-8 grid grid-cols-1 lg:grid-cols-5 gap-6 items-start">
            <div className="lg:col-span-3">
              <h4 className="text-sm font-bold text-slate-800 mb-1">{p.name} — 단계별 기대가격 경로 (대표 평형 {p.rep.label})</h4>
              <p className="text-[11px] text-slate-500 mb-3">현재 매수가 {fmtVal(p.buy)}에서 출발, 입주 시 순유입(신축가치 − 분담금{p.levy ? " − 재초환" : ""}) {fmtMoney(p.net)}까지</p>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={pathData} margin={{ top: 20, right: 30, left: 10, bottom: 30 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e8e8ed" />
                    <XAxis dataKey="label" stroke="#86868b" fontSize={10} interval={0} angle={-20} textAnchor="end" />
                    <YAxis stroke="#86868b" fontSize={11} tickFormatter={(v) => `${v}억`} domain={["auto", "auto"]} />
                    <Tooltip formatter={(v) => [`${Number(v).toFixed(2)}억`, "기대가격"]} />
                    <Line type="stepAfter" dataKey="priceR" stroke={colorOf(p.id)} strokeWidth={3} dot={{ r: 4 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="lg:col-span-2">
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-xs" data-testid="path-table">
                  <thead className="bg-slate-50 text-slate-600"><tr>
                    <th className="p-2 text-left font-bold">단계</th><th className="p-2 text-right font-bold">예정</th>
                    <th className="p-2 text-right font-bold">할인율</th><th className="p-2 text-right font-bold">기대가격</th><th className="p-2 text-right font-bold">현재=100</th>
                  </tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {pathData.map((s) => (
                      <tr key={s.k} className={s.k === p.stageIdx ? "font-bold text-[#0071e3]" : ""}>
                        <td className="p-2">{s.label}</td><td className="p-2 text-right">{s.k === p.stageIdx ? "현재" : fmtYM(s.t)}</td>
                        <td className="p-2 text-right">{fmtPct(s.rk, 2)}</td><td className="p-2 text-right">{fmtVal(s.price)}</td><td className="p-2 text-right">{s.idx.toFixed(1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-3 text-[11px] text-slate-600 leading-relaxed bg-slate-50 rounded-lg p-3 border border-slate-100">
                · 시장 내재할인율 r0 = (순유입 ÷ 매수가)^(1/기간) − 1 = <b>{fmtPct(p.r0)}</b><br />
                · 단계 통과 시 r_k = r0 × 요구수익률_k ÷ 현재 요구수익률({fmtPct(p.req, 1)})<br />
                · 다음 단계({p.next ? p.next.stage : "-"}) 도달 시 기대 연환산 <b>{fmtPct(p.nextReturn, 1)}</b> — 이론치이며 금리·규제에 따라 실제와 다를 수 있음
              </div>
            </div>
          </div>
        </section>

        </>}
        {tab === "sens" && <>
        {/* ===================== 04 민감도 ===================== */}
        <section id="sens" data-testid="sec-sens" className="bg-white rounded-[28px] p-6 sm:p-10 scroll-mt-16">
          <SectionHead no="04" title="민감도 분석" desc="어떤 가정이 흔들릴 때 수익률이 크게 바뀌는지 점검합니다."
            right={<Toggle testid="sens" value={sensTab} onChange={setSensTab} options={[["tornado", "토네이도"], ["heat", "히트맵"], ["line", "상승률별 추이"]]} />} />
          <div className="pt-6">
            {sensTab !== "line" && (
              <div className="flex items-center gap-2 mb-4"><span className="text-xs font-bold text-slate-700">단지 선택:</span><ComplexSelect list={SHOWN} testid="sens-select" value={pick(sensId).id} onChange={setSensId} />
                <span className="text-xs text-slate-500">현재 연환산 <b className="text-[#0071e3]">{fmtPct(pick(sensId).annualReturn)}</b></span></div>
            )}
            {sensTab === "tornado" && (
              <div>
                <p className="text-xs text-slate-600 mb-3">각 변수를 한쪽씩 바꿨을 때 연환산 수익률 변동폭(%p). 막대가 길수록 결과를 좌우하는 변수입니다.</p>
                <div className="h-72 w-full" data-testid="tornado">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={tornado} layout="vertical" stackOffset="sign" margin={{ top: 10, right: 30, left: 30, bottom: 10 }}>
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e8e8ed" />
                      <XAxis type="number" stroke="#86868b" fontSize={11} tickFormatter={(v) => `${v}%p`} />
                      <YAxis type="category" dataKey="name" stroke="#86868b" fontSize={11} width={110} />
                      <Tooltip formatter={(v, n) => [`${v > 0 ? "+" : ""}${Number(v).toFixed(2)}%p`, n === "lo" ? "불리한 쪽" : "유리한 쪽"]} />
                      <ReferenceLine x={0} stroke="#6e6e73" />
                      <Bar dataKey="lo" stackId="t" name="lo">{tornado.map((r, i) => <Cell key={i} fill={r.lo < 0 ? "#FF3B30" : "#34C759"} />)}</Bar>
                      <Bar dataKey="hi" stackId="t" name="hi">{tornado.map((r, i) => <Cell key={i} fill={r.hi < 0 ? "#FF3B30" : "#34C759"} />)}</Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <p className="text-[11px] text-slate-500 mt-2">빨강 = 불리한 쪽(시세↓·기간↑·상승률↓·매수가↑·분담금↑), 초록 = 유리한 쪽 · 가장 큰 변수: <b>{tornado[0].name}</b> ({tornado[0].lo.toFixed(2)} ~ +{tornado[0].hi.toFixed(2)}%p){basis === "private" && " · 매수가·분담금 변수는 자체 산정 기준에서만 표시"}</p>
              </div>
            )}
            {sensTab === "heat" && (() => {
              const hc = activeById(pick(sensId).id); const ha = adj[hc.id] || BASE_ADJ;
              return (
                <div>
                  <div className="text-xs text-slate-600 mb-3"><strong>기간 조정(가로)</strong> × <strong>시세 조정(세로)</strong> → 연환산 수익률 · 상승률은 이 단지의 현재 가정 <strong>{(ha.growth * 100).toFixed(1)}%</strong></div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-center border-collapse" data-testid="heatmap">
                      <thead><tr>
                        <th className="p-2 text-[11px] font-bold text-slate-400 border border-slate-200 bg-slate-50">시세 \ 기간</th>
                        {heatYears.map((y) => <th key={y} className={`p-2 text-[11px] font-bold border border-slate-200 ${near(y, ha.yearAdj) ? "bg-[#0071e3] text-white" : "bg-slate-50 text-slate-700"}`}>{y > 0 ? `+${y}년` : `${y}년`}</th>)}
                      </tr></thead>
                      <tbody>
                        {heatValues.map((v) => {
                          const sel = near(v, ha.valueAdj, 0.001);
                          return (
                            <tr key={v}>
                              <td className={`p-2 text-[11px] font-bold border border-slate-200 ${sel ? "bg-[#0071e3] text-white" : "bg-slate-50 text-slate-700"}`}>{fmtSignPct(v)}</td>
                              {heatYears.map((y) => {
                                const r = evaluate(hc, { ...ha, valueAdj: v, yearAdj: y }, opt); const an = r.isValid ? r.annualReturn : null;
                                return <td key={y} className={`p-2 text-xs border border-slate-200 font-medium ${heatColor(an)} ${sel && near(y, ha.yearAdj) ? "ring-2 ring-slate-900 font-bold" : ""}`}>{an !== null ? `${(an * 100).toFixed(1)}%` : "-"}</td>;
                              })}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-end gap-3 text-[11px] text-slate-500">
                    <span className="flex items-center gap-1"><span className="w-3 h-3 bg-rose-100 rounded"></span> 음수</span>
                    <span className="flex items-center gap-1"><span className="w-3 h-3 bg-amber-50 border border-amber-100 rounded"></span> 0~2%</span>
                    <span className="flex items-center gap-1"><span className="w-3 h-3 bg-emerald-50 border border-emerald-100 rounded"></span> 2~4%</span>
                    <span className="flex items-center gap-1"><span className="w-3 h-3 bg-emerald-100 rounded"></span> 4~6%</span>
                    <span className="flex items-center gap-1"><span className="w-3 h-3 bg-emerald-300 rounded"></span> 6% 이상</span>
                  </div>
                </div>
              );
            })()}
            {sensTab === "line" && (
              <div>
                <div className="mb-3 text-xs text-slate-500">가로축: 신축 시세 연 상승률 | 세로축: 연환산 수익률 (시세·기간은 단지별 현재 가정 유지){uG !== null && ` · 현재 ${(uG * 100).toFixed(1)}%(점선)`}</div>
                <div className="h-80 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={growthData} margin={{ top: 20, right: 30, left: 10, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e8e8ed" />
                      <XAxis dataKey="growthRate" stroke="#86868b" fontSize={11} />
                      <YAxis stroke="#86868b" fontSize={11} tickFormatter={(v) => `${v}%`} />
                      <Tooltip formatter={(v, n) => [`${v}%`, n]} />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                      {uG !== null && <ReferenceLine x={`${(Math.round(uG * 200) / 2).toFixed(1)}%`} stroke="#FF3B30" strokeDasharray="4 4" label={{ value: '현재 가정', position: 'top', fill: '#FF3B30', fontSize: 11 }} />}
                      {SHOWN.map((c) => <Line key={c.id} type="monotone" dataKey={c.name} stroke={colorOf(c.id)} strokeWidth={c.id === "jamsil5" ? 3 : 2} dot={false} />)}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
          </div>
        </section>

        </>}
        {tab === "evidence" && <>
        {/* ===================== 05 근거 데이터 ===================== */}
        <section id="evidence" data-testid="sec-evidence" className="bg-white rounded-[28px] p-6 sm:p-10 scroll-mt-16">
          <SectionHead no="05" title="근거 데이터 및 계산 과정" desc="신축 시세를 어느 단지에서, 언제 거래된 얼마의 실거래로 추정했는지 확인하세요."
            right={<div className="flex items-center gap-2"><span className="text-xs font-bold text-slate-700">단지 전환:</span><ComplexSelect list={SHOWN} testid="detail-select" value={d.id} onChange={setDetailId} /></div>} />

          <div className="mt-6">
            <h4 className="text-sm font-bold text-slate-800 mb-3">① 기준값 구성</h4>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="rounded-xl border border-slate-200 p-4">
                <div className="text-xs font-bold text-slate-500 mb-2">신축 시세 (전용84 ≈ {PYEONG_84}평)</div>
                <div className="space-y-1 text-xs">
                  <div className="flex justify-between"><span>실거래 기반 추정 (보수)</span><b>{fmtVal(d.valueLow)}</b></div>
                  <div className="flex justify-between"><span>민간 분석 현재가치 (호가·임장)</span><b>{fmtMoney(d.valueHigh)}</b></div>
                  <div className="flex justify-between pt-1 border-t border-slate-100 text-[#0071e3]"><span className="font-bold">기준값 = 두 값의 중간</span><b>{fmtVal(d.baseValue)}</b></div>
                  <div className="text-[11px] text-slate-500">평당 {(d.baseValue / PYEONG_84).toFixed(2)}억</div>
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 p-4">
                <div className="text-xs font-bold text-slate-500 mb-2">입주까지 기간</div>
                <div className="space-y-1 text-xs">
                  <div className="flex justify-between"><span>자체 가정 (고시·보도 일정)</span><b>{d.yearsLow}년</b></div>
                  <div className="flex justify-between"><span>민간 분석 소요시간</span><b>{d.yearsHigh}년</b></div>
                  <div className="flex justify-between pt-1 border-t border-slate-100 text-[#0071e3]"><span className="font-bold">기준값 = 두 값의 중간</span><b>{d.baseYears}년</b></div>
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 p-4">
                <div className="text-xs font-bold text-slate-500 mb-2">총투자금 ({basis === "self" ? "자체 산정" : "민간 분석값"})</div>
                <div className="space-y-1 text-xs">
                  <div className="flex justify-between"><span>매수가 {d.rep.label} <SrcBadge src={d.buySrc} date={d.snapDate} /></span><b>{fmtVal(d.buy)}</b></div>
                  <div className="flex justify-between"><span>분담금(− 환급)</span><b>{fmtSigned(d.share)}</b></div>
                  <div className="flex justify-between"><span>취득·보유비용</span><b>{fmtMoney(d.acqCost + d.holdTotal)}</b></div>
                  <div className="flex justify-between"><span>재초환 ({levyMode === "auto" ? "자동 추정" : levyMode === "manual" ? "직접 입력" : "미반영"})</span><b data-testid="detail-levy">{fmtMoney(d.levy || 0)}</b></div>
                  <div className="flex justify-between pt-1 border-t border-slate-100 text-[#0071e3]"><span className="font-bold">자체 산정 총투자금</span><b>{fmtMoney(d.buy + d.acqCost + d.share + d.holdTotal + (d.levy || 0))}</b></div>
                  <div className="flex justify-between text-slate-500"><span>참고: 민간 분석 총투자금</span><span>{d.privTotal == null ? "없음" : fmtMoney(d.privTotal)}</span></div>
                </div>
              </div>
            </div>
            <div className="mt-3 text-[11px] text-slate-600 bg-slate-50 rounded-lg p-3 border border-slate-100 leading-relaxed">
              · 분담금 근거: {d.shareSrc}<br />· 참고: {d.shareAlt}<br />
              · 민간 분석 총투자금은 매매가 + 추가분담금 + 재초환 추정액(출처: {PRIVATE_SOURCE}). 자체 산정의 재초환은 아래 ⑥ 개략 산정 참조
            </div>
          </div>

          <div className="mt-8">
            <h4 className="text-sm font-bold text-slate-800 mb-1">② 신축 시세 근거 — 비교 신축단지 실거래</h4>
            <p className="text-[11px] text-slate-500 mb-3">거래기간 {periodText} · {TRADE_SOURCE} · 금액은 거래 중위값(억원)<br />산식: 비교단지 공급평당 중위가 × (1 + 보정률) → 가중평균 → × {PYEONG_84}평</p>
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-xs min-w-[920px]" data-testid="comp-table">
                <thead className="bg-slate-50 text-slate-600"><tr className="text-left">
                  <th className="p-2.5 font-bold">비교 단지</th><th className="p-2.5 font-bold">준공</th><th className="p-2.5 font-bold">자료</th>
                  <th className="p-2.5 font-bold text-right">건수</th><th className="p-2.5 font-bold">시점</th><th className="p-2.5 font-bold text-right">중위가</th><th className="p-2.5 font-bold text-right">최고가</th>
                  <th className="p-2.5 font-bold">최근 거래</th><th className="p-2.5 font-bold text-right">평당(만원)</th><th className="p-2.5 font-bold text-right">보정</th><th className="p-2.5 font-bold text-right">가중치</th>
                  <th className="p-2.5 font-bold text-right">84㎡ 환산</th><th className="p-2.5 font-bold">보정 근거</th>
                </tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {d.comps.map((r, i) => (
                    <tr key={i} className={r.weight === 0 ? "text-slate-400" : "text-slate-800"}>
                      <td className="p-2.5 font-bold">{r.name}</td><td className="p-2.5">{r.built}</td><td className="p-2.5">{r.type}</td>
                      <td className="p-2.5 text-right">{r.count}</td><td className="p-2.5"><SrcBadge src={r.src} date={d.snapDate} /></td>
                      <td className="p-2.5 text-right font-semibold">{r.isJeonse ? `전세 ${r.median.toFixed(1)}억` : `${r.median.toFixed(1)}억`}</td>
                      <td className="p-2.5 text-right">{r.max ? `${r.max.toFixed(1)}억` : "-"}</td><td className="p-2.5">{fmtDate(r.last)}</td>
                      <td className="p-2.5 text-right">{r.ppp.toLocaleString()}</td><td className="p-2.5 text-right">{r.adj ? `+${Math.round(r.adj * 100)}%` : "0%"}</td>
                      <td className="p-2.5 text-right">{r.weight ? `${Math.round(r.weight * 100)}%` : "참고"}</td>
                      <td className="p-2.5 text-right font-semibold">{r.value.toFixed(1)}억</td><td className="p-2.5 text-[11px] leading-snug">{r.note}</td>
                    </tr>
                  ))}
                  <tr className="bg-indigo-50/60 font-bold text-[#0071e3]">
                    <td className="p-2.5" colSpan={8}>실거래 기반 추정 (가중평균)</td><td className="p-2.5 text-right">{d.compResultPpp.toLocaleString()}</td>
                    <td className="p-2.5" colSpan={2}></td><td className="p-2.5 text-right">{fmtVal(d.valueLow)}</td><td className="p-2.5 text-[11px] font-medium">→ 기준값의 하한(보수)</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="text-[11px] text-slate-500 mt-2">
              · 민간 분석 현재가치 {fmtMoney(d.valueHigh)}는 실거래 기반 추정 {fmtVal(d.valueLow)}보다 {((d.valueHigh / d.valueLow - 1) * 100).toFixed(1)}% 높음(대장·희소성 프리미엄) → 두 값의 중간을 기준값으로 사용<br />
              · 입주권 거래는 신고금액에 잔여 분담금 포함 여부가 거래별로 다를 수 있어 보수적 참고치로 사용 [확인필요] · 회색 행은 가중치 0(참고용)
            </p>
          </div>

          <div className="mt-8">
            <h4 className="text-sm font-bold text-slate-800 mb-1">③ {d.name} 현재 실거래 (구축)</h4>
            <p className="text-[11px] text-slate-500 mb-3">매매 거래기간 {periodText} · 전세 중위는 2025.9~2026.8 수집값 · 억원</p>
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-xs min-w-[640px]" data-testid="own-table">
                <thead className="bg-slate-50 text-slate-600"><tr className="text-left">
                  <th className="p-2.5 font-bold">평형</th><th className="p-2.5 font-bold text-right">매매 건수</th><th className="p-2.5 font-bold text-right">매매 중위</th>
                  <th className="p-2.5 font-bold text-right">매매 최고</th><th className="p-2.5 font-bold">최근 거래일</th><th className="p-2.5 font-bold">시점</th><th className="p-2.5 font-bold text-right">전세 중위</th>
                </tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {d.ownTrades.map((t) => (
                    <tr key={t.key} className={t.key === d.rep.key ? "bg-indigo-50/40" : ""}>
                      <td className="p-2.5 font-bold">{t.label}{t.key === d.rep.key && <span className="ml-1 text-[10px] text-[#0071e3]">(대표 매물)</span>}</td>
                      <td className="p-2.5 text-right">{t.count}</td><td className="p-2.5 text-right font-semibold">{fmtVal(t.median)}</td>
                      <td className="p-2.5 text-right">{fmtVal(t.max)}</td><td className="p-2.5">{t.last.replaceAll("-", ".")}</td>
                      <td className="p-2.5"><SrcBadge src={t.src} date={d.snapDate} /></td><td className="p-2.5 text-right">{t.jeonse == null ? "-" : `${t.jeonse.toFixed(2)}억`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-[11px] text-slate-500 mt-2">· 실투자금 = 매수가 × (1 + 취득부대비) − 전세 중위. 이주 단계에서 전세보증금 반환이 필요(이주비 대출 등으로 충당) [확인필요: 이주비 조건]</p>
          </div>

          <div className="mt-8 grid grid-cols-1 lg:grid-cols-2 gap-8 items-start">
            <div className="space-y-3">
              <h4 className="text-sm font-bold text-slate-800 mb-2">④ 계산 과정 (현재 가정)</h4>
              <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between">
                <div><span className="text-xs text-slate-500 font-medium block">신축 84㎡ 현재 시세 × 시세조정({fmtSignPct(d.a.valueAdj)})</span></div>
                <span className="text-base font-bold">{fmtVal(d.V0)}</span>
              </div>
              <div className="p-3.5 bg-indigo-50/50 rounded-xl border border-indigo-100 flex items-center justify-between">
                <div><span className="text-xs text-indigo-900 font-bold block">× (1 + {(d.a.growth * 100).toFixed(1)}%)^{d.years.toFixed(1)}년 = 입주시 가치</span></div>
                <span className="text-lg font-bold text-[#1d1d1f]">{fmtMoney(d.VT)}</span>
              </div>
              <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between">
                <div><span className="text-xs text-slate-500 font-medium block">− 총투자금 ({basis === "self" ? "자체 산정" : "민간 분석"})</span></div>
                <span className="text-base font-bold text-rose-600">− {fmtMoney(d.totalCost)}</span>
              </div>
              <div className="p-4 bg-emerald-50 rounded-xl border border-emerald-200 flex items-center justify-between">
                <div><span className="text-xs text-emerald-800 font-bold block">= 차익 {fmtSigned(d.profit)}</span><span className="text-xs text-emerald-700">총수익률 {fmtPct(d.totalReturn)}</span></div>
                <div className="text-right"><span className="text-xl font-bold text-emerald-700" data-testid="detail-annual">연환산 {fmtPct(d.annualReturn)}</span>
                  <span className="block text-xs font-bold text-emerald-800 mt-0.5">위험조정 {fmtPp(d.riskAdj)}</span></div>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                {basis === "self"
                  ? "연환산 = 현금흐름 내재수익률(IRR): 매수 시 −(매수가+취득부대비), 매년 −보유세, 입주 시 +(입주시 가치 − 분담금 − 재초환). 분담금은 입주 시 정산 가정(실제 분할 납부 시 IRR 소폭 하락)"
                  : "연환산 = (입주시 가치 ÷ 민간 분석 총투자금)^(1 ÷ 기간) − 1"}
              </p>
            </div>
            <div className="space-y-4">
              <h4 className="text-sm font-bold text-slate-800 mb-2">⑤ 사업 및 단지 정보</h4>
              <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
                <table className="w-full text-xs text-left"><tbody className="divide-y divide-slate-200">
                  <tr><th className="py-3 px-4 bg-slate-50 font-bold text-slate-600 w-1/3">위치</th><td className="py-3 px-4">{d.location}</td></tr>
                  <tr><th className="py-3 px-4 bg-slate-50 font-bold text-slate-600">진행 단계</th><td className="py-3 px-4"><span className="font-bold text-[#0071e3] mr-2">{STAGES[d.stageIdx]}</span>({d.stageNote}) <GradeBadge g={d.grade} /></td></tr>
                  <tr><th className="py-3 px-4 bg-slate-50 font-bold text-slate-600">세대수</th><td className="py-3 px-4">{d.householdsBefore ? `${d.householdsBefore.toLocaleString()} → ${d.householdsAfter.toLocaleString()}세대` : "미입력(사용자 추가 단지)"}</td></tr>
                  <tr><th className="py-3 px-4 bg-slate-50 font-bold text-slate-600">시공사</th><td className="py-3 px-4" data-testid="builder">{d.builder}{d.builderSrc && <div className="text-[11px] text-slate-400 mt-0.5">{d.builderSrc}</div>}</td></tr>
                  <tr><th className="py-3 px-4 bg-slate-50 font-bold text-slate-600">비례율</th><td className="py-3 px-4">{d.ratio ? `${(d.ratio * 100).toFixed(2)}%` : "미공개"} <span className="text-[11px] text-slate-400">({d.ratioSource})</span></td></tr>
                  <tr><th className="py-3 px-4 bg-slate-50 font-bold text-slate-600">투자 유의</th><td className="py-3 px-4 leading-relaxed">조합원 지위양도 제한(도시정비법 제39조), 재건축초과이익 환수 대상(⑥ 개략 산정 참조), 부담금은 준공 후 부과 시점 조합원이 납부 [확인필요]</td></tr>
                </tbody></table>
              </div>
            </div>
          </div>
          {/* 정비사업 공식 현황 (서울시 도시정비사업 통계) */}
          {(() => {
            const P = projOf(d);
            const pIdx = stageIdxOf(P);
            const fmtD = (v) => (v ? v.replace(/-/g, ".") : "—");
            return (
              <div data-testid="sec-official" className="mt-8">
                <h4 className="text-sm font-bold text-slate-800 mb-1">⑤-1 정비사업 공식 현황 — {d.name}</h4>
                <p className="text-[11px] text-slate-500 mb-3">출처: 서울특별시 도시정비사업 통계(서울 열린데이터광장 OA-22856, 분기 갱신) · {projText}</p>
                {!P ? (
                  <p className="text-xs text-slate-500 bg-slate-50 border border-slate-100 rounded-lg p-3" data-testid="official-none">
                    {proj.kind === "loading" ? "불러오는 중…" : d.isCustom ? "이 단지는 서울시 정비사업 통계에서 매칭되는 구역을 찾지 못했습니다(정비구역 미지정·리모델링·타 시도 등). 단계는 추가 시 입력값을 사용합니다." : "공식 현황을 불러오지 못했습니다."}
                  </p>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
                      <table className="w-full text-xs text-left" data-testid="official-table"><tbody className="divide-y divide-slate-200">
                        <tr><th className="py-2.5 px-4 bg-slate-50 font-bold text-slate-600 w-1/3">구역명</th><td className="py-2.5 px-4">{P.n} <span className="text-[11px] text-slate-400">({P.gu} {P.j} · {P.t} · {P.pp})</span></td></tr>
                        <tr><th className="py-2.5 px-4 bg-slate-50 font-bold text-slate-600">공식 추진단계</th><td className="py-2.5 px-4"><b className="text-[#0071e3]" data-testid="official-stage">{P.s}</b>{pIdx != null && <span className="text-slate-500"> → 앱 단계 '{STAGES[pIdx]}'</span>}</td></tr>
                        <tr><th className="py-2.5 px-4 bg-slate-50 font-bold text-slate-600">기존 → 건립 세대</th><td className="py-2.5 px-4">{P.h0 ? P.h0.toLocaleString() : "—"} → {P.h1 ? P.h1.toLocaleString() : "—"}세대{P.h1s ? ` (분양 ${P.h1s.toLocaleString()} · 임대 ${(P.h1r || 0).toLocaleString()})` : ""}</td></tr>
                        {d.unionDate || P.d_union ? <tr><th className="py-2.5 px-4 bg-slate-50 font-bold text-slate-600">재초환 개시시점</th><td className="py-2.5 px-4">조합설립인가일 {fmtD(P.d_union || d.unionDate)} (입주 10년 초과 시 입주일로부터 10년 전) — ⑥ 산정에 반영</td></tr> : null}
                      </tbody></table>
                      {pIdx != null && pIdx !== d.stageIdx && (
                        <p className="text-[11px] leading-relaxed p-3 border-t border-slate-100 bg-amber-50 text-amber-800" data-testid="official-lag">
                          {pIdx < d.stageIdx
                            ? `※ 앱은 '${STAGES[d.stageIdx]}' 단계로 계산합니다. 통계는 분기 갱신이라 최근 인가(${d.stageNote})가 아직 반영되지 않은 것으로 보입니다 — 인가 고시로 확인.`
                            : `※ 통계상 단계('${STAGES[pIdx]}')가 앱 설정('${STAGES[d.stageIdx]}')보다 앞서 있습니다. 단지 정보를 갱신하거나 [확인필요].`}
                        </p>
                      )}
                    </div>
                    <div className="overflow-x-auto rounded-xl border border-slate-200">
                      <table className="w-full text-xs" data-testid="official-dates"><thead className="bg-slate-50 text-slate-600"><tr><th className="p-2.5 text-left">절차</th><th className="p-2.5 text-right">인가·승인일</th></tr></thead>
                        <tbody className="divide-y divide-slate-100">
                          {DATE_ROWS.map(([k, l]) => (
                            <tr key={k} className={P[k] ? "" : "text-slate-300"}><td className="p-2.5">{l}</td><td className="p-2.5 text-right font-semibold">{fmtD(P[k])}{k === "d_impl" && P.d_impl2 && P.d_impl2 !== P.d_impl ? ` (변경 ${fmtD(P.d_impl2)})` : ""}{k === "d_mgmt" && P.d_mgmt2 && P.d_mgmt2 !== P.d_mgmt ? ` (변경 ${fmtD(P.d_mgmt2)})` : ""}</td></tr>
                          ))}
                        </tbody></table>
                    </div>
                  </div>
                )}
                <p className="text-[11px] text-slate-400 mt-2">이용조건: 해당 데이터셋은 '공공저작물 자유이용 허락표시 적용 안함'으로 표시되어 있어 학술 과제 범위에서 출처를 밝혀 인용합니다 [확인필요]. 시공사는 통계 항목에 없어 언론 보도·조합 공지로 별도 확인한 값입니다.</p>
              </div>
            );
          })()}
          {/* 재초환 개략 산정 (근거 섹션 하위) */}
          <div data-testid="sec-levy" className="mt-8">
          <h4 className="text-sm font-bold text-slate-800 mb-1">⑥ 재건축부담금(재초환) 개략 산정 — {d.name}</h4>
          <p className="text-[11px] text-slate-500 mb-3">재건축초과이익 환수에 관한 법률(2024.3.27 시행 개정) 구조를 대표 평형 조합원 1인 기준으로 단순화 · 단위 억원 · 현재 가정 적용</p>
          {(() => { const L = d.levyCalc; return (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-xs" data-testid="levy-table"><tbody className="divide-y divide-slate-100">
                  <tr><td className="p-2.5">종료시점 주택가액 (입주시 신축가치 {fmtMoney(d.VT)} × 현실화율 {fmtPct(L.rp, 0)})</td><td className="p-2.5 text-right font-semibold">{fmtMoney(L.endVal)}</td></tr>
                  <tr><td className="p-2.5">− 개발비용 1인당 ≈ 분담금 (환급이면 +)</td><td className="p-2.5 text-right">{fmtSigned(-d.share)}</td></tr>
                  <tr><td className="p-2.5">− 개시시점 주택가액 ({L.tStart < 0 ? `${(-L.tStart).toFixed(1)}년 전` : `${L.tStart.toFixed(1)}년 후`}, {fmtYM(L.tStart)} · 현재 시세 {fmtVal(d.buy)} × 현실화율 환산)</td><td className="p-2.5 text-right">−{fmtMoney(L.startVal)}</td></tr>
                  <tr><td className="p-2.5">− 정상주택가격상승분 (연 {fmtPct(L.n, 1)} × {L.period.toFixed(1)}년)</td><td className="p-2.5 text-right">−{fmtMoney(L.normal)}</td></tr>
                  <tr className="bg-indigo-50/50 font-bold text-[#0071e3]"><td className="p-2.5">= 1인당 초과이익</td><td className="p-2.5 text-right">{fmtMoney(L.excess)}</td></tr>
                  <tr><td className="p-2.5">부담금 (8천만원 면제, 5천만원 구간별 10~50%)</td><td className="p-2.5 text-right">{fmtMoney(L.gross)}</td></tr>
                  <tr><td className="p-2.5">× (1 − 장기보유 감면 {fmtPct(L.relief, 0)}) {levyP.oneHouse ? "" : "— 감면 미적용"}</td><td className="p-2.5 text-right font-bold text-rose-600" data-testid="levy-result">{fmtMoney(L.levy)}</td></tr>
                </tbody></table>
              </div>
              <div className="space-y-3">
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-xs"><thead className="bg-slate-50 text-slate-600"><tr><th className="p-2 text-left">1인당 초과이익</th><th className="p-2 text-right">부과율</th><th className="p-2 text-right">누적 기본액</th></tr></thead>
                    <tbody className="divide-y divide-slate-100">
                      {[["8천만원 이하", "면제", "-"], ["8천만~1.3억", "10%", "0"], ["1.3억~1.8억", "20%", "500만"], ["1.8억~2.3억", "30%", "1,500만"], ["2.3억~2.8억", "40%", "3,000만"], ["2.8억 초과", "50%", "5,000만"]].map(([a, b, c2]) => (
                        <tr key={a}><td className="p-2">{a}</td><td className="p-2 text-right">{b}</td><td className="p-2 text-right">{c2}</td></tr>))}
                    </tbody></table>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed bg-slate-50 rounded-lg p-3 border border-slate-100">
                  · 개발비용 ≈ 분담금: 일반분양 수입으로 충당된 사업비는 비례율 산식상 1인당 '−분담금'으로 상쇄되므로 단순화<br />
                  · 실제 산정은 조합원 전체 평균, 준공 시점 한국부동산원 조사가격, 법령상 인정 개발비용으로 하므로 본 값과 크게 다를 수 있음 [확인필요]<br />
                  · 참고: 서울 46개 단지 예상 부담금 1인당 평균 약 1.2억, 반포3주구 약 3.2억, 한강맨션 약 6.8억(2026.8 기준 국회의원실 공개 자료, 언론 보도)<br />
                  · 현행 제도 유지 중이며 폐지 법안은 국회 계류 상태(2026.9 보도 기준) — 제도 변경 시 결과 달라짐
                </p>
              </div>
            </div>
          ); })()}
          </div>
        </section>

        </>}
        {tab === "guide" && <>
        {/* ===================== 06 이용 방법 ===================== */}
        <section id="guide" className="bg-white rounded-[28px] p-6 sm:p-10">
          <h2 className="text-[28px] sm:text-[34px] leading-tight font-bold text-slate-900 mt-0.5 mb-6">이용 방법</h2>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-5">
            {[
              ["가정 조정", "‘전체 일괄’ 또는 ‘단지별 개별’로 신축 시세·기간·상승률을 바꿉니다. 총투자금 기준(자체/민간)도 전환할 수 있습니다."],
              ["순위 확인", "연환산 수익률(IRR) 또는 사업단계 위험을 뺀 위험조정 초과수익 기준으로 순위를 봅니다."],
              ["단계·민감도", "단계별 기대가격 경로와 토네이도·히트맵으로 결과를 좌우하는 변수를 확인합니다."],
              ["근거 확인", "비교 신축단지 실거래(건수·최근 거래일)와 분담금 출처를 근거 데이터 탭에서 확인합니다."],
            ].map(([t, desc], i) => (
              <div key={t} className="p-5 rounded-xl border border-slate-100 bg-slate-50/60">
                <span className="w-7 h-7 rounded-full bg-[#0071e3] text-white flex items-center justify-center font-bold text-xs mb-3">{i + 1}</span>
                <h3 className="font-bold text-slate-800 text-sm mb-1.5">{t}</h3>
                <p className="text-xs text-slate-600 leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </section>

        </>}
        <footer className="pt-8 border-t border-slate-300 text-[12px] text-slate-500 space-y-1.5 leading-relaxed">
          <p className="font-semibold text-slate-500">※ 고지 및 데이터 출처</p>
          <p>• 본 분석은 학술 과제용 추정치이며 투자 권유가 아닙니다.</p>
          <p>• 신축 시세·사업기간·상승률·단계 프리미엄·취득·보유비용은 가정값이며, 조정한 값에 따라 결과가 달라집니다. 양도세·대출이자는 미반영.</p>
          <p>• 실거래: {TRADE_SOURCE}, {periodText}</p>
          <p>• 사업 정보·분담금: 서울시 정비계획 결정 고시, 구청 사업시행계획인가 고시, 조합 발표</p>
          <p>• 정비사업 추진단계·인가일·세대수: 서울특별시 도시정비사업 통계(서울 열린데이터광장 OA-22856), {projText}</p>
          <p>• 민간 분석 현재가치·소요시간·총투자금: {PRIVATE_SOURCE}</p>
        </footer>
      </main>
    </div>
  );
}
