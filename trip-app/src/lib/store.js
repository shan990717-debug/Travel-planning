import { useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { seedState } from './seed';
import { supabase, sharedMode } from './supabase';
import { detectWishType, addSaveAsWish } from './wishes';
import { hasCoords, km } from './geo';
import { timeHint } from './parse';

/*
 * One in-memory store drives the UI. Two backends:
 *   - shared (Supabase configured): rows live in Postgres, guarded by RLS so
 *     only trip members see them; realtime pushes 旅伴's changes in.
 *   - local (no Supabase): one JSON blob in localStorage, for trying the app.
 *
 * Every action edits the in-memory state first (instant UI), then the shared
 * backend diffs old vs new collections by object identity and writes only the
 * rows that changed. Remote changes are applied without being written back.
 *
 *   trips:   { id, name, startDate, endDate, regions[], dismissedAuto[], inviteCode, createdBy }
 *   members: { tripId, userId, displayName }
 *   saves:   { id, tripId, title, nameLocal, url, platform, thumbnail, note, address, country, region, area,
 *              category, subtype, lat, lng, geo: 'kakao'|'osm'|'manual'|'', placeUrl, verdict: 'recommend'|'avoid',
 *              verdictReason, raw, ai, unsure, addedBy,
 *              inPlan, planDay, planOrder, planTime, planStay, planMeal: 'lunch'|'dinner'|'', planReason, visited }
 *   planDays: { id: `${tripId}|${day}`, tripId, day, startPlace, endPlace: { name, address, lat, lng } | null,
 *              startTime, endTime, lunch, dinner, legs[], summary, plannedAt }
 *   bookings: { id, tripId, kind: 'flight'|'hotel'|'train'|'other', title, number, ref, startDate, startTime,
 *              endDate, endTime, from, to, place: { name, code, address, lat, lng } | null, seats, note,
 *              forAll, ownerId, addedBy }
 *   tips:    { id, tripId, title, type, points[], country, cities[], needsAllCities, nationalities[], isAction,
 *              personal, offsetDays, offsetFromPost, sources[{url,title,platform}], doneBy[userId], addedBy }
 */

const LOCAL_KEY = 'trip_planner_v2';
const ACTIVE_KEY = 'trip_active_id';
const EMPTY = { activeTripId: null, trips: [], members: [], saves: [], tips: [], planDays: [], bookings: [], mustLists: [], shopItems: [], wishes: [] };

export const uid = () =>
  (globalThis.crypto?.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));

/* ---------- state plumbing ---------- */

// phase: 'loading' | 'signedOut' | 'ready'
let state = { ...EMPTY, phase: 'loading', user: null };
const listeners = new Set();
const emit = () => listeners.forEach((l) => l());

const readPref = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const writePref = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* ignore */ } };

/** Apply a change made by this user: update UI, then persist. */
function set(updater) {
  const prev = state;
  state = { ...state, ...updater(state) };
  if (state.activeTripId !== prev.activeTripId) writePref(ACTIVE_KEY, state.activeTripId);
  emit();
  if (sharedMode) queueRemoteWrite(prev, state);
  else writePref(LOCAL_KEY, JSON.stringify(pick(state)));
}

/** Apply a change that came from the server (no write-back). */
function setQuiet(patch) {
  state = { ...state, ...patch };
  emit();
}

const pick = ({ activeTripId, trips, saves, tips, planDays, bookings, mustLists, shopItems, wishes }) => ({ activeTripId, trips, saves, tips, planDays, bookings, mustLists, shopItems, wishes });

export function useTripState() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state);
}

export const getState = () => state;

/** Saves whose AI read is still running in the background (in memory only, never stored). */
export function setPending(id, on) {
  const pending = new Set(state.pending || []);
  if (on) pending.add(id); else pending.delete(id);
  setQuiet({ pending: [...pending] });
}
export const activeTrip = (s) => s.trips.find((t) => t.id === s.activeTripId) || s.trips[0] || null;
export const ofTrip = (list, trip) => (trip ? list.filter((x) => x.tripId === trip.id) : []);
export const memberName = (s, tripId, userId) =>
  s.members.find((m) => m.tripId === tripId && m.userId === userId)?.displayName || '';

/* ---------- row mapping (camelCase app ⇄ snake_case DB) ---------- */

