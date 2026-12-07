import { useEffect, useMemo, useRef, useState } from "react";
import { X, Send, Loader2, Bot, Check } from "lucide-react";
import Swatch from "./Swatch.jsx";
import { getClient } from "./db.js";
import { getToken, lostManager } from "./auth.js";
import { setStock, matchScore, norm, TYPES } from "./colors.js";

// AI helper for the Colors tab. The manager types a request in any words ("đánh dấu HANG 001 tới 048
// có gel và dip", "DND 607 hết dip"); the AI turns it into a plan, the app finds the exact colors and
// shows them, and nothing changes until the manager taps Confirm.

const EXAMPLES = [
  "HANG từ 001 tới 048 có gel và dip",
  "DND 607 hết dip",
  "Honey's 312 đến 320 có gel",
  "Bỏ regular của OPI N25",
];
const STATE = { have: 1, out: 2, none: 0 };
const STATE_LABEL = { have: "Have", out: "Out", none: "Not carried" };

const codeKey = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const splitCode = (s) => {
  const m = codeKey(s).match(/^([A-Z]*)(\d+)([A-Z]*)$/);
  return m ? { pre: m[1], num: parseInt(m[2], 10), post: m[3] } : null;
};
const sameCode = (a, b) => {
  if (codeKey(a) === codeKey(b)) return true;
  const x = splitCode(a), y = splitCode(b);
  return Boolean(x && y && x.pre === y.pre && x.num === y.num && x.post === y.post);
};

function findBrand(name, brands) {
  const n = norm(name).replace(/ /g, "");
  if (!n) return "";
  return (
    brands.find((b) => norm(b).replace(/ /g, "") === n) ||
    brands.find((b) => norm(b).replace(/ /g, "").startsWith(n)) ||
    brands.find((b) => norm(b).replace(/ /g, "").includes(n) || n.includes(norm(b).replace(/ /g, ""))) ||
    null
  );
}

// turn one AI action into the exact colors it means
function resolve(a, colors, brands) {
  const brand = a.brand ? findBrand(a.brand, brands) : "";
  if (brand === null) return { brand: a.brand, list: [], missing: [`brand "${a.brand}"`] };
  const pool = brand ? colors.filter((c) => c.b === brand) : colors;
  const picked = new Map();
  const missing = [];
  if (a.all && brand) pool.forEach((c) => picked.set(c.key, c));
  for (const code of a.codes || []) {
    const hits = pool.filter((c) => c.c && sameCode(c.c, code));
    if (hits.length) hits.forEach((c) => picked.set(c.key, c));
    else missing.push(code);
  }
  for (const r of a.ranges || []) {
    const f = splitCode(r.from), t = splitCode(r.to);
    if (!f || !t) { missing.push(`${r.from}–${r.to}`); continue; }
    const lo = Math.min(f.num, t.num), hi = Math.max(f.num, t.num);
    let n = 0;
    for (const c of pool) {
      const x = splitCode(c.c);
      if (x && x.pre === f.pre && x.num >= lo && x.num <= hi) { picked.set(c.key, c); n++; }
    }
    if (!n) missing.push(`${r.from}–${r.to}`);
  }
  for (const name of a.names || []) {
    let best = null, bs = 0;
    for (const c of pool) {
      const s = matchScore(c, name);
      if (s > bs) { bs = s; best = c; }
    }
    if (best && bs >= 70) picked.set(best.key, best);
    else missing.push(name);
  }
  const list = [...picked.values()].sort((x, y) => (splitCode(x.c)?.num ?? 0) - (splitCode(y.c)?.num ?? 0));
  return { brand, list, missing };
}

const changeOf = (a) => {
  const ch = {};
  for (const [t] of TYPES) if (a[t] && a[t] !== "keep" && STATE[a[t]] !== undefined) ch[t] = STATE[a[t]];
  return ch;
};

