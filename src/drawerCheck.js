import { inSalon, stockOf, qtyOf } from "./colors.js";
import { normCode, hasGel, hasReg } from "./drawers.js";

// Compare the boxes in the drawers with the Stock counts, color by color.
// A DND box holds one gel + one regular (unless the spot is marked "gel only" / "regular only"),
// so Stock "Gel 2 · Regular 2" means 2 boxes should be in the drawers. Boxes taken out still count.
// status: ok · short (some placed, not all) · notplaced (none placed yet) · extra (more than Stock) ·
//         mixed (one type short, the other extra) · nostock (in a drawer but not carried in Stock) · uncounted

const keyOf = (brand, code) => `${String(brand || "").toLowerCase()}|${normCode(code)}`;

function placedFor(drawers, slots, key) {
  const brandOf = new Map(drawers.map((d) => [d.name, d.brand]));
  const p = { gel: 0, reg: 0, boxes: 0 };
  for (const s of slots) {
    if (keyOf(brandOf.get(s.drawer), s.code) !== key) continue;
    p.boxes++;
    if (hasGel(s)) p.gel++;
    if (hasReg(s)) p.reg++;
  }
  return p;
}

function wanted(c) {
  if (!c || !inSalon(c)) return null;
  const st = stockOf(c);
  const w = {};
  for (const t of ["gel", "reg"]) {
    if (st[t] === 0 || st[t] === 2) w[t] = 0; // not carried / out
    else { const n = qtyOf(c, t); w[t] = n == null ? null : n; }
  }
  return w;
}

function judge(c, p, code) {
  const w = wanted(c);
  const row = { key: keyOf(c?.b, code), code: normCode(code), color: c, placed: p, want: w };
  if (!w) return { ...row, status: p.boxes ? "nostock" : "none" };
  if (w.gel == null || w.reg == null) return { ...row, status: p.boxes ? "uncounted" : (w.gel || w.reg) ? "notplaced" : "none" };
  const dg = p.gel - w.gel, dr = p.reg - w.reg;
  if (!p.boxes) return { ...row, status: w.gel || w.reg ? "notplaced" : "none", dg, dr };
  if (!dg && !dr) return { ...row, status: "ok", dg, dr };
  const status = dg <= 0 && dr <= 0 ? "short" : dg >= 0 && dr >= 0 ? "extra" : "mixed";
  return { ...row, status, dg, dr };
}

// every color worth listing, for the drawers' brands
export function checkDrawers(colors, drawers, slots) {
  const brands = new Set(drawers.map((d) => d.brand.toLowerCase()));
  const byKey = new Map();
  for (const c of colors || []) if (c.c && brands.has(c.b.toLowerCase())) { const k = keyOf(c.b, c.c); if (!byKey.has(k) || inSalon(c)) byKey.set(k, c); }
  const brandOf = new Map(drawers.map((d) => [d.name, d.brand]));
  const placed = new Map();
  for (const s of slots) {
    const k = keyOf(brandOf.get(s.drawer), s.code);
    const p = placed.get(k) || { gel: 0, reg: 0, boxes: 0 };
    p.boxes++;
    if (hasGel(s)) p.gel++;
    if (hasReg(s)) p.reg++;
    placed.set(k, p);
  }
  const rows = [];
  for (const [k, c] of byKey) {
    const r = judge(c, placed.get(k) || { gel: 0, reg: 0, boxes: 0 }, c.c);
    if (r.status !== "none") rows.push(r);
  }
  for (const [k, p] of placed) if (!byKey.has(k)) rows.push({ key: k, code: k.split("|")[1], color: null, placed: p, want: null, status: "nostock" });
  return rows;
}

// one code, as it would be if `change` were saved: { drawer, layer, lane, pos, code, kind }
export function checkCode(colors, drawers, slots, brand, code, change) {
  if (!normCode(code)) return null;
  let list = slots;
  if (change) {
    list = slots.filter((s) => !(s.drawer === change.drawer && s.layer === change.layer && s.lane === change.lane && s.pos === change.pos));
    if (normCode(change.code)) list = [...list, { ...change, code: normCode(change.code) }];
  }
  const k = keyOf(brand, code);
  let c = null;
  for (const x of colors || []) if (x.c && keyOf(x.b, x.c) === k && (!c || inSalon(x))) c = x;
  return judge(c, placedFor(drawers, list, k), code);
}

// ---------- words ----------
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export function stockText(r) {
  if (!r.want) return "Not in Stock";
  const f = (n) => (n == null ? "?" : n);
  return `Stock: Gel ${f(r.want.gel)} · Regular ${f(r.want.reg)}`;
}
export function placedText(r) {
  const p = r.placed;
  if (!p.boxes) return "In drawers: none";
  return p.gel === p.boxes && p.reg === p.boxes ? `In drawers: ${plural(p.boxes, "box", "boxes")}` : `In drawers: Gel ${p.gel} · Regular ${p.reg}`;
}
export function verdict(r) {
  switch (r.status) {
    case "ok": return "Matches Stock";
    case "notplaced": return "Not in a drawer yet";
    case "nostock": return "Not marked in Stock";
    case "uncounted": return "Stock not counted yet";
    default: {
      if (r.dg === r.dr) return r.dg < 0 ? `${plural(-r.dg, "box", "boxes")} missing` : `${plural(r.dg, "box", "boxes")} too many`;
      const part = (d, l) => (d < 0 ? `${-d} ${l} missing` : d > 0 ? `${d} ${l} too many` : "");
      return [part(r.dg, "gel"), part(r.dr, "regular")].filter(Boolean).join(" · ");
    }
  }
}
export const TONE = {
  ok: "text-emerald-700",
  short: "text-amber-700",
  notplaced: "text-brand-softSlate",
  extra: "text-rose-700",
  mixed: "text-rose-700",
  nostock: "text-rose-700",
  uncounted: "text-brand-softSlate",
};
// boxes that shouldn't be there (or more than Stock says) get a red mark in the drawer map
export const isOver = (r) => r && (r.status === "extra" || r.status === "mixed" || r.status === "nostock");