const dateOrNull = (d) => d || null;
const toTrip = (r) => ({
  id: r.id, name: r.name, startDate: r.start_date || '', endDate: r.end_date || '', regions: r.regions || [],
  dismissedAuto: r.dismissed_auto || [], inviteCode: r.invite_code, createdBy: r.created_by,
});
const fromTrip = (t) => ({
  id: t.id, name: t.name, start_date: dateOrNull(t.startDate), end_date: dateOrNull(t.endDate),
  regions: t.regions || [], dismissed_auto: t.dismissedAuto || [],
});
const toSave = (r) => ({
  id: r.id, tripId: r.trip_id, title: r.title, nameLocal: r.name_local, url: r.url, platform: r.platform,
  thumbnail: r.thumbnail, note: r.note, address: r.address, country: r.country || '', region: r.region, area: r.area,
  category: r.category, subtype: r.subtype || '', lat: r.lat ?? null, lng: r.lng ?? null, geo: r.geo || '',
  placeUrl: r.place_url || '', verdict: r.verdict || 'recommend', verdictReason: r.verdict_reason || '',
  raw: r.raw, ai: r.ai, unsure: r.unsure, addedBy: r.added_by, createdAt: Date.parse(r.created_at) || 0,
  inPlan: !!r.in_plan, planDay: r.plan_day || '', planOrder: r.plan_order ?? null, planTime: r.plan_time || '',
  planStay: r.plan_stay ?? null, planMeal: r.plan_meal || '', planReason: r.plan_reason || '', visited: !!r.visited,
  rating: r.rating || 0, review: r.review || '',
});
const fromSave = (s) => ({
  id: s.id, trip_id: s.tripId, title: s.title || '', name_local: s.nameLocal || '', url: s.url || '',
  platform: s.platform || '', thumbnail: s.thumbnail || '', note: s.note || '', address: s.address || '',
  country: s.country || '', region: s.region || '', area: s.area || '', category: s.category || 'place',
  subtype: s.subtype || '', lat: Number.isFinite(s.lat) ? s.lat : null, lng: Number.isFinite(s.lng) ? s.lng : null,
  geo: s.geo || '', place_url: s.placeUrl || '', verdict: s.verdict === 'avoid' ? 'avoid' : 'recommend',
  verdict_reason: s.verdictReason || '', raw: s.raw || '', ai: !!s.ai, unsure: !!s.unsure,
  in_plan: !!s.inPlan, plan_day: dateOrNull(s.planDay), plan_order: Number.isFinite(s.planOrder) ? s.planOrder : null,
  plan_time: s.planTime || '', plan_stay: Number.isFinite(s.planStay) ? s.planStay : null, plan_meal: s.planMeal || '',
  plan_reason: s.planReason || '', visited: !!s.visited,
  rating: Number.isFinite(s.rating) ? Math.max(0, Math.min(5, s.rating)) : 0, review: s.review || '',
});
const toTip = (r) => ({
  id: r.id, tripId: r.trip_id, title: r.title, type: r.type, points: r.points || [], country: r.country || '',
  cities: r.cities || [], needsAllCities: !!r.needs_all_cities, nationalities: r.nationalities || [],
  isAction: r.is_action !== false, personal: !!r.personal, offsetDays: r.offset_days ?? null,
  offsetFromPost: !!r.offset_from_post, sources: Array.isArray(r.sources) ? r.sources : [], doneBy: r.done_by || [],
  addedBy: r.added_by, createdAt: Date.parse(r.created_at) || 0,
});
const fromTip = (t) => ({
  id: t.id, trip_id: t.tripId, title: t.title || '', type: t.type || 'other', points: t.points || [],
  country: t.country || '', cities: t.cities || [], needs_all_cities: !!t.needsAllCities,
  nationalities: t.nationalities || [], is_action: t.isAction !== false, personal: !!t.personal,
  offset_days: Number.isFinite(t.offsetDays) ? t.offsetDays : null, offset_from_post: !!t.offsetFromPost,
  sources: t.sources || [],
  // done_by is left out on purpose: ticks only change through toggle_tip, so
  // editing a tip never wipes out someone else's tick.
});
// One row per (trip, day); the app keys it by that pair so two people opening
// the same day never create two rows.
const dayKey = (tripId, day) => `${tripId}|${day}`;
const toPlanDay = (r) => ({
  id: dayKey(r.trip_id, r.day), tripId: r.trip_id, day: r.day, startPlace: r.start_place || null, endPlace: r.end_place || null,
  startTime: r.start_time || '10:00', endTime: r.end_time || '21:00', lunch: r.lunch || '12:00-13:30',
  dinner: r.dinner || '18:00-19:30', legs: Array.isArray(r.legs) ? r.legs : [], summary: r.summary || '', plannedAt: r.planned_at || null,
});
const fromPlanDay = (d) => ({
  trip_id: d.tripId, day: d.day, start_place: d.startPlace || null, end_place: d.endPlace || null,
  start_time: d.startTime || '10:00', end_time: d.endTime || '21:00', lunch: d.lunch || '12:00-13:30',
  dinner: d.dinner || '18:00-19:30', legs: d.legs || [], summary: d.summary || '', planned_at: d.plannedAt || null,
});
export const PLAN_DAY_DEFAULTS = { startPlace: null, endPlace: null, startTime: '10:00', endTime: '21:00', lunch: '12:00-13:30', dinner: '18:00-19:30', legs: [], summary: '', plannedAt: null };
const toBooking = (r) => ({
  id: r.id, tripId: r.trip_id, kind: r.kind || 'other', title: r.title || '', number: r.number || '', ref: r.ref || '',
  startDate: r.start_date || '', startTime: r.start_time || '', endDate: r.end_date || '', endTime: r.end_time || '',
  from: r.from_place || null, to: r.to_place || null, place: r.place || null, seats: r.seats || '', note: r.note || '',
  forAll: r.for_all !== false, ownerId: r.owner_id, addedBy: r.added_by, createdAt: Date.parse(r.created_at) || 0,
  attachments: Array.isArray(r.attachments) ? r.attachments : [], status: r.status || 'booked',
});
const fromBooking = (b) => ({
  id: b.id, trip_id: b.tripId, kind: b.kind || 'other', title: b.title || '', number: b.number || '', ref: b.ref || '',
  start_date: dateOrNull(b.startDate), start_time: b.startTime || '', end_date: dateOrNull(b.endDate), end_time: b.endTime || '',
  from_place: b.from || null, to_place: b.to || null, place: b.place || null, seats: b.seats || '', note: b.note || '',
  for_all: b.forAll !== false, ...(b.ownerId ? { owner_id: b.ownerId } : {}),
  attachments: (b.attachments || []).map(({ url, ...a }) => (a.path ? a : { ...a, url })), // signed URLs aren't stored
  status: b.status === 'planned' ? 'planned' : 'booked',
});
// 必去推荐: one row per (trip, city), keyed by that pair like plan_days.
const toMust = (r) => ({ id: `${r.trip_id}|${r.city}`, tripId: r.trip_id, city: r.city, data: r.data || {} });
const fromMust = (m) => ({ trip_id: m.tripId, city: m.city, data: m.data || {} });
const toShop = (r) => ({
  id: r.id, tripId: r.trip_id, title: r.title || '', note: r.note || '', link: r.link || '', photos: Array.isArray(r.photos) ? r.photos : [],
  place: r.place || '', saveId: r.save_id || null, qty: r.qty || 1, price: r.price || '', forWhom: r.for_whom || '', forAll: r.for_all !== false,
  bought: !!r.bought, boughtBy: r.bought_by || null, ownerId: r.owner_id, addedBy: r.added_by, createdAt: Date.parse(r.created_at) || 0,
});
const fromShop = (x) => ({
  id: x.id, trip_id: x.tripId, title: x.title || '', note: x.note || '', link: x.link || '',
  photos: (x.photos || []).map(({ url, ...a }) => (a.path ? a : { ...a, url })), place: x.place || '', save_id: x.saveId || null,
  qty: Math.max(1, Number(x.qty) || 1), price: x.price || '', for_whom: x.forWhom || '', for_all: x.forAll !== false,
  bought: !!x.bought, bought_by: x.boughtBy || null,
});
const cleanPhotos = (list) => (list || []).map(({ url, ...a }) => (a.path ? a : { ...a, url }));
const toWish = (r) => ({
  id: r.id, tripId: r.trip_id, title: r.title || '', type: r.type || 'other', note: r.note || '', days: Array.isArray(r.days) ? r.days : [],
  region: r.region || '', forWhom: r.for_whom || '', candidates: Array.isArray(r.candidates) ? r.candidates : [], chosenId: r.chosen_id || null,
  saveId: r.save_id || null, day: r.day || '', time: r.time || '', stay: r.stay || null, booked: !!r.booked, ref: r.ref || '',
  forAll: r.for_all !== false, ownerId: r.owner_id, addedBy: r.added_by, createdAt: Date.parse(r.created_at) || 0,
});
const fromWish = (w) => ({
  id: w.id, trip_id: w.tripId, title: w.title || '', type: w.type || 'other', note: w.note || '', days: w.days || [], region: w.region || '',
  for_whom: w.forWhom || '', candidates: (w.candidates || []).map((c) => ({ ...c, photos: cleanPhotos(c.photos) })), chosen_id: w.chosenId || null,
  save_id: w.saveId || null, day: w.day || '', time: w.time || '', stay: w.stay || null, booked: !!w.booked, ref: w.ref || '', for_all: w.forAll !== false,
});
const toMember = (r) => ({ tripId: r.trip_id, userId: r.user_id, displayName: r.display_name });