function PlanCard({ plan }) {
  const { brand, list, missing, change } = plan;
  return (
    <div className="rounded-2xl border border-brand-borderLight bg-white p-3 space-y-2">
      <p className="text-sm font-bold text-brand-charcoal">
        {brand || "All brands"} · {list.length.toLocaleString()} {list.length === 1 ? "color" : "colors"}
        {list.length > 0 && list[0].c && (
          <span className="font-semibold text-brand-softSlate"> ({list.length === 1 ? "#" + list[0].c : `#${list[0].c} – #${list[list.length - 1].c}`})</span>
        )}
      </p>
      {list.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {list.slice(0, 16).map((c) => <Swatch key={c.key} hex={c.h} size={22} finish={c.g} />)}
          {list.length > 16 && <span className="text-xs text-brand-softSlate self-center">+{list.length - 16}</span>}
        </div>
      )}
      {list.length > 0 && list.length <= 6 && (
        <p className="text-xs text-brand-softSlate">{list.map((c) => `${c.n}${c.c ? " #" + c.c : ""}`).join(" · ")}</p>
      )}
      <div className="flex flex-wrap gap-1.5">
        {TYPES.filter(([t]) => change[t] !== undefined).map(([t, label]) => (
          <span key={t} className={`text-xs font-bold px-2 py-1 rounded-lg text-white ${change[t] === 1 ? "bg-emerald-600" : change[t] === 2 ? "bg-rose-600" : "bg-slate-500"}`}>
            {label}: {["Not carried", "Have", "Out"][change[t]]}
          </span>
        ))}
        {!Object.keys(change).length && <span className="text-xs text-brand-softSlate">No stock change</span>}
      </div>
      {missing.length > 0 && <p className="text-xs text-amber-700">Not found: {missing.join(", ")}</p>}
    </div>
  );
}

