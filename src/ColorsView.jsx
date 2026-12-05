import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Search, X, Plus, Pencil, Loader2, ExternalLink, EyeOff, Trash2, Palette, Sparkles, ImagePlus } from "lucide-react";
import {
  useColors, FAMILIES, FAMILY_NAMES, FINISHES, finishLabel, familyDot, familyFromHex, matchScore, colorDistance, saveColor, removeColor,
} from "./colors.js";

import Swatch from "./Swatch.jsx";
import PhotoMatch from "./PhotoMatch.jsx";

// Colors tab (manager / owner only): type a shade name or number, see the brand, number and main color.
const MAIN_BRANDS = ["DND", "OPI", "HANG", "SC", "essie"];
const PAGE = 60;

const codeText = (c) => (c.c ? "#" + c.c : "");
const lineText = (c) => {
  if (c.b !== "OPI" || !c.l) return c.l || "";
  const names = { NL: "Lacquer", GC: "Gel", DP: "Dip", IS: "Infinite Shine", NA: "Nature Strong", RD: "RapiDry" };
  return c.l.split(" / ").map((x) => names[x] || x).join(" · ");
};

export default function ColorsView({ onMessage }) {
  const { colors, loadError } = useColors();
  const [query, setQuery] = useState("");
  const q = useDeferredValue(query);
  const [brand, setBrand] = useState("");
  const [family, setFamily] = useState("");
  const [sparkleOnly, setSparkleOnly] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [open, setOpen] = useState(null); // shade shown in the detail popup
  const [editing, setEditing] = useState(null); // { color } or { color: null } for a new shade
  const [photoOpen, setPhotoOpen] = useState(false); // "Match from photo" panel
  useEffect(() => setLimit(PAGE), [q, brand, family, sparkleOnly]);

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
      const s = matchScore(c, q);
      if (s > 0) list.push([s, c]);
    }
    if (q.trim()) list.sort((a, b) => b[0] - a[0] || a[1].n.localeCompare(b[1].n));
    else list.sort((a, b) => a[1].b.localeCompare(b[1].b) || a[1].n.localeCompare(b[1].n));
    return list.map(([, c]) => c);
  }, [colors, q, brand, family, sparkleOnly]);
  // nothing typed matches exactly: say so, and the list below is the closest guesses (best first)
  const typoOnly = q.trim() && results.length > 0 && matchScore(results[0], q) < 85;

  if (!colors) {
    return (
      <div className="py-20 flex justify-center text-brand-softSlate">
        <Loader2 className="animate-spin" />
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-3">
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

      <p className="text-xs text-brand-softSlate px-1">
        {typoOnly ? <>No exact match. Closest names first — did you mean <b className="text-brand-charcoal">{results[0].n}</b>?</> : <>{results.length.toLocaleString()} colors</>}
      </p>

      <ul className="bg-white rounded-2xl border border-brand-borderLight divide-y divide-brand-borderLight overflow-hidden">
        {results.slice(0, limit).map((c) => (
          <li key={c.key}>
            <button onClick={() => setOpen(c)} className="w-full flex items-center gap-3 px-3 py-2.5 text-left active:bg-brand-warmIvory">
              <Swatch hex={c.h} finish={c.g} />
              <span className="flex-1 min-w-0">
                <span className="block font-semibold text-brand-charcoal truncate">{c.n}</span>
                <span className="block text-xs text-brand-softSlate truncate">
                  <b className="text-brand-charcoal">{c.b}</b>
                  {c.c && <> · <b className="text-brand-charcoal">{codeText(c)}</b></>}
                  {lineText(c) && lineText(c) !== c.b && <> · {lineText(c)}</>}
                </span>
              </span>
              {(c.f || c.g) && (
                <span className="flex flex-col items-end gap-0.5 shrink-0">
                  {c.f && (
                    <span className="text-[11px] font-semibold text-brand-softSlate flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-full border border-black/10" style={{ background: familyDot(c.f) }} />
                      {c.f}
                    </span>
                  )}
                  {c.g && (
                    <span className="text-[10px] font-bold text-brand-gold flex items-center gap-0.5">
                      <Sparkles size={11} /> {finishLabel(c.g)}
                    </span>
                  )}
                </span>
              )}
            </button>
          </li>
        ))}
        {results.length === 0 && <li className="px-4 py-10 text-center text-sm text-brand-softSlate">No colors found.</li>}
      </ul>
      {results.length > limit && (
        <button onClick={() => setLimit((n) => n + PAGE * 2)} className="w-full h-11 rounded-xl border border-brand-borderLight bg-white text-sm font-semibold text-brand-softSlate">
          Show more ({(results.length - limit).toLocaleString()} left)
        </button>
      )}

      {photoOpen && <PhotoMatch colors={colors} onPick={setOpen} onClose={() => setPhotoOpen(false)} />}
      {open && (
        <ColorDetail
          color={open}
          colors={colors}
          onPick={setOpen}
          onEdit={() => { setEditing({ color: open }); setOpen(null); }}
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

function ColorDetail({ color: c, colors, onPick, onEdit, onClose }) {
  const similar = useMemo(() => {
    if (!c.h) return [];
    return colors
      .filter((x) => x.key !== c.key && x.h && x.b !== c.b)
      .map((x) => [colorDistance(c.h, x.h), x])
      .sort((a, b) => a[0] - b[0])
      .slice(0, 6)
      .map(([, x]) => x);
  }, [c, colors]);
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

        {similar.length > 0 && (
          <div>
            <h4 className="text-sm font-bold text-brand-charcoal mb-2">Close colors in other brands</h4>
            <ul className="space-y-1">
              {similar.map((x) => (
                <li key={x.key}>
                  <button onClick={() => onPick(x)} className="w-full flex items-center gap-3 px-2 py-1.5 rounded-xl text-left active:bg-brand-warmIvory">
                    <Swatch hex={x.h} size={32} finish={x.g} />
                    <span className="flex-1 min-w-0 text-sm">
                      <span className="block font-semibold text-brand-charcoal truncate">{x.n}</span>
                      <span className="block text-xs text-brand-softSlate">{x.b} {codeText(x)}</span>
                    </span>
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
