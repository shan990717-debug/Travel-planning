import { km, hasCoords } from './geo';
import { ofTrip } from './store';
import { travel } from '../../server/schedule.js';

/*
 * 区域: the collected places grouped by where they really are, so a trip can be
 * planned a neighbourhood at a time without knowing the city. Places within
 * walking / a short ride of each other (≈1.6 km of the group's middle) form one
 * area; an area is named after the 商圈 its places mention most.
 */

export const AREA_COLORS = ['#8b5cf6', '#f59e0b', '#ec4899', '#10b981', '#3b82f6', '#ef4444', '#14b8a6', '#a855f7', '#f97316', '#0ea5e9', '#84cc16', '#e11d48'];
const RADIUS = 1.6; // km from the area's middle
const isCafe = (s) => /咖啡|甜点|cafe|coffee/i.test(`${s.subtype || ''}`);
export const catKey = (s) => (s.category === 'food' && isCafe(s) ? 'cafe' : s.category || 'place');
export const CAT_META = {
  food: { emoji: '🍜', label: '美食', color: '#ef4444' },
  place: { emoji: '📸', label: '景点', color: '#3b82f6' },
  shopping: { emoji: '🛍', label: '购物', color: '#f59e0b' },
  cafe: { emoji: '☕', label: '咖啡', color: '#a855f7' },
  experience: { emoji: '✨', label: '体验', color: '#14b8a6' },
};

const centre = (list) => ({ lat: list.reduce((a, s) => a + s.lat, 0) / list.length, lng: list.reduce((a, s) => a + s.lng, 0) / list.length });

/** Simple grouping: start a group at each place that isn't near an existing one, then settle twice. */
function cluster(points) {
  let groups = [];
  [...points].sort((a, b) => a.lat - b.lat || a.lng - b.lng).forEach((p) => {
    const g = groups.find((x) => km(x.c, p) <= RADIUS);
    if (g) { g.m.push(p); g.c = centre(g.m); } else groups.push({ c: { lat: p.lat, lng: p.lng }, m: [p] });
  });
  for (let pass = 0; pass < 2; pass += 1) {
    const centres = groups.map((g) => g.c);
    groups = centres.map((c) => ({ c, m: [] }));
    points.forEach((p) => {
      let best = 0;
      let bestD = Infinity;
      centres.forEach((c, i) => { const d = km(c, p); if (d < bestD) { bestD = d; best = i; } });
      groups[best].m.push(p);
    });
    groups = groups.filter((g) => g.m.length).map((g) => ({ c: centre(g.m), m: g.m }));
  }
  return groups;
}

function nameOf(members) {
  const count = new Map();
  members.forEach((s) => { const a = (s.area || '').trim(); if (a) count.set(a, (count.get(a) || 0) + 1); });
  const top = [...count.entries()].sort((a, b) => b[1] - a[1]).map(([a]) => a).slice(0, 3);
  return top.length ? top.join(' · ') : members[0]?.title?.slice(0, 10) || '未命名';
}

/** Areas of a trip: [{ id, city, name, color, members, center, radius, counts, days, scattered }]. */
export function areasOf(state, trip, { hotel } = {}) {
  const saves = ofTrip(state.saves, trip).filter((s) => s.verdict !== 'avoid');
  const byCity = new Map();
  saves.forEach((s) => { const c = s.region || '其他'; if (!byCity.has(c)) byCity.set(c, []); byCity.get(c).push(s); });
  const out = [];
  let colour = 0;
  [...byCity.entries()].forEach(([city, list]) => {
    const located = list.filter(hasCoords);
    const groups = cluster(located).sort((a, b) => b.m.length - a.m.length);
    // A lone place far from everything is "零散" rather than an area of its own.
    const lone = groups.filter((g) => g.m.length === 1);
    groups.filter((g) => g.m.length > 1).forEach((g) => {
      const radius = Math.max(0.2, ...g.m.map((s) => km(g.c, s)));
      out.push(area(`${city}:${g.m.map((s) => s.id).sort()[0]}`, city, nameOf(g.m), AREA_COLORS[colour++ % AREA_COLORS.length], g.m, g.c, radius, hotel));
    });
    const scattered = [...lone.flatMap((g) => g.m), ...list.filter((s) => !hasCoords(s))];
    if (scattered.length) out.push({ ...area(`${city}:scattered`, city, '零散的 / 没有位置', '#9ca3af', scattered, null, 0, hotel), scattered: true });
  });
  return out;
}

function area(id, city, name, color, members, center, radius, hotel) {
  const counts = {};
  members.forEach((s) => { const k = catKey(s); counts[k] = (counts[k] || 0) + 1; });
  const stay = members.reduce((m, s) => m + (s.category === 'shopping' ? 120 : s.category === 'food' ? 60 : 75), 0);
  return {
    id, city, name, color, members, center, radius, counts,
    days: [...new Set(members.filter((s) => s.inPlan && s.planDay).map((s) => s.planDay))].sort(),
    unplanned: members.filter((s) => !s.inPlan || !s.planDay),
    size: stay > 7 * 60 ? '大约一天以上' : stay > 4 * 60 ? '大约一天' : '大约半天',
    fromHotel: center && hasCoords(hotel) ? travel(hotel, center) : null,
  };
}

/** Which area a place belongs to. */
export const areaOfSave = (areas, id) => areas.find((a) => a.members.some((s) => s.id === id)) || null;
