import { useEffect, useMemo, useRef, useState } from "react";
import { X, ImagePlus, Camera, Sparkles, Pointer, Check, Store } from "lucide-react";
import Swatch from "./Swatch.jsx";
import { rgbToLab, hexToLab, labDistance, inSalon, stockCount } from "./colors.js";

// Match from photo: a customer's design picture -> its main colors -> the closest shades of each brand.
// The photo stays on this device (nothing is uploaded).

const toHex = ([r, g, b]) => [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");

// main colors of a picture: k-means on a small copy, in Lab
function mainColors(ctx, w, h) {
  const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 9000)));
  const px = [];
  const data = ctx.getImageData(0, 0, w, h).data;
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const i = (y * w + x) * 4;
      if (data[i + 3] < 200) continue;
      const rgb = [data[i], data[i + 1], data[i + 2]];
      px.push({ rgb, lab: rgbToLab(rgb) });
    }
  }
  if (!px.length) return [];
  const K = 8;
  // spread-out starting points (farthest-first)
  const centers = [px[Math.floor(px.length / 2)].lab.slice()];
  while (centers.length < K) {
    let best = null, bestD = -1;
    for (let i = 0; i < px.length; i += 7) {
      const d = Math.min(...centers.map((c) => labDistance(c, px[i].lab)));
      if (d > bestD) { bestD = d; best = px[i]; }
    }
    if (!best || bestD < 4) break;
    centers.push(best.lab.slice());
  }
  let groups = [];
  for (let iter = 0; iter < 10; iter++) {
    groups = centers.map(() => ({ n: 0, lab: [0, 0, 0], rgb: [0, 0, 0] }));
    for (const p of px) {
      let bi = 0, bd = Infinity;
      centers.forEach((c, i) => { const d = labDistance(c, p.lab); if (d < bd) { bd = d; bi = i; } });
      const g = groups[bi];
      g.n++;
      for (let k = 0; k < 3; k++) { g.lab[k] += p.lab[k]; g.rgb[k] += p.rgb[k]; }
    }
    groups.forEach((g, i) => { if (g.n) centers[i] = g.lab.map((v) => v / g.n); });
  }
  let out = groups
    .filter((g) => g.n)
    .map((g) => ({ lab: g.lab.map((v) => v / g.n), hex: toHex(g.rgb.map((v) => v / g.n)), share: g.n / px.length }));
  // merge near-identical colors, drop specks
  out.sort((a, b) => b.share - a.share);
  const merged = [];
  for (const c of out) {
    const same = merged.find((m) => labDistance(m.lab, c.lab) < 10);
    if (same) same.share += c.share;
    else merged.push(c);
  }
  // plain white / gray backgrounds go last: the nails are usually the colorful part
  const plain = (c) => Math.hypot(c.lab[1], c.lab[2]) < 8 && (c.lab[0] > 85 || c.lab[0] < 12);
  return merged
    .filter((c) => c.share >= 0.025)
    .sort((a, b) => (plain(a) - plain(b)) || b.share - a.share)
    .slice(0, 6);
}

