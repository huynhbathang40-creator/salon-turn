import { useEffect, useState } from "react";
import { getClient, hasCloud } from "./db.js";
import { getToken, lostManager } from "./auth.js";

// Polish color lookup (Colors tab, manager/owner only).
// Built-in list: DND / DC / DIVA, OPI and essie shades taken from the brands' own websites (src/data/polish-colors.json,
// loaded only when the tab is opened). Shades added or edited in the app are kept in the "polish_colors" table
// and show on every device right away. A row with base_key edits (or hides) one built-in shade.

export const FAMILIES = [
  ["Red", "#c8102e"], ["Pink", "#f06292"], ["Orange", "#f57c00"], ["Yellow", "#fbc02d"],
  ["Green", "#2e7d32"], ["Blue", "#1e63c4"], ["Purple", "#7b3fa0"], ["Brown", "#7b4a2e"],
  ["Nude", "#e3c3a8"], ["White", "#f7f5f2"], ["Gray", "#9e9e9e"], ["Black", "#1b1b1b"],
];
// sparkly finishes (only these get the sparkle look; plain creme / jelly / sheer shades stay flat)
export const FINISHES = [["glitter", "Glitter"], ["shimmer", "Shimmer"], ["cateye", "Cat eye"], ["metallic", "Chrome / metallic"]];
export const finishLabel = (g) => (FINISHES.find(([k]) => k === g) || [])[1] || "";
export const FAMILY_NAMES = FAMILIES.map(([n]) => n);
export const familyDot = (f) => (FAMILIES.find(([n]) => n === f) || [null, "#ccc"])[1];

// key of a built-in shade (stays the same when the list is refreshed)
export const baseKey = (c) => [c.b, c.l || "", c.c || "", c.n].join("|").toLowerCase();

// main color group from a hex color (same rules as the script that built the list)
export function familyFromHex(hex) {
  const h = (hex || "").replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(h)) return "";
  const r = parseInt(h.slice(0, 2), 16) / 255, g = parseInt(h.slice(2, 4), 16) / 255, b = parseInt(h.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), L = (max + min) / 2, d = max - min;
  const S = d === 0 ? 0 : d / (1 - Math.abs(2 * L - 1));
  let H = 0;
  if (d) H = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  H = (H * 60 + 360) % 360;
  if (L < 0.12) return "Black";
  if (S < 0.12 || (S < 0.2 && L < 0.35)) return L > 0.88 ? "White" : L > 0.2 ? "Gray" : "Black";
  if (L > 0.93) return "White";
  if ((H < 45 || H >= 345) && S < 0.3) return L > 0.6 ? "Nude" : "Brown";
  if (H < 15 || H >= 345) { if (L > 0.72 || (L > 0.6 && S < 0.85)) return S > 0.35 ? "Pink" : "Nude"; if (L < 0.32 && S < 0.55) return "Brown"; return "Red"; }
  if (H < 45) { if ((L < 0.5 && S < 0.75) || L < 0.35) return "Brown"; if (L > 0.72) return "Nude"; return "Orange"; }
  if (H < 70) { if (L < 0.4) return H < 55 ? "Brown" : "Green"; if (S < 0.45 && L > 0.6) return "Nude"; return "Yellow"; }
  if (H < 170) return "Green";
  if (H < 255) return "Blue";
  if (H < 290) return "Purple";
  if (H < 330) return L < 0.45 && H < 310 ? "Purple" : "Pink";
  return L > 0.45 ? "Pink" : "Red";
}

// ---------- built-in list ----------
let builtIn = null;
let builtInPromise = null;
function loadBuiltIn() {
  if (!builtInPromise) {
    builtInPromise = import("./data/polish-colors.json").then((m) => {
      builtIn = (m.default || m).map((c) => ({ ...c, key: baseKey(c) }));
      emit();
    });
  }
  return builtInPromise;
}

