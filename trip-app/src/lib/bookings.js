import { hasCoords } from './geo';
import { md, weekday, shiftDate } from './dates';

/*
 * 订单 (flights, hotels, trains) and what they mean for a day's plan:
 *   - hotel: the night's base — where the day starts and ends
 *   - flight landing on the first day: the day starts at the airport
 *   - flight leaving on the last day: the day ends at the airport, 3 h before
 *   - any other train / flight: a fixed slot in the day (KTX 10:30)
 * Bookings for everyone apply to all; a personal one only to its owner.
 */

export const KINDS = {
  flight: { emoji: '✈️', label: '机票', bg: 'bg-sky-100 dark:bg-sky-500/20' },
  hotel: { emoji: '🏨', label: '酒店', bg: 'bg-violet-100 dark:bg-violet-500/20' },
  train: { emoji: '🚄', label: '车票', bg: 'bg-orange-100 dark:bg-orange-500/20' },
  other: { emoji: '🎫', label: '其他', bg: 'bg-muted' },
};
export const kindOf = (k) => KINDS[k] || KINDS.other;

export const ofTripBookings = (state, trip) => (state.bookings || [])
  .filter((b) => b.tripId === trip.id)
  .sort((a, b) => `${a.startDate || '9'}${a.startTime}`.localeCompare(`${b.startDate || '9'}${b.startTime}`));

/** Bookings that apply to me (everyone's, or my own). */
export const myBookings = (state, trip) => {
  const me = state.user?.id || 'local';
  return ofTripBookings(state, trip).filter((b) => b.forAll || !b.ownerId || b.ownerId === me);
};

const addMin = (hhmm, n) => {
  const [h, m] = String(hhmm || '').split(':').map(Number);
  if (!Number.isFinite(h)) return '';
  const t = Math.max(0, Math.min(23 * 60 + 59, h * 60 + (m || 0) + n));
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};
const minutesBetween = (a, b) => {
  const [h1, m1] = String(a).split(':').map(Number);
  const [h2, m2] = String(b).split(':').map(Number);
  if (![h1, h2].every(Number.isFinite)) return 120;
  const d = h2 * 60 + (m2 || 0) - (h1 * 60 + (m1 || 0));
  return d > 0 ? d : d + 24 * 60;
};

// Main airports, so the trip to the airport can be estimated even when the map lookup failed.
const AIRPORTS = [
  [/ICN|仁川|인천/, 37.4492, 126.4510], [/GMP|金浦|김포/, 37.5583, 126.7906], [/PUS|金海|김해/, 35.1795, 128.9382],
  [/CJU|济州|제주/, 33.5113, 126.4930], [/NRT|成田/, 35.7720, 140.3929], [/HND|羽田/, 35.5494, 139.7798], [/KIX|关西/, 34.4320, 135.2304],
];
const airportPoint = (p) => {
  if (!p) return null;
  const hit = !hasCoords(p) && AIRPORTS.find(([re]) => re.test(`${p.code || ''} ${p.name || ''}`));
  return { ...p, ...(hit ? { lat: hit[1], lng: hit[2] } : {}), airport: true, estMin: 60 };
};

const hotelPoint = (h, label) => (h?.place ? { ...h.place, name: h.place.name || h.title, label, bookingId: h.id } : null);

