import { useMemo, useState } from "react";
import { Plus, Trash2, Copy, ShoppingCart, Check, Pencil } from "lucide-react";
import Swatch from "./Swatch.jsx";
import { useSupplies, saveSupply, deleteSupply } from "./supplies.js";
import { isOut, stockOf, TYPES, setStock } from "./colors.js";

// Supplies (things that aren't polish colors) + one shopping list: supplies that are low or out,
// and polish colors with a type that is out.

const SUGGESTIONS = [
  "Top coat", "Base coat", "Top gel", "Base gel", "Matte top", "White powder", "Pink powder", "Clear powder",
  "Ombre powder", "Dip activator", "Dip base", "Silver glitter", "Gold glitter", "Acetone", "Cuticle oil",
];
const STATUS = [
  [0, "Have", "bg-emerald-600 text-white"],
  [1, "Low", "bg-amber-500 text-white"],
  [2, "Out", "bg-rose-600 text-white"],
];

function StatusPicker({ value, onChange }) {
  return (
    <div className="flex rounded-xl border border-brand-borderLight bg-brand-warmIvory p-1 gap-1 shrink-0">
      {STATUS.map(([v, l, on]) => (
        <button key={v} onClick={() => onChange(v)} className={`h-8 px-2.5 rounded-lg text-xs font-bold ${value === v ? on : "text-brand-softSlate"}`}>
          {l}
        </button>
      ))}
    </div>
  );
}

function SupplyRow({ item, onMessage }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(item.name);
  const [note, setNote] = useState(item.note || "");
  const [sure, setSure] = useState(false);
  const save = (ch) => saveSupply(item, ch).catch((e) => onMessage?.(e.message));

  if (editing) {
    return (
      <li className="p-3 space-y-2">
        <input value={name} onChange={(e) => setName(e.target.value)} className="w-full h-10 px-3 rounded-xl border border-brand-borderLight text-base" placeholder="Name" />
        <input value={note} onChange={(e) => setNote(e.target.value)} className="w-full h-10 px-3 rounded-xl border border-brand-borderLight text-base" placeholder="Note (brand, size, how many…)" />
        <div className="flex gap-2">
          <button onClick={() => { if (name.trim()) { save({ name: name.trim(), note: note.trim() }); setEditing(false); } }} className="flex-1 h-10 rounded-xl bg-brand-charcoal text-white font-bold">Save</button>
          <button onClick={() => { setEditing(false); setName(item.name); setNote(item.note || ""); }} className="h-10 px-4 rounded-xl border border-brand-borderLight text-brand-softSlate font-semibold">Cancel</button>
          <button
            onClick={() => (sure ? deleteSupply(item).catch((e) => onMessage?.(e.message)) : setSure(true))}
            className={`h-10 px-3 rounded-xl font-bold flex items-center gap-1 ${sure ? "bg-rose-600 text-white" : "text-rose-600"}`}
            aria-label="Delete"
          >
            <Trash2 size={16} /> {sure && "Delete?"}
          </button>
        </div>
      </li>
    );
  }
  return (
    <li className="flex items-center gap-2 px-3 py-2.5">
      <button onClick={() => setEditing(true)} className="flex-1 min-w-0 text-left">
        <span className="block font-semibold text-brand-charcoal truncate">{item.name}</span>
        {item.note && <span className="block text-xs text-brand-softSlate truncate">{item.note}</span>}
      </button>
      <button onClick={() => setEditing(true)} className="w-8 h-8 flex items-center justify-center text-brand-softSlate shrink-0" aria-label="Edit"><Pencil size={15} /></button>
      <StatusPicker value={item.status} onChange={(v) => save({ status: v })} />
    </li>
  );
}

