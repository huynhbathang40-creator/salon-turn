import { useEffect, useMemo, useState } from "react";
import { Search, X, Minus, Plus, ChevronLeft, ChevronRight, ClipboardList, Check, MapPin } from "lucide-react";
import { useDrawers, findCode } from "./drawers.js";
import Swatch from "./Swatch.jsx";
import { inSalon, stockOf, qtyOf, lowTypes, countedAt, setQty, matchScore, TYPES, LOW } from "./colors.js";

// Stock tab: how many bottles (gel, regular) and jars (dip) the salon has of each color it carries.
// A count of 0 makes that type "out"; LOW or less shows "Low"; both go on the Out of stock list.

const FILTERS = [["all", "All"], ["low", "Low"], ["out", "Out"], ["new", "Not counted"]];
const SORTS = [["num", "Number"], ["name", "Name A → Z"]];
const UNIT = { gel: "bottles", reg: "bottles", dip: "jars" };

function codeParts(c) {
  const m = String(c.c || "").toUpperCase().match(/^([A-Z]*)\s*0*(\d+)/);
  return m ? [m[1], parseInt(m[2], 10)] : null;
}
function byNumber(a, b) {
  const x = codeParts(a), y = codeParts(b);
  if (!x || !y) return x ? -1 : y ? 1 : a.n.localeCompare(b.n);
  return x[0].localeCompare(y[0]) || x[1] - y[1];
}
const carried = (c) => TYPES.filter(([t]) => stockOf(c)[t] !== 0);
const outTypes = (c) => TYPES.filter(([t]) => stockOf(c)[t] === 2);
const notCounted = (c) => carried(c).some(([t]) => qtyOf(c, t) == null);
function ago(iso) {
  if (!iso) return "never counted";
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  return d <= 0 ? "counted today" : d === 1 ? "counted yesterday" : `counted ${d} days ago`;
}

// one type's count: − [n] +. Tap the number to type it.
function Counter({ c, t, label, big = false, onMessage }) {
  const st = stockOf(c)[t];
  const n = qtyOf(c, t);
  const [text, setText] = useState(n == null ? "" : String(n));
  useEffect(() => { setText(n == null ? "" : String(n)); }, [n]);
  if (st === 0) {
    return (
      <div className={`flex flex-col items-center ${big ? "w-24" : "w-[92px]"}`}>
        {!big && <span className="text-[10px] font-bold text-slate-400 uppercase">{label}</span>}
        <span className={`${big ? "h-14" : "h-9"} flex items-center text-xs text-slate-400`}>not carried</span>
      </div>
    );
  }
  const save = (v) => setQty([c], { [t]: v }).catch((e) => onMessage?.(e.message));
  // empty box (or "?") = count unknown, no need to buy: stays in the salon, not on Out of stock
  const commit = () => {
    const v = parseInt(text, 10);
    if (Number.isNaN(v)) { if (n != null || st === 2) save(-1); return; }
    if (v !== n) save(Math.max(0, Math.min(999, v)));
  };
  const low = st === 1 && n != null && n <= LOW;
  const tone = st === 2 ? "border-rose-300 bg-rose-50 text-rose-700" : low ? "border-amber-300 bg-amber-50 text-amber-800" : n == null ? "border-dashed border-slate-300 bg-white text-slate-400" : "border-emerald-300 bg-emerald-50 text-emerald-800";
  const btn = big ? "w-14 h-14" : "w-8 h-9";
  return (
    <div className={`flex flex-col items-center ${big ? "" : "w-[92px]"}`}>
      {!big && <span className={`text-[10px] font-bold uppercase ${st === 2 ? "text-rose-600" : low ? "text-amber-700" : "text-brand-softSlate"}`}>
        {label}{st === 2 ? " · out" : low ? " · low" : ""}
      </span>}
      <div className="flex items-center gap-1">
        <button aria-label={`${label} minus 1`} title={n === 0 || st === 2 ? "Set to ? (don't need to buy)" : undefined} onClick={() => save(n ? n - 1 : -1)} disabled={n == null && st !== 2} className={`${btn} rounded-lg border border-brand-borderLight bg-white flex items-center justify-center disabled:opacity-30`}>
          <Minus size={big ? 24 : 16} />
        </button>
        <input
          value={text}
          inputMode="numeric"
          onChange={(e) => setText(e.target.value.replace(/[^\d?]/g, "").replace(/\?.*/, "").slice(0, 3))}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          onFocus={(e) => e.currentTarget.select()}
          placeholder="?"
          aria-label={`${label} count`}
          className={`${big ? "w-20 h-14 text-3xl" : "w-9 h-9 text-base"} rounded-lg border text-center font-black focus:outline-none focus:ring-2 focus:ring-brand-gold/50 ${tone}`}
        />
        <button aria-label={`${label} plus 1`} onClick={() => save((n || 0) + 1)} className={`${btn} rounded-lg border border-brand-borderLight bg-white flex items-center justify-center`}>
          <Plus size={big ? 24 : 16} />
        </button>
      </div>
    </div>
  );
}