// ---------- shades saved in the app ----------
const CACHE_KEY = "salon-turn-polish-colors-v1";
let custom = (() => { try { return JSON.parse(localStorage.getItem(CACHE_KEY) || "null"); } catch { return null; } })();
let loadError = false;
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn({}));

async function loadCustom() {
  try {
    const sb = await getClient();
    const { data, error } = await sb.from("polish_colors").select("id,base_key,brand,line,code,name,hex,family,finish,hidden").order("updated_at");
    if (error) throw error;
    custom = data;
    loadError = false;
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(custom)); } catch { /* ignore */ }
  } catch (e) {
    console.error(e);
    loadError = true;
  }
  emit();
}

// ---------- which shades the salon has, per product type ----------
// state per type: 0 = salon doesn't carry it, 1 = have it, 2 = carried but out (needs reordering)
export const TYPES = [["gel", "Gel", "G"], ["reg", "Regular", "R"], ["dip", "Dip", "D"]];
const STOCK_KEY = "salon-turn-polish-stock-v3";
let stock = (() => { try { return new Map(JSON.parse(localStorage.getItem(STOCK_KEY) || "[]")); } catch { return new Map(); } })();
const saveStockCache = () => { try { localStorage.setItem(STOCK_KEY, JSON.stringify([...stock])); } catch { /* ignore */ } };
async function loadStock() {
  try {
    const sb = await getClient();
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from("polish_stock").select("key,gel,reg,dip,gel_n,reg_n,dip_n,counted_at").range(from, from + 999);
      if (error) throw error;
      rows.push(...data);
      if (data.length < 1000) break;
    }
    stock = new Map(rows.map((r) => [r.key, { gel: r.gel, reg: r.reg, dip: r.dip, gel_n: r.gel_n, reg_n: r.reg_n, dip_n: r.dip_n, at: r.counted_at }]));
    saveStockCache();
  } catch (e) {
    console.error(e);
  }
  emit();
}
const NONE = { gel: 0, reg: 0, dip: 0 };
export const stockOf = (c) => stock.get(c.key) || NONE;
export const inSalon = (c) => stock.has(c.key);
export const isOut = (c) => { const s = stock.get(c.key); return Boolean(s && (s.gel === 2 || s.reg === 2 || s.dip === 2)); };
export const stockCount = () => stock.size;

// ---------- counts (bottles / jars) ----------
// a count of LOW or less shows "Low" and goes on the shopping list; 0 = out
export const LOW = 1;
export const qtyOf = (c, t) => { const v = stock.get(c.key)?.[t + "_n"]; return v === undefined ? null : v; };
export const lowTypes = (c) => { const s = stock.get(c.key); return s ? TYPES.filter(([t]) => s[t] === 1 && s[t + "_n"] != null && s[t + "_n"] <= LOW) : []; };
export const isLow = (c) => lowTypes(c).length > 0;
export const countedAt = (c) => stock.get(c.key)?.at || null;

// set counts (add=false, from counting the shelf) or add to them (add=true, just bought).
// change = { gel?, reg?, dip? } numbers; a type left out stays as it is. 0 = out, 1+ = have, -1 = "?" (unknown, don't need to buy).
export async function setQty(list, change, add = false) {
  const keys = list.map((c) => c.key);
  const before = new Map(stock);
  for (const k of keys) {
    const next = { ...(stock.get(k) || NONE) };
    for (const [t] of TYPES) {
      const v = change[t];
      if (v === undefined || v === null) continue;
      if (!add && v === -1) { next[t + "_n"] = null; next[t] = 1; continue; } // "?" = count unknown, not on the shopping list
      const n = Math.max(0, Math.min(999, add ? (next[t + "_n"] || 0) + v : v));
      next[t + "_n"] = n;
      next[t] = n > 0 ? 1 : 2;
    }
    if (!add) next.at = new Date().toISOString();
    stock.set(k, next);
  }
  emit();
  if (!hasCloud) return;
  try {
    const sb = await getClient();
    for (let i = 0; i < keys.length; i += 1000) {
      const { error } = await sb.rpc("set_polish_qty", {
        p_token: getToken(), p_keys: keys.slice(i, i + 1000),
        p_gel: change.gel ?? null, p_reg: change.reg ?? null, p_dip: change.dip ?? null, p_add: add,
      });
      if (error) {
        if (/not_manager/.test(error.message)) lostManager();
        throw new Error(clean(error));
      }
    }
    saveStockCache();
  } catch (e) {
    stock = before;
    emit();
    throw e;
  }
}