export default function SuppliesView({ colors, onMessage }) {
  const supplies = useSupplies();
  const [name, setName] = useState("");
  const [buy, setBuy] = useState("");
  const [copied, setCopied] = useState(false);

  const sorted = useMemo(() => [...supplies].sort((a, b) => b.status - a.status || a.name.localeCompare(b.name)), [supplies]);
  const needSupplies = sorted.filter((s) => s.status > 0);
  const outColors = useMemo(() => (colors || []).filter(isOut).sort((a, b) => a.b.localeCompare(b.b) || String(a.c).localeCompare(String(b.c), undefined, { numeric: true })), [colors]);

  // "write down something to buy": new item (or an existing one) goes straight onto the list as Out
  async function addToBuy() {
    const v = buy.trim();
    if (!v) return;
    setBuy("");
    const old = supplies.find((s) => s.name.toLowerCase() === v.toLowerCase());
    try { await saveSupply(old || null, old ? { status: 2 } : { name: v, note: "", status: 2 }); } catch (e) { onMessage?.(e.message); }
  }

  async function add(n) {
    const v = (n ?? name).trim();
    if (!v) return;
    if (supplies.some((s) => s.name.toLowerCase() === v.toLowerCase())) return onMessage?.(`${v} is already on the list.`);
    setName("");
    try { await saveSupply(null, { name: v, note: "", status: 0 }); } catch (e) { onMessage?.(e.message); }
  }

  const listText = () => {
    const lines = [];
    if (needSupplies.length) {
      lines.push("SUPPLIES");
      needSupplies.forEach((s) => lines.push(`- ${s.name}${s.note ? ` (${s.note})` : ""}${s.status === 1 ? " — low" : ""}`));
    }
    if (outColors.length) {
      if (lines.length) lines.push("");
      lines.push("COLORS");
      outColors.forEach((c) => {
        const st = stockOf(c);
        lines.push(`- ${c.b}${c.c ? " #" + c.c : ""} ${c.n}: ${TYPES.filter(([t]) => st[t] === 2).map(([, l]) => l).join(", ")}`);
      });
    }
    return lines.join("\n");
  };
  async function copy() {
    try {
      await navigator.clipboard.writeText(listText());
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { onMessage?.("Could not copy on this device."); }
  }

  return (
    <div className="space-y-5">
      {/* shopping list */}
      <section className="rounded-2xl border-2 border-rose-200 bg-rose-50/60 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base sm:text-lg font-bold text-rose-700 flex items-center gap-2 min-w-0"><ShoppingCart size={20} className="shrink-0" /> Need to buy</h3>
          {(needSupplies.length > 0 || outColors.length > 0) && (
            <button onClick={copy} className="h-9 px-3 rounded-xl bg-white border border-rose-200 text-sm font-bold text-rose-700 flex items-center gap-1.5 whitespace-nowrap shrink-0">
              {copied ? <><Check size={16} /> Copied</> : <><Copy size={16} /> Copy list</>}
            </button>
          )}
        </div>
        <form onSubmit={(e) => { e.preventDefault(); addToBuy(); }} className="flex gap-2">
          <input
            value={buy}
            onChange={(e) => setBuy(e.target.value)}
            placeholder="Write something to buy"
            className="flex-1 min-w-0 h-11 px-3 rounded-xl border border-rose-200 bg-white text-base text-brand-charcoal focus:outline-none focus:border-rose-400"
          />
          <button type="submit" disabled={!buy.trim()} className="h-11 px-3 rounded-xl bg-rose-600 text-white font-bold flex items-center gap-1 disabled:opacity-40"><Plus size={18} /> Add</button>
        </form>
        {needSupplies.length === 0 && outColors.length === 0 && (
          <p className="text-sm text-brand-softSlate">Nothing to buy. Write something above, mark a supply Low / Out below, or a color's G / R / D as out in Colors.</p>
        )}
        {needSupplies.length > 0 && (
          <ul className="bg-white rounded-xl border border-rose-100 divide-y divide-rose-50">
            {needSupplies.map((s) => (
              <li key={s.id} className="flex items-center gap-2 px-3 py-2">
                <span className={`text-[10px] font-black uppercase rounded px-1.5 py-0.5 text-white ${s.status === 2 ? "bg-rose-600" : "bg-amber-500"}`}>{s.status === 2 ? "Out" : "Low"}</span>
                <span className="flex-1 min-w-0 text-sm font-semibold text-brand-charcoal truncate">{s.name}{s.note && <span className="font-normal text-brand-softSlate"> · {s.note}</span>}</span>
                <button onClick={() => saveSupply(s, { status: 0 }).catch((e) => onMessage?.(e.message))} className="h-8 px-2 rounded-lg border border-emerald-300 text-emerald-700 text-xs font-bold flex items-center gap-1"><Check size={14} /> Bought</button>
              </li>
            ))}
          </ul>
        )}
        {outColors.length > 0 && (
          <div>
            <p className="text-xs font-bold text-rose-700 mb-1">Colors out ({outColors.length})</p>
            <ul className="bg-white rounded-xl border border-rose-100 divide-y divide-rose-50">
              {outColors.map((c) => {
                const st = stockOf(c);
                const out = TYPES.filter(([t]) => st[t] === 2);
                // bought one type: only that type goes back to "have"; the others stay out
                const bought = (types) => setStock([c], Object.fromEntries(types.map(([t]) => [t, 1]))).catch((e) => onMessage?.(e.message));
                return (
                  <li key={c.key} className="px-3 py-2 space-y-1.5">
                    <div className="flex items-center gap-2.5">
                      <Swatch hex={c.h} size={26} finish={c.g} />
                      <span className="flex-1 min-w-0 text-sm truncate">
                        <b className="text-brand-charcoal">{c.b}{c.c ? " #" + c.c : ""}</b> <span className="text-brand-softSlate">{c.n}</span>
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 pl-[36px]">
                      {out.map(([t, l]) => (
                        <button key={t} onClick={() => bought([[t]])} title={`${l} bought`} className="h-8 pl-2 pr-2.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-bold flex items-center gap-1 active:bg-emerald-50 active:text-emerald-700">
                          <Check size={14} /> {l}
                        </button>
                      ))}
                      {out.length > 1 && (
                        <button onClick={() => bought(out)} className="h-8 px-2.5 rounded-lg border border-emerald-300 text-emerald-700 text-xs font-bold flex items-center gap-1">
                          <Check size={14} /> All bought
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="text-[11px] text-brand-softSlate mt-1">Bought one? Tap it (e.g. ✓ Gel) and only that type goes back to In salon. The color stays here until every type is bought.</p>
          </div>
        )}
      </section>

      {/* supplies */}
      <section className="space-y-3">
        <h3 className="text-lg font-bold text-brand-charcoal">All supplies</h3>
        <form onSubmit={(e) => { e.preventDefault(); add(); }} className="flex gap-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Add a supply (e.g. White powder)"
            className="flex-1 min-w-0 h-11 px-3 rounded-xl border border-brand-borderLight bg-white text-base text-brand-charcoal focus:outline-none focus:border-brand-gold"
          />
          <button type="submit" disabled={!name.trim()} className="h-11 px-3 rounded-xl bg-brand-charcoal text-white font-bold flex items-center gap-1 disabled:opacity-40"><Plus size={18} /> Add</button>
        </form>
        <div className="flex flex-wrap gap-1.5">
          {SUGGESTIONS.filter((s) => !supplies.some((x) => x.name.toLowerCase() === s.toLowerCase())).map((s) => (
            <button key={s} onClick={() => add(s)} className="h-8 px-2.5 rounded-full border border-dashed border-brand-borderGold bg-white text-xs font-semibold text-brand-softSlate flex items-center gap-1">
              <Plus size={12} /> {s}
            </button>
          ))}
        </div>
        {sorted.length > 0 ? (
          <ul className="bg-white rounded-2xl border border-brand-borderLight divide-y divide-brand-borderLight">
            {sorted.map((s) => <SupplyRow key={s.id + s.name + s.note} item={s} onMessage={onMessage} />)}
          </ul>
        ) : (
          <p className="text-sm text-brand-softSlate">No supplies yet. Type one above or tap a suggestion.</p>
        )}
        <p className="text-[11px] text-brand-softSlate">Tap a name to edit it, add a note (brand, size) or delete it.</p>
      </section>
    </div>
  );
}
