import { useEffect, useMemo, useRef, useState } from "react";
import { Search, X, Plus, Settings2, ListOrdered, PackageOpen, Undo2, Trash2, ChevronLeft, ChevronRight, MapPin } from "lucide-react";
import { useDrawers, findCode, saveSlot, saveDrawer, deleteDrawer, slotKey, normCode, KINDS, layerLayout, layerSize, layerSpots, spotText } from "./drawers.js";
import { checkDrawers, checkCode, stockText, placedText, verdict, TONE, isOver } from "./drawerCheck.js";
import Drawer3D from "./Drawer3D.jsx";
import Swatch from "./Swatch.jsx";

// Drawers view (Colors tab): type a number, the drawer(s) holding it light up and the drawer opens in 3D
// with that box raised. Below, a top-down map of the drawer: tap a spot to set its number, mark it taken out,
// or fill a whole drawer in order (type a number, Enter, next spot).

const posText = (d, s) => spotText(d, s);

function Sheet({ onClose, children }) {
  useEffect(() => {
    const k = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40" onClick={onClose}>
      <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

const layerName = (d, l) => (l === 1 ? "Top layer" : l === d.layers ? "Bottom layer" : `Layer ${l}`);

// what one spot holds: a DND box is 1 gel + 1 regular; a few spots hold only one bottle
function KindPicker({ value, onChange }) {
  return (
    <div className="flex bg-brand-warmIvory border border-brand-borderLight rounded-xl p-1">
      {KINDS.map(([k, l]) => (
        <button key={k} type="button" onClick={() => onChange(k)} className={`flex-1 h-9 rounded-lg text-xs font-bold ${value === k ? "bg-white text-brand-charcoal shadow-sm" : "text-brand-softSlate"}`}>{l}</button>
      ))}
    </div>
  );
}

// "DND 405 · name" + Stock vs drawers, for what's typed in a spot
function Preview({ row, name }) {
  if (!name && !row) return <p className="min-h-10" />;
  return (
    <div className="text-sm text-center min-h-10">
      <p className="text-brand-softSlate">{name || "Not in the color list"}</p>
      {row && <p><span className="text-brand-softSlate">{stockText(row)} · {placedText(row)} · </span><b className={TONE[row.status]}>{verdict(row)}</b></p>}
    </div>
  );
}

const Num = ({ label, value, onChange, max }) => (
  <label className="flex-1 text-xs font-bold text-brand-softSlate">
    {label}
    <input type="number" inputMode="numeric" min={1} max={max} value={value} onChange={(e) => onChange(Math.max(1, Math.min(max, parseInt(e.target.value, 10) || 1)))}
      className="mt-1 w-full h-11 rounded-xl border border-brand-borderLight px-3 text-base text-brand-charcoal" />
  </label>
);

function DrawerSettings({ drawer, onClose, onMessage, onSaved }) {
  const [f, setF] = useState(drawer ? { ...drawer, layer_cfg: drawer.layer_cfg || {} } : { name: "", brand: "DND", lanes: 5, depth: 10, layers: 1, layer_cfg: {} });
  const setCfg = (l, v) => setF((x) => { const c = { ...(x.layer_cfg || {}) }; if (v) c[l] = v; else delete c[l]; return { ...x, layer_cfg: c }; });
  const [busy, setBusy] = useState(false);
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  async function go() {
    setBusy(true);
    try { await saveDrawer(drawer?.name || null, f); onSaved(f.name.trim().toUpperCase()); onClose(); } catch (e) { onMessage?.(e.message); } finally { setBusy(false); }
  }
  async function del() {
    if (!window.confirm(`Delete drawer ${drawer.name} and every spot saved in it?`)) return;
    try { await deleteDrawer(drawer.name); onSaved(null); onClose(); } catch (e) { onMessage?.(e.message); }
  }
  return (
    <Sheet onClose={onClose}>
      <div className="flex items-center justify-between">
        <p className="text-lg font-black text-brand-charcoal">{drawer ? `Drawer ${drawer.name}` : "New drawer"}</p>
        <button onClick={onClose} aria-label="Close" className="w-9 h-9 rounded-full bg-brand-warmIvory flex items-center justify-center"><X size={18} /></button>
      </div>
      <div className="flex gap-2">
        <label className="flex-1 text-xs font-bold text-brand-softSlate">Name (written on the drawer)
          <input value={f.name} onChange={(e) => set("name")(e.target.value.toUpperCase().slice(0, 8))} placeholder="2B" className="mt-1 w-full h-11 rounded-xl border border-brand-borderLight px-3 text-base text-brand-charcoal" />
        </label>
        <label className="flex-1 text-xs font-bold text-brand-softSlate">Brand
          <input value={f.brand} onChange={(e) => set("brand")(e.target.value.slice(0, 20))} placeholder="DND" className="mt-1 w-full h-11 rounded-xl border border-brand-borderLight px-3 text-base text-brand-charcoal" />
        </label>
      </div>
      <div className="flex gap-2">
        <Num label="Lanes (left → right)" value={f.lanes} onChange={set("lanes")} max={20} />
        <Num label="Boxes per lane" value={f.depth} onChange={set("depth")} max={30} />
        <Num label="Layers" value={f.layers} onChange={set("layers")} max={3} />
      </div>
      {Array.from({ length: f.layers }, (_, k) => String(k + 1)).map((l) => {
        const c = f.layer_cfg?.[l];
        return (
          <div key={l} className="rounded-xl border border-brand-borderLight p-2 space-y-2">
            <p className="text-xs font-bold text-brand-charcoal">{f.layers > 1 ? layerName(f, +l) : "Layout"}</p>
            <div className="flex bg-brand-warmIvory border border-brand-borderLight rounded-xl p-1">
              <button type="button" onClick={() => setCfg(l, null)} className={`flex-1 h-9 rounded-lg text-xs font-bold ${!c ? "bg-white shadow-sm text-brand-charcoal" : "text-brand-softSlate"}`}>Lanes front → back</button>
              <button type="button" onClick={() => setCfg(l, c || { rows: 5, per: 10, front: 5 })} className={`flex-1 h-9 rounded-lg text-xs font-bold ${c ? "bg-white shadow-sm text-brand-charcoal" : "text-brand-softSlate"}`}>Lanes + side lane</button>
            </div>
            {c ? (
              <div className="flex gap-2">
                <Num label="Lanes" value={c.rows} onChange={(v) => setCfg(l, { ...c, rows: v })} max={20} />
                <Num label="Boxes per lane" value={c.per} onChange={(v) => setCfg(l, { ...c, per: v })} max={30} />
                <label className="flex-1 text-xs font-bold text-brand-softSlate">Side lane boxes
                  <input type="number" inputMode="numeric" min={0} max={20} value={c.front} onChange={(e) => setCfg(l, { ...c, front: Math.max(0, Math.min(20, parseInt(e.target.value, 10) || 0)) })}
                    className="mt-1 w-full h-11 rounded-xl border border-brand-borderLight px-3 text-base text-brand-charcoal" />
                </label>
              </div>
            ) : <p className="text-xs text-brand-softSlate">{f.lanes} lanes × {f.depth} boxes = {f.lanes * f.depth} boxes</p>}
          </div>
        );
      })}
      <p className="text-xs text-brand-softSlate">Lanes and boxes per lane above are used by layers set to "Lanes front → back". Making a drawer smaller clears the spots that no longer fit.</p>
      <div className="flex gap-2">
        {drawer && <button onClick={del} className="h-12 px-4 rounded-2xl border border-rose-200 text-rose-700 font-bold flex items-center gap-1.5"><Trash2 size={18} /> Delete</button>}
        <button onClick={go} disabled={busy} className="flex-1 h-12 rounded-2xl bg-brand-charcoal text-white font-bold disabled:opacity-50">Save</button>
      </div>
    </Sheet>
  );
}

// type numbers one after another; Enter saves and moves to the next spot (lane 1 front → back, then lane 2…)
function FillMode({ drawer, layer, start, slots, nameOf, preview, onClose, onMessage, onLayer }) {
  // top layer first (lane 1 front → back, lane 2…), then the layer below
  const order = useMemo(() => {
    const o = [];
    for (let ly = 1; ly <= drawer.layers; ly++) o.push(...layerSpots(drawer, ly));
    return o;
  }, [drawer]);
  const [i, setI] = useState(Math.max(0, order.findIndex((p) => p.layer === layer && p.lane === start.lane && p.pos === start.pos)));
  const spot = order[i];
  const per = layerSize(drawer, spot.layer); // each layer is counted on its own, like its own drawer
  const inLayer = order.filter((p) => p.layer === spot.layer).findIndex((p) => p.lane === spot.lane && p.pos === spot.pos);
  useEffect(() => { onLayer?.(spot.layer); }, [spot.layer]); // eslint-disable-line react-hooks/exhaustive-deps
  const cur = slots.find((s) => s.layer === spot.layer && s.lane === spot.lane && s.pos === spot.pos);
  const [text, setText] = useState(cur?.code || "");
  const [kind, setKind] = useState(cur?.kind || "both");
  const input = useRef(null);
  useEffect(() => { setText(cur?.code || ""); setKind(cur?.kind || "both"); input.current?.focus(); input.current?.select(); }, [i]); // eslint-disable-line react-hooks/exhaustive-deps
  const step = (d) => setI((x) => Math.max(0, Math.min(order.length - 1, x + d)));
  function next() {
    const c = normCode(text);
    if (c !== (cur?.code || "") || (c && kind !== (cur?.kind || "both"))) saveSlot(drawer.name, spot.layer, spot.lane, spot.pos, c, undefined, kind).catch((e) => onMessage?.(e.message));
    if (i + 1 >= order.length) { onMessage?.(`Drawer ${drawer.name} filled.`); onClose(); }
    else { if (order[i + 1].layer !== spot.layer) onMessage?.(`${layerName(drawer, spot.layer)} done. Now ${layerName(drawer, spot.layer + 1).toLowerCase()}.`); step(1); }
  }
  const name = nameOf(text);
  return (
    <Sheet onClose={onClose}>
      <div className="flex items-center justify-between">
        <p className="text-sm font-bold text-brand-softSlate">Fill {drawer.name}{drawer.layers > 1 ? ` · ${layerName(drawer, spot.layer)}` : ""} · {inLayer + 1} of {per}</p>
        <button onClick={onClose} aria-label="Close" className="w-9 h-9 rounded-full bg-brand-warmIvory flex items-center justify-center"><X size={18} /></button>
      </div>
      <div className="h-1.5 rounded-full bg-brand-warmIvory overflow-hidden"><div className="h-full bg-brand-charcoal" style={{ width: `${((inLayer + 1) / per) * 100}%` }} /></div>
      <p className="text-2xl font-black text-brand-charcoal">{drawer.layers > 1 && <span className={`mr-2 align-middle text-sm px-2 py-1 rounded-lg ${spot.layer === 1 ? "bg-sky-100 text-sky-800" : "bg-violet-100 text-violet-800"}`}>{spot.layer === 1 ? "Top layer" : spot.layer === drawer.layers ? "Bottom layer" : "Layer " + spot.layer}</span>}{layerLayout(drawer, spot.layer).type === "rows" ? (spot.lane > layerLayout(drawer, spot.layer).rows ? `Side lane · box ${spot.pos}` : `Lane ${spot.lane} · box ${spot.pos}`) : `Lane ${spot.lane} · box ${spot.pos}`}</p>
      <p className="text-xs text-brand-softSlate -mt-3">{layerLayout(drawer, spot.layer).type === "rows" ? "Lane 1 is on the left; box 1 is at the back." : "Box 1 is the one by the handle."} Leave empty for an empty spot.</p>
      <input
        ref={input}
        value={text}
        onChange={(e) => setText(e.target.value.toUpperCase().slice(0, 8))}
        onKeyDown={(e) => e.key === "Enter" && next()}
        inputMode="numeric"
        enterKeyHint="next"
        placeholder="Number on the box"
        className="w-full h-16 rounded-2xl border border-brand-borderLight px-4 text-3xl font-black text-center text-brand-charcoal focus:outline-none focus:border-brand-gold"
      />
      <Preview name={name} row={preview(text, { drawer: drawer.name, layer: spot.layer, lane: spot.lane, pos: spot.pos, code: text, kind })} />
      <KindPicker value={kind} onChange={(k) => { setKind(k); input.current?.focus(); }} />
      <div className="flex gap-2">
        <button onClick={() => step(-1)} disabled={i === 0} className="h-14 px-4 rounded-2xl border border-brand-borderLight font-bold flex items-center gap-1 disabled:opacity-30"><ChevronLeft size={20} /> Back</button>
        <button onClick={next} className="flex-1 h-14 rounded-2xl bg-brand-charcoal text-white text-lg font-bold flex items-center justify-center gap-1.5">Next <ChevronRight size={20} /></button>
      </div>
    </Sheet>
  );
}

function SpotEditor({ drawer, slot, spot, nameOf, preview, onClose, onFill, onMessage }) {
  const [text, setText] = useState(slot?.code || "");
  const [kind, setKind] = useState(slot?.kind || "both");
  const go = (code, taken) => { saveSlot(drawer.name, spot.layer, spot.lane, spot.pos, code, taken, normCode(code) ? kind : undefined).catch((e) => onMessage?.(e.message)); onClose(); };
  return (
    <Sheet onClose={onClose}>
      <div className="flex items-center justify-between">
        <p className="text-lg font-black text-brand-charcoal">{drawer.name} · {posText(drawer, spot)}</p>
        <button onClick={onClose} aria-label="Close" className="w-9 h-9 rounded-full bg-brand-warmIvory flex items-center justify-center shrink-0"><X size={18} /></button>
      </div>
      <input value={text} autoFocus onChange={(e) => setText(e.target.value.toUpperCase().slice(0, 8))} onKeyDown={(e) => e.key === "Enter" && go(text)}
        inputMode="numeric" placeholder="Number on the box" className="w-full h-14 rounded-2xl border border-brand-borderLight px-4 text-2xl font-black text-center text-brand-charcoal focus:outline-none focus:border-brand-gold" />
      <Preview name={nameOf(text)} row={preview(text, { drawer: drawer.name, layer: spot.layer, lane: spot.lane, pos: spot.pos, code: text, kind })} />
      <KindPicker value={kind} onChange={setKind} />
      <button onClick={() => go(text)} className="w-full h-12 rounded-2xl bg-brand-charcoal text-white font-bold">Save</button>
      <div className="grid grid-cols-2 gap-2">
        {slot && (slot.taken
          ? <button onClick={() => go(slot.code, false)} className="h-12 rounded-2xl border border-brand-borderLight font-bold flex items-center justify-center gap-1.5"><Undo2 size={18} /> Put back</button>
          : <button onClick={() => go(slot.code, true)} className="h-12 rounded-2xl border border-brand-borderLight font-bold flex items-center justify-center gap-1.5"><PackageOpen size={18} /> Taken out</button>)}
        {slot && <button onClick={() => window.confirm(`Remove ${slot.code} from this spot?`) && go("")} className="h-12 rounded-2xl border border-rose-200 text-rose-700 font-bold flex items-center justify-center gap-1.5"><Trash2 size={18} /> Clear spot</button>}
        <button onClick={() => { onClose(); onFill(); }} className="col-span-2 h-12 rounded-2xl border border-brand-borderLight font-bold flex items-center justify-center gap-1.5"><ListOrdered size={18} /> Fill in order from here</button>
      </div>
    </Sheet>
  );
}

// Drawers vs Stock: how many colors match, are short, too many, or not placed yet. Tap a color to find it.
const GROUPS = [
  ["ok", "Match", "bg-emerald-50 border-emerald-200 text-emerald-800", ["ok"]],
  ["off", "Don't match", "bg-rose-50 border-rose-200 text-rose-800", ["short", "extra", "mixed"]],
  ["nostock", "Not in Stock", "bg-white border-rose-200 text-rose-700", ["nostock"]],
  ["notplaced", "Not in a drawer yet", "bg-white border-brand-borderLight text-brand-charcoal", ["notplaced"]],
  ["uncounted", "Stock not counted", "bg-white border-brand-borderLight text-brand-softSlate", ["uncounted"]],
];
// how far a color is off from Stock, in boxes: +2 = two boxes too many, -1 = one box missing
const offBy = (r) => {
  if (!r || r.dg == null) return 0;
  const a = Math.abs(r.dg) >= Math.abs(r.dr) ? r.dg : r.dr;
  return a;
};

function StockCheck({ rows, slots, drawers, onPick }) {
  const firstOpen = rows.some((r) => ["short", "extra", "mixed"].includes(r.status)) ? "off" : null;
  const [open, setOpen] = useState(firstOpen);
  const [limit, setLimit] = useState(40);
  const groups = GROUPS.map(([k, l, cls, sts]) => [k, l, cls, rows.filter((r) => sts.includes(r.status))]).filter(([k, , , list]) => list.length || k === "ok" || k === "off");
  const list = (groups.find(([k]) => k === open) || [])[3] || [];
  const order = { mixed: 0, extra: 1, short: 2 };
  const shown = [...list].sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9) || a.code.localeCompare(b.code, undefined, { numeric: true })).slice(0, limit);
  const brandOf = new Map(drawers.map((d) => [d.name, d.brand.toLowerCase()]));
  // "3B top ×5", "2B bottom ×2" for one color
  const where = (r) => {
    const m = new Map();
    for (const x of slots) {
      if (normCode(x.code) !== r.code || (r.color && brandOf.get(x.drawer) !== r.color.b.toLowerCase())) continue;
      const d = drawers.find((y) => y.name === x.drawer);
      const k = `${x.drawer} ${d && d.layers > 1 ? (x.layer === 1 ? "top" : "bottom") : ""}`.trim();
      m.set(k, (m.get(k) || 0) + 1);
    }
    return [...m].map(([k, n]) => (n > 1 ? `${k} ×${n}` : k));
  };
  const n = (v) => (v == null ? "?" : v);
  return (
    <div className="rounded-2xl border border-brand-borderLight bg-white p-3 space-y-3">
      <p className="text-base font-bold text-brand-charcoal">Drawers vs Stock <span className="text-sm font-normal text-brand-softSlate">· 1 box = 1 gel + 1 regular</span></p>
      <div className="flex flex-wrap gap-2">
        {groups.map(([k, l, cls, g]) => (
          <button key={k} onClick={() => { setOpen(open === k ? null : k); setLimit(40); }}
            className={`h-11 px-3 rounded-xl border text-sm font-bold flex items-center gap-1.5 ${cls} ${open === k ? "ring-2 ring-brand-charcoal/40" : ""}`}>
            <span className="text-lg font-black">{g.length}</span> {l}
          </button>
        ))}
      </div>
      {open && (
        <div className="space-y-2">
          {shown.length === 0 && <p className="text-sm text-brand-softSlate py-2">Nothing here.</p>}
          {shown.map((r) => {
            const off = offBy(r);
            const pill = r.status === "ok" ? ["Matches", "bg-emerald-100 text-emerald-800"]
              : r.status === "nostock" ? ["Not in Stock", "bg-rose-100 text-rose-800"]
              : r.status === "uncounted" ? ["Not counted", "bg-slate-100 text-slate-700"]
              : r.status === "notplaced" ? ["Not in a drawer", "bg-slate-100 text-slate-700"]
              : off > 0 ? [`${off} too many`, "bg-rose-100 text-rose-800"] : [`${-off} missing`, "bg-amber-100 text-amber-900"];
            const loc = where(r);
            return (
              <button key={r.key} onClick={() => onPick(r.code)} className="w-full text-left rounded-xl border border-brand-borderLight p-3 flex gap-3 items-start active:bg-brand-warmIvory">
                <Swatch hex={r.color?.h} size={40} finish={r.color?.g} />
                <span className="flex-1 min-w-0 space-y-1.5">
                  <span className="flex items-center gap-2">
                    <span className="flex-1 min-w-0 text-base font-black text-brand-charcoal truncate">{r.color ? `${r.color.c} · ${r.color.n}` : `#${r.code}`}</span>
                    <span className={`shrink-0 px-2 py-1 rounded-lg text-xs font-black ${pill[1]}`}>{pill[0]}</span>
                  </span>
                  <span className="grid grid-cols-2 gap-2">
                    <span className="rounded-lg bg-brand-warmIvory px-2 py-1"><span className="block text-[11px] text-brand-softSlate">In drawers</span><span className="text-lg font-black text-brand-charcoal">{r.placed.boxes}</span>{r.placed.gel !== r.placed.boxes || r.placed.reg !== r.placed.boxes ? <span className="text-xs text-brand-softSlate"> (G {r.placed.gel} · R {r.placed.reg})</span> : null}</span>
                    <span className="rounded-lg bg-brand-warmIvory px-2 py-1"><span className="block text-[11px] text-brand-softSlate">Stock</span>{r.want ? <span className="text-lg font-black text-brand-charcoal">{r.want.gel === r.want.reg ? n(r.want.gel) : `G ${n(r.want.gel)} · R ${n(r.want.reg)}`}</span> : <span className="text-sm font-bold text-rose-700">not marked</span>}</span>
                  </span>
                  {loc.length > 0 && <span className="flex flex-wrap gap-1">{loc.map((x) => <span key={x} className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-xs font-bold text-amber-900">{x}</span>)}</span>}
                </span>
              </button>
            );
          })}
          {list.length > limit && <button onClick={() => setLimit(limit + 80)} className="w-full py-2 text-sm font-bold text-brand-softSlate">Show more ({list.length - limit})</button>}
        </div>
      )}
    </div>
  );
}

export default function DrawersView({ colors, onMessage, jump }) {
  const { drawers, slots } = useDrawers();
  const [query, setQuery] = useState(jump?.code || "");
  useEffect(() => { if (jump?.code) setQuery(jump.code); }, [jump?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  const [sel, setSel] = useState(null);
  const [layer, setLayer] = useState(1);
  const [edit, setEdit] = useState(null); // spot being edited
  const [fill, setFill] = useState(null); // spot fill mode starts at
  const [settings, setSettings] = useState(null); // drawer, or "new"

  const drawer = drawers.find((d) => d.name === sel) || drawers[0] || null;
  useEffect(() => { if (drawer && layer > drawer.layers) setLayer(1); }, [drawer, layer]);

  // number → color, for each brand that has a drawer
  const byCode = useMemo(() => {
    const m = new Map();
    for (const c of colors || []) if (c.c) m.set(`${c.b.toLowerCase()}|${normCode(c.c)}`, c);
    return m;
  }, [colors]);
  const colorOf = (brand, code) => byCode.get(`${(brand || "").toLowerCase()}|${normCode(code)}`);
  const brand = drawer?.brand || "DND";
  const hexOf = useMemo(() => (code) => colorOf(brand, code)?.h || "", [byCode, brand]); // eslint-disable-line react-hooks/exhaustive-deps
  const nameOf = (code) => { const c = normCode(code) && colorOf(brand, code); return c ? `${c.b} ${c.c} · ${c.n}` : ""; };

  const rows = checkDrawers(colors, drawers, slots);
  const rowOf = new Map(rows.map((r) => [r.key, r]));
  const rowFor = (b, code) => rowOf.get(`${String(b || "").toLowerCase()}|${normCode(code)}`);
  const preview = (code, change) => checkCode(colors, drawers, slots, brand, code, change);
  const q = normCode(query);
  const found = q ? findCode(q) : [];
  const hits = useMemo(() => new Set(found.map(slotKey)), [found.map(slotKey).join(",")]); // eslint-disable-line react-hooks/exhaustive-deps
  const hitsIn = (name) => found.filter((s) => s.drawer === name).length;

  // jump to the first drawer / layer holding what was typed
  useEffect(() => {
    if (!found.length) return;
    if (!found.some((s) => s.drawer === drawer?.name)) setSel(found[0].drawer);
    const here = found.filter((s) => s.drawer === (found.some((x) => x.drawer === drawer?.name) ? drawer?.name : found[0].drawer));
    if (here.length && !here.some((s) => s.layer === layer)) setLayer(here[0].layer);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  const mine = drawer ? slots.filter((s) => s.drawer === drawer.name) : [];
  const at = (ln, ps) => mine.find((s) => s.layer === layer && s.lane === ln && s.pos === ps);
  const typed = q && [...new Set(drawers.map((d) => d.brand))].map((b) => colorOf(b, q)).find(Boolean);

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} inputMode="numeric" placeholder="Type a color number, e.g. 736"
          className="w-full h-12 pl-10 pr-10 rounded-xl border border-brand-borderLight bg-white text-base text-brand-charcoal focus:outline-none focus:border-brand-gold" />
        {query && <button onClick={() => setQuery("")} aria-label="Clear" className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-slate-400"><X size={18} /></button>}
      </div>

      {q && (
        <div className="rounded-2xl border border-brand-borderLight bg-white p-3 space-y-2">
          <div className="flex items-center gap-3">
            {typed && <Swatch hex={typed.h} size={36} finish={typed.g} />}
            <p className="text-base font-bold text-brand-charcoal">{typed ? `${typed.b} ${typed.c} · ${typed.n}` : `#${q}`}</p>
          </div>
          {(() => {
            const r = checkCode(colors, drawers, slots, typed?.b || brand, q);
            return r && <p className="text-sm"><span className="text-brand-softSlate">{stockText(r)} · {placedText(r)} · </span><b className={TONE[r.status]}>{verdict(r)}</b></p>;
          })()}
          {found.length === 0 && <p className="text-sm text-brand-softSlate">Not in any drawer yet.</p>}
          {found.map((s) => {
            const d = drawers.find((x) => x.name === s.drawer);
            return (
              <button key={slotKey(s)} onClick={() => { setSel(s.drawer); setLayer(s.layer); }}
                className={`w-full text-left rounded-xl px-3 py-2 flex items-center gap-2 text-sm ${s.drawer === drawer?.name && s.layer === layer ? "bg-amber-50 border border-amber-300" : "bg-brand-warmIvory border border-transparent"}`}>
                <MapPin size={16} className="text-amber-700 shrink-0" />
                <span><b className="text-brand-charcoal">Drawer {s.drawer}</b> <span className="text-brand-softSlate">· {posText(d, s)}</span>
                  {s.taken && <span className="ml-1 text-xs font-bold text-rose-600">taken out</span>}</span>
              </button>
            );
          })}
        </div>
      )}

      {drawers.length > 0 && colors && <StockCheck rows={rows} slots={slots} drawers={drawers} onPick={(c) => { setQuery(c); window.scrollTo({ top: 0, behavior: "smooth" }); }} />}

      <div className="flex gap-2 overflow-x-auto pb-1">
        {drawers.map((d) => {
          const n = hitsIn(d.name);
          const on = d.name === drawer?.name;
          return (
            <button key={d.name} onClick={() => setSel(d.name)}
              className={`shrink-0 h-11 px-4 rounded-xl text-sm font-bold border flex items-center gap-1.5 ${n ? "bg-amber-100 border-amber-400 text-amber-900" : on ? "bg-brand-charcoal border-brand-charcoal text-white" : "bg-white border-brand-borderLight text-brand-charcoal"} ${n && on ? "ring-2 ring-amber-500" : ""}`}>
              {d.name}<span className={`text-xs font-normal ${n ? "" : on ? "text-white/70" : "text-brand-softSlate"}`}>{d.brand}</span>
              {n > 0 && <span className="min-w-5 h-5 px-1 rounded-full bg-amber-500 text-white text-[11px] font-black flex items-center justify-center">{n}</span>}
            </button>
          );
        })}
        <button onClick={() => setSettings("new")} aria-label="Add drawer" className="shrink-0 w-11 h-11 rounded-xl border border-dashed border-brand-borderLight flex items-center justify-center text-brand-softSlate"><Plus size={18} /></button>
      </div>

      {!drawer && <p className="text-sm text-brand-softSlate py-8 text-center">Add a drawer to start.</p>}
      {drawer && (
        <div className="grid md:grid-cols-2 gap-3 items-start">
          <Drawer3D drawer={drawer} slots={mine} hits={hits} hexOf={hexOf} layer={layer}
            label={q && found.some((x) => x.drawer === drawer.name) ? `${typed ? `${typed.b} ${typed.c} · ${typed.n}` : "#" + q} · ${found.filter((x) => x.drawer === drawer.name).length} here` : ""}
            onPick={(x) => setQuery(x.code)} />
          <div className="rounded-2xl border border-brand-borderLight bg-white p-3 space-y-2">
            <div className="flex items-center gap-2">
              <p className="flex-1 text-sm text-brand-softSlate"><b className="text-brand-charcoal">Drawer {drawer.name}{drawer.layers > 1 ? ` · ${layerName(drawer, layer)}` : ""}</b> · {mine.filter((x) => x.layer === layer).length}/{layerSize(drawer, layer)} boxes{mine.some((x) => x.layer === layer && x.taken) ? ` · ${mine.filter((x) => x.layer === layer && x.taken).length} taken out` : ""}</p>
              <button onClick={() => setFill({ lane: 1, pos: 1 })} aria-label="Fill in order" className="h-9 px-3 rounded-lg border border-brand-borderLight text-sm font-bold flex items-center gap-1"><ListOrdered size={16} /> Fill</button>
              <button onClick={() => setSettings(drawer)} aria-label="Drawer settings" className="w-9 h-9 rounded-lg border border-brand-borderLight flex items-center justify-center"><Settings2 size={16} /></button>
            </div>
            {drawer.layers > 1 && (
              <div className="flex bg-brand-warmIvory border border-brand-borderLight rounded-xl p-1">
                {Array.from({ length: drawer.layers }, (_, k) => k + 1).map((l) => {
                  const n = found.filter((s) => s.drawer === drawer.name && s.layer === l).length;
                  return (
                    <button key={l} onClick={() => setLayer(l)} className={`flex-1 h-11 rounded-lg text-sm font-bold flex items-center justify-center gap-1.5 ${layer === l ? (l === 1 ? "bg-sky-600 text-white shadow-sm" : "bg-violet-600 text-white shadow-sm") : "text-brand-softSlate"}`}>
                      {l === 1 ? "Top layer" : l === drawer.layers ? "Bottom layer" : `Layer ${l}`}
                      <span className="text-xs font-normal">{mine.filter((x) => x.layer === l).length}/{layerSize(drawer, l)}</span>
                      {n > 0 && <span className="min-w-5 h-5 px-1 rounded-full bg-amber-500 text-white text-[11px] font-black flex items-center justify-center">{n}</span>}
                    </button>
                  );
                })}
              </div>
            )}
            {(() => {
              const focusHere = mine.some((x) => x.layer === layer && hits.has(slotKey(x)));
              const cell = (lane, pos, extra = {}) => {
                const s = at(lane, pos);
                const hi = s && hits.has(slotKey(s));
                const hex = s ? hexOf(s.code) : "";
                return (
                  <button key={`${lane}-${pos}`} onClick={() => setEdit({ layer, lane, pos })} aria-label={`${spotText(drawer, { layer, lane, pos })}${s ? ", " + s.code : ", empty"}`} style={extra.style}
                    className={`relative ${extra.tall ? "" : "h-9"} ${focusHere && !hi ? "opacity-35" : ""} rounded-md text-xs font-bold flex items-center justify-center gap-1 border ${hi ? "bg-amber-300 border-amber-600 text-amber-950 ring-4 ring-amber-500 scale-110 z-10 shadow-lg shadow-amber-500/50" : s?.taken ? "border-dashed border-rose-300 bg-rose-50/50 text-rose-400 line-through" : s ? "bg-rose-50 border-rose-200 text-rose-900" : "border-dashed border-brand-borderLight text-slate-300"}`}>
                    {s && hex && !s.taken && <span className="w-2.5 h-2.5 rounded-full border border-black/10 shrink-0" style={{ background: "#" + hex }} />}
                    {s ? s.code : "+"}
                    {s && s.kind && s.kind !== "both" && <span className="text-[9px] font-black px-0.5 rounded bg-sky-600 text-white">{s.kind === "gel" ? "G" : "R"}</span>}
                    {s && (() => {
                      const r = rowFor(drawer.brand, s.code);
                      if (!r || r.status === "ok" || r.status === "uncounted") return null;
                      const off = offBy(r);
                      const [txt, cls] = r.status === "nostock" ? ["!", "bg-rose-600"] : off > 0 ? [`+${off}`, "bg-rose-600"] : off < 0 ? [`−${-off}`, "bg-amber-500"] : [null];
                      return txt && <span title={verdict(r)} className={`absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1 rounded-full ${cls} text-white text-[10px] font-black flex items-center justify-center ring-2 ring-white`}>{txt}</span>;
                    })()}
                  </button>
                );
              };
              const L = layerLayout(drawer, layer);
              if (L.type === "rows") {
                // seen from the handle: each column is a lane, box 1 at the back (top); the last column is the side lane
                const cols = `repeat(${L.rows}, minmax(0, 1fr))${L.front ? " minmax(0, 1.15fr)" : ""}`;
                const span = L.front ? Math.max(1, Math.floor(L.per / L.front)) : 1;
                return (
                  <>
                    <p className="text-[11px] text-center text-brand-softSlate">Back of drawer</p>
                    <div className="grid gap-1" style={{ gridTemplateColumns: cols, gridTemplateRows: `repeat(${L.per}, 2.25rem)`, gridAutoFlow: "column" }}>
                      {Array.from({ length: L.rows }, (_, k) => k + 1).flatMap((lane) => Array.from({ length: L.per }, (_, j) => cell(lane, j + 1)))}
                      {Array.from({ length: L.front }, (_, j) => cell(L.rows + 1, j + 1, { tall: true, style: { gridRow: `span ${span}` } }))}
                    </div>
                    <div className="grid gap-1" style={{ gridTemplateColumns: cols }}>
                      {Array.from({ length: L.rows }, (_, k) => <span key={k} className="text-[10px] text-center text-brand-softSlate">Lane {k + 1}</span>)}
                      {L.front > 0 && <span className="text-[10px] text-center text-brand-softSlate">Side</span>}
                    </div>
                    <p className="text-[11px] text-center text-brand-softSlate">Front · handle</p>
                  </>
                );
              }
              return (
                <>
                  <p className="text-[11px] text-center text-brand-softSlate">Back of drawer</p>
                  <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${L.lanes}, minmax(0, 1fr))` }}>
                    {Array.from({ length: L.depth }, (_, r) => L.depth - r).flatMap((pos) => Array.from({ length: L.lanes }, (_, k) => cell(k + 1, pos)))}
                  </div>
                  <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${L.lanes}, minmax(0, 1fr))` }}>
                    {Array.from({ length: L.lanes }, (_, k) => <span key={k} className="text-[10px] text-center text-brand-softSlate">Lane {k + 1}</span>)}
                  </div>
                  <p className="text-[11px] text-center text-brand-softSlate">Front · handle</p>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {edit && drawer && (
        <SpotEditor drawer={drawer} spot={edit} slot={mine.find((s) => s.layer === edit.layer && s.lane === edit.lane && s.pos === edit.pos)} nameOf={nameOf} preview={preview}
          onClose={() => setEdit(null)} onFill={() => setFill({ lane: edit.lane, pos: edit.pos })} onMessage={onMessage} />
      )}
      {fill && drawer && <FillMode drawer={drawer} layer={layer} start={fill} slots={mine} nameOf={nameOf} preview={preview} onClose={() => setFill(null)} onMessage={onMessage} onLayer={setLayer} />}
      {settings && <DrawerSettings drawer={settings === "new" ? null : settings} onClose={() => setSettings(null)} onMessage={onMessage} onSaved={(n) => n && setSel(n)} />}
    </div>
  );
}
