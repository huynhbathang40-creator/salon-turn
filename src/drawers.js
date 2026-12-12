import { useEffect, useState } from "react";
import { getClient, hasCloud } from "./db.js";
import { getToken, lostManager } from "./auth.js";

// Where each polish box sits in the salon's drawers (Drawers view in the Colors tab).
// A drawer has lanes (left → right), boxes per lane (pos 1 = front, by the handle) and layers (1 = top).
// Kept in "polish_drawers" and "polish_slots", live on every device.
// taken = the box is out of the drawer right now (its spot stays reserved for it).

const CACHE_KEY = "salon-turn-drawers-v1";
let state = (() => {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY) || "null") || { drawers: [], slots: [] }; } catch { return { drawers: [], slots: [] }; }
})();
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn({}));
const save = () => { try { localStorage.setItem(CACHE_KEY, JSON.stringify(state)); } catch { /* ignore */ } };

async function load() {
  if (!hasCloud) return;
  try {
    const sb = await getClient();
    const [d, s] = await Promise.all([
      sb.from("polish_drawers").select("name,brand,lanes,depth,layers,sort,layer_cfg").order("sort"),
      sb.from("polish_slots").select("drawer,layer,lane,pos,code,taken,kind").range(0, 4999),
    ]);
    if (d.error) throw d.error;
    if (s.error) throw s.error;
    state = { drawers: d.data, slots: s.data };
    save();
  } catch (e) {
    console.error(e);
  }
  emit();
}

let started = false;
function start() {
  if (started) return;
  started = true;
  load();
  if (!hasCloud) return;
  let t = null;
  const later = () => { clearTimeout(t); t = setTimeout(load, 300); }; // a fill run saves many slots in a row
  getClient().then((sb) =>
    sb.channel("polish-drawers")
      .on("postgres_changes", { event: "*", schema: "public", table: "polish_drawers" }, later)
      .on("postgres_changes", { event: "*", schema: "public", table: "polish_slots" }, later)
      .subscribe()
  );
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && load());
}

export function useDrawers() {
  const [, tick] = useState(0);
  useEffect(() => {
    const fn = () => tick((n) => n + 1);
    listeners.add(fn);
    start();
    return () => listeners.delete(fn);
  }, []);
  return state;
}

// "0736" and "736" are the same box
export const normCode = (s) => String(s || "").toUpperCase().replace(/\s+/g, "").replace(/^([A-Z]*)0+(\d)/, "$1$2");

// every place a code sits (optionally only drawers of one brand)
export function findCode(code, brand) {
  const k = normCode(code);
  if (!k) return [];
  const brandOf = new Map(state.drawers.map((d) => [d.name, d.brand]));
  return state.slots
    .filter((s) => normCode(s.code) === k && (!brand || (brandOf.get(s.drawer) || "").toLowerCase() === brand.toLowerCase()))
    .sort((a, b) => a.drawer.localeCompare(b.drawer) || a.layer - b.layer || a.lane - b.lane || a.pos - b.pos);
}

export const slotKey = (s) => `${s.drawer}|${s.layer}|${s.lane}|${s.pos}`;

async function call(fn, args) {
  const sb = await getClient();
  const { error } = await sb.rpc(fn, { p_token: getToken(), ...args });
  if (error) {
    if (/not_manager/.test(error.message)) lostManager();
    throw new Error((error.message || "Could not save").replace(/^.*?:\s*/, ""));
  }
}

