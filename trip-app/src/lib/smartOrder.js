import { ofTrip, norm } from './store';
import { timelineOf, travel, fixedTime } from './plan';
import { lookupLeg } from './transit';
import { timeHint } from './parse';
import { hasCoords, km } from './geo';

/*
 * 智能排序 and 顺路推荐 for one day, without AI: the user picks the places,
 * the app works out the order that needs the least travel, and which other
 * places sit along that route.
 */

const legMin = (a, b) => {
  if (!a || !b) return 0;
  if (!hasCoords(a) || !hasCoords(b)) return 20;
  return lookupLeg(a, b)?.minutes ?? travel(a, b).minutes;
};
const routeMin = (start, seq, end) => {
  let t = 0;
  let prev = start;
  seq.forEach((s) => { t += legMin(prev, s); prev = s; });
  if (end) t += legMin(prev, end);
  return t;
};

// Breakfast / 适合早上 go first, 🌙 适合晚上 last; the rest in between.
const groupOf = (s) => (s.meal === 'breakfast' || timeHint(s) === 'morning' ? 0 : timeHint(s) === 'night' ? 2 : 1);

function perms(list) {
  if (list.length <= 1) return [list];
  const out = [];
  list.forEach((x, i) => perms([...list.slice(0, i), ...list.slice(i + 1)]).forEach((p) => out.push([x, ...p])));
  return out;
}

function bestOrder(start, stops, end) {
  const groups = [0, 1, 2].map((g) => stops.filter((s) => groupOf(s) === g));
  if (stops.length <= 8) {
    // Every order that keeps the groups in place (at most 8! = 40 320).
    let best = null;
    let bestT = Infinity;
    const walk = (g, acc) => {
      if (g === 3) { const t = routeMin(start, acc, end); if (t < bestT) { bestT = t; best = acc; } return; }
      perms(groups[g]).forEach((p) => walk(g + 1, [...acc, ...p]));
    };
    walk(0, []);
    return best;
  }
  // Longer days: nearest next stop inside each group, then swap pairs while it helps (2-opt).
  let seq = [];
  let cur = start;
  groups.forEach((g) => {
    const left = [...g];
    while (left.length) {
      let bi = 0;
      left.forEach((s, i) => { if (legMin(cur, s) < legMin(cur, left[bi])) bi = i; });
      cur = left.splice(bi, 1)[0];
      seq.push(cur);
    }
  });
  for (let improved = true, n = 0; improved && n < 50; n += 1) {
    improved = false;
    for (let i = 0; i < seq.length - 1; i += 1) {
      for (let j = i + 1; j < seq.length; j += 1) {
        if (groupOf(seq[i]) !== groupOf(seq[j])) continue;
        const next = [...seq.slice(0, i), ...seq.slice(i, j + 1).reverse(), ...seq.slice(j + 1)];
        if (next.some((s, k) => k && groupOf(s) < groupOf(next[k - 1]))) continue;
        if (routeMin(start, next, end) < routeMin(start, seq, end)) { seq = next; improved = true; }
      }
    }
  }
  return seq;
}

/**
 * The order of this day's places (fixed-time plans and trains stay put) that
 * needs the least travel. Returns { stops, order, before, after, changed }.
 */
export function smartOrder(state, trip, day) {
  const tl = timelineOf(state, trip, day);
  const set = tl.settings;
  const stops = tl.stops.filter((s) => !s.fixed);
  if (stops.length < 2) return { stops, order: stops, before: 0, after: 0, changed: false, few: true };
  const end = set.endSource === 'none' ? null : set.end;
  const order = bestOrder(set.start, stops, end);
  const before = routeMin(set.start, stops, end);
  const after = routeMin(set.start, order, end);
  const changed = after < before && order.some((s, i) => s.id !== stops[i].id);
  return { stops, order: changed ? order : stops, before, after: changed ? after : before, changed };
}

/** Write the new order back, reusing the order numbers the moved places had (fixed plans keep theirs). */
export function orderPatch(stops, order) {
  const slots = stops.map((s, i) => s.planOrder ?? i + 1).sort((a, b) => a - b);
  return order.map((s, i) => ({ id: s.id, planOrder: slots[i], planReason: '' }));
}

/**
 * Places worth adding to this day: in 攻略库 (not on this day) or on a 必去
 * list, ranked by how much detour they add to the day's route.
 * Returns [{ key, title, area, category, detour, nearKm, source, save?, must? }].
 */
export function routeIdeas(state, trip, day, { maxDetour = 25 } = {}) {
  const tl = timelineOf(state, trip, day);
  const set = tl.settings;
  const route = [set.start, ...tl.stops.map((s) => s.after || s), set.endSource === 'none' ? null : set.end].filter(hasCoords);
  if (!route.length) return [];
  const saves = ofTrip(state.saves, trip).filter((s) => s.verdict !== 'avoid');
  const here = new Set(tl.stops.map((s) => s.id));
  const known = new Set(saves.flatMap((s) => [norm(s.title), norm(s.nameLocal)]).filter(Boolean));

  const cands = [];
  saves.filter((s) => !here.has(s.id) && hasCoords(s) && !fixedTime(s) && s.platform !== '我的安排')
    .forEach((s) => cands.push({ key: s.id, title: s.title, area: s.area || s.region, category: s.category, lat: s.lat, lng: s.lng, source: s.platform === 'AI 推荐' ? 'ai' : 'lib', save: s }));
  (state.mustLists || []).filter((m) => m.tripId === trip.id).forEach((m) => (m.data?.places || []).forEach((p) => {
    if (!Number.isFinite(p.lat) || known.has(norm(p.name)) || known.has(norm(p.nameLocal))) return;
    known.add(norm(p.name));
    cands.push({ key: `must:${m.city}:${p.name}`, title: p.name, area: p.area, category: p.category || 'place', lat: p.lat, lng: p.lng, source: 'must', must: { ...p, city: m.city.split('|')[0] } });
  }));

  return cands.map((c) => {
    let detour = Infinity;
    for (let i = 0; i + 1 < route.length; i += 1) detour = Math.min(detour, legMin(route[i], c) + legMin(c, route[i + 1]) - legMin(route[i], route[i + 1]));
    if (route.length === 1) detour = legMin(route[0], c) * 2;
    const nearKm = Math.min(...route.map((p) => km(p, c)));
    return { ...c, detour: Math.max(0, Math.round(detour)), nearKm };
  }).filter((c) => c.detour <= maxDetour || c.nearKm <= 1.5)
    .sort((a, b) => a.detour - b.detour || a.nearKm - b.nearKm)
    .slice(0, 20);
}