// change stock for one or many shades; change = { gel?, reg?, dip? } (a type left out stays as it is).
// Shows right away, then syncs to every device.
export async function setStock(list, change) {
  const keys = list.map((c) => c.key);
  const before = new Map(stock);
  for (const k of keys) {
    const next = { ...(stock.get(k) || NONE) };
    for (const [t] of TYPES) {
      const v = change[t];
      if (v === undefined || v === null) continue;
      next[t] = v;
      const n = t + "_n";
      if (v === 0) next[n] = null; else if (v === 2) next[n] = 0; else if (next[n] === 0) next[n] = null;
    }
    if (next.gel || next.reg || next.dip) stock.set(k, next);
    else stock.delete(k);
  }
  emit();
  if (!hasCloud) return;
  try {
    const sb = await getClient();
    for (let i = 0; i < keys.length; i += 1000) {
      const { error } = await sb.rpc("set_polish_stock", {
        p_token: getToken(), p_keys: keys.slice(i, i + 1000),
        p_gel: change.gel ?? null, p_reg: change.reg ?? null, p_dip: change.dip ?? null,
      });
      if (error) {
        if (/not_manager/.test(error.message)) lostManager();
        throw new Error(clean(error));
      }
    }
    saveStockCache();
  } catch (e) {
    stock = before;
    emit();
    throw e;
  }
}

let started = false;
function start() {
  loadBuiltIn();
  if (started || !hasCloud) return;
  started = true;
  loadCustom();
  loadStock();
  getClient().then((sb) =>
    sb.channel("polish-stock")
      .on("postgres_changes", { event: "*", schema: "public", table: "polish_stock" }, () => loadStock())
      .subscribe()
  );
  getClient().then((sb) =>
    sb.channel("polish-colors")
      .on("postgres_changes", { event: "*", schema: "public", table: "polish_colors" }, () => loadCustom())
      .subscribe()
  );
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { loadCustom(); loadStock(); } });
}

function merged() {
  if (!builtIn) return null;
  const rows = custom || [];
  const byBase = new Map(rows.filter((r) => r.base_key).map((r) => [r.base_key, r]));
  const fromRow = (r, base) => ({
    ...(base || {}),
    b: r.brand, l: r.line || "", c: r.code || "", n: r.name, h: (r.hex || "").replace("#", ""),
    f: r.family || familyFromHex(r.hex), g: r.finish || "", key: r.base_key || "id:" + r.id, id: r.id, edited: true,
  });
  const list = [];
  for (const c of builtIn) {
    const r = byBase.get(c.key);
    if (!r) list.push(c);
    else if (!r.hidden) list.push(fromRow(r, c));
  }
  for (const r of rows) if (!r.base_key && !r.hidden) list.push({ ...fromRow(r), added: true });
  return list;
}

export function useColors() {
  const [, tick] = useState(0);
  useEffect(() => {
    const fn = () => tick((n) => n + 1);
    listeners.add(fn);
    start();
    return () => listeners.delete(fn);
  }, []);
  return { colors: merged(), loadError };
}

function clean(e) {
  return (e?.message || "Could not save").replace(/^.*?:\s*/, "");
}

// color: the shade being edited (built-in or saved), or null for a new one
export async function saveColor(color, { brand, line, code, name, hex, family, finish }, hidden = false) {
  const sb = await getClient();
  const { error } = await sb.rpc("save_polish_color", {
    p_token: getToken(),
    p_id: color?.id || null,
    p_base_key: color?.id ? null : color?.key || null,
    p_brand: brand, p_line: line || "", p_code: code || "", p_name: name,
    p_hex: (hex || "").replace("#", ""), p_family: family || "", p_hidden: hidden, p_finish: finish || "",
  });
  if (error) {
    if (/not_manager/.test(error.message)) lostManager();
    throw new Error(clean(error));
  }
  await loadCustom();
}