export default function PhotoMatch({ colors, onPick, onClose }) {
  const [url, setUrl] = useState("");
  const [palette, setPalette] = useState([]);
  const [picked, setPicked] = useState(null); // { hex, x, y } (x, y = 0..1 on the photo when tapped)
  const [brand, setBrand] = useState("");
  const [sparkleOnly, setSparkleOnly] = useState(false);
  const [error, setError] = useState("");
  const canvasRef = useRef(null);
  const fileRef = useRef(null);
  const cameraRef = useRef(null);

  useEffect(() => () => url && URL.revokeObjectURL(url), [url]);
  useEffect(() => {
    const k = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  function loadFile(file) {
    if (!file) return;
    setError("");
    const u = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 900 / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = canvasRef.current;
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, w, h);
      const pal = mainColors(ctx, w, h);
      setUrl((old) => { if (old) URL.revokeObjectURL(old); return u; });
      setPalette(pal);
      setPicked(pal[0] ? { hex: pal[0].hex } : null);
    };
    img.onerror = () => { URL.revokeObjectURL(u); setError("This file is not a picture this phone can open."); };
    img.src = u;
  }

  // tap on a nail: average a small spot under the finger
  function tap(e) {
    const canvas = canvasRef.current;
    if (!canvas || !canvas.width) return;
    const r = e.currentTarget.getBoundingClientRect();
    const fx = (e.clientX - r.left) / r.width;
    const fy = (e.clientY - r.top) / r.height;
    const cx = Math.round(fx * canvas.width), cy = Math.round(fy * canvas.height);
    const rad = Math.max(2, Math.round(canvas.width / 120));
    const x0 = Math.max(0, cx - rad), y0 = Math.max(0, cy - rad);
    const w = Math.min(canvas.width - x0, rad * 2 + 1), h = Math.min(canvas.height - y0, rad * 2 + 1);
    const d = canvas.getContext("2d", { willReadFrequently: true }).getImageData(x0, y0, w, h).data;
    // median, so a shine spot or a speck of glitter doesn't throw it off
    const list = [];
    for (let i = 0; i < d.length; i += 4) list.push([d[i], d[i + 1], d[i + 2]]);
    list.sort((a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2]));
    const mid = list.slice(Math.floor(list.length * 0.25), Math.ceil(list.length * 0.75) || 1);
    const avg = [0, 1, 2].map((k) => mid.reduce((s, p) => s + p[k], 0) / mid.length);
    setPicked({ hex: toHex(avg), x: fx, y: fy });
  }

  const brands = useMemo(() => [...new Set((colors || []).map((c) => c.b))], [colors]);

  // closest shades. Salon has some marked: the salon's bottles first (any brand), then the closest bottles
  // the salon doesn't have, best 3 of each brand. Nothing marked yet: best 3 of each brand.
  const hasStock = stockCount() > 0;
  const [inMatches, matches] = useMemo(() => {
    if (!picked || !colors) return [[], []];
    const target = hexToLab(picked.hex);
    const inList = [];
    const byBrand = new Map();
    for (const c of colors) {
      if (!c.h || (brand && c.b !== brand) || (sparkleOnly && !c.g)) continue;
      const d = labDistance(target, hexToLab(c.h));
      if (hasStock && inSalon(c)) { inList.push([d, c]); continue; }
      if (!byBrand.has(c.b)) byBrand.set(c.b, []);
      byBrand.get(c.b).push([d, c]);
    }
    const n = brand ? 12 : 3;
    return [
      inList.sort((x, y) => x[0] - y[0]).slice(0, brand ? 12 : 8),
      [...byBrand.entries()]
        .map(([b, list]) => [b, list.sort((x, y) => x[0] - y[0]).slice(0, n)])
        .sort((a, b) => a[1][0][0] - b[1][0][0]),
    ];
  }, [picked, colors, brand, sparkleOnly, hasStock]);

  const closeness = (d) => (d < 5 ? "Very close" : d < 10 ? "Close" : d < 18 ? "Similar" : "Nearest");

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40" onClick={onClose}>
      <div
        className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl h-[92dvh] sm:h-auto sm:max-h-[92dvh] overflow-y-auto shadow-xl pb-[max(1rem,env(safe-area-inset-bottom))]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 bg-white flex items-center justify-between px-5 pt-4 pb-3 border-b border-brand-borderLight">
          <h3 className="text-lg font-bold text-brand-charcoal flex items-center gap-2"><ImagePlus size={20} /> Match from photo</h3>
          <button onClick={onClose} className="w-9 h-9 rounded-full flex items-center justify-center text-brand-softSlate" aria-label="Close"><X size={18} /></button>
        </div>

        <canvas ref={canvasRef} className="hidden" />
        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { loadFile(e.target.files?.[0]); e.target.value = ""; }} />
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { loadFile(e.target.files?.[0]); e.target.value = ""; }} />

        <div className="p-5 space-y-4">
          {!url ? (
            <div className="rounded-2xl border-2 border-dashed border-brand-borderGold bg-brand-lightGold/50 p-6 text-center space-y-3">
              <p className="text-sm text-brand-softSlate">Pick the customer's design photo (screenshot, Instagram, text message…). The app finds its main colors and the closest shades of every brand.</p>
              <div className="flex gap-2 justify-center">
                <button onClick={() => fileRef.current?.click()} className="h-11 px-4 rounded-xl bg-brand-charcoal text-white font-bold flex items-center gap-1.5"><ImagePlus size={18} /> Choose photo</button>
                <button onClick={() => cameraRef.current?.click()} className="h-11 px-4 rounded-xl border border-brand-borderLight bg-white text-brand-charcoal font-semibold flex items-center gap-1.5"><Camera size={18} /> Camera</button>
              </div>
              {error && <p className="text-sm text-rose-600">{error}</p>}
            </div>
          ) : (
            <>
              <div className="relative mx-auto w-fit">
                <img
                  src={url}
                  alt="Design"
                  onClick={tap}
                  className="block max-h-[42dvh] max-w-full w-auto rounded-2xl cursor-crosshair select-none"
                  draggable={false}
                />
                {picked?.x !== undefined && (
                  <span
                    className="absolute w-7 h-7 -ml-3.5 -mt-3.5 rounded-full border-[3px] border-white shadow-[0_0_0_1.5px_rgba(0,0,0,.6)] pointer-events-none"
                    style={{ left: `${picked.x * 100}%`, top: `${picked.y * 100}%`, background: "#" + picked.hex }}
                  />
                )}
              </div>
              <p className="text-xs text-brand-softSlate flex items-center gap-1 justify-center"><Pointer size={13} /> Tap a nail in the photo for its exact color</p>

              <div>
                <p className="text-xs font-semibold text-brand-softSlate mb-1.5">Main colors in the photo</p>
                <div className="flex flex-wrap gap-2">
                  {palette.map((c) => (
                    <button
                      key={c.hex}
                      onClick={() => setPicked({ hex: c.hex })}
                      className={`rounded-full p-0.5 border-2 ${picked?.hex === c.hex && picked?.x === undefined ? "border-brand-gold" : "border-transparent"}`}
                      aria-label={"Color #" + c.hex}
                    >
                      <Swatch hex={c.hex} size={40} />
                    </button>
                  ))}
                  {picked?.x !== undefined && (
                    <span className="rounded-full p-0.5 border-2 border-brand-gold" title="Tapped color"><Swatch hex={picked.hex} size={40} /></span>
                  )}
                </div>
              </div>

              <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-5 px-5 pb-0.5">
                <button
                  onClick={() => setSparkleOnly((v) => !v)}
                  className={`px-3 h-9 rounded-full text-sm font-semibold whitespace-nowrap border flex items-center gap-1 ${sparkleOnly ? "bg-brand-lightGold border-brand-gold text-brand-charcoal" : "bg-white text-brand-softSlate border-brand-borderLight"}`}
                >
                  <Sparkles size={14} /> Sparkle
                </button>
                {["", ...brands].map((b) => (
                  <button
                    key={b || "all"}
                    onClick={() => setBrand(b)}
                    className={`px-3 h-9 rounded-full text-sm font-semibold whitespace-nowrap border ${brand === b ? "bg-brand-charcoal text-white border-brand-charcoal" : "bg-white text-brand-softSlate border-brand-borderLight"}`}
                  >
                    {b || "All brands"}
                  </button>
                ))}
              </div>

              {picked && (
                <div className="space-y-3">
                  {hasStock && (
                    <div>
                      <p className="text-sm font-bold text-emerald-700 mb-1 flex items-center gap-1.5"><Store size={15} /> In salon</p>
                      {inMatches.length === 0 ? (
                        <p className="text-sm text-brand-softSlate py-2">The salon has no shades to compare here.</p>
                      ) : (
                        <ul className="bg-white rounded-2xl border border-emerald-200 divide-y divide-brand-borderLight overflow-hidden">
                          {inMatches.map(([d, c]) => (
                            <li key={c.key}>
                              <button onClick={() => onPick(c)} className="w-full flex items-center gap-3 px-3 py-2 text-left active:bg-brand-warmIvory">
                                <span className="relative shrink-0">
                                  <Swatch hex={c.h} size={36} finish={c.g} />
                                  <span className="absolute -right-1 -bottom-1 w-4 h-4 rounded-full bg-emerald-600 text-white flex items-center justify-center ring-2 ring-white"><Check size={10} strokeWidth={3} /></span>
                                </span>
                                <span className="flex-1 min-w-0">
                                  <span className="block font-semibold text-brand-charcoal truncate">{c.n}</span>
                                  <span className="block text-xs text-brand-softSlate truncate">
                                    <b className="text-brand-charcoal">{c.b}</b>{c.c && <> · <b className="text-brand-charcoal">#{c.c}</b></>}
                                  </span>
                                </span>
                                <span className={`text-[11px] font-semibold shrink-0 ${d < 10 ? "text-emerald-600" : "text-brand-softSlate"}`}>{closeness(d)}</span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                      {matches.length > 0 && (
                        <p className="text-sm font-bold text-brand-softSlate mt-4 flex items-center gap-1.5">
                          <span className="w-3.5 h-3.5 rounded-full border-2 border-dashed border-slate-400" /> Not in salon
                        </p>
                      )}
                    </div>
                  )}
                  {!hasStock && matches.length === 0 && <p className="text-sm text-brand-softSlate text-center py-4">No shades to compare.</p>}
                  {matches.map(([b, list]) => (
                    <div key={b} className={hasStock ? "opacity-60" : ""}>
                      <p className="text-xs font-bold text-brand-charcoal mb-1">{b}</p>
                      <ul className={`rounded-2xl divide-y overflow-hidden ${hasStock ? "bg-slate-50 border border-dashed border-slate-300 divide-slate-200" : "bg-white border border-brand-borderLight divide-brand-borderLight"}`}>
                        {list.map(([d, c]) => (
                          <li key={c.key}>
                            <button onClick={() => onPick(c)} className="w-full flex items-center gap-3 px-3 py-2 text-left active:bg-brand-warmIvory">
                              <Swatch hex={c.h} size={36} finish={c.g} />
                              <span className="flex-1 min-w-0">
                                <span className="block font-semibold text-brand-charcoal truncate">{c.n}</span>
                                <span className="block text-xs text-brand-softSlate truncate">
                                  <b className="text-brand-charcoal">{c.b}</b>{c.c && <> · <b className="text-brand-charcoal">#{c.c}</b></>}
                                </span>
                              </span>
                              <span className={`text-[11px] font-semibold shrink-0 ${d < 10 ? "text-emerald-600" : "text-brand-softSlate"}`}>{closeness(d)}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex gap-2">
                <button onClick={() => fileRef.current?.click()} className="flex-1 h-11 rounded-xl border border-brand-borderLight text-brand-charcoal font-semibold flex items-center justify-center gap-1.5"><ImagePlus size={16} /> Other photo</button>
                <button onClick={() => cameraRef.current?.click()} className="flex-1 h-11 rounded-xl border border-brand-borderLight text-brand-charcoal font-semibold flex items-center justify-center gap-1.5"><Camera size={16} /> Camera</button>
              </div>
              <p className="text-[11px] text-brand-softSlate text-center">Photo light and filters change colors: check the suggested bottles against the real chart.</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