const TABLES = [
  { key: 'trips', table: 'trips', from: fromTrip },
  { key: 'saves', table: 'saves', from: fromSave },
  { key: 'tips', table: 'tips', from: fromTip },
  // Never deleted on their own (they go with the trip); upsert on the natural key.
  { key: 'planDays', table: 'plan_days', from: fromPlanDay, onConflict: 'trip_id,day', noDelete: true },
  { key: 'bookings', table: 'bookings', from: fromBooking },
  { key: 'mustLists', table: 'must_lists', from: fromMust, onConflict: 'trip_id,city', noDelete: true },
  { key: 'shopItems', table: 'shop_items', from: fromShop },
  { key: 'wishes', table: 'wishes', from: fromWish },
];

/* ---------- shared backend: writes ---------- */

let writeChain = Promise.resolve();

function diff(prev, next, key) {
  const before = new Map(prev[key].map((x) => [x.id, x]));
  const after = new Set(next[key].map((x) => x.id));
  return {
    upserts: next[key].filter((x) => before.get(x.id) !== x),
    deletes: prev[key].filter((x) => !after.has(x.id)).map((x) => x.id),
  };
}

function queueRemoteWrite(prev, next) {
  const ops = TABLES.filter((t) => !(t.key === 'planDays' && next.planMissing) && !((t.key === 'bookings' || t.key === 'mustLists') && next.bookingsMissing) && !(t.key === 'shopItems' && next.shopMissing) && !(t.key === 'wishes' && next.wishMissing)).map((t) => ({ ...t, ...diff(prev, next, t.key) }));
  if (!ops.some((o) => o.upserts.length || o.deletes.length)) return;
  writeChain = writeChain.then(async () => {
    try {
      // Parents first on insert (trips → saves/tasks); children first on delete.
      for (const o of ops) {
        if (!o.upserts.length) continue;
        const { error } = await supabase.from(o.table).upsert(o.upserts.map(o.from), o.onConflict ? { onConflict: o.onConflict } : undefined);
        if (error) throw error;
      }
      for (const o of [...ops].reverse()) {
        if (!o.deletes.length || o.noDelete) continue;
        const { error } = await supabase.from(o.table).delete().in('id', o.deletes);
        if (error) throw error;
      }
    } catch (e) {
      console.error(e);
      // PGRST204 = column missing: the new SQL migration hasn't been run yet.
      toast.error(e?.code === 'PGRST204' || /column/i.test(e?.message || '')
        ? '资料库还没更新：请在 Supabase 的 SQL Editor 跑一次最新的 migrations（007_shopping.sql）'
        : '没有存到云端，已重新同步', { duration: 10000 });
      await loadShared();
    }
  });
}

