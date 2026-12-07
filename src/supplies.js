import { useEffect, useState } from "react";
import { getClient, hasCloud } from "./db.js";
import { getToken, lostManager } from "./auth.js";

// Salon supplies that aren't polish colors (powders, top / base coats, glitter…), for the shopping list.
// status: 0 = have, 1 = low, 2 = out. Kept in the "salon_supplies" table, live on every device.

const CACHE_KEY = "salon-turn-supplies-v1";
let items = (() => { try { return JSON.parse(localStorage.getItem(CACHE_KEY) || "[]"); } catch { return []; } })();
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn({}));

async function load() {
  if (!hasCloud) return;
  try {
    const sb = await getClient();
    const { data, error } = await sb.from("salon_supplies").select("id,name,note,status").order("name");
    if (error) throw error;
    items = data;
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(items)); } catch { /* ignore */ }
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
  getClient().then((sb) =>
    sb.channel("salon-supplies")
      .on("postgres_changes", { event: "*", schema: "public", table: "salon_supplies" }, () => load())
      .subscribe()
  );
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && load());
}

export function useSupplies() {
  const [, tick] = useState(0);
  useEffect(() => {
    const fn = () => tick((n) => n + 1);
    listeners.add(fn);
    start();
    return () => listeners.delete(fn);
  }, []);
  return items;
}

async function call(fn, args) {
  const sb = await getClient();
  const { data, error } = await sb.rpc(fn, { p_token: getToken(), ...args });
  if (error) {
    if (/not_manager/.test(error.message)) lostManager();
    throw new Error((error.message || "Could not save").replace(/^.*?:\s*/, ""));
  }
  return data;
}

// item = existing supply (or null for a new one); change = { name?, note?, status? }
export async function saveSupply(item, change) {
  const next = { ...(item || { name: "", note: "", status: 0 }), ...change };
  if (!hasCloud) {
    items = item ? items.map((x) => (x.id === item.id ? next : x)) : [...items, { ...next, id: String(Date.now()) }];
    emit();
    return;
  }
  // show the change right away, then sync
  if (item) { items = items.map((x) => (x.id === item.id ? next : x)); emit(); }
  try {
    await call("save_supply", { p_id: item?.id || null, p_name: next.name, p_note: next.note || "", p_status: next.status ?? 0 });
  } finally {
    await load();
  }
}

export async function deleteSupply(item) {
  items = items.filter((x) => x.id !== item.id);
  emit();
  if (!hasCloud) return;
  try { await call("delete_supply", { p_id: item.id }); } finally { await load(); }
}
