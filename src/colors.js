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
    const { data, error } = await sb.from("polish_colors").select("id,base_key,brand,line,code,name,hex,family,hidden").order("updated_at");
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

let started = false;
function start() {
  loadBuiltIn();
  if (started || !hasCloud) return;
  started = true;
  loadCustom();
  getClient().then((sb) =>
    sb.channel("polish-colors")
      .on("postgres_changes", { event: "*", schema: "public", table: "polish_colors" }, () => loadCustom())
      .subscribe()
  );
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && loadCustom());
}

function merged() {
  if (!builtIn) return null;
  const rows = custom || [];
  const byBase = new Map(rows.filter((r) => r.base_key).map((r) => [r.base_key, r]));
  const fromRow = (r, base) => ({
    ...(base || {}),
    b: r.brand, l: r.line || "", c: r.code || "", n: r.name, h: (r.hex || "").replace("#", ""),
    f: r.family || familyFromHex(r.hex), key: r.base_key || "id:" + r.id, id: r.id, edited: true,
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
export async function saveColor(color, { brand, line, code, name, hex, family }, hidden = false) {
  const sb = await getClient();
  const { error } = await sb.rpc("save_polish_color", {
    p_token: getToken(),
    p_id: color?.id || null,
    p_base_key: color?.id ? null : color?.key || null,
    p_brand: brand, p_line: line || "", p_code: code || "", p_name: name,
    p_hex: (hex || "").replace("#", ""), p_family: family || "", p_hidden: hidden,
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
    await saveColor(color, { brand: color.b, line: color.l, code: color.c, name: color.n, hex: color.h, family: color.f }, true);
  }
}

// ---------- search ----------
export const norm = (s) => (s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const tight = (s) => norm(s).replace(/ /g, "");

function editDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

// score how well a shade matches what was typed (higher is better, 0 = no match)
export function matchScore(c, q) {
  const qn = norm(q);
  if (!qn) return 1;
  const qt = qn.replace(/ /g, "");
  const name = norm(c.n);
  const code = tight(c.c);
  const qCode = qt.replace(/^0+/, "");
  if (code && (code === qt || code.replace(/^[a-z]*0*/, "") === qCode || code.replace(/^0+/, "") === qCode)) return 100;
  if (name === qn) return 95;
  if (name.startsWith(qn)) return 90;
  const words = name.split(" ");
  const qWords = qn.split(" ");
  if (qWords.every((w) => words.some((x) => x.startsWith(w)))) return 80;
  if (tight(c.n).includes(qt)) return 70;
  if (code && code.startsWith(qt)) return 65;
  const hay = norm([c.b, c.l, c.f].join(" "));
  if (qWords.every((w) => hay.includes(w) || words.some((x) => x.startsWith(w)))) return 50;
  // typos: "hazlenut" -> "Hazelnut"
  if (qt.length >= 4) {
    const max = qt.length >= 8 ? 2 : 1;
    if (words.some((w) => editDistance(w, qt, max) <= max) || editDistance(tight(c.n), qt, max) <= max) return 30;
  }
  return 0;
}

// similar shades by color (for "same color in another brand")
function rgb(h) {
  const x = (h || "").replace("#", "");
  return /^[0-9a-f]{6}$/i.test(x) ? [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16)) : null;
}
export function colorDistance(a, b) {
  const p = rgb(a), q = rgb(b);
  if (!p || !q) return Infinity;
  const rm = (p[0] + q[0]) / 2;
  const dr = p[0] - q[0], dg = p[1] - q[1], db = p[2] - q[2];
  return Math.sqrt((2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db);
}