/* ---------- shared backend: reads + realtime ---------- */

let channel = null;

async function loadShared() {
  const [trips, members, saves, tips, planDays, bookings, musts, shops, wishes] = await Promise.all([
    supabase.from('trips').select('*').order('created_at'),
    supabase.from('trip_members').select('*'),
    supabase.from('saves').select('*').order('created_at', { ascending: false }),
    supabase.from('tips').select('*').order('created_at'),
    supabase.from('plan_days').select('*'),
    supabase.from('bookings').select('*').order('start_date'),
    supabase.from('must_lists').select('*'),
    supabase.from('shop_items').select('*').order('created_at'),
    supabase.from('wishes').select('*').order('created_at'),
  ]);
  // tips table missing = migration 003 not run yet: keep working without 须知.
  const tipsMissing = tips.error && /tips|relation|schema cache/i.test(tips.error.message || '');
  const planMissing = planDays.error && /plan_days|relation|schema cache/i.test(planDays.error.message || '');
  const bookingsMissing = bookings.error && /bookings|relation|schema cache/i.test(bookings.error.message || '');
  const err = (bookingsMissing ? null : bookings.error) || trips.error || members.error || saves.error || (tipsMissing ? null : tips.error) || (planMissing ? null : planDays.error);
  if (err) {
    toast.error(`读取失败：${err.message}`);
    return;
  }
  const tripList = trips.data.map(toTrip);
  const pref = readPref(ACTIVE_KEY);
  setQuiet({
    phase: 'ready',
    trips: tripList,
    members: members.data.map(toMember),
    saves: saves.data.map(toSave),
    tips: tipsMissing ? [] : tips.data.map(toTip),
    tipsMissing: !!tipsMissing,
    planDays: planMissing ? [] : planDays.data.map(toPlanDay),
    planMissing: !!planMissing,
    bookings: bookingsMissing ? [] : bookings.data.map(toBooking),
    bookingsMissing: !!bookingsMissing,
    mustLists: musts.error ? [] : musts.data.map(toMust),
    shopItems: shops.error ? [] : shops.data.map(toShop),
    shopMissing: !!shops.error,
    wishes: wishes.error ? [] : wishes.data.map(toWish),
    wishMissing: !!wishes.error,
    activeTripId: tripList.some((t) => t.id === pref) ? pref : tripList[0]?.id || null,
  });
}

function applyRemote(key, map, payload) {
  const { eventType, new: row, old } = payload;
  const list = state[key];
  if (eventType === 'DELETE') {
    if (!old?.id || key === 'planDays' || key === 'mustLists') return;
    setQuiet({ [key]: list.filter((x) => x.id !== old.id) });
    return;
  }
  const item = map(row);
  const i = list.findIndex((x) => x.id === item.id);
  setQuiet({ [key]: i === -1 ? [item, ...list] : list.map((x, j) => (j === i ? { ...x, ...item } : x)) });
}

