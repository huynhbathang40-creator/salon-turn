import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Search, X, Plus, Pencil, Loader2, ExternalLink, EyeOff, Trash2, Palette, Sparkles, ImagePlus, Check, Store, Bot, ArrowUpDown } from "lucide-react";
import {
  useColors, FAMILIES, FAMILY_NAMES, FINISHES, finishLabel, familyDot, familyFromHex, matchScore, colorDistance, saveColor, removeColor, inSalon, setStock, stockCount, stockOf, isOut, TYPES,
} from "./colors.js";

import Swatch from "./Swatch.jsx";
import PhotoMatch from "./PhotoMatch.jsx";
import ColorsAI from "./ColorsAI.jsx";
import SuppliesView from "./SuppliesView.jsx";
import StockView from "./StockView.jsx";
import DrawersView from "./DrawersView.jsx";
import { useDrawers, findCode } from "./drawers.js";
import { useSupplies } from "./supplies.js";

// Colors tab (manager / owner only): type a shade name or number, see the brand, number and main color.
const MAIN_BRANDS = ["DND", "OPI", "HANG", "SC", "essie"];
const PAGE = 60;

// sort choices for the list ("auto" = best match first when typing, otherwise by brand then number)
const SORTS = [
  ["auto", "Best match"],
  ["num-asc", "Number: low → high"],
  ["num-desc", "Number: high → low"],
  ["name-asc", "Name: A → Z"],
  ["name-desc", "Name: Z → A"],
];
const SORT_KEY = "salon-turn-colors-sort";
// number part of a code for sorting: "N25" -> ["N", 25], "607" -> ["", 607]; no code sorts last
function codeParts(c) {
  const m = String(c.c || "").toUpperCase().match(/^([A-Z]*)\s*0*(\d+)/);
  return m ? [m[1], parseInt(m[2], 10)] : null;
}
function byNumber(a, b) {
  const x = codeParts(a), y = codeParts(b);
  if (!x || !y) return x ? -1 : y ? 1 : 0;
  return x[0].localeCompare(y[0]) || x[1] - y[1];
}

const codeText = (c) => (c.c ? "#" + c.c : "");
const lineText = (c) => {
  if (c.b !== "OPI" || !c.l) return c.l || "";
  const names = { NL: "Lacquer", GC: "Gel", DP: "Dip", IS: "Infinite Shine", NA: "Nature Strong", RD: "RapiDry" };
  return c.l.split(" / ").map((x) => names[x] || x).join(" · ");
};

