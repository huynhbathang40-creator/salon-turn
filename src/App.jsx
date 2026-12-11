import { useEffect, useState } from "react";
import {
  Gem, Calendar, CheckCircle2, AlertTriangle, Plus, Pencil, Trash2, X, Crown, Star,
  UserRound, History, RotateCcw, Sun, Power, Archive, Cloud, Smartphone, Loader2, GripVertical, Camera, Lock, PhoneCall, Settings,
} from "lucide-react";
import { createStore, newId } from "./store.js";
import SortableList from "./SortableList.jsx";
import HistoryPanel from "./HistoryPanel.jsx";
import RewanowButton from "./RewanowButton.jsx";
import TipsView from "./TipsView.jsx";
import PayView from "./PayView.jsx";
import KioskView from "./KioskView.jsx";
import LockedScreen from "./LockedScreen.jsx";
import { LOCK_ENABLED } from "./auth.js";
import { useKiosk } from "./kiosk.js";
import { newTipEntry, addTipEntry, setTipEntryStatus, todaysTips } from "./TipLog.jsx";
import TelegramAlerts from "./TelegramAlerts.jsx";
import { newReview, addReview, markHandled, openLowReviews, sendLowAlert, LOW, OwnerReviews, ReviewSettings, DEFAULT_GOOGLE_REVIEW_URL } from "./Reviews.jsx";
import Avatar from "./Avatar.jsx";
import AvatarEditor from "./AvatarEditor.jsx";
import ManagerButton from "./ManagerButton.jsx";
import ThemeButton from "./ThemeButton.jsx";
import { useManager } from "./auth.js";
import { useOwner } from "./owner.js";
import TechEditor from "./TechEditor.jsx";
import { useTipRows, saveTechTip, deleteTechTip, tipKey } from "./tips.js";
import { sortByName } from "./staff.js";
import ColorsView from "./ColorsView.jsx";
import { usePhones, savePhone, phoneKey, telHref, useShowCalls } from "./phones.js";
import { useAvatars, saveAvatar, removeAvatar, nameKey } from "./avatars.js";

// Move `id` to where `overId` is, based on the latest list (safe if another device changed it meanwhile)
function moveTo(list, id, overId) {
  const from = list.indexOf(id);
  const to = list.indexOf(overId);
  if (from < 0 || to < 0 || from === to) return list;
  const result = [...list];
  result.splice(from, 1);
  result.splice(to, 0, id);
  return result;
}

const formatTime = (t) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const formatDate = (t) => new Date(t).toLocaleDateString();

const callBtn = "bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs uppercase tracking-wider px-3.5 py-2 rounded-xl transition shadow-sm active:scale-95";