function subscribe() {
  channel?.unsubscribe();
  channel = supabase
    .channel('trip-sync')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'saves' }, (p) => applyRemote('saves', toSave, p))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'tips' }, (p) => applyRemote('tips', toTip, p))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'trips' }, (p) => applyRemote('trips', toTrip, p))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'plan_days' }, (p) => applyRemote('planDays', toPlanDay, p))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, (p) => applyRemote('bookings', toBooking, p))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'must_lists' }, (p) => applyRemote('mustLists', toMust, p))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'shop_items' }, (p) => applyRemote('shopItems', toShop, p))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'wishes' }, (p) => applyRemote('wishes', toWish, p))
    // Membership changes (someone joined / left) are rare: just reload.
    .on('postgres_changes', { event: '*', schema: 'public', table: 'trip_members' }, () => loadShared())
    .subscribe();
}

/* ---------- boot ---------- */

function bootLocal() {
  let data = null;
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (raw) data = JSON.parse(raw);
  } catch { /* corrupted → reseed */ }
  if (!data) {
    data = seedState(uid);
    writePref(LOCAL_KEY, JSON.stringify(data));
  }
  state = { ...state, ...EMPTY, ...data, phase: 'ready', user: { id: 'local', email: '' } };
}

if (typeof window !== 'undefined') {
  if (!sharedMode) {
    bootLocal();
  } else {
    supabase.auth.onAuthStateChange((event, session) => {
      // Opened a password-reset link: ask for a new password before anything else.
      if (event === 'PASSWORD_RECOVERY') setQuiet({ recovering: true });
      const user = session?.user || null;
      if (!user) {
        channel?.unsubscribe();
        setQuiet({ ...EMPTY, phase: 'signedOut', user: null });
        return;
      }
      if (state.user?.id === user.id && state.phase === 'ready') return;
      setQuiet({ user, phase: 'loading' });
      // Defer: Supabase recommends not awaiting other calls inside this callback.
      setTimeout(() => { loadShared(); subscribe(); }, 0);
    });
  }
}

/* ---------- actions ---------- */