export default function ColorsView({ onMessage }) {
  const { colors, loadError } = useColors();
  useDrawers(); // so the drawer shown on each row stays current
  const [query, setQuery] = useState("");
  const q = useDeferredValue(query);
  const [brand, setBrand] = useState("");
  const [family, setFamily] = useState("");
  const [sparkleOnly, setSparkleOnly] = useState(false);
  const [outOnly, setOutOnly] = useState(false);
  const [jump, setJump] = useState(null); // color to find when Stock sends you to Drawers
  const [view, setViewState] = useState(() => { try { return localStorage.getItem("salon-turn-colors-view") || "colors"; } catch { return "colors"; } });
  const setView = (v) => { setViewState(v); try { localStorage.setItem("salon-turn-colors-view", v); } catch { /* ignore */ } };
  const supplies = useSupplies();
  const [pinned, setPinned] = useState(() => new Map()); // key -> section it had before being changed here
  const [sort, setSortState] = useState(() => { try { return localStorage.getItem(SORT_KEY) || "auto"; } catch { return "auto"; } });
  const setSort = (v) => { setSortState(v); try { localStorage.setItem(SORT_KEY, v); } catch { /* ignore */ } };
  const [bulkOpen, setBulkOpen] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [limitOut, setLimitOut] = useState(20);
  const [open, setOpen] = useState(null); // shade shown in the detail popup
  const [editing, setEditing] = useState(null); // { color } or { color: null } for a new shade
  const [photoOpen, setPhotoOpen] = useState(false); // "Match from photo" panel
  const [aiOpen, setAiOpen] = useState(false); // AI helper panel
  useEffect(() => { setLimit(PAGE); setLimitOut(20); setPinned(new Map()); }, [q, brand, family, sparkleOnly, outOnly, sort]);

  const brands = useMemo(() => {
    const set = new Set(MAIN_BRANDS);
    (colors || []).forEach((c) => set.add(c.b));
    return [...set];
  }, [colors]);
  const brandCount = useMemo(() => {
    const m = {};
    (colors || []).forEach((c) => { m[c.b] = (m[c.b] || 0) + 1; });
    return m;
  }, [colors]);

  const results = useMemo(() => {
    if (!colors) return [];
    const list = [];
    for (const c of colors) {
      if (brand && c.b !== brand) continue;
      if (family && c.f !== family) continue;
      if (sparkleOnly && !c.g) continue;
      if (outOnly && !isOut(c)) continue;
      const s = matchScore(c, q);
      if (s > 0) list.push([s, c]);
    }
    const name = (a, b) => a.n.localeCompare(b.n, undefined, { sensitivity: "base", numeric: true });
    const cmp = {
      "num-asc": (a, b) => a[1].b.localeCompare(b[1].b) || byNumber(a[1], b[1]) || name(a[1], b[1]),
      "num-desc": (a, b) => a[1].b.localeCompare(b[1].b) || byNumber(b[1], a[1]) || name(a[1], b[1]),
      "name-asc": (a, b) => name(a[1], b[1]) || a[1].b.localeCompare(b[1].b),
      "name-desc": (a, b) => name(b[1], a[1]) || a[1].b.localeCompare(b[1].b),
    }[sort];
    if (cmp) list.sort(cmp);
    else if (q.trim()) list.sort((a, b) => b[0] - a[0] || name(a[1], b[1]));
    else list.sort((a, b) => a[1].b.localeCompare(b[1].b) || byNumber(a[1], b[1]) || name(a[1], b[1]));
    return list.map(([, c]) => c);
  }, [colors, q, brand, family, sparkleOnly, outOnly, sort]);
  const hasStock = stockCount() > 0;
  // a color changed from the list keeps its place until the search or filters change,
  // so the row doesn't jump away while you tap G, R, D one after the other
  const placed = (c) => (pinned.has(c.key) ? pinned.get(c.key) : inSalon(c));
  const inList = hasStock ? results.filter(placed) : results;
  const outList = hasStock ? results.filter((c) => !placed(c)) : [];

  const filtered = Boolean(q.trim() || brand || family || sparkleOnly || outOnly);
  const change = (list, ch) => setStock(list, ch).catch((e) => onMessage?.(e.message));
  // tap on a row's G / R / D. First tap on a color the salon doesn't carry at all marks all three as "have"
  // (the salon usually carries a shade in every type); after that each letter changes on its own.
  function rowChange(c, ch) {
    const was = inSalon(c); // read before the change below updates it
    if (!pinned.has(c.key)) setPinned((m) => (m.has(c.key) ? m : new Map(m).set(c.key, was)));
    if (!was) {
      change([c], { gel: 1, reg: 1, dip: 1 });
      onMessage?.(`${c.n}: Gel, Regular and Dip marked. Tap a letter to change one.`);
    } else change([c], ch);
  }
  // nothing typed matches exactly: say so, and the list below is the closest guesses (best first)
  const typoOnly = sort === "auto" && q.trim() && results.length > 0 && matchScore(results[0], q) < 85;

  if (!colors) {
    return (
      <div className="py-20 flex justify-center text-brand-softSlate">
        <Loader2 className="animate-spin" />
      </div>
    );
  }

  const needCount = supplies.filter((x) => x.status > 0).length + colors.filter(isOut).length;
  const switcher = (
    <div className="flex bg-brand-warmIvory border border-brand-borderLight rounded-xl p-1">
      {[["colors", "Colors"], ["stock", "Stock"], ["drawers", "Drawers"], ["supplies", "Out of stock"]].map(([k, l]) => (
        <button key={k} onClick={() => setView(k)} className={`flex-1 h-10 px-1 rounded-lg text-[13px] sm:text-sm font-bold whitespace-nowrap flex items-center justify-center gap-1 ${view === k ? "bg-white text-brand-charcoal shadow-sm" : "text-brand-softSlate"}`}>
          {l}
          {k === "supplies" && needCount > 0 && <span className="min-w-5 h-5 px-1 rounded-full bg-rose-600 text-white text-[11px] font-black flex items-center justify-center">{needCount}</span>}
        </button>
      ))}
    </div>
  );
  if (view === "stock") {
    return (
      <div className="max-w-3xl mx-auto space-y-4">
        {switcher}
        <StockView colors={colors} onMessage={onMessage} onFindInDrawer={(code) => { setJump({ code, n: Date.now() }); setView("drawers"); window.scrollTo({ top: 0 }); }} />
      </div>
    );
  }
  if (view === "drawers") {
    return (
      <div className="max-w-3xl md:max-w-5xl mx-auto space-y-4">
        {switcher}
        <DrawersView colors={colors} onMessage={onMessage} jump={jump} />
      </div>
    );
  }
  if (view === "supplies") {
    return (
      <div className="max-w-3xl mx-auto space-y-4">
        {switcher}
        <SuppliesView colors={colors} onMessage={onMessage} />
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-3">
      {switcher}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type a color name or number…"
            className="w-full h-12 pl-10 pr-10 rounded-xl border border-brand-borderLight bg-white text-base text-brand-charcoal focus:outline-none focus:border-brand-gold"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
          />
          {query && (
            <button onClick={() => setQuery("")} className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-slate-400" aria-label="Clear">
              <X size={18} />
            </button>
          )}
        </div>
        <button
          onClick={() => setAiOpen(true)}
          className="h-12 px-3 rounded-xl border border-brand-borderLight bg-white text-brand-charcoal text-sm font-bold flex items-center gap-1.5 shrink-0"
          aria-label="Colors AI"
        >
          <Bot size={18} /> <span className="hidden sm:inline">AI</span>
        </button>
        <button
          onClick={() => setPhotoOpen(true)}
          className="h-12 px-3 rounded-xl border border-brand-borderLight bg-white text-brand-charcoal text-sm font-bold flex items-center gap-1.5 shrink-0"
          aria-label="Match from photo"
        >
          <ImagePlus size={18} /> <span className="hidden sm:inline">From photo</span>
        </button>
        <button
          onClick={() => setEditing({ color: null, initial: { b: brand || "", n: query.trim() } })}
          className="h-12 px-3 rounded-xl bg-brand-charcoal text-white text-sm font-bold flex items-center gap-1.5 shrink-0"
        >
          <Plus size={18} /> <span className="hidden sm:inline">Add color</span>
        </button>
      </div>

      <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 pb-0.5">
        {["", ...brands].map((b) => (
          <button
            key={b || "all"}
            onClick={() => setBrand(b)}
            className={`px-3 h-9 rounded-full text-sm font-semibold whitespace-nowrap border transition ${brand === b ? "bg-brand-charcoal text-white border-brand-charcoal" : "bg-white text-brand-softSlate border-brand-borderLight"}`}
          >
            {b || "All brands"}
            {b && <span className="ml-1 opacity-60 text-xs">{brandCount[b] || 0}</span>}
          </button>
        ))}
      </div>

      <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 sm:flex-wrap pb-0.5">
        <button
          onClick={() => setSparkleOnly((v) => !v)}
          className={`pl-1.5 pr-3 h-9 rounded-full text-sm font-semibold whitespace-nowrap border flex items-center gap-1.5 transition ${sparkleOnly ? "bg-brand-lightGold border-brand-gold text-brand-charcoal" : "bg-white text-brand-softSlate border-brand-borderLight"}`}
        >
          <Swatch hex="c9a54a" size={20} finish="glitter" />
          Sparkle
        </button>
        <button
          onClick={() => setView("supplies")}
          className={`px-3 h-9 rounded-full text-sm font-semibold whitespace-nowrap border flex items-center gap-1.5 transition bg-white text-rose-600 border-rose-200`}
        >
          <span className="w-4 h-4 rounded-[5px] text-[10px] font-black flex items-center justify-center bg-rose-600 text-white">!</span>
          Out of stock
        </button>
        {FAMILIES.map(([f, dot]) => (
          <button
            key={f}
            onClick={() => setFamily(family === f ? "" : f)}
            className={`pl-1.5 pr-3 h-9 rounded-full text-sm font-semibold whitespace-nowrap border flex items-center gap-1.5 transition ${family === f ? "bg-brand-lightGold border-brand-gold text-brand-charcoal" : "bg-white text-brand-softSlate border-brand-borderLight"}`}
          >
            <span className="w-5 h-5 rounded-full border border-black/10" style={{ background: dot }} />
            {f}
          </button>
        ))}
      </div>

      {loadError && <p className="text-xs text-amber-600">Could not load the newest saved colors. Showing what this device has.</p>}

      {(brand === "HANG" || brand === "SC") && !brandCount[brand] && (
        <div className="rounded-xl border border-dashed border-brand-borderGold bg-brand-lightGold/50 p-4 text-sm text-brand-softSlate">
          No {brand} colors yet: {brand}'s color list is not on the internet. Tap <b>Add color</b> to add them one by one, or send Claude a photo of the {brand} color chart to add them all at once.
        </div>
      )}

      <div className="rounded-xl bg-white border border-brand-borderLight px-3 py-2 text-[11px] text-brand-softSlate flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="flex items-center gap-1"><b className="text-brand-charcoal">G</b> Gel · <b className="text-brand-charcoal">R</b> Regular · <b className="text-brand-charcoal">D</b> Dip</span>
        <span className="flex items-center gap-1"><StockChip state={1} letter="" small /> have</span>
        <span className="flex items-center gap-1"><StockChip state={2} letter="" small /> out</span>
        <span className="flex items-center gap-1"><StockChip state={0} letter="" small /> not carried</span>
        <span>· first tap marks all 3, then tap a letter to change it</span>
      </div>

      <div className="flex items-center justify-between gap-2 px-1 flex-wrap">
        <label className="h-8 pl-2 pr-1 rounded-lg border border-brand-borderLight bg-white flex items-center gap-1 text-xs font-bold text-brand-charcoal">
          <ArrowUpDown size={14} />
          <select value={sort} onChange={(e) => setSort(e.target.value)} className="bg-transparent text-xs font-bold text-brand-charcoal focus:outline-none pr-1" aria-label="Sort">
            {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <p className="text-xs text-brand-softSlate flex-1">
          {typoOnly ? <>No exact match. Closest names first — did you mean <b className="text-brand-charcoal">{results[0].n}</b>?</> : <>{results.length.toLocaleString()} colors</>}
        </p>
        {filtered && results.length > 0 && (
          <button onClick={() => setBulkOpen(true)} className="h-8 px-2.5 rounded-lg text-xs font-bold flex items-center gap-1 border bg-white text-emerald-700 border-emerald-300">
            <Check size={14} /> Set stock for all {results.length.toLocaleString()} shown
          </button>
        )}
      </div>

      {hasStock && (
        <h4 className="px-1 pt-1 text-sm font-bold text-emerald-700 flex items-center gap-1.5">
          <Store size={16} /> In salon <span className="font-semibold text-emerald-600/80">· {inList.length.toLocaleString()}</span>
        </h4>
      )}
      <ul className="bg-white rounded-2xl border border-brand-borderLight divide-y divide-brand-borderLight overflow-hidden">
        {inList.slice(0, limit).map((c) => (
          <ColorRow key={c.key} c={c} dim={false} onOpen={() => setOpen(c)} onChange={(ch) => rowChange(c, ch)} />
        ))}
        {inList.length === 0 && (
          <li className="px-4 py-8 text-center text-sm text-brand-softSlate">{hasStock ? "The salon has none of these." : "No colors found."}</li>
        )}
      </ul>
      {inList.length > limit && (
        <button onClick={() => setLimit((n) => n + PAGE * 2)} className="w-full h-11 rounded-xl border border-brand-borderLight bg-white text-sm font-semibold text-brand-softSlate">
          Show more ({(inList.length - limit).toLocaleString()} left)
        </button>
      )}

      {hasStock && outList.length > 0 && (
        <>
          <h4 className="px-1 pt-3 text-sm font-bold text-brand-softSlate flex items-center gap-1.5">
            <span className="w-4 h-4 rounded-full border-2 border-dashed border-slate-400" /> Not in salon <span className="font-semibold opacity-70">· {outList.length.toLocaleString()}</span>
          </h4>
          <ul className="bg-slate-50 rounded-2xl border border-dashed border-slate-300 divide-y divide-slate-200 overflow-hidden">
            {outList.slice(0, limitOut).map((c) => (
              <ColorRow key={c.key} c={c} dim={!inSalon(c)} onOpen={() => setOpen(c)} onChange={(ch) => rowChange(c, ch)} />
            ))}
          </ul>
          {outList.length > limitOut && (
            <button onClick={() => setLimitOut((n) => n + PAGE)} className="w-full h-11 rounded-xl border border-dashed border-slate-300 bg-white text-sm font-semibold text-brand-softSlate">
              Show more not in salon ({(outList.length - limitOut).toLocaleString()} left)
            </button>
          )}
        </>
      )}

      {bulkOpen && <BulkStock count={results.length} onClose={() => setBulkOpen(false)} onApply={async (ch) => { setBulkOpen(false); try { await setStock(results, ch); onMessage?.(`Stock updated for ${results.length} colors.`); } catch (e) { onMessage?.(e.message); } }} />}
      {aiOpen && (
        <ColorsAI
          colors={colors}
          onClose={() => setAiOpen(false)}
          onMessage={onMessage}
          onSearch={(a) => { setQuery(a.query || ""); setBrand(brands.find((b) => b.toLowerCase() === String(a.brand || "").toLowerCase()) || ""); }}
        />
      )}
      {photoOpen && <PhotoMatch colors={colors} onPick={setOpen} onClose={() => setPhotoOpen(false)} />}
      {open && (
        <ColorDetail
          color={open}
          colors={colors}
          onPick={setOpen}
          onEdit={() => { setEditing({ color: open }); setOpen(null); }}
          onChange={(ch) => change([open], ch)}
          onClose={() => setOpen(null)}
        />
      )}
      {editing && (
        <ColorEditor
          color={editing.color}
          initial={editing.initial}
          brands={brands}
          onClose={() => setEditing(null)}
          onMessage={onMessage}
        />
      )}
    </div>
  );
}

const NEXT = { 0: 1, 1: 2, 2: 0 };

// one product type of one color: green = have, red = out, dashed = not carried
function StockChip({ state, letter, small, onClick, label }) {
  const size = small ? "w-3.5 h-3.5 text-[8px] rounded-[4px]" : "w-8 h-8 text-[13px] rounded-lg";
  const look = state === 1
    ? "bg-emerald-600 text-white border-emerald-600"
    : state === 2
      ? "bg-rose-600 text-white border-rose-600"
      : "bg-white text-slate-400 border-dashed border-slate-300";
  const Tag = onClick ? "button" : "span";
  return (
    <Tag onClick={onClick} aria-label={label} className={`${size} shrink-0 border-2 font-black flex items-center justify-center ${look}`}>
      {letter}
    </Tag>
  );
}

// one color in the list. In the salon: green check. Not in the salon: faded, "Not in salon" tag.
// The G / R / D letters on the right are the stock of each product type (tap to change).
function ColorRow({ c, dim, onOpen, onChange }) {
  const st = stockOf(c);
  const has = st.gel === 1 || st.reg === 1 || st.dip === 1;
  const out = isOut(c);
  return (
    <li className="flex items-center">
      <button onClick={onOpen} className={`flex-1 min-w-0 flex items-center gap-3 pl-3 pr-1 py-2.5 text-left active:bg-brand-warmIvory ${dim ? "opacity-60" : ""}`}>
        <span className="relative shrink-0">
          <Swatch hex={c.h} finish={c.g} />
          {inSalon(c) && (
            <span className={`absolute -right-1 -bottom-1 w-[18px] h-[18px] rounded-full text-white flex items-center justify-center ring-2 ring-white ${has ? "bg-emerald-600" : "bg-rose-600"}`}>
              {has ? <Check size={12} strokeWidth={3} /> : <span className="text-[11px] font-black">!</span>}
            </span>
          )}
        </span>
        <span className="flex-1 min-w-0">
          <span className={`block font-semibold truncate ${dim ? "text-brand-softSlate" : "text-brand-charcoal"}`}>{c.n}</span>
          <span className="block text-xs text-brand-softSlate truncate">
            <b className={dim ? "" : "text-brand-charcoal"}>{c.b}</b>
            {c.c && <> · <b className={dim ? "" : "text-brand-charcoal"}>{codeText(c)}</b></>}
            {lineText(c) && lineText(c) !== c.b && <> · {lineText(c)}</>}
            {c.c && findCode(c.c, c.b).length > 0 && <> · <b className="text-amber-700">Drawer {[...new Set(findCode(c.c, c.b).map((s) => s.drawer))].join(", ")}</b></>}
          </span>
          <span className="flex items-center gap-2 mt-0.5 text-[11px] text-brand-softSlate">
            {c.f && (
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full border border-black/10" style={{ background: familyDot(c.f) }} />
                {c.f}
              </span>
            )}
            {c.g && <span className="font-bold text-brand-gold flex items-center gap-0.5"><Sparkles size={11} /> {finishLabel(c.g)}</span>}
            {out && <span className="font-bold text-rose-600">Out: {TYPES.filter(([t]) => st[t] === 2).map(([, l]) => l).join(", ")}</span>}
            {dim && <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500 bg-slate-200 rounded px-1.5 py-px">Not in salon</span>}
          </span>
        </span>
      </button>
      <span className="flex gap-1 pr-2.5 pl-1 shrink-0">
        {TYPES.map(([t, label, letter]) => (
          <StockChip
            key={t}
            state={st[t]}
            letter={letter}
            onClick={() => onChange({ [t]: NEXT[st[t]] })}
            label={`${label}: ${["not carried", "have", "out"][st[t]]} (tap to change)`}
          />
        ))}
      </span>
    </li>
  );
}

// "Set stock for all shown": choose per type, then apply to every color in the list
function BulkStock({ count, onApply, onClose }) {
  const [ch, setCh] = useState({ gel: null, reg: null, dip: null });
  const [sure, setSure] = useState(false);
  const any = TYPES.some(([t]) => ch[t] !== null);
  return (
    <Sheet onClose={onClose}>
      <div className="p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-xl font-bold text-brand-charcoal">Set stock for {count.toLocaleString()} colors</h3>
          <button onClick={onClose} className="w-9 h-9 rounded-full flex items-center justify-center text-brand-softSlate" aria-label="Close"><X size={18} /></button>
        </div>
        {TYPES.map(([t, label]) => (
          <div key={t}>
            <p className="text-sm font-bold text-brand-charcoal mb-1.5">{label}</p>
            <StockPicker value={ch[t]} allowKeep onChange={(v) => { setSure(false); setCh((o) => ({ ...o, [t]: v })); }} />
          </div>
        ))}
        <button
          disabled={!any}
          onClick={() => (sure ? onApply(ch) : setSure(true))}
          className={`w-full h-12 rounded-xl font-bold disabled:opacity-40 ${sure ? "bg-emerald-600 text-white" : "bg-brand-charcoal text-white"}`}
        >
          {sure ? `Tap again to change ${count.toLocaleString()} colors` : "Apply"}
        </button>
      </div>
    </Sheet>
  );
}

// segmented control: Have / Out / Not carried (and "No change" for bulk)
function StockPicker({ value, onChange, allowKeep }) {
  const opts = [...(allowKeep ? [[null, "No change", "bg-brand-charcoal text-white"]] : []), [1, "Have", "bg-emerald-600 text-white"], [2, "Out", "bg-rose-600 text-white"], [0, "Not carried", "bg-slate-500 text-white"]];
  return (
    <div className="flex rounded-xl border border-brand-borderLight bg-brand-warmIvory p-1 gap-1">
      {opts.map(([v, l, on]) => (
        <button key={String(v)} onClick={() => onChange(v)} className={`flex-1 h-9 rounded-lg text-xs sm:text-sm font-bold ${value === v ? on : "text-brand-softSlate"}`}>
          {l}
        </button>
      ))}
    </div>
  );
}

function Sheet({ children, onClose }) {
  useEffect(() => {
    const k = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40" onClick={onClose}>
      <div
        className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl max-h-[92dvh] overflow-y-auto shadow-xl pb-[max(1rem,env(safe-area-inset-bottom))]"
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}

function ColorDetail({ color: c, colors, onPick, onEdit, onClose, onChange }) {
  const hasStock = stockCount() > 0;
  const st = stockOf(c);
  // close colors: the salon's own bottles first, then other brands' bottles the salon doesn't have
  const [similarIn, similarOut] = useMemo(() => {
    if (!c.h) return [[], []];
    const all = colors
      .filter((x) => x.key !== c.key && x.h)
      .map((x) => [colorDistance(c.h, x.h), x])
      .sort((a, b) => a[0] - b[0])
      .map(([, x]) => x);
    if (!hasStock) return [all.filter((x) => x.b !== c.b).slice(0, 6), []];
    return [all.filter(inSalon).slice(0, 5), all.filter((x) => !inSalon(x) && x.b !== c.b).slice(0, 3)];
  }, [c, colors, hasStock]);
  return (
    <Sheet onClose={onClose}>
      <div className="relative">
        <div className="relative overflow-hidden h-28 sm:h-32 rounded-t-3xl" style={{ background: c.h ? "#" + c.h : "#eee" }}>
          {c.g && <span className={`sw-fx sw-${c.g} sw-big`} aria-hidden="true" />}
        </div>
        <button onClick={onClose} className="absolute top-3 right-3 w-9 h-9 rounded-full bg-white/90 flex items-center justify-center text-brand-charcoal" aria-label="Close">
          <X size={18} />
        </button>
      </div>
      <div className="p-5 space-y-4">
        <div>
          <h3 className="text-2xl font-bold text-brand-charcoal leading-tight">{c.n}</h3>
          <p className="mt-1 text-brand-softSlate">
            <b className="text-brand-charcoal text-lg">{c.b}</b>
            {c.c && <b className="text-brand-charcoal text-lg"> {codeText(c)}</b>}
          </p>
        </div>
        <dl className="grid grid-cols-2 gap-2 text-sm">
          <div className="rounded-xl bg-brand-warmIvory p-3">
            <dt className="text-xs text-brand-softSlate">Main color</dt>
            <dd className="font-semibold text-brand-charcoal flex items-center gap-1.5 mt-0.5">
              <span className="w-3 h-3 rounded-full border border-black/10" style={{ background: familyDot(c.f) }} />
              {c.f || "—"}
            </dd>
          </div>
          <div className="rounded-xl bg-brand-warmIvory p-3">
            <dt className="text-xs text-brand-softSlate">Line</dt>
            <dd className="font-semibold text-brand-charcoal mt-0.5">{lineText(c) || "—"}</dd>
          </div>
          {(c.g || c.t) && (
            <div className="rounded-xl bg-brand-warmIvory p-3 col-span-2">
              <dt className="text-xs text-brand-softSlate">Finish</dt>
              <dd className="font-semibold text-brand-charcoal mt-0.5 flex items-center gap-1.5">
                {c.g && <Sparkles size={15} className="text-brand-gold" />}
                {finishLabel(c.g) || <span className="capitalize">{c.t}</span>}
              </dd>
            </div>
          )}
        </dl>
        <p className="text-[11px] text-brand-softSlate">The color on screen is close but not exact: check the bottle or the color chart.</p>

        <div className="rounded-2xl border border-brand-borderLight p-3 space-y-2.5">
          <p className="text-sm font-bold text-brand-charcoal">In the salon</p>
          {TYPES.map(([t, label]) => (
            <div key={t} className="flex items-center gap-2">
              <span className="w-16 text-sm font-semibold text-brand-softSlate shrink-0">{label}</span>
              <div className="flex-1"><StockPicker value={st[t]} onChange={(v) => onChange({ [t]: v })} /></div>
            </div>
          ))}
        </div>

        {similarIn.length > 0 && (
          <div>
            <h4 className="text-sm font-bold text-brand-charcoal mb-2">{hasStock ? "Close colors the salon has" : "Close colors in other brands"}</h4>
            <ul className="space-y-1">
              {similarIn.map((x) => (
                <li key={x.key}>
                  <button onClick={() => onPick(x)} className="w-full flex items-center gap-3 px-2 py-1.5 rounded-xl text-left active:bg-brand-warmIvory">
                    <Swatch hex={x.h} size={32} finish={x.g} />
                    <span className="flex-1 min-w-0 text-sm">
                      <span className="block font-semibold text-brand-charcoal truncate">{x.n}</span>
                      <span className="block text-xs text-brand-softSlate">{x.b} {codeText(x)}</span>
                    </span>
                    {hasStock && <Check size={16} strokeWidth={3} className="text-emerald-600 shrink-0" />}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {similarOut.length > 0 && (
          <div>
            <h4 className="text-sm font-bold text-brand-softSlate mb-2">Close colors not in salon</h4>
            <ul className="space-y-1 opacity-60">
              {similarOut.map((x) => (
                <li key={x.key}>
                  <button onClick={() => onPick(x)} className="w-full flex items-center gap-3 px-2 py-1.5 rounded-xl text-left active:bg-brand-warmIvory">
                    <Swatch hex={x.h} size={32} finish={x.g} />
                    <span className="flex-1 min-w-0 text-sm">
                      <span className="block font-semibold text-brand-softSlate truncate">{x.n}</span>
                      <span className="block text-xs text-brand-softSlate">{x.b} {codeText(x)}</span>
                    </span>
                    <span className="w-4 h-4 rounded-full border-2 border-dashed border-slate-400 shrink-0" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex gap-2">
          <button onClick={onEdit} className="flex-1 h-11 rounded-xl bg-brand-charcoal text-white font-bold flex items-center justify-center gap-1.5">
            <Pencil size={16} /> Edit
          </button>
          {c.u && (
            <a href={c.u} target="_blank" rel="noreferrer" className="flex-1 h-11 rounded-xl border border-brand-borderLight text-brand-charcoal font-semibold flex items-center justify-center gap-1.5">
              <ExternalLink size={16} /> Brand site
            </a>
          )}
        </div>
      </div>
    </Sheet>
  );
}

function ColorEditor({ color, initial, brands, onClose, onMessage }) {
  const isNew = !color;
  const [brand, setBrand] = useState(color?.b || initial?.b || "");
  const [line, setLine] = useState(color?.l || "");
  const [code, setCode] = useState(color?.c || "");
  const [name, setName] = useState(color?.n || initial?.n || "");
  const [hex, setHex] = useState(color?.h ? "#" + color.h : "");
  const [family, setFamily] = useState(color?.f || "");
  const [finish, setFinish] = useState(color?.g || "");
  const familyTouched = useRef(Boolean(color?.f));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);

  function pickHex(v) {
    setHex(v);
    if (!familyTouched.current) setFamily(familyFromHex(v));
  }

  async function save() {
    if (!brand.trim() || !name.trim()) return setError("Brand and color name are required.");
    setBusy(true);
    setError("");
    try {
      await saveColor(color, { brand: brand.trim(), line, code: code.trim().replace(/^#/, ""), name: name.trim(), hex, family, finish });
      onMessage?.(isNew ? "Color added." : "Color saved.");
      onClose();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await removeColor(color);
      onMessage?.(color.added ? "Color deleted." : "Color hidden.");
      onClose();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }

  const field = "w-full h-11 px-3 rounded-xl border border-brand-borderLight bg-white text-base text-brand-charcoal focus:outline-none focus:border-brand-gold";
  return (
    <Sheet onClose={onClose}>
      <div className="p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xl font-bold text-brand-charcoal flex items-center gap-2">
            <Palette size={20} /> {isNew ? "Add color" : "Edit color"}
          </h3>
          <button onClick={onClose} className="w-9 h-9 rounded-full flex items-center justify-center text-brand-softSlate" aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <label className="block">
          <span className="text-xs font-semibold text-brand-softSlate">Brand *</span>
          <input list="polish-brands" value={brand} onChange={(e) => setBrand(e.target.value)} className={field} placeholder="DND, OPI, HANG, SC…" autoCapitalize="characters" />
          <datalist id="polish-brands">{brands.map((b) => <option key={b} value={b} />)}</datalist>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="text-xs font-semibold text-brand-softSlate">Number / code</span>
            <input value={code} onChange={(e) => setCode(e.target.value)} className={field} placeholder="607" autoCapitalize="characters" />
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-brand-softSlate">Line (optional)</span>
            <input value={line} onChange={(e) => setLine(e.target.value)} className={field} placeholder="Gel, DC, DIVA…" />
          </label>
        </div>
        <label className="block">
          <span className="text-xs font-semibold text-brand-softSlate">Color name *</span>
          <input value={name} onChange={(e) => setName(e.target.value)} className={field} placeholder="Hazelnut" />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="text-xs font-semibold text-brand-softSlate">Color</span>
            <span className="flex items-center gap-2">
              <input type="color" value={hex || "#cccccc"} onChange={(e) => pickHex(e.target.value)} className="w-11 h-11 rounded-xl border border-brand-borderLight p-0.5 bg-white shrink-0" />
              <input value={hex} onChange={(e) => pickHex(e.target.value)} className={field} placeholder="#e8b4a0" autoCapitalize="none" />
            </span>
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-brand-softSlate">Main color</span>
            <select value={family} onChange={(e) => { familyTouched.current = true; setFamily(e.target.value); }} className={field}>
              <option value="">—</option>
              {FAMILY_NAMES.map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
          </label>
        </div>

        <label className="block">
          <span className="text-xs font-semibold text-brand-softSlate">Sparkle</span>
          <select value={finish} onChange={(e) => setFinish(e.target.value)} className={field}>
            <option value="">None (plain / creme)</option>
            {FINISHES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>

        {error && <p className="text-sm text-rose-600">{error}</p>}

        <button onClick={save} disabled={busy} className="w-full h-12 rounded-xl bg-brand-charcoal text-white font-bold flex items-center justify-center gap-2 disabled:opacity-60">
          {busy && <Loader2 size={18} className="animate-spin" />} Save
        </button>

        {!isNew && (
          confirmRemove ? (
            <div className="flex gap-2">
              <button onClick={() => setConfirmRemove(false)} className="flex-1 h-11 rounded-xl border border-brand-borderLight text-brand-softSlate font-semibold">Cancel</button>
              <button onClick={remove} disabled={busy} className="flex-1 h-11 rounded-xl bg-rose-600 text-white font-bold">
                {color.added ? "Yes, delete" : "Yes, hide"}
              </button>
            </div>
          ) : (
            <button onClick={() => setConfirmRemove(true)} className="w-full h-11 rounded-xl text-rose-600 font-semibold flex items-center justify-center gap-1.5">
              {color.added ? <><Trash2 size={16} /> Delete this color</> : <><EyeOff size={16} /> Hide this color (salon doesn't carry it)</>}
            </button>
          )
        )}
      </div>
    </Sheet>
  );
}