/** What the bookings say about one day. */
export function bookingsForDay(state, trip, day) {
  const list = myBookings(state, trip);
  const hotels = list.filter((b) => b.kind === 'hotel' && b.startDate);
  const out = (h) => h.endDate || shiftDate(h.startDate, 1);
  const wokeUpAt = hotels.find((h) => h.startDate < day && out(h) >= day); // checked in earlier
  const sleepAt = hotels.find((h) => h.startDate <= day && out(h) > day); // tonight
  const moves = list.filter((b) => (b.kind === 'flight' || b.kind === 'train') && b.startDate);
  const first = trip.startDate && day === trip.startDate;
  const last = trip.endDate && day === trip.endDate;
  const at = (b) => `${b.startDate}${b.startTime || ''}`;
  // First day: the LAST flight landing that day is the arrival; earlier ones are connections on the way in.
  const landing = first ? moves.filter((b) => b.kind === 'flight' && (b.endDate || b.startDate) === day) : [];
  const arrival = landing.at(-1) || null;
  // Last day: the FIRST flight leaving that day is the way home; later ones are connections (e.g. 仁川→济南→吉隆坡).
  const departure = last ? moves.find((b) => b.kind === 'flight' && b.startDate === day && b !== arrival) || null : null;
  const connections = [
    ...landing.slice(0, -1),
    ...(departure ? moves.filter((b) => b.kind === 'flight' && b !== departure && at(b) >= at(departure)) : []),
  ];
  const fixed = moves
    .filter((b) => b.startDate === day && b !== arrival && b !== departure && !connections.includes(b) && b.startTime)
    .map((b) => ({
      id: `bk-${b.id}`,
      bookingId: b.id,
      fixed: b.startTime,
      ready: b.kind === 'flight' ? 90 : 20, // be at the airport / station this many minutes early
      stay: b.endTime ? minutesBetween(b.startTime, b.endTime) : 120,
      title: `${b.number ? `${b.number} ` : ''}${b.from?.name || ''} → ${b.to?.name || ''}`.trim(),
      kind: b.kind,
      seats: b.seats,
      endTime: b.endTime,
      name: b.from?.name || '',
      ...(hasCoords(b.from) ? { lat: b.from.lat, lng: b.from.lng } : {}),
      after: b.to ? { ...b.to } : null,
    }))
    .sort((a, b) => a.fixed.localeCompare(b.fixed));
  return {
    arrival, departure, connections, fixed, wokeUpAt, sleepAt,
    // Where the bookings put the day's start / end, if anywhere.
    start: arrival?.to ? { ...airportPoint(arrival.to), label: `${arrival.number || '航班'} 落地` }
      : wokeUpAt ? hotelPoint(wokeUpAt, out(wokeUpAt) === day ? '退房' : '')
        : sleepAt ? hotelPoint(sleepAt, '') : null,
    startTime: arrival?.endTime ? addMin(arrival.endTime, 60) : '',
    end: departure?.from ? { ...airportPoint(departure.from), label: `${departure.number || '航班'} 起飞` }
      : sleepAt ? hotelPoint(sleepAt, sleepAt !== wokeUpAt ? '入住' : '') : null,
    endTime: departure?.startTime ? addMin(departure.startTime, -180) : '',
  };
}

/** Short line for a booking card. */
export function bookingWhen(b) {
  const d = (x) => (x ? `${md(x)} ${weekday(x)}` : '');
  if (b.kind === 'hotel') return `${b.startDate ? md(b.startDate) : '?'} – ${b.endDate ? md(b.endDate) : '?'}`;
  if (!b.startDate) return '';
  return `${d(b.startDate)} ${b.startTime}${b.endTime ? ` → ${b.endDate && b.endDate !== b.startDate ? `${md(b.endDate)} ` : ''}${b.endTime}` : ''}`;
}

export const nights = (b) => (b.startDate && b.endDate
  ? Math.max(0, Math.round((Date.parse(b.endDate) - Date.parse(b.startDate)) / 864e5)) : 0);

export function bookingTitle(b) {
  if (b.kind === 'hotel') return b.title || b.place?.name || '酒店';
  const route = b.from?.name || b.to?.name ? `${b.from?.name || '?'} → ${b.to?.name || '?'}` : b.title;
  return [b.number, route].filter(Boolean).join(' ');
}

/** A 须知 like「KTX 提前一个月订」is taken care of once a matching booking exists. */
export function coveredByBooking(tip, bookings) {
  if (!tip.isAction) return null;
  const t = tip.title || '';
  const kind = /KTX|SRT|高铁|火车|车票|ITX|Korail/i.test(t) ? 'train' : /机票|航班|飞机/.test(t) ? 'flight' : /酒店|住宿|民宿|订房/.test(t) ? 'hotel' : '';
  return kind ? bookings.find((b) => b.kind === kind) || null : null;
}

/**
 * 出行基本资料: what's booked and what's still missing — the flight out, the
 * flight home, a hotel for every night, transport between cities.
 */