export const actions = {
  setActiveTrip(id) {
    set(() => ({ activeTripId: id }));
  },

  createTrip({ name, startDate, endDate, regions }) {
    const trip = { id: uid(), name, startDate, endDate, regions, dismissedAuto: [], createdBy: state.user?.id };
    set((s) => ({ trips: [...s.trips, trip], activeTripId: trip.id }));
    // The DB trigger adds the creator as a member; mirror it locally for the UI.
    if (sharedMode) setQuiet({ members: [...state.members, { tripId: trip.id, userId: state.user.id, displayName: myName() }] });
    return trip.id;
  },

  updateTrip(id, patch) {
    set((s) => ({ trips: s.trips.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
  },

  /** Creator deletes the trip for everyone; anyone else just leaves it. */
  async deleteTrip(id) {
    const trip = state.trips.find((t) => t.id === id);
    const drop = (s) => {
      const trips = s.trips.filter((t) => t.id !== id);
      return {
        trips,
        saves: s.saves.filter((x) => x.tripId !== id),
        tips: s.tips.filter((x) => x.tripId !== id),
        planDays: s.planDays.filter((x) => x.tripId !== id),
        bookings: s.bookings.filter((x) => x.tripId !== id),
        mustLists: s.mustLists.filter((x) => x.tripId !== id),
        shopItems: s.shopItems.filter((x) => x.tripId !== id),
        wishes: s.wishes.filter((x) => x.tripId !== id),
        members: s.members.filter((m) => m.tripId !== id),
        activeTripId: s.activeTripId === id ? trips[0]?.id || null : s.activeTripId,
      };
    };
    if (sharedMode && trip?.createdBy !== state.user?.id) {
      const { error } = await supabase.from('trip_members').delete().match({ trip_id: id, user_id: state.user.id });
      if (error) return toast.error(error.message);
      setQuiet(drop(state));
      return;
    }
    if (sharedMode) {
      // Cascade in the DB removes saves/tasks; delete the trip row only.
      const { error } = await supabase.from('trips').delete().eq('id', id);
      if (error) return toast.error(error.message);
      setQuiet(drop(state));
      return;
    }
    set(drop);
  },

  /**
   * Add places. The same place collected again (same local name, or same name)
   * is merged into the existing card instead of making a second one: empty
   * fields get filled in, and a 避雷 from any post wins. Returns # new places.
   */
  addSaves(tripId, drafts) {
    const now = Date.now();
    let added = 0;
    const fresh = [];
    set((s) => {
      const saves = [...s.saves];
      drafts.forEach((d, i) => {
        const key = (x) => norm(x.nameLocal) || norm(x.title);
        const dup = d.ai && saves.find((x) => x.tripId === tripId && (
          (norm(d.nameLocal) && norm(x.nameLocal) === norm(d.nameLocal)) || (norm(d.title) && key(x) === key(d))));
        if (dup) {
          const fill = Object.fromEntries(Object.entries(d).filter(([k, v]) => v !== '' && v != null && (dup[k] === '' || dup[k] == null)));
          const avoid = d.verdict === 'avoid' ? { verdict: 'avoid', verdictReason: d.verdictReason || dup.verdictReason } : {};
          saves[saves.indexOf(dup)] = { ...dup, ...fill, ...avoid };
          return;
        }
        const row = { id: uid(), tripId, addedBy: state.user?.id, createdAt: now + i, ...d };
        saves.unshift(row);
        added += 1;
        if (row.url && !d.noWish && row.verdict !== 'avoid' && detectWishType(row)) fresh.push(row);
      });
      return { saves };
    });
    // Collected 美容 / 理发 / 汗蒸… posts also go to 清单 → 💆 要做, as candidate shops.
    fresh.forEach((row) => addSaveAsWish(state, actions, { id: tripId }, row));
    return added;
  },

  updateSave(id, patch) {
    set((s) => ({ saves: s.saves.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
  },

  /* --- 行程 --- */

  /** Put a place on a day (day '' = 待安排), at the end of that day. */
  /**
   * Put a place on a day. By default it goes where it adds the least walking
   * (between the two stops it is nearest to, 顺路) — no AI needed; pass
   * { route: false } to just add it at the end (the AI planner orders itself).
   */
  addToPlan(id, day, { route = true } = {}) {
    set((s) => {
      const save = s.saves.find((x) => x.id === id);
      if (!save || save.verdict === 'avoid') return {};
      const others = s.saves.filter((x) => x.tripId === save.tripId && x.inPlan && x.planDay === day && x.id !== id)
        .sort((a, b) => (a.planOrder ?? 999) - (b.planOrder ?? 999) || a.createdAt - b.createdAt);
      const last = Math.max(0, ...others.map((x) => x.planOrder || 0));
      const base = { inPlan: true, planDay: day || '', planTime: String(save.planTime || '').startsWith('=') ? save.planTime : '', planMeal: '', planReason: '' };
      let order = { [id]: last + 1 };
      const located = others.filter(hasCoords);
      if (route && day && hasCoords(save) && located.length) {
        // Cheapest insertion: before the first, after the last, or between two neighbours —
        // but a daytime place never goes after the 🌙 evening ones at the end of the day.
        let tail = others.length;
        if (timeHint(save) !== 'night') while (tail > 0 && timeHint(others[tail - 1]) === 'night') tail -= 1;
        const lastDay = [...located].reverse().find((x) => others.indexOf(x) < tail);
        let best = lastDay ? { at: others.indexOf(lastDay) + 1, cost: km(lastDay, save) } : { at: tail, cost: Infinity };
        const first = km(save, located[0]);
        if (first < best.cost) best = { at: others.indexOf(located[0]), cost: first };
        for (let i = 0; i + 1 < located.length; i += 1) {
          const a = located[i]; const b = located[i + 1];
          if (others.indexOf(b) > tail) continue;
          const cost = km(a, save) + km(save, b) - km(a, b);
          if (cost < best.cost) best = { at: others.indexOf(b), cost };
        }
        const list = [...others];
        list.splice(best.at, 0, save);
        order = Object.fromEntries(list.map((x, k) => [x.id, k + 1]));
      }
      return { saves: s.saves.map((x) => (x.id === id ? { ...x, ...base, planOrder: order[id] } : order[x.id] != null ? { ...x, planOrder: order[x.id] } : x)) };
    });
  },

  /** A plan of the user's own (倒数, 滑雪…) as a card on a day, after the day's current last stop. Returns its id. */
  addPlanEvent(tripId, draft, day, plan) {
    const id = uid();
    set((s) => {
      const last = Math.max(0, ...s.saves.filter((x) => x.tripId === tripId && x.inPlan && x.planDay === day).map((x) => x.planOrder || 0));
      return { saves: [{ url: '', platform: '我的安排', verdict: 'recommend', ai: true, unsure: false, raw: '', ...draft, id, tripId, addedBy: state.user?.id, createdAt: Date.now(), inPlan: true, planDay: day, planOrder: last + 1, planMeal: '', planReason: '', ...plan }, ...s.saves] };
    });
    return id;
  },

  removeFromPlan(id) {
    set((s) => ({ saves: s.saves.map((x) => (x.id === id ? { ...x, inPlan: false, planDay: '', planOrder: null, planTime: '', planStay: null, planMeal: '', planReason: '' } : x)) }));
  },

  /** Write a whole day's order/times at once: [{ id, planOrder, planTime, planStay, planMeal, planReason }]. */
  setDayStops(updates) {
    const by = new Map(updates.map((u) => [u.id, u]));
    set((s) => ({ saves: s.saves.map((x) => (by.has(x.id) ? { ...x, ...by.get(x.id) } : x)) }));
  },

  /* --- 订单 --- */

  addBookings(tripId, drafts) {
    const me = state.user?.id;
    set((s) => ({
      bookings: [...s.bookings, ...drafts.map((d, i) => ({
        kind: 'other', title: '', number: '', ref: '', startDate: '', startTime: '', endDate: '', endTime: '', from: null, to: null,
        place: null, seats: '', note: '', forAll: true, attachments: [], ...d, id: uid(), tripId, ownerId: d.ownerId || me, addedBy: me, createdAt: Date.now() + i,
      }))],
    }));
  },

  updateBooking(id, patch) {
    set((s) => ({ bookings: s.bookings.map((b) => (b.id === id ? { ...b, ...patch } : b)) }));
  },

  deleteBooking(id) {
    set((s) => ({ bookings: s.bookings.filter((b) => b.id !== id) }));
  },

  /* --- 购物清单 --- */

  addShopItem(tripId, item) {
    const me = state.user?.id;
    const row = { title: '', note: '', link: '', photos: [], place: '', saveId: null, qty: 1, price: '', forWhom: '', forAll: true, bought: false, boughtBy: null, ...item, id: uid(), tripId, ownerId: me, addedBy: me, createdAt: Date.now() };
    set((s) => ({ shopItems: [...s.shopItems, row] }));
    return row.id;
  },

  updateShopItem(id, patch) {
    set((s) => ({ shopItems: s.shopItems.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
  },

  deleteShopItem(id) {
    set((s) => ({ shopItems: s.shopItems.filter((x) => x.id !== id) }));
  },

  toggleBought(id) {
    const me = state.user?.id || 'local';
    set((s) => ({ shopItems: s.shopItems.map((x) => (x.id === id ? { ...x, bought: !x.bought, boughtBy: x.bought ? null : me } : x)) }));
  },

  /* --- 想做的事 / 预约 --- */

  addWish(tripId, w) {
    const me = state.user?.id;
    const row = { title: '', type: 'other', note: '', days: [], region: '', forWhom: '', candidates: [], chosenId: null, saveId: null, day: '', time: '', stay: null, booked: false, ref: '', forAll: true, ...w, id: uid(), tripId, ownerId: me, addedBy: me, createdAt: Date.now() };
    set((s) => ({ wishes: [...s.wishes, row] }));
    return row.id;
  },

  updateWish(id, patch) {
    set((s) => ({ wishes: s.wishes.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
  },

  deleteWish(id) {
    set((s) => ({ wishes: s.wishes.filter((x) => x.id !== id) }));
  },

  /** Save the AI's 必去推荐 for a city (shared with the group). */
  setMustList(tripId, city, data) {
    set((s) => {
      const id = `${tripId}|${city}`;
      const row = { id, tripId, city, data };
      return { mustLists: s.mustLists.some((m) => m.id === id) ? s.mustLists.map((m) => (m.id === id ? row : m)) : [...s.mustLists, row] };
    });
  },

  /** Remove a 必去推荐 / 参考攻略 row (they're keyed by trip + city, not by id). */
  async deleteMustList(tripId, city) {
    const id = `${tripId}|${city}`;
    if (sharedMode) {
      const { error } = await supabase.from('must_lists').delete().match({ trip_id: tripId, city });
      if (error) { toast.error('没有删掉'); return; }
      setQuiet({ mustLists: state.mustLists.filter((m) => m.id !== id) });
      return;
    }
    set((s) => ({ mustLists: s.mustLists.filter((m) => m.id !== id) }));
  },

  /** Create or edit a day's settings. */
  updatePlanDay(tripId, day, patch) {
    set((s) => {
      const id = dayKey(tripId, day);
      const cur = s.planDays.find((d) => d.id === id);
      const next = { ...(cur || { ...PLAN_DAY_DEFAULTS, id, tripId, day }), ...patch };
      return { planDays: cur ? s.planDays.map((d) => (d.id === id ? next : d)) : [...s.planDays, next] };
    });
  },

  deleteSave(id) {
    set((s) => ({ saves: s.saves.filter((x) => x.id !== id) }));
  },

  /** Add 须知; a near-duplicate of an existing one is merged (new points and source added). Returns # new. */
  addTips(tripId, drafts) {
    let added = 0;
    set((s) => {
      const tips = [...s.tips];
      for (const d of drafts) {
        const dup = tips.find((t) => t.tripId === tripId && sameTip(t.title, d.title));
        if (dup) {
          const points = [...dup.points];
          (d.points || []).forEach((p) => { if (points.length < 6 && !points.some((x) => sameTip(x, p))) points.push(p); });
          const sources = [...dup.sources];
          (d.sources || []).forEach((src) => { if (src.url && !sources.some((x) => x.url === src.url)) sources.push(src); });
          tips[tips.indexOf(dup)] = { ...dup, points, sources, cities: [...new Set([...dup.cities, ...(d.cities || [])])] };
          continue;
        }
        tips.push({
          id: uid(), tripId, type: 'other', points: [], country: '', cities: [], needsAllCities: false, nationalities: [],
          isAction: true, personal: false, offsetDays: null, offsetFromPost: false, sources: [], doneBy: [],
          addedBy: state.user?.id, createdAt: Date.now(), ...d,
        });
        added += 1;
      }
      return { tips };
    });
    return added;
  },

  updateTip(id, patch) {
    set((s) => ({ tips: s.tips.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
  },

  deleteTip(id) {
    set((s) => ({ tips: s.tips.filter((t) => t.id !== id) }));
  },

  /** Tick / untick for me. Shared mode uses an atomic DB function so two people ticking don't clash. */
  async toggleTip(tip) {
    const me = state.user?.id || 'local';
    const doneBy = tip.doneBy.includes(me) ? tip.doneBy.filter((x) => x !== me) : [...tip.doneBy, me];
    if (!sharedMode) return actions.updateTip(tip.id, { doneBy });
    setQuiet({ tips: state.tips.map((t) => (t.id === tip.id ? { ...t, doneBy } : t)) });
    const { data, error } = await supabase.rpc('toggle_tip', { t: tip.id });
    if (error) { toast.error('没有存到云端'); return loadShared(); }
    setQuiet({ tips: state.tips.map((t) => (t.id === tip.id ? { ...t, doneBy: data || [] } : t)) });
  },

  /* --- passport (per person: shared → account, local → this device) --- */

  async setMyPassport(country) {
    if (!sharedMode) { writePref('tripaa_passport', country); emit(); return; }
    const { data } = await supabase.auth.updateUser({ data: { passport: country } });
    if (data?.user) setQuiet({ user: data.user });
  },

  /* --- sharing (shared mode only) --- */

  async joinTrip(code) {
    const { data, error } = await supabase.rpc('join_trip', { code });
    if (error) throw error;
    if (!data) throw new Error('邀请码不对');
    await loadShared();
    set(() => ({ activeTripId: data }));
    return data;
  },

  async resetInvite(tripId) {
    const { data, error } = await supabase.rpc('reset_invite', { t: tripId });
    if (error) throw error;
    setQuiet({ trips: state.trips.map((t) => (t.id === tripId ? { ...t, inviteCode: data } : t)) });
    return data;
  },

  async setMyName(name) {
    await supabase.auth.updateUser({ data: { name } });
    await supabase.from('trip_members').update({ display_name: name }).eq('user_id', state.user.id);
    await loadShared();
  },

  doneRecovering() {
    setQuiet({ recovering: false });
  },

  async signOut() {
    await supabase.auth.signOut();
  },

  /* --- local mode backup --- */

  exportJSON() {
    return JSON.stringify(pick(state), null, 2);
  },

  importJSON(text) {
    const data = JSON.parse(text);
    if (!Array.isArray(data.trips)) throw new Error('不是备份文件');
    set(() => ({ ...EMPTY, activeTripId: data.activeTripId, trips: data.trips, saves: data.saves || [], tips: data.tips || [], planDays: data.planDays || [], bookings: data.bookings || [], mustLists: data.mustLists || [], shopItems: data.shopItems || [], wishes: data.wishes || [] }));
  },

  resetDemo() {
    set(() => seedState(uid));
  },
};

export function myPassport() {
  return sharedMode ? state.user?.user_metadata?.passport || '' : readPref('tripaa_passport') || '';
}

/* ---------- 须知 de-duplication ---------- */

export const norm = (t) => String(t || '').replace(/[\s（）()·、，,。!！→>-]/g, '').toLowerCase();
const bigrams = (t) => { const n = norm(t); return new Set([...n].slice(0, -1).map((c, i) => c + n[i + 1])); };
/** "提前一个月订 KTX" ≈ "KTX 首尔→釜山 提前一个月订": most of the shorter one's bigrams appear in the other. */
export function sameTip(a, b) {
  if (norm(a) === norm(b)) return true;
  const A = bigrams(a);
  const B = bigrams(b);
  if (Math.min(A.size, B.size) < 4) return false;
  let common = 0;
  A.forEach((x) => B.has(x) && (common += 1));
  return common / Math.min(A.size, B.size) >= 0.6;
}

export function myName() {
  const u = state.user;
  return u?.user_metadata?.name || (u?.email || '').split('@')[0] || '我';
}