// code "" clears the spot. taken: true / false, or undefined to keep it as it is.
// kind: "both" (a DND box = 1 gel + 1 regular), "gel" or "reg" (only that bottle); undefined keeps it
export async function saveSlot(drawer, layer, lane, pos, code, taken, kind) {
  const c = normCode(code);
  const rest = state.slots.filter((s) => !(s.drawer === drawer && s.layer === layer && s.lane === lane && s.pos === pos));
  const old = state.slots.find((s) => s.drawer === drawer && s.layer === layer && s.lane === lane && s.pos === pos);
  state = { ...state, slots: c ? [...rest, { drawer, layer, lane, pos, code: c, taken: taken ?? old?.taken ?? false, kind: kind ?? (old && old.code === c ? old.kind : "both") ?? "both" }] : rest };
  save();
  emit();
  if (!hasCloud) return;
  try {
    await call("save_slot", { p_drawer: drawer, p_layer: layer, p_lane: lane, p_pos: pos, p_code: c, p_taken: taken ?? null, p_kind: kind ?? null });
  } catch (e) {
    await load();
    throw e;
  }
}

// old = current name (null for a new drawer)
export async function saveDrawer(old, { name, brand, lanes, depth, layers, layer_cfg }) {
  const n = String(name || "").trim().toUpperCase();
  if (!n) throw new Error("Name is required");
  if (!hasCloud) {
    const d = { name: n, brand, lanes, depth, layers, layer_cfg: layer_cfg || {}, sort: old ? 0 : state.drawers.length + 1 };
    state = { ...state, drawers: old ? state.drawers.map((x) => (x.name === old ? { ...x, ...d, sort: x.sort } : x)) : [...state.drawers, d] };
    emit();
    return;
  }
  await call("save_drawer", { p_old: old, p_name: n, p_brand: brand, p_lanes: lanes, p_depth: depth, p_layers: layers, p_layer_cfg: layer_cfg || {} });
  await load();
}

export async function deleteDrawer(name) {
  state = { drawers: state.drawers.filter((d) => d.name !== name), slots: state.slots.filter((s) => s.drawer !== name) };
  emit();
  if (!hasCloud) return;
  try { await call("delete_drawer", { p_name: name }); } finally { await load(); }
}

export const KINDS = [["both", "Gel + Regular"], ["gel", "Gel only"], ["reg", "Regular only"]];
export const hasGel = (s) => (s.kind || "both") !== "reg";
export const hasReg = (s) => (s.kind || "both") !== "gel";

// ---------- layout of one layer ----------
// "lanes": boxes lie left → right in lanes running front → back (lane 1 = left, pos 1 = by the handle).
// "rows": `rows` lanes left → right with box 1 at the BACK (pos counts toward the handle), plus an optional
//         narrow side lane on the right of `front` boxes standing long side front → back (lane = rows + 1).
export function layerLayout(d, layer) {
  const c = d?.layer_cfg?.[String(layer)];
  if (c && c.rows) return { type: "rows", rows: c.rows, per: c.per || 10, front: c.front || 0 };
  return { type: "lanes", lanes: d?.lanes || 5, depth: d?.depth || 10 };
}
export function layerSize(d, layer) {
  const L = layerLayout(d, layer);
  return L.type === "rows" ? L.rows * L.per + L.front : L.lanes * L.depth;
}
// every spot of a layer, in fill order
export function layerSpots(d, layer) {
  const L = layerLayout(d, layer), o = [];
  if (L.type === "rows") {
    for (let lane = 1; lane <= L.rows; lane++) for (let pos = 1; pos <= L.per; pos++) o.push({ layer, lane, pos });
    for (let pos = 1; pos <= L.front; pos++) o.push({ layer, lane: L.rows + 1, pos });
  } else {
    for (let lane = 1; lane <= L.lanes; lane++) for (let pos = 1; pos <= L.depth; pos++) o.push({ layer, lane, pos });
  }
  return o;
}
export function spotText(d, s) {
  const L = layerLayout(d, s.layer);
  const ly = d && d.layers > 1 ? ` · ${s.layer === 1 ? "top" : s.layer === d.layers ? "bottom" : "layer " + s.layer} layer` : "";
  if (L.type === "rows") {
    return s.lane > L.rows ? `side lane (right) · box ${s.pos} from back${ly}` : `lane ${s.lane} · box ${s.pos} from back${ly}`;
  }
  return `lane ${s.lane} · box ${s.pos} from front${ly}`;
}