export default function ColorsAI({ colors, onClose, onSearch, onMessage }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [chat, setChat] = useState([]); // { who: "me" | "ai", text, plans?, done? }
  const endRef = useRef(null);
  const brands = useMemo(() => [...new Set(colors.map((c) => c.b))], [colors]);
  const brandInfo = useMemo(
    () => brands.map((b) => {
      const list = colors.filter((c) => c.b === b);
      return { name: b, count: list.length, examples: list.filter((c) => c.c).slice(0, 4).map((c) => c.c) };
    }),
    [brands, colors],
  );
  useEffect(() => endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }), [chat, busy]);
  useEffect(() => {
    const k = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  async function send(msg) {
    const m = (msg ?? text).trim();
    if (!m || busy) return;
    setText("");
    setChat((c) => [...c, { who: "me", text: m }]);
    setBusy(true);
    try {
      const sb = await getClient();
      const { data, error } = await sb.functions.invoke("colors-ai", { body: { token: getToken(), message: m, brands: brandInfo } });
      let res = data;
      if (error) {
        try { res = await error.context.json(); } catch { res = { error: "AI could not answer. Try again." }; }
      }
      if (res?.error === "not_manager") { lostManager(); throw new Error("Please enter the manager PIN again."); }
      if (res?.error) throw new Error(res.error);
      const actions = Array.isArray(res?.actions) ? res.actions : [];
      const plans = actions.filter((a) => a.type === "set_stock").map((a) => ({ ...resolve(a, colors, brands), change: changeOf(a) }));
      const search = actions.find((a) => a.type === "search");
      setChat((c) => [...c, { who: "ai", text: res?.reply || "", plans, search }]);
    } catch (e) {
      setChat((c) => [...c, { who: "ai", text: e.message, error: true }]);
    } finally {
      setBusy(false);
    }
  }

  async function confirm(i) {
    const item = chat[i];
    setChat((c) => c.map((x, j) => (j === i ? { ...x, applying: true } : x)));
    try {
      let n = 0;
      for (const p of item.plans) {
        if (!p.list.length || !Object.keys(p.change).length) continue;
        await setStock(p.list, p.change);
        n += p.list.length;
      }
      setChat((c) => c.map((x, j) => (j === i ? { ...x, applying: false, done: true } : x)));
      onMessage?.(`Stock updated for ${n} colors.`);
    } catch (e) {
      setChat((c) => c.map((x, j) => (j === i ? { ...x, applying: false, failed: e.message } : x)));
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40" onClick={onClose}>
      <div
        className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl h-[92dvh] sm:h-[80dvh] flex flex-col shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-brand-borderLight shrink-0">
          <h3 className="text-lg font-bold text-brand-charcoal flex items-center gap-2"><Bot size={20} /> Colors AI</h3>
          <button onClick={onClose} className="w-9 h-9 rounded-full flex items-center justify-center text-brand-softSlate" aria-label="Close"><X size={18} /></button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
          {chat.length === 0 && (
            <div className="space-y-3">
              <p className="text-sm text-brand-softSlate">
                Tell the AI what to change, in Vietnamese or English. It shows the exact colors first; nothing changes until you tap <b>Confirm</b>.
              </p>
              <div className="flex flex-wrap gap-1.5">
                {EXAMPLES.map((e) => (
                  <button key={e} onClick={() => send(e)} className="text-sm px-3 py-1.5 rounded-full border border-brand-borderLight bg-brand-warmIvory text-brand-charcoal text-left">
                    {e}
                  </button>
                ))}
              </div>
            </div>
          )}
          {chat.map((m, i) =>
            m.who === "me" ? (
              <div key={i} className="flex justify-end">
                <p className="max-w-[85%] rounded-2xl rounded-br-md bg-brand-charcoal text-white px-3.5 py-2 text-sm whitespace-pre-wrap">{m.text}</p>
              </div>
            ) : (
              <div key={i} className="space-y-2">
                {m.text && <p className={`max-w-[90%] rounded-2xl rounded-bl-md px-3.5 py-2 text-sm whitespace-pre-wrap ${m.error ? "bg-rose-50 text-rose-700" : "bg-brand-warmIvory text-brand-charcoal"}`}>{m.text}</p>}
                {m.plans?.map((p, j) => <PlanCard key={j} plan={p} />)}
                {m.plans?.some((p) => p.list.length && Object.keys(p.change).length) && (
                  m.done ? (
                    <p className="text-sm font-bold text-emerald-700 flex items-center gap-1.5"><Check size={16} strokeWidth={3} /> Done</p>
                  ) : (
                    <div className="flex gap-2">
                      <button onClick={() => confirm(i)} disabled={m.applying} className="flex-1 h-11 rounded-xl bg-emerald-600 text-white font-bold flex items-center justify-center gap-1.5 disabled:opacity-60">
                        {m.applying ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} strokeWidth={3} />} Confirm
                      </button>
                      <button onClick={() => setChat((c) => c.map((x, k) => (k === i ? { ...x, plans: [], text: (x.text ? x.text + "\n" : "") + "(Cancelled)" } : x)))} className="h-11 px-4 rounded-xl border border-brand-borderLight text-brand-softSlate font-semibold">
                        Cancel
                      </button>
                    </div>
                  )
                )}
                {m.failed && <p className="text-sm text-rose-600">{m.failed}</p>}
                {m.search && (
                  <button onClick={() => { onSearch(m.search); onClose(); }} className="h-10 px-3 rounded-xl border border-brand-borderLight text-sm font-semibold text-brand-charcoal">
                    Show “{m.search.query || m.search.brand}” in the list
                  </button>
                )}
              </div>
            ),
          )}
          {busy && <p className="text-sm text-brand-softSlate flex items-center gap-2"><Loader2 size={16} className="animate-spin" /> Thinking…</p>}
          <div ref={endRef} />
        </div>

        <form
          onSubmit={(e) => { e.preventDefault(); send(); }}
          className="shrink-0 border-t border-brand-borderLight p-3 flex gap-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        >
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
            rows={1}
            placeholder="VD: HANG 001 tới 048 có gel và dip"
            className="flex-1 resize-none min-h-11 max-h-28 px-3 py-2.5 rounded-xl border border-brand-borderLight bg-white text-base text-brand-charcoal focus:outline-none focus:border-brand-gold"
          />
          <button type="submit" disabled={busy || !text.trim()} className="w-11 h-11 rounded-xl bg-brand-charcoal text-white flex items-center justify-center disabled:opacity-40" aria-label="Send">
            <Send size={18} />
          </button>
        </form>
      </div>
    </div>
  );
}
