import { useEffect, useState } from "react";

// People to text the shopping list to (e.g. the owners). Saved on this device only, so each phone / iPad
// keeps its own list and the numbers never go to the server.
const KEY = "salon-turn-send-to";
let people = (() => { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return []; } })();
const listeners = new Set();
function set(next) {
  people = next;
  try { localStorage.setItem(KEY, JSON.stringify(people)); } catch { /* ignore */ }
  listeners.forEach((fn) => fn(people));
}

export function useSendTo() {
  const [s, setS] = useState(people);
  useEffect(() => { listeners.add(setS); return () => listeners.delete(setS); }, []);
  return s;
}
export const addSendTo = (name, phone) => set([...people, { id: Date.now().toString(36), name, phone }]);
export const removeSendTo = (id) => set(people.filter((p) => p.id !== id));

// "561-639-3313" -> "+15616393313"
function digits(phone) {
  const d = (phone || "").replace(/[^0-9+]/g, "");
  if (/^\d{10}$/.test(d)) return "+1" + d;
  if (/^1\d{10}$/.test(d)) return "+" + d;
  return d;
}

// Opens Messages to that number with the text filled in (the person still taps Send).
// iPhone / iPad use "&body=", Android uses "?body=".
export function smsHref(phone, text) {
  const ios = /iPhone|iPad|iPod|Macintosh/i.test(navigator.userAgent || "");
  return `sms:${digits(phone)}${ios ? "&" : "?"}body=${encodeURIComponent(text)}`;
}