// built-in shade: hide it; shade added in the app: delete it
export async function removeColor(color) {
  if (color.added) {
    const sb = await getClient();
    const { error } = await sb.rpc("delete_polish_color", { p_token: getToken(), p_id: color.id });
    if (error) {
      if (/not_manager/.test(error.message)) lostManager();
      throw new Error(clean(error));
    }
    await loadCustom();
  } else {
    await saveColor(color, { brand: color.b, line: color.l, code: color.c, name: color.n, hex: color.h, family: color.f, finish: color.g }, true);
  }
}

// ---------- search ----------
// Forgiving search, like Google: typos, words heard rather than read ("bubel gum", "hazle nut"),
// a wrong or missing word ("big apple rose" -> Big Apple Red), words in any order, brand words mixed in.
export const norm = (s) => (s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const tight = (s) => norm(s).replace(/ /g, "");

// typing mistakes count as 1 each: wrong letter, missing letter, extra letter, two letters swapped
function editDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2 = null;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (prev2 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], prev2[j - 2] + 1);
      best = Math.min(best, cur[j]);
    }
    if (best > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length];
}
const allowed = (len) => (len <= 2 ? 0 : len <= 5 ? 1 : len <= 8 ? 2 : 3);

// how a word sounds (English spelling rules, simplified): "fuchsia" ~ "fusha", "ballet" ~ "bale", "mauve" ~ "mov"
export function soundKey(w) {
  let s = (w || "").toLowerCase().replace(/[^a-z]/g, "");
  if (!s) return "";
  s = s
    .replace(/^kn|^gn|^pn|^wr/, (m) => m[1])
    .replace(/tch/g, "ch").replace(/sch/g, "sk").replace(/ph/g, "f").replace(/gh(?![aeiou])/g, "")
    .replace(/ck/g, "k").replace(/q/g, "k").replace(/x/g, "ks").replace(/wh/g, "w")
    .replace(/sh|ch|sia|tia|tio/g, "S")
    .replace(/c(?=[eiy])/g, "s").replace(/c/g, "k").replace(/g(?=[eiy])/g, "j").replace(/dg/g, "j")
    .replace(/z/g, "s").replace(/v/g, "f").replace(/y/g, "i").replace(/et$/g, "e").replace(/([^aeiou])e$/g, "$1")
    .replace(/(.)\1+/g, "$1");
  const first = s[0];
  const rest = s.slice(1).replace(/[aeiouhw]/g, "");
  return (/[aeiou]/.test(first) ? "a" : first) + rest;
}

// words of a shade, prepared once per name
const prepCache = new Map();
function prep(c) {
  const key = c.b + "|" + c.n + "|" + c.c + "|" + (c.g || "");
  let p = prepCache.get(key);
  if (!p) {
    const words = norm(c.n).split(" ").filter(Boolean);
    p = {
      words,
      sounds: words.map(soundKey),
      tight: words.join(""),
      code: tight(c.c),
      extra: norm([c.b, c.l, c.f, c.g, c.g === "cateye" ? "cat eye magnetic" : c.g ? "sparkle" : ""].join(" ")).split(" ").filter(Boolean),
    };
    prepCache.set(key, p);
  }
  return p;
}

// 0..1: how well one typed word matches one word of the name
function wordScore(q, qs, w, ws) {
  if (q === w) return 1;
  if (w.startsWith(q) && q.length >= 2) return 0.9 - Math.min(0.2, (w.length - q.length) * 0.02);
  if (q.length >= 3 && qs && qs === ws) return 0.82;
  const max = allowed(Math.max(q.length, w.length));
  if (max) {
    const d = editDistance(q, w, max);
    if (d <= max) return 0.8 - d * 0.12;
  }
  if (q.length >= 4 && w.startsWith(q.slice(0, -1))) return 0.6;
  if (q.length >= 3 && w.includes(q)) return 0.5;
  if (q.length >= 4 && qs.length >= 3 && ws.startsWith(qs)) return 0.45;
  return 0;
}