export function essentials(state, trip) {
  const list = myBookings(state, trip);
  const flights = list.filter((b) => b.kind === 'flight' && b.startDate);
  const first = trip.startDate;
  const last = trip.endDate;
  const landing = first ? flights.filter((f) => (f.endDate || f.startDate) <= first) : flights.slice(0, 1);
  const outbound = landing.at(-1) || (first ? null : flights[0]) || null;
  const leaving = last ? flights.filter((f) => f.startDate >= last && f !== outbound) : [];
  const inbound = leaving[0] || null;
  const hotels = list.filter((b) => b.kind === 'hotel').sort((a, b) => (a.startDate || '9').localeCompare(b.startDate || '9'));
  const nights = [];
  if (first && last) for (let d = first; d < last; d = shiftDate(d, 1)) nights.push(d);
  const covered = nights.map((n) => hotels.some((h) => h.startDate && h.startDate <= n && (h.endDate || shiftDate(h.startDate, 1)) > n));
  // Missing nights as ranges, e.g. [['2027-01-05', '2027-01-08']] = no bed for the nights of 1/5, 1/6, 1/7.
  const gaps = [];
  nights.forEach((n, i) => {
    if (covered[i]) return;
    const g = gaps.at(-1);
    if (g && g[1] === n) g[1] = shiftDate(n, 1); else gaps.push([n, shiftDate(n, 1)]);
  });
  const moves = list.filter((b) => (b.kind === 'train' || b.kind === 'flight') && b !== outbound && b !== inbound && !landing.includes(b) && !leaving.includes(b));
  const others = list.filter((b) => b.kind === 'other');
  const multiCity = trip.regions.length > 1;
  // The route, from the hotels in order: 首尔 hotel → 釜山 hotel → 首尔 hotel = 首尔→釜山, 釜山→首尔.
  const located = hotels.filter((h) => h.startDate).map((h) => ({ h, city: hotelCity(h, state, trip) }));
  const legs = [];
  located.forEach((x, i) => {
    const prev = located[i - 1];
    if (!prev || !prev.city || !x.city || prev.city === x.city) return;
    const date = x.h.startDate;
    const from = prev.h.endDate && prev.h.endDate < date ? prev.h.endDate : date;
    const b = moves.find((m) => m.startDate >= from && m.startDate <= date && !legs.some((l) => l.booking === m));
    legs.push({ key: `${prev.city}>${x.city}@${date}`, date, from: prev.city, to: x.city, booking: b || null });
  });
  const routeKnown = located.length > 1 && located.every((x) => x.city);
  const extraMoves = moves.filter((m) => !legs.some((l) => l.booking === m));
  const ok = (b) => !!b && b.status !== 'planned';
  const slots = [ok(outbound), ok(inbound), nights.length ? !gaps.length : hotels.length > 0,
    ...(routeKnown ? legs.map((l) => ok(l.booking)) : multiCity ? [moves.some(ok)] : [])];
  const planned = list.filter((b) => b.status === 'planned');
  return { outbound, inbound, hotels, nights, covered, gaps, moves, extraMoves, legs, routeKnown, planned, others, multiCity, done: slots.filter(Boolean).length, total: slots.length };
}

export const gapLabel = ([a, b]) => `${md(a)}–${md(b)}`;

const CITY_WORDS = {
  首尔: /서울|seoul|首尔|首爾|明洞|弘大|东大门|東大門|dongdaemun|myeongdong|hongdae|mapo|jongno|gangnam|江南/i,
  釜山: /부산|busan|pusan|釜山|海云台|haeundae|seomyeon|西面|광안|gwangan/i,
  济州岛: /제주|jeju|济州|濟州|西归浦|seogwipo/i,
  东京: /東京|东京|tokyo|shinjuku|shibuya/i,
  大阪: /大阪|osaka|namba/i,
  京都: /京都|kyoto/i,
};

/** Which of the trip's cities a hotel is in: from its name / address, else the nearest saved place. */
export function hotelCity(h, state, trip) {
  const text = `${h.title || ''} ${h.place?.name || ''} ${h.place?.address || ''} ${h.note || ''}`;
  const named = trip.regions.find((r) => (CITY_WORDS[r] || new RegExp(r.replace(/岛$/, ''))).test(text));
  if (named) return named;
  if (h.place?.lat == null) return '';
  let best = '';
  let bestD = 40;
  (state.saves || []).forEach((s) => {
    if (s.tripId !== trip.id || s.lat == null || !s.region) return;
    const d = Math.hypot((s.lat - h.place.lat) * 111, (s.lng - h.place.lng) * 88);
    if (d < bestD) { bestD = d; best = s.region; }
  });
  return best;
}