// count the shelf one color at a time, in the order of the list
function CountMode({ list, onClose, onMessage }) {
  const [i, setI] = useState(0);
  const c = list[Math.min(i, list.length - 1)];
  useEffect(() => {
    const k = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  if (!c) return null;
  // "Next" also stamps today's date on what's shown, so a color that was already right counts as checked
  async function next() {
    const ch = {};
    for (const [t] of carried(c)) { const n = qtyOf(c, t); if (n != null) ch[t] = n; }
    if (Object.keys(ch).length) setQty([c], ch).catch((e) => onMessage?.(e.message));
    if (i + 1 >= list.length) { onMessage?.("Count finished."); onClose(); } else setI(i + 1);
  }
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40" onClick={onClose}>
      <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 space-y-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <p className="text-sm font-bold text-brand-softSlate">Counting {i + 1} of {list.length}</p>
          <button onClick={onClose} aria-label="Close" className="w-9 h-9 rounded-full bg-brand-warmIvory flex items-center justify-center"><X size={18} /></button>
        </div>
        <div className="h-1.5 rounded-full bg-brand-warmIvory overflow-hidden"><div className="h-full bg-brand-charcoal" style={{ width: `${((i + 1) / list.length) * 100}%` }} /></div>
        <div className="flex items-center gap-4">
          <Swatch hex={c.h} size={72} finish={c.g} />
          <div className="min-w-0">
            <p className="text-2xl font-black text-brand-charcoal">{c.b}{c.c ? " #" + c.c : ""}</p>
            <p className="text-base text-brand-softSlate truncate">{c.n}</p>
            <p className="text-xs text-brand-softSlate">{ago(countedAt(c))}</p>
          </div>
        </div>
        <div className="space-y-3">
          {TYPES.map(([t, label]) => (
            <div key={t} className="flex items-center justify-between">
              <span className="text-base font-bold text-brand-charcoal">{label} <span className="text-xs font-normal text-brand-softSlate">({UNIT[t]})</span>
                {stockOf(c)[t] === 2 && <span className="block text-xs font-bold text-rose-600">out</span>}
                {lowTypes(c).some(([x]) => x === t) && <span className="block text-xs font-bold text-amber-700">low</span>}
              </span>
              <Counter c={c} t={t} label={label} big onMessage={onMessage} />
            </div>
          ))}
        </div>
        <div className="flex gap-2">
          <button onClick={() => setI(Math.max(0, i - 1))} disabled={i === 0} className="h-14 px-4 rounded-2xl border border-brand-borderLight font-bold flex items-center gap-1 disabled:opacity-30"><ChevronLeft size={20} /> Back</button>
          <button onClick={next} className="flex-1 h-14 rounded-2xl bg-brand-charcoal text-white text-lg font-bold flex items-center justify-center gap-1.5">
            {i + 1 >= list.length ? <><Check size={20} /> Done</> : <>Next <ChevronRight size={20} /></>}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function StockView({ colors, onMessage, onFindInDrawer }) {
  useDrawers(); // keeps the drawer buttons current
  const [query, setQuery] = useState("");
  const [brand, setBrand] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState("num");
  const [limit, setLimit] = useState(40);
  const [counting, setCounting] = useState(null); // the list being counted (kept as it was when counting started)
  useEffect(() => setLimit(40), [query, brand, filter, sort]);

  const mine = useMemo(() => colors.filter(inSalon), [colors]);
  const brands = useMemo(() => [...new Set(mine.map((c) => c.b))], [mine]);

  // totals per brand (the selected one, or all)
  const summary = useMemo(() => {
    const rows = new Map();
    for (const c of mine) {
      if (brand && c.b !== brand) continue;
      const r = rows.get(c.b) || { b: c.b, colors: 0, gel: 0, reg: 0, dip: 0, low: 0, out: 0, todo: 0 };
      r.colors++;
      for (const [t] of TYPES) r[t] += qtyOf(c, t) || 0;
      if (lowTypes(c).length) r.low++;
      if (outTypes(c).length) r.out++;
      if (notCounted(c)) r.todo++;
      rows.set(c.b, r);
    }
    return [...rows.values()];
  }, [mine, brand]);

  const list = useMemo(() => {
    const out = [];
    for (const c of mine) {
      if (brand && c.b !== brand) continue;
      if (filter === "low" && !lowTypes(c).length) continue;
      if (filter === "out" && !outTypes(c).length) continue;
      if (filter === "new" && !notCounted(c)) continue;
      if (query.trim() && matchScore(c, query) < 60) continue;
      out.push(c);
    }
    out.sort(sort === "name" ? (a, b) => a.n.localeCompare(b.n) || a.b.localeCompare(b.b) : (a, b) => a.b.localeCompare(b.b) || byNumber(a, b));
    return out;
  }, [mine, brand, filter, query, sort]);

  if (!mine.length) {
    return <p className="text-sm text-brand-softSlate py-10 text-center">No colors are marked as in the salon yet. Mark them in Colors first.</p>;
  }

  return (
    <div className="space-y-3">
      {/* totals */}
      <div className="rounded-2xl border border-brand-borderLight bg-white overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-brand-warmIvory text-[11px] uppercase text-brand-softSlate">
            <tr><th className="text-left px-3 py-2">Brand</th><th className="px-1">Gel</th><th className="px-1">Reg</th><th className="px-1">Dip</th><th className="px-1">Low</th><th className="px-1">Out</th></tr>
          </thead>
          <tbody className="divide-y divide-brand-borderLight">
            {summary.map((r) => (
              <tr key={r.b}>
                <td className="px-3 py-2"><b>{r.b}</b> <span className="text-xs text-brand-softSlate">{r.colors}{r.todo ? ` · ${r.todo} not counted` : ""}</span></td>
                <td className="text-center font-bold">{r.gel}</td>
                <td className="text-center font-bold">{r.reg}</td>
                <td className="text-center font-bold">{r.dip}</td>
                <td className="text-center font-bold text-amber-700">{r.low || ""}</td>
                <td className="text-center font-bold text-rose-600">{r.out || ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="px-3 py-1.5 text-[11px] text-brand-softSlate border-t border-brand-borderLight">Gel / Reg = bottles, Dip = jars. {LOW} or less = Low. 0 = Out (to buy). ? = not sure / don't need to buy: tap − at 0, or clear the box.</p>
      </div>

      {/* search + filters */}
      <div className="relative">
        <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a color (name or number)…" className="w-full h-11 pl-10 pr-9 rounded-xl border border-brand-borderLight bg-white text-base focus:outline-none focus:border-brand-gold" />
        {query && <button onClick={() => setQuery("")} aria-label="Clear" className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center text-slate-400"><X size={16} /></button>}
      </div>
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
        {["", ...brands].map((b) => (
          <button key={b || "all"} onClick={() => setBrand(b)} className={`h-9 px-3 rounded-full text-sm font-bold whitespace-nowrap border ${brand === b ? "bg-brand-charcoal text-white border-brand-charcoal" : "bg-white border-brand-borderLight text-brand-charcoal"}`}>{b || "All brands"}</button>
        ))}
      </div>
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        {FILTERS.map(([k, l]) => (
          <button key={k} onClick={() => setFilter(k)} className={`h-8 px-3 rounded-full text-xs font-bold whitespace-nowrap border ${filter === k ? "bg-brand-charcoal text-white border-brand-charcoal" : "bg-white border-brand-borderLight text-brand-softSlate"}`}>{l}</button>
        ))}
        <select value={sort} onChange={(e) => setSort(e.target.value)} className="ml-auto h-8 px-2 rounded-lg border border-brand-borderLight bg-white text-xs font-bold">
          {SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>

      <button onClick={() => setCounting(list)} disabled={!list.length} className="w-full h-12 rounded-2xl bg-brand-charcoal text-white font-bold flex items-center justify-center gap-2 disabled:opacity-40">
        <ClipboardList size={20} /> Count the shelf ({list.length} {list.length === 1 ? "color" : "colors"})
      </button>

      {/* list */}
      {!list.length && <p className="text-sm text-brand-softSlate text-center py-6">Nothing here.</p>}
      <ul className="bg-white rounded-2xl border border-brand-borderLight divide-y divide-brand-borderLight">
        {list.slice(0, limit).map((c) => (
          <li key={c.key} className="px-3 py-2.5 space-y-2">
            <div className="flex items-center gap-2.5">
              <Swatch hex={c.h} size={28} finish={c.g} />
              <span className="flex-1 min-w-0 text-sm truncate"><b className="text-brand-charcoal">{c.b}{c.c ? " #" + c.c : ""}</b> <span className="text-brand-softSlate">{c.n}</span></span>
              <span className="text-[10px] text-brand-softSlate shrink-0">{ago(countedAt(c))}</span>
            </div>
            {c.c && onFindInDrawer && (() => {
              const where = [...new Set(findCode(c.c, c.b).map((s) => s.drawer))];
              return where.length > 0 && (
                <button onClick={() => onFindInDrawer(c.c)} className="h-9 px-3 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 text-sm font-bold inline-flex items-center gap-1.5">
                  <MapPin size={15} /> Show in drawer {where.join(", ")} <ChevronRight size={15} />
                </button>
              );
            })()}
            <div className="flex justify-between sm:justify-start sm:gap-6">
              {TYPES.map(([t, label]) => <Counter key={t} c={c} t={t} label={label} onMessage={onMessage} />)}
            </div>
          </li>
        ))}
      </ul>
      {list.length > limit && (
        <button onClick={() => setLimit(limit + 40)} className="w-full h-11 rounded-xl border border-brand-borderLight bg-white font-bold text-sm">Show more ({list.length - limit} left)</button>
      )}

      {counting && <CountMode list={counting} onClose={() => setCounting(null)} onMessage={onMessage} />}
    </div>
  );
}