// score how well a shade matches what was typed: 100 = number match, ~95 = exact name, 0 = no match
export function matchScore(c, q) {
  const qn = norm(q);
  if (!qn) return 1;
  const p = prep(c);
  const qt = qn.replace(/ /g, "");
  const qCode = qt.replace(/^0+/, "");
  if (p.code && (p.code === qt || p.code.replace(/^[a-z]*0*/, "") === qCode || p.code.replace(/^0+/, "") === qCode)) return 100;
  const name = p.words.join(" ");
  if (name === qn) return 96;
  if (name.startsWith(qn)) return 92;
  if (qt.length >= 3 && p.tight.includes(qt)) return 85;

  // whole name with a few typos or spaces in the wrong places: "hazle nut", "bubel gumpink"
  const maxAll = allowed(qt.length);
  let joined = 0;
  if (maxAll && qt.length >= 5) {
    const d = editDistance(qt, p.tight, maxAll);
    if (d <= maxAll) joined = 80 - d * 5;
    else if (soundKey(qt) === soundKey(p.tight)) joined = 70;
  }
  // word by word, also trying two typed words as one ("hazle nut" -> "hazlenut")
  const base = qn.split(" ");
  const variants = [base];
  for (let i = 0; i + 1 < base.length; i++) variants.push([...base.slice(0, i), base[i] + base[i + 1], ...base.slice(i + 2)]);
  let best = joined;
  for (const qWords of variants) best = Math.max(best, wordsScore(p, qWords, qt));
  return best;
}

function wordsScore(p, qWords, qt) {
  let sum = 0, nameHits = 0;
  const used = new Set();
  for (const w of qWords) {
    const ws = soundKey(w);
    let best = 0, bi = -1;
    p.words.forEach((x, i) => {
      if (used.has(i)) return;
      const sc = wordScore(w, ws, x, p.sounds[i]);
      if (sc > best) { best = sc; bi = i; }
    });
    if (best > 0) { used.add(bi); nameHits++; sum += best; continue; }
    if (p.extra.some((x) => x === w || (w.length >= 2 && x.startsWith(w)))) { sum += 0.7; continue; }
    if (p.code && p.code.startsWith(w)) { sum += 0.7; continue; }
  }
  if (!nameHits) return !(p.code && p.code.startsWith(qt)) && sum >= qWords.length * 0.7 ? 35 : 0; // only brand / group words ("opi red")
  const typedCover = sum / qWords.length; // how much of what was typed matched
  const nameCover = used.size / p.words.length; // how much of the name was found
  if (typedCover < 0.4) return 0;
  return Math.round(20 + typedCover * 55 + nameCover * 10);
}

// similar shades by color: distance in CIE Lab, close to how different two colors look to the eye
function rgb(h) {
  const x = (h || "").replace("#", "");
  return /^[0-9a-f]{6}$/i.test(x) ? [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16)) : null;
}
export function rgbToLab([r, g, b]) {
  const lin = (v) => { v /= 255; return v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92; };
  const R = lin(r), G = lin(g), B = lin(b);
  const X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  const Y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  const Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(X), fy = f(Y), fz = f(Z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
const labCache = new Map();
export function hexToLab(h) {
  let v = labCache.get(h);
  if (v === undefined) {
    const p = rgb(h);
    v = p ? rgbToLab(p) : null;
    labCache.set(h, v);
  }
  return v;
}
export function labDistance(a, b) {
  if (!a || !b) return Infinity;
  // lightness counts a little less than hue / saturation, like a nail tech comparing shades
  return Math.sqrt(0.7 * (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
}
export function colorDistance(a, b) {
  return labDistance(hexToLab(a), hexToLab(b));
}