export default function App() {
  const { isManager: canEdit } = useManager(); // false = view only (no PIN on this device)
  const kiosk = useKiosk(); // customer mode on this iPad: only Tips + Pay
  // Tips & Reviews tools (reviews, tip history, review settings) are for manager AND owner mode
  const { isOwner } = useOwner(); // owner mode: +1 / under-$30 tools visible (separate owner PIN)
  const [store, setStore] = useState(null);
  const [data, setBoard] = useState(null);
  const [archive, setArchive] = useState([]);
  const [syncError, setSyncError] = useState(false);
  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState(null);
  const [editingName, setEditingName] = useState("");
  const [confirmNewDay, setConfirmNewDay] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false); // owner: review settings (gear icon)
  const [message, setMessage] = useState("");
  // which screen: turn board or tip directory (kept in the link, e.g. .../#tips)
  const tabFromHash = () => ({ "#tips": "tips", "#pay": "pay", "#colors": "colors" })[window.location.hash] || "turns";
  const [tab, setTab] = useState(tabFromHash);
  useEffect(() => {
    const onHash = () => setTab(tabFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  function goTab(key) {
    setTab(key);
    history.replaceState(null, "", key === "turns" ? window.location.pathname + window.location.search : "#" + key);
    window.scrollTo(0, 0);
  }
  const [smallAsk, setSmallAsk] = useState(null); // +1 on the tech at the top of Turn order: ask to move down + ★
  const [confirmRemoveId, setConfirmRemoveId] = useState(null); // step 1 of removing a turn
  const [lastRemoved, setLastRemoved] = useState(null); // for the Undo button
  const [avatarFor, setAvatarFor] = useState(null); // tech name whose picture is being changed
  const [techEditor, setTechEditor] = useState(null); // { tech } to edit, or { initialName } to add
  const { rows: tipRows } = useTipRows();
  const avatars = useAvatars();

  // "Rate on your phone" QR (customer mode): a fresh code for each business day, older than ~18 h also renews.
  // The phone review page only works with the current code, so a photo of yesterday's QR is useless.
  const codeStale =
    data && (data.reviewCode?.date !== data.businessDate || Date.now() - (data.reviewCode?.at || 0) > 18 * 3600 * 1000);
  useEffect(() => {
    if (!kiosk || !canEdit || !store || !codeStale) return;
    const code = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => "abcdefghjkmnpqrstuvwxyz23456789"[b % 31]).join("");
    store.update((p) => ({ ...p, reviewCode: { date: p.businessDate, code, at: Date.now() } }));
  }, [kiosk, canEdit, store, codeStale]);
  const phones = usePhones(); // only filled on manager devices
  const [showCalls] = useShowCalls(); // per device: on for iPhone, off for the salon iPad unless switched on
  // 📞 button next to a name (shows only when a number is saved)
  const callLink = (tech, size = 30) => {
    const ph = phones[phoneKey(tech.name)];
    if (!ph || !canEdit || !showCalls) return null;
    return (
      <a
        href={telHref(ph)}
        onPointerDown={(e) => e.stopPropagation()}
        className="shrink-0 rounded-full bg-sky-50 border border-sky-200 text-sky-700 flex items-center justify-center active:scale-90"
        style={{ width: size, height: size }}
        aria-label={`Call ${tech.name}`}
      >
        <PhoneCall size={Math.round(size * 0.48)} />
      </a>
    );
  };
  const tipByKey = new Map((tipRows || []).map((r) => [r.name_key || tipKey(r.name), r]));

  useEffect(() => {
    let stop = () => {};
    createStore().then((s) => {
      setStore(s);
      stop = s.subscribe((board, arch, err) => {
        setBoard(board);
        setArchive(arch);
        setSyncError(Boolean(err));
      });
    });
    return () => stop();
  }, []);

  const setData = (updater) => (canEdit ? store.update(updater) : undefined);

  // "I've sent it" tip checks (shared board, so every device sees them)
  const logTipSent = (tech, method) => {
    const entry = newTipEntry(tech, method, newId());
    return store.update((p) => addTipEntry(p, entry));
  };
  const setTipStatus = (id, status) => setData((p) => setTipEntryStatus(p, id, status));

  // customer reviews (Rate & Tip): saved on the shared board; 3 stars or less also pings the owner's phone (ntfy)
  const logReview = (tech, r) => {
    const entry = newReview(tech, r.stars, r.tags, r.comment, newId());
    store.update((p) => addReview(p, entry));
    if (entry.stars <= LOW) {
      const topic = data.reviewSettings?.ntfyTopic;
      // remember whether the phone alert went out, so the owner can see it next to the review
      sendLowAlert(topic, entry).then((ok) =>
        store.update((p) => ({ ...p, reviews: (p.reviews || []).map((x) => (x.id === entry.id ? { ...x, alert: !topic ? "no-channel" : ok ? "sent" : "failed" } : x)) }))
      );
    }
  };
  const setReviewHandled = (id, handled) => setData((p) => markHandled(p, id, handled));
  const deleteReview = (id) => {
    if (!canEdit) return;
    setData((p) => ({ ...p, reviews: (p.reviews || []).filter((r) => r.id !== id) }));
  };
  const resetReviews = () => {
    if (!canEdit) return;
    setData((p) => ({ ...p, reviews: [] }));
    notify("Reviews reset.");
  };
  async function saveReviewSettings(settings) {
    if (!canEdit) throw new Error("Manager mode is needed to change this.");
    await store.update((p) => ({ ...p, reviewSettings: { ...(p.reviewSettings || {}), ...settings } }));
    notify("Review settings saved.");
  }

  // salon Zelle (Pay tab): kept on the shared board so every device sees it; only owner mode can change it
  async function saveSalonPay(pay) {
    if (!canEdit || !isOwner) throw new Error("Owner mode is needed to change this.");
    await store.update((p) => ({ ...p, salonPay: pay }));
    notify("Salon Zelle saved.");
  }

  function notify(text) {
    setMessage(text);
    window.clearTimeout(notify.t);
    notify.t = window.setTimeout(() => setMessage(""), 2800);
  }

  const getTechnician = (id) => data.technicians.find((t) => t.id === id);

  function addTechnician(e) {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return notify("Please enter a technician name.");
    if (data.technicians.some((t) => t.name.toLowerCase() === name.toLowerCase())) return notify("This technician already exists.");
    setTechEditor({ initialName: name });
    setNewName("");
  }

  // Save from the technician form: tip info first (the database checks it), then the shared staff list
  async function saveTech({ oldName, name, zelle, zelleQr, venmo, venmoQr, phone, phoneChanged }) {
    if (phoneChanged) await savePhone({ oldName, name, phone });
    const hasTipInfo = Boolean(zelle || venmo || zelleQr || venmoQr);
    const savedTip = tipByKey.get(tipKey(oldName || name));
    if (hasTipInfo || savedTip) {
      await saveTechTip({ oldName, name, zelle, zelleQr, venmo, venmoQr });
    } else if (oldName && oldName !== name && avatars[nameKey(oldName)]) {
      // no tip info yet: still keep the picture with the person when renamed
      await saveAvatar(name, avatars[nameKey(oldName)]);
      await removeAvatar(oldName);
    }
    if (!oldName) {
      const id = "tech-" + newId();
      setData((p) => (p.technicians.some((t) => tipKey(t.name) === tipKey(name)) ? p : { ...p, technicians: [...p.technicians, { id, name }] }));
      notify(`${name} added to Turns and Tips.`);
    } else {
      if (oldName !== name) setData((p) => ({ ...p, technicians: p.technicians.map((t) => (t.name === oldName ? { ...t, name } : t)) }));
      notify(`${name} saved.`);
    }
  }

  async function deleteTech(tech) {
    await deleteTechTip(tech.name);
    setData((p) => ({
      ...p,
      technicians: p.technicians.filter((t) => t.id !== tech.id),
      standby: p.standby.filter((x) => x !== tech.id),
      turnPosition: p.turnPosition.filter((x) => x !== tech.id),
      starredIds: p.starredIds.filter((x) => x !== tech.id),
    }));
    notify(`${tech.name} removed.`);
  }

  function saveTechnicianName(id) {
    const name = editingName.trim();
    if (!name) return notify("Name cannot be empty.");
    setData((p) => ({ ...p, technicians: p.technicians.map((t) => (t.id === id ? { ...t, name } : t)) }));
    setEditingId(null);
    setEditingName("");
    notify("Technician name updated.");
  }

  function deleteTechnician(id) {
    const tech = getTechnician(id);
    if (!tech || !window.confirm(`Remove ${tech.name}?`)) return;
    setData((p) => ({
      ...p,
      technicians: p.technicians.filter((t) => t.id !== id),
      standby: p.standby.filter((x) => x !== id),
      turnPosition: p.turnPosition.filter((x) => x !== id),
      starredIds: p.starredIds.filter((x) => x !== id),
    }));
    setEditingId(null);
    notify(`${tech.name} removed.`);
  }

  function addToStandby(id) {
    if (data.standby.includes(id)) return notify("Already in Standby.");
    if (data.turnPosition.includes(id)) return notify("Already in the turn order.");
    setData((p) => ({ ...p, standby: [...p.standby, id] }));
    notify("Added to Standby.");
  }

  const removeFromStandby = (id) => setData((p) => ({ ...p, standby: p.standby.filter((x) => x !== id) }));
  const moveStandby = (id, overId) => setData((p) => ({ ...p, standby: moveTo(p.standby, id, overId) }));
  const moveTurn = (id, overId) => setData((p) => ({ ...p, turnPosition: moveTo(p.turnPosition, id, overId) }));
  // Tech went home early: take them off the turn board (their past calls stay in history)
  function removeFromTurn(id) {
    const tech = getTechnician(id);
    const info = {
      id,
      name: tech?.name || "",
      index: data.turnPosition.indexOf(id),
      starred: data.starredIds.includes(id),
      standbyIndex: data.standby.indexOf(id),
    };
    setData((p) => ({
      ...p,
      turnPosition: p.turnPosition.filter((x) => x !== id),
      standby: p.standby.filter((x) => x !== id),
      starredIds: p.starredIds.filter((x) => x !== id),
    }));
    setConfirmRemoveId(null);
    setLastRemoved(info);
    window.clearTimeout(removeFromTurn.t);
    removeFromTurn.t = window.setTimeout(() => setLastRemoved(null), 8000);
  }

  function undoRemove() {
    const r = lastRemoved;
    if (!r) return;
    const insertAt = (list, i) => {
      if (i < 0 || list.includes(r.id)) return list;
      const next = [...list];
      next.splice(Math.min(i, next.length), 0, r.id);
      return next;
    };
    setData((p) => ({
      ...p,
      turnPosition: insertAt(p.turnPosition, r.index),
      standby: insertAt(p.standby, r.standbyIndex),
      starredIds: r.starred && !p.starredIds.includes(r.id) ? [...p.starredIds, r.id] : p.starredIds,
    }));
    setLastRemoved(null);
    notify(`${r.name} is back in the turn list.`);
  }

  const toggleStar = (id) =>
    setData((p) => ({
      ...p,
      starredIds: p.starredIds.includes(id) ? p.starredIds.filter((x) => x !== id) : [...p.starredIds, id],
    }));

  function callTechnician(id, fromStandby = false) {
    const tech = getTechnician(id);
    if (!tech) return notify("Technician not found.");
    setData((p) => {
      const entry = {
        id: newId(),
        techId: id,
        techName: tech.name,
        turnNo: p.history.length + 1,
        timestamp: new Date().toISOString(),
        beforePosition: [...p.turnPosition],
      };
      return {
        ...p,
        turnPosition: [...p.turnPosition.filter((x) => x !== id), id],
        history: [...p.history, entry],
        standby: fromStandby ? p.standby.filter((x) => x !== id) : p.standby,
      };
    });
    notify(fromStandby ? `${tech.name} called from Standby.` : `${tech.name} called.`);
  }

  // Under-$30 customer: write it in today's history so the customer count is right, but keep everyone's turn.
  // Salon rule: if the tech at the TOP of Turn order takes an under-$30 customer, they go to the bottom with a ★ (still priority).
  // So for that tech we ask first; OK = +1, move to the bottom and add ★; "No" = only the +1 (adjust by hand).
  function logSmall(id) {
    const tech = getTechnician(id);
    if (!tech) return notify("Technician not found.");
    if (data.turnPosition[0] === id && data.turnPosition.length > 1) return setSmallAsk({ id, name: tech.name });
    addSmall(id, false);
  }

  function addSmall(id, moveDown) {
    const tech = getTechnician(id);
    if (!tech) return;
    setData((p) => {
      const entry = { id: newId(), techId: id, techName: tech.name, turnNo: p.history.length + 1, timestamp: new Date().toISOString(), kind: "small" };
      if (!moveDown) return { ...p, history: [...p.history, entry] };
      const addStar = !p.starredIds.includes(id);
      return {
        ...p,
        // remembered so Undo puts everything back
        history: [...p.history, { ...entry, beforePosition: [...p.turnPosition], addedStar: addStar }],
        turnPosition: [...p.turnPosition.filter((x) => x !== id), id],
        starredIds: addStar ? [...p.starredIds, id] : p.starredIds,
      };
    });
    notify(moveDown ? `+1 for ${tech.name}: moved to the bottom with ★ priority.` : `+1 for ${tech.name} (under $30). Turn order unchanged.`);
  }

  // CALL tapped late: fix the time; the first recorded time is kept for reference
  function editTime(entryId, iso) {
    setData((p) => ({
      ...p,
      history: p.history.map((h) =>
        h.id === entryId ? { ...h, timestamp: iso, originalTimestamp: h.originalTimestamp || h.timestamp, edited: true } : h
      ),
    }));
    notify("Time updated.");
  }

  // remove one entry from today's history (the turn order is not touched)
  function deleteEntry(entryId) {
    const entry = data.history.find((h) => h.id === entryId);
    if (!entry) return;
    setData((p) => ({ ...p, history: p.history.filter((h) => h.id !== entryId) }));
    notify(`${entry.kind === "small" ? "+1" : "Call"} for ${entry.techName} deleted.`);
  }

  function undoLastCall() {
    // owner mode undoes the very last entry; everyone else only undoes the last CALL (never the owner's +1)
    const idx = isOwner ? data.history.length - 1 : data.history.map((h) => h.kind !== "small").lastIndexOf(true);
    if (idx < 0) return notify("There is no call to undo.");
    const target = data.history[idx];
    setData((p) => {
      const i = p.history.findIndex((h) => h.id === target.id);
      if (i < 0) return p;
      const last = p.history[i];
      return {
        ...p,
        history: p.history.filter((_, j) => j !== i),
        turnPosition: Array.isArray(last.beforePosition)
          ? last.beforePosition.filter((id) => p.technicians.some((t) => t.id === id))
          : p.turnPosition,
        starredIds: last.addedStar ? p.starredIds.filter((x) => x !== last.techId) : p.starredIds,
      };
    });
    notify(target.kind === "small" ? `Last +1 for ${target.techName} undone.` : `Last call for ${target.techName} undone.`);
  }

  function startNewDay() {
    store.newDay();
    setConfirmNewDay(false);
    notify("New day started.");
  }

  if (!data)
    return (
      <div className="min-h-screen bg-brand-cream flex items-center justify-center p-6 text-brand-charcoal">
        <div className="flex items-center gap-3 bg-white px-6 py-4 rounded-2xl border border-brand-borderGold shadow-sm">
          <Loader2 className="animate-spin text-brand-gold" size={20} />
          <span className="font-serif font-medium text-base tracking-wide">Loading...</span>
        </div>
      </div>
    );

  // who served a customer today (latest CALL / +1 per tech), so customers find their technician first
  const servedToday = {};
  for (const h of data.history) if (!servedToday[h.techId] || h.timestamp > servedToday[h.techId]) servedToday[h.techId] = h.timestamp;
  const reviewFlow = canEdit ? { recent: servedToday, googleUrl: data.reviewSettings?.googleUrl || DEFAULT_GOOGLE_REVIEW_URL, onSubmit: logReview } : null;

  const rateUrl = canEdit && !codeStale && data.reviewCode?.code
    ? `${window.location.origin}${window.location.pathname}?rate=${data.reviewCode.code}`
    : "";
  // customer mode keeps working on its own; any other device must enter the manager PIN to see anything
  if (!kiosk && !canEdit && store.mode === "cloud" && LOCK_ENABLED) return <LockedScreen name={data.salonPay?.name} />;
  if (kiosk) return <KioskView technicians={sortByName(data.technicians)} salonPay={data.salonPay} onTipSent={canEdit ? logTipSent : null} review={reviewFlow} rateUrl={rateUrl} />;

  const isCloud = store.mode === "cloud";
  const lowReviews = openLowReviews(data).length;
  const sortedTechs = sortByName(data.technicians); // A–Z, owners last
  const smallCount = {}; // today's under-$30 customers per tech (shown as +N)
  for (const h of data.history) if (h.kind === "small") smallCount[h.techId] = (smallCount[h.techId] || 0) + 1;
  const plusBadge = (tech) =>
    isOwner && smallCount[tech.id] ? (
      <span className="shrink-0 text-[11px] font-bold px-1.5 py-px rounded-md bg-sky-100 text-sky-800" title="Under-$30 customers today">
        +{smallCount[tech.id]}
      </span>
    ) : null;
  const callPair = (tech, fromStandby = false) => !isOwner ? (
    <button
      onClick={() => callTechnician(tech.id, fromStandby)}
      className="shrink-0 bg-emerald-600 active:bg-emerald-700 text-white font-bold text-xs uppercase tracking-wider px-4 py-3.5 sm:px-3.5 sm:py-2.5 rounded-xl shadow-sm"
    >
      CALL
    </button>
  ) : (
    <div className="flex shrink-0 rounded-xl overflow-hidden shadow-sm">
      <button
        onClick={() => callTechnician(tech.id, fromStandby)}
        className="bg-emerald-600 active:bg-emerald-700 text-white font-bold text-xs uppercase tracking-wider px-3.5 sm:px-3.5 py-3.5 sm:py-2.5"
      >
        CALL
      </button>
      <button
        onClick={() => logSmall(tech.id)}
        className="bg-sky-50 active:bg-sky-100 text-sky-800 border-l-2 border-white font-extrabold text-xs px-3.5 py-3.5 sm:px-2.5 sm:py-2.5"
        aria-label={`+1 customer under $30 for ${tech.name}`}
      >
        +1
      </button>
    </div>
  );
  const isWorking = (id) => data.standby.includes(id) || data.turnPosition.includes(id); // already in Standby or Turn order
  const activeStandby = data.standby.map(getTechnician).filter(Boolean);
  const activeTurn = data.turnPosition.map(getTechnician).filter(Boolean);
  const starredInTurn = activeTurn.filter((t) => data.starredIds.includes(t.id));

  return (
    <div className="min-h-screen bg-brand-cream text-brand-charcoal flex flex-col justify-between">
      {smallAsk && (
        <div className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setSmallAsk(null)}>
          <div className="bg-white w-full max-w-sm rounded-3xl p-5 toast-in text-center" onClick={(e) => e.stopPropagation()}>
            <div className="w-12 h-12 mx-auto rounded-full bg-amber-100 text-brand-gold flex items-center justify-center text-2xl">★</div>
            <h3 className="font-serif text-xl font-bold text-brand-charcoal mt-3">{smallAsk.name} is first in line</h3>
            <p className="text-sm text-brand-softSlate mt-2">
              Under-$30 customer. Move <b className="text-brand-charcoal">{smallAsk.name}</b> to the bottom of the turn order and add a <b className="text-brand-gold">★</b> so everyone knows they're still priority?
            </p>
            <div className="grid grid-cols-2 gap-2 mt-5">
              <button onClick={() => { addSmall(smallAsk.id, false); setSmallAsk(null); }} className="py-3 rounded-2xl border border-brand-borderLight text-brand-charcoal font-bold">No, just +1</button>
              <button onClick={() => { addSmall(smallAsk.id, true); setSmallAsk(null); }} className="py-3 rounded-2xl bg-brand-charcoal text-white font-bold">OK</button>
            </div>
          </div>
        </div>
      )}
      {settingsOpen && canEdit && (
        <div className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => setSettingsOpen(false)}>
          <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl p-5 pb-safe max-h-[94vh] overflow-y-auto toast-in relative" onClick={(e) => e.stopPropagation()}>
            <button onClick={() => setSettingsOpen(false)} className="absolute top-4 right-4 w-9 h-9 rounded-full bg-brand-warmIvory flex items-center justify-center" aria-label="Close">
              <X size={18} />
            </button>
            <h3 className="font-serif text-xl font-bold text-brand-charcoal flex items-center gap-2 mb-3"><Settings size={18} className="text-brand-gold" /> Review settings</h3>
            <div className="space-y-3">
              {store.mode === "cloud" && <TelegramAlerts />}
              <ReviewSettings settings={data.reviewSettings || {}} onSave={saveReviewSettings} />
            </div>
          </div>
        </div>
      )}
      {/* HEADER */}
      <header className="sticky top-0 z-40 bg-white/90 backdrop-blur-md border-b border-brand-borderLight shadow-sm pt-safe">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="hidden sm:flex w-10 h-10 shrink-0 rounded-xl bg-brand-lightGold border border-brand-borderGold items-center justify-center text-brand-gold shadow-sm">
              <Gem size={20} />
            </div>
            <div>
              <h1 className="font-serif font-bold text-lg leading-tight sm:text-2xl text-brand-charcoal tracking-tight">
                <span className="sm:hidden">Salon Turn</span>
                <span className="hidden sm:inline">Nail Salon Call Manager</span>
              </h1>
              <p className="text-[11px] uppercase tracking-widest hidden min-[400px]:block text-brand-gold font-semibold">Turn Tracking & Management</p>
            </div>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="hidden sm:flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-brand-warmIvory border border-brand-borderLight text-xs text-brand-softSlate">
              <Calendar size={14} className="text-brand-gold" />
              <span>Business Date: <strong className="text-brand-charcoal font-semibold">{data.businessDate}</strong></span>
            </div>
            <ThemeButton onMessage={notify} />
            {canEdit && (
              <button
                onClick={() => setSettingsOpen(true)}
                className="w-10 h-10 rounded-xl bg-white border border-brand-borderLight flex items-center justify-center text-brand-charcoal shadow-sm"
                aria-label="Review settings"
                title="Review settings"
              >
                <Settings size={18} />
              </button>
            )}
            <ManagerButton onMessage={notify} />
            <RewanowButton />
            <div
              className={`w-2.5 h-2.5 shrink-0 rounded-full ${syncError ? "bg-rose-500" : isCloud ? "bg-emerald-500 animate-pulse" : "bg-amber-400"}`}
              title={syncError ? "Connection issue" : isCloud ? "Real-time sync active" : "Saved on this device only"}
            />
          </div>
        </div>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-2.5">
          <div className={`flex bg-brand-warmIvory border border-brand-borderLight rounded-xl p-1 overflow-x-auto no-scrollbar ${canEdit ? "max-w-md sm:max-w-xl" : "max-w-xs sm:max-w-md"}`}>
            {[["turns", "Turns", "Turns"], ["tips", canEdit ? "Tips & Reviews" : "Tips", "Tips"], ["pay", "Pay", "Pay"], ...(canEdit ? [["colors", "Colors", "Colors"]] : [])].map(([key, label, short]) => (
              <button
                key={key}
                onClick={() => goTab(key)}
                className={`flex-1 px-2 py-2.5 sm:py-2 rounded-lg text-sm font-bold whitespace-nowrap transition flex items-center justify-center gap-1.5 ${tab === key ? "bg-white text-brand-charcoal shadow-sm" : "text-brand-softSlate"}`}
              >
                <span className="sm:hidden">{short}</span>
                <span className="hidden sm:inline">{label}</span>
                {key === "tips" && canEdit && lowReviews > 0 && (
                  <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[11px] font-bold flex items-center justify-center" aria-label={`${lowReviews} low ratings`}>
                    {lowReviews}★
                  </span>
                )}

              </button>
            ))}
          </div>
        </div>
      </header>

      {tab === "colors" && canEdit ? (
        <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-8 w-full flex-grow">
          <ColorsView onMessage={notify} />
        </main>
      ) : tab === "pay" ? (
        <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 sm:py-8 w-full flex-grow">
          <PayView pay={data.salonPay} isOwner={canEdit && isOwner} onSaveInfo={saveSalonPay} />
        </main>
      ) : tab === "tips" ? (
        <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 w-full flex-grow">
          <TipsView
            technicians={sortByName(data.technicians)}
            canEdit={canEdit}
            onTipSent={canEdit ? logTipSent : null}
            tipChecks={todaysTips(data)}
            onTipStatus={setTipStatus}
            tipHistory={canEdit ? data.tips || [] : null}
            onResetTips={() => { setData((p) => ({ ...p, tips: [] })); notify("Tip history reset."); }}
            ownerExtra={
              canEdit ? (
                <div className="pt-4">
                  <OwnerReviews reviews={data.reviews || []} settings={data.reviewSettings || {}} onHandled={setReviewHandled} onSaveSettings={saveReviewSettings} onReset={resetReviews} onDelete={deleteReview} />
                </div>
              ) : null
            }
            onEditTech={(name) => canEdit && setTechEditor({ tech: data.technicians.find((t) => t.name === name) || null, initialName: name })}
          />
        </main>
      ) : (
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 w-full flex-grow space-y-6 sm:space-y-8">
        {!canEdit && (
          <div className="p-3.5 rounded-2xl bg-brand-charcoal text-white text-sm flex items-center gap-2.5">
            <Lock size={16} className="text-brand-gold shrink-0" />
            <span>View only. The board updates live, but changes need the manager PIN.</span>
          </div>
        )}

        {/* HERO & TOAST */}
        <div className="relative rounded-3xl p-4 sm:p-8 border border-brand-borderGold/60 shadow-sm overflow-hidden hero-dots">
          <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-6">
            <div>
              <span className="hidden sm:inline-block px-3 py-1 rounded-full bg-brand-lightGold text-brand-gold text-xs font-semibold uppercase tracking-wider mb-2 border border-brand-borderGold/50">
                High-End Salon System
              </span>
              <h2 className="font-serif text-xl sm:text-3xl font-bold text-brand-charcoal">Real-Time Turn Dispatch</h2>
              <p className="hidden sm:block text-sm text-brand-softSlate mt-1 max-w-xl">
                {isCloud
                  ? "Synchronized live queue management for salon floor managers and technicians across all devices."
                  : "Running on this device only. Set up Supabase in src/config.js to sync across devices."}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <div className="flex-1 md:flex-none px-4 py-2.5 rounded-2xl bg-brand-warmIvory border border-brand-borderLight text-center min-w-[120px]">
                <span className="block text-[10px] uppercase tracking-wider text-brand-softSlate font-medium">In Queue</span>
                <span className="font-serif text-2xl font-bold text-brand-gold">{data.turnPosition.length}</span>
              </div>
              <div className="flex-1 md:flex-none px-4 py-2.5 rounded-2xl bg-brand-warmIvory border border-brand-borderLight text-center min-w-[120px]">
                <span className="block text-[10px] uppercase tracking-wider text-brand-softSlate font-medium">{isOwner ? "Customers Today" : "Calls Today"}</span>
                <span className="font-serif text-2xl font-bold text-brand-charcoal">{isOwner ? data.history.length : data.history.filter((h) => h.kind !== "small").length}</span>
              </div>
            </div>
          </div>

          {syncError && (
            <div className="mt-4 p-3.5 bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm rounded-xl flex items-center gap-2">
              <AlertTriangle size={16} className="text-rose-600 shrink-0" />
              <span>Connection issue detected. Changes will sync once back online.</span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 sm:gap-8 items-start">
          <div className="space-y-6 sm:space-y-8">
            {/* 1. NAIL TECHS */}
            <section className="bg-white rounded-3xl p-5 sm:p-6 border border-brand-borderLight shadow-sm">
              <div className="flex items-center justify-between pb-4 border-b border-brand-borderLight">
                <div>
                  <h2 className="font-serif text-xl font-bold text-brand-charcoal flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-brand-gold" /> Nail Techs
                  </h2>
                  <p className="text-xs text-brand-softSlate mt-0.5">Active technician directory</p>
                </div>
                <span className="px-3 py-1 rounded-full bg-brand-warmIvory border border-brand-borderLight text-xs font-semibold">
                  {data.technicians.length} Total
                </span>
              </div>

              {canEdit ? (
              <form onSubmit={addTechnician} className="flex gap-2 my-5">
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="New technician name..."
                  className="flex-1 min-w-0 bg-brand-warmIvory border border-brand-borderLight rounded-2xl px-4 py-2.5 text-base sm:text-sm focus:outline-none focus:border-brand-gold focus:ring-1 focus:ring-brand-gold transition placeholder:text-slate-400"
                />
                <button type="submit" className="bg-brand-gold hover:bg-brand-goldHover text-white font-semibold text-xs uppercase tracking-wider px-5 py-2.5 rounded-2xl transition shadow-sm active:scale-95 flex items-center gap-1.5">
                  <Plus size={14} /> Add
                </button>
              </form>
              ) : (
                <div className="h-4" />
              )}

              {data.technicians.length === 0 ? (
                <div className="p-8 text-center bg-brand-warmIvory rounded-2xl border border-dashed border-brand-borderLight text-brand-softSlate text-sm">
                  No technicians registered yet.
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
                  {sortedTechs.map((tech) => (
                    <div key={tech.id} className="p-3 sm:p-3.5 bg-brand-warmIvory/60 border border-brand-borderLight rounded-2xl flex flex-col min-[380px]:flex-row min-[380px]:items-center justify-between gap-2.5">
                      {editingId === tech.id ? (
                        <div className="flex items-center gap-2 w-full">
                          <input
                            type="text"
                            value={editingName}
                            onChange={(e) => setEditingName(e.target.value)}
                            className="flex-1 min-w-0 bg-white border border-brand-gold rounded-xl px-3 py-1.5 text-base sm:text-sm font-semibold outline-none"
                          />
                          <button onClick={() => saveTechnicianName(tech.id)} className="px-3 py-2 bg-brand-gold text-white text-xs font-bold rounded-xl shadow-sm">Save</button>
                          <button onClick={() => setEditingId(null)} className="px-3 py-2 bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl">Cancel</button>
                        </div>
                      ) : (
                        <>
                          <button
                            onClick={() => canEdit && setAvatarFor(tech.name)}
                            disabled={!canEdit}
                            className="flex flex-1 items-center gap-2.5 min-w-0 text-left"
                            aria-label={canEdit ? `Change ${tech.name}'s picture` : tech.name}
                          >
                            <span className="relative shrink-0">
                              <Avatar name={tech.name} size={40} />
                              <span className={`absolute -bottom-0.5 -right-0.5 w-[18px] h-[18px] rounded-full bg-brand-charcoal text-white items-center justify-center border-2 border-white ${canEdit ? "flex" : "hidden"}`}>
                                <Camera size={9} />
                              </span>
                            </span>
                            <span className="min-w-0">
                              <span className="block font-bold text-brand-charcoal text-sm truncate">{tech.name}</span>
                              {tipRows && (() => {
                                const tip = tipByKey.get(tipKey(tech.name));
                                if (!tip) return canEdit ? <span className="flex items-center gap-1 mt-0.5"><span className="text-[10px] font-bold text-amber-700 whitespace-nowrap">No Zelle / Venmo</span>{plusBadge(tech)}</span> : null;
                                return (
                                  <span className="flex items-center gap-1 mt-0.5">
                                    {tip.zelle && <span className="text-[9px] font-bold px-1.5 py-px rounded bg-[#f3e8ff] text-[#7414ca]">ZELLE</span>}
                                    {tip.venmo && <span className="text-[9px] font-bold px-1.5 py-px rounded bg-[#e6f4ff] text-[#008CFF]">VENMO</span>}
                                    {!tip.zelle && !tip.venmo && <span className="text-[9px] font-bold px-1.5 py-px rounded bg-slate-100 text-slate-600">QR</span>}
                                    {plusBadge(tech)}
                                  </span>
                                );
                              })()}
                            </span>
                          </button>
                          {canEdit && <div className="flex shrink-0 items-center gap-1.5 self-end min-[380px]:self-auto">
                            {callPair(tech)}
                            {/* edit: name, Zelle/Venmo, phone, picture, and "Remove technician" (2-step) */}
                            <button
                              onClick={() => setTechEditor({ tech })}
                              className="w-10 h-10 bg-white border border-brand-borderLight text-brand-softSlate rounded-xl flex items-center justify-center"
                              aria-label={`Edit ${tech.name}`}
                            >
                              <Pencil size={14} />
                            </button>
                          </div>}
                        </>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

          </div>

          {/* 2. LIVE TURN POSITION (Standby on top = ready to be called first) */}
          <div className="space-y-8 order-first lg:order-none">
            <section className="bg-white rounded-3xl p-5 sm:p-6 border-2 border-brand-borderGold/70 shadow-md relative">
              <div className="flex items-center justify-between pb-4 border-b border-brand-borderLight">
                <div>
                  <h2 className="font-serif text-xl font-bold text-brand-charcoal flex items-center gap-2">
                    <Crown size={17} className="text-brand-gold" /> Live Turn Position
                  </h2>
                  <p className="text-xs text-brand-softSlate mt-0.5">{canEdit ? "Hold a name, then drag to move it" : "Live view"}</p>
                </div>
                <span className="px-3 py-1 rounded-full bg-brand-lightGold border border-brand-borderGold text-xs font-bold text-brand-gold">
                  {data.standby.length + data.turnPosition.length} Active
                </span>
              </div>

              {/* READY / STANDBY */}
              <div className="mt-5 rounded-2xl border-2 border-emerald-200 bg-emerald-50/50 p-3">
                <div className="flex items-center justify-between px-1 pb-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-emerald-800 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" /> Ready · Standby
                  </span>
                  <span className="text-xs font-semibold text-emerald-800">{activeStandby.length} ready</span>
                </div>

                {activeStandby.length === 0 ? (
                  <p className="text-xs text-emerald-900/60 text-center py-3">No one on standby.{canEdit ? " Tap a name below to add." : ""}</p>
                ) : (
                  <SortableList
                    ids={activeStandby.map((t) => t.id)}
                    onReorder={moveStandby}
                    disabled={!canEdit}
                    className="flex flex-col gap-2"
                  >
                    {(id, index) => {
                      const tech = getTechnician(id);
                      return (
                        <div className="p-3 bg-white border border-emerald-200 rounded-xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <GripVertical size={16} className="text-slate-300 shrink-0 hidden sm:block" />
                            <span className="w-7 h-7 shrink-0 rounded-lg bg-emerald-600 text-white font-bold text-xs flex items-center justify-center">
                              S{index + 1}
                            </span>
                            <Avatar name={tech.name} size={32} ring="border-emerald-200" />
                            <span className="font-bold text-brand-charcoal text-base truncate">{tech.name}</span>
                            {plusBadge(tech)}
                            {callLink(tech)}
                          </div>
                          {canEdit && <div className="flex shrink-0 items-center gap-1 self-end sm:self-auto">
                            {callPair(tech, true)}
                            <button onClick={() => removeFromStandby(tech.id)} className="p-2 text-rose-600 rounded-lg" aria-label="Remove from standby">
                              <X size={16} />
                            </button>
                          </div>}
                        </div>
                      );
                    }}
                  </SortableList>
                )}

                {canEdit && sortedTechs.length > 0 && (
                  <div className="pt-3 mt-2 border-t border-emerald-200/70">
                    <div className="flex flex-wrap gap-1.5">
                      {sortedTechs.map((tech) => {
                        const working = isWorking(tech.id);
                        return (
                          <button
                            key={tech.id}
                            onClick={() => !working && addToStandby(tech.id)}
                            disabled={working}
                            className={`px-3 py-2 rounded-xl text-xs font-semibold border transition ${
                              working
                                ? "bg-slate-100 border-slate-200 text-slate-400 line-through decoration-slate-300 cursor-not-allowed"
                                : "bg-white border-emerald-200 text-emerald-900 active:scale-95"
                            }`}
                            aria-label={working ? `${tech.name} is already working` : `Add ${tech.name} to standby`}
                          >
                            {working ? tech.name : `+ ${tech.name}`}
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-[11px] text-emerald-900/60 mt-2">Grey = already working today (in Standby or Turn order).</p>
                  </div>
                )}
              </div>

              {starredInTurn.length > 0 && (
                <div className="priority-banner mt-5 p-4 rounded-2xl bg-gradient-to-r from-amber-500/10 via-amber-500/15 to-amber-500/10 border-2 border-brand-gold text-center">
                  <div className="flex items-center justify-center gap-2 mb-1">
                    <Star size={14} className="text-brand-gold fill-brand-gold animate-bounce" />
                    <span className="font-serif font-bold text-brand-gold text-xs uppercase tracking-widest">Priority Technicians</span>
                    <Star size={14} className="text-brand-gold fill-brand-gold animate-bounce" />
                  </div>
                  <div className="font-serif text-2xl font-bold text-brand-charcoal tracking-wide">
                    {starredInTurn.map((t) => t.name).join(", ")}
                  </div>
                </div>
              )}

              {/* TURN ORDER */}
              <div className="flex items-center justify-between px-1 pt-5 pb-2">
                <span className="text-xs font-bold uppercase tracking-wider text-brand-softSlate">Turn order</span>
                <span className="text-xs font-semibold text-brand-softSlate">{activeTurn.length} in queue</span>
              </div>

              {activeTurn.length === 0 ? (
                <div className="p-8 text-center bg-brand-warmIvory rounded-2xl border border-dashed border-brand-borderLight">
                  <UserRound size={30} className="text-brand-gold/40 mx-auto mb-2" />
                  <p className="font-serif text-base font-semibold text-brand-charcoal">Queue is Empty</p>
                  {canEdit && <p className="text-xs text-brand-softSlate mt-1">Press CALL to dispatch to queue.</p>}
                </div>
              ) : (
                <SortableList
                  ids={activeTurn.map((t) => t.id)}
                  onReorder={moveTurn}
                  disabled={!canEdit}
                  className="flex flex-col gap-2.5 w-full"
                >
                  {(id, index) => {
                    const tech = getTechnician(id);
                    const isStarred = data.starredIds.includes(tech.id);
                    if (confirmRemoveId === id)
                      return (
                        <div className="w-full p-3 sm:p-4 rounded-2xl border-2 border-rose-300 bg-rose-50 space-y-2.5">
                          <p className="text-sm text-rose-900">
                            Remove <strong>{tech.name}</strong> from the turn list?
                            <span className="block text-xs text-rose-800/70 mt-0.5">Past calls stay in today's history.</span>
                          </p>
                          <div className="flex gap-2">
                            <button
                              onClick={() => removeFromTurn(id)}
                              className="flex-1 py-2.5 bg-rose-600 text-white font-bold text-sm rounded-xl shadow-sm active:scale-95"
                            >
                              Yes, remove {tech.name}
                            </button>
                            <button
                              onClick={() => setConfirmRemoveId(null)}
                              className="px-4 py-2.5 bg-white border border-slate-300 text-slate-700 font-semibold text-sm rounded-xl"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      );
                    return (
                      <div
                        className={`w-full p-3 sm:p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 ${
                          isStarred
                            ? "bg-amber-50 border-brand-gold ring-1 ring-brand-gold/30"
                            : index === 0
                            ? "bg-brand-lightGold border-brand-borderGold"
                            : "bg-brand-warmIvory border-brand-borderLight"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <GripVertical size={16} className="text-slate-300 shrink-0 hidden sm:block" />
                          <div
                            className={`hidden sm:flex w-9 h-9 shrink-0 rounded-xl items-center justify-center font-serif font-bold text-sm ${
                              index === 0 ? "bg-brand-gold text-white shadow-sm" : "bg-white text-brand-charcoal border border-brand-borderLight"
                            }`}
                          >
                            #{index + 1}
                          </div>
                          <span className="relative shrink-0">
                            <Avatar name={tech.name} size={40} />
                            {/* position number on the picture (phones) */}
                            <span
                              className={`sm:hidden absolute -top-1 -left-1 min-w-[20px] h-5 px-1 rounded-full text-[11px] font-bold flex items-center justify-center border-2 border-white ${
                                index === 0 ? "bg-brand-gold text-white" : "bg-brand-charcoal text-white"
                              }`}
                            >
                              {index + 1}
                            </span>
                          </span>
                          <div className="min-w-0 overflow-hidden">
                            <div className="font-bold text-brand-charcoal text-base flex items-center gap-1.5">
                              <span className="truncate">{tech.name}</span>
                              {isStarred && <span className="text-brand-gold font-black">★</span>}
                              {plusBadge(tech)}
                              {callLink(tech, 34)}
                            </div>
                            {index === 0 && (
                              <span className="inline-block whitespace-nowrap text-[10px] uppercase tracking-wider font-bold bg-brand-gold text-white px-2 py-0.5 rounded-full">Next Up</span>
                            )}
                          </div>
                        </div>

                        {canEdit && <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-auto">
                          <button
                            onClick={() => toggleStar(tech.id)}
                            className={`w-11 h-11 sm:w-9 sm:h-9 rounded-xl text-base font-bold flex items-center justify-center ${
                              isStarred ? "bg-brand-gold text-white shadow-sm" : "bg-white border border-brand-borderLight text-brand-softSlate"
                            }`}
                            aria-label="Priority"
                          >
                            {isStarred ? "★" : "☆"}
                          </button>
                          {callPair(tech)}
                          <button
                            onClick={() => setConfirmRemoveId(id)}
                            className="w-11 h-11 sm:w-9 sm:h-9 rounded-xl bg-white border border-brand-borderLight text-rose-600 flex items-center justify-center"
                            aria-label={`Remove ${tech.name} from turn`}
                          >
                            <X size={16} />
                          </button>
                        </div>}
                      </div>
                    );
                  }}
                </SortableList>
              )}

              <p className="text-[11px] text-brand-softSlate italic text-center pt-3 mt-4 border-t border-brand-borderLight">
                Priority star (★) alerts the floor manager without changing queue order.
              </p>
            </section>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 sm:gap-8">
          <HistoryPanel data={data} archive={archive} onUndoLastCall={undoLastCall} onEditTime={editTime} onDeleteEntry={deleteEntry} canEdit={canEdit} showSmall={isOwner} />

          <div className="space-y-6 sm:space-y-8">
            {/* 5. NEW DAY */}
            {canEdit && <section className="bg-white rounded-3xl p-5 sm:p-6 border border-brand-borderLight shadow-sm">
              <div className="pb-3 border-b border-brand-borderLight">
                <h2 className="font-serif text-xl font-bold text-brand-charcoal flex items-center gap-2">
                  <Sun size={16} className="text-amber-500" /> Start New Day
                </h2>
                <p className="text-xs text-brand-softSlate mt-0.5">Archive history and clear queues</p>
              </div>
              {!confirmNewDay ? (
                <button
                  onClick={() => setConfirmNewDay(true)}
                  className="w-full mt-5 py-3 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs uppercase tracking-wider rounded-2xl transition shadow-sm active:scale-95 flex items-center justify-center gap-2"
                >
                  <Power size={13} /> Start New Day
                </button>
              ) : (
                <div className="mt-4 p-4 bg-rose-50 border border-rose-200 rounded-2xl space-y-3">
                  <p className="text-xs text-rose-800 font-medium">Archive today's calls and reset turn position queue for tomorrow?</p>
                  <div className="flex gap-2">
                    <button onClick={startNewDay} className="flex-1 py-2.5 bg-rose-600 text-white font-bold text-xs rounded-xl shadow-sm">
                      Confirm Reset
                    </button>
                    <button onClick={() => setConfirmNewDay(false)} className="px-4 py-2.5 bg-white border border-slate-300 text-slate-700 font-semibold text-xs rounded-xl">
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </section>}

            {/* ARCHIVE */}
            <section className="bg-white rounded-3xl p-5 sm:p-6 border border-brand-borderLight shadow-sm">
              <div className="flex items-center justify-between pb-3 border-b border-brand-borderLight">
                <h2 className="font-serif text-lg font-bold text-brand-charcoal flex items-center gap-2">
                  <Archive size={14} className="text-brand-gold" /> Past Archives
                </h2>
                <span className="text-xs font-semibold text-brand-softSlate">{archive.length} Days</span>
              </div>
              <div className="mt-4 space-y-2 max-h-[220px] overflow-y-auto pr-1">
                {archive.length === 0 ? (
                  <p className="text-xs text-brand-softSlate text-center py-4 italic">No archived days stored.</p>
                ) : (
                  archive.map((day) => (
                    <details key={day.id} className="group border border-brand-borderLight rounded-xl bg-brand-warmIvory/60 overflow-hidden text-xs">
                      <summary className="p-3 font-semibold text-brand-charcoal cursor-pointer flex justify-between items-center group-open:bg-brand-lightGold/50">
                        <span>{day.date}</span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-white text-brand-gold border border-brand-borderGold">{day.history.filter((h) => isOwner || h.kind !== "small").length} Calls</span>
                      </summary>
                      <div className="p-3 bg-white border-t border-brand-borderLight space-y-1">
                        {day.history.filter((h) => isOwner || h.kind !== "small").map((h, i) => (
                          <div key={i} className="flex justify-between text-[11px] text-brand-softSlate py-0.5">
                            <span>#{h.turnNo} {h.techName}</span>
                            <span className="font-mono">{formatTime(h.timestamp)}</span>
                          </div>
                        ))}
                      </div>
                    </details>
                  ))
                )}
              </div>
            </section>
          </div>
        </div>
      </main>
      )}

      <footer className="bg-white border-t border-brand-borderLight py-6 mt-12 text-center text-xs text-brand-softSlate pb-safe">
        <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-3">
          <span className="font-serif font-bold text-brand-charcoal">Nail Salon Management System</span>
          <span className="flex items-center gap-1.5">
            {isCloud ? <Cloud size={13} className="text-brand-gold" /> : <Smartphone size={13} className="text-brand-gold" />}
            {isCloud ? "Real-time cloud sync active" : "Saved on this device only"}
          </span>
        </div>
      </footer>

      {/* TOAST: fixed at bottom so it shows wherever you scrolled */}
      {techEditor && canEdit && (
        <TechEditor
          tech={techEditor.tech || null}
          initialName={techEditor.initialName || ""}
          technicians={data.technicians}
          onSave={saveTech}
          onDelete={deleteTech}
          onClose={() => setTechEditor(null)}
        />
      )}
      {avatarFor && canEdit && <AvatarEditor name={avatarFor} onClose={() => setAvatarFor(null)} onSaved={notify} />}
      {lastRemoved && (
        <div className="fixed left-4 right-4 bottom-4 sm:left-auto sm:right-6 sm:w-96 z-50 p-3 bg-brand-charcoal text-white text-sm rounded-xl shadow-lg flex items-center justify-between gap-3 border border-rose-400/50 toast-in mb-safe">
          <span>{lastRemoved.name} removed from turn.</span>
          <button onClick={undoRemove} className="px-3 py-1.5 rounded-lg bg-white text-brand-charcoal font-bold text-xs uppercase tracking-wider">
            Undo
          </button>
        </div>
      )}
      {message && !lastRemoved && (
        <div className="fixed left-4 right-4 bottom-4 sm:left-auto sm:right-6 sm:w-96 z-50 p-3.5 bg-brand-charcoal text-white text-sm rounded-xl shadow-lg flex items-center gap-2 border border-brand-gold/40 toast-in mb-safe">
          <CheckCircle2 size={16} className="text-brand-gold shrink-0" />
          {message}
        </div>
      )}
    </div>
  );
}
