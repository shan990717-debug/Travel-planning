import React, { useMemo, useState } from 'react';
import { Plus, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { actions, ofTrip } from '../lib/store';
import { areasOf, CAT_META, catKey } from '../lib/areas';
import { daysOf, stopsOf, timelineOf, fmtMin, travel } from '../lib/plan';
import { bookingsForDay } from '../lib/bookings';
import { km, fmtKm, hasCoords } from '../lib/geo';
import { md, weekday } from '../lib/dates';
import { AreaToDaySheet, AreaPickSheet, tripHotel } from './AreaSheets';

/**
 * 规划板: plan the trip an area at a time. On top, the areas not on any day
 * yet; below, each day with the areas it covers. Tap an area → choose a day;
 * ＋ 区域 on a day → choose an area. Then 「AI 帮我排」 orders each day.
 */
export default function PlanBoard({ state, trip, onOpenDay, onTripPlan }) {
  const hotel = tripHotel(state, trip);
  const areas = useMemo(() => areasOf(state, trip, { hotel }), [state.saves, state.bookings, trip]); // eslint-disable-line react-hooks/exhaustive-deps
  const [toDay, setToDay] = useState(null);
  const [pickFor, setPickFor] = useState(null);
  const pool = areas.filter((a) => !a.scattered && a.unplanned.length);
  const days = daysOf(trip);

  return (
    <div className="px-4 space-y-2.5">
      <div className="rounded-2xl border border-orange-200 dark:border-orange-500/30 bg-orange-50 dark:bg-orange-500/10 p-3">
        <p className="text-xs font-extrabold text-orange-800 dark:text-orange-200">还没排的区域（点一下 → 选哪天）</p>
        <div className="flex flex-wrap gap-1.5 mt-2">
          {pool.map((a) => (
            <button key={a.id} onClick={() => setToDay(a)} className="rounded-xl px-2.5 py-1 text-xs font-bold flex items-center gap-1" style={{ background: `${a.color}22`, color: a.color }}>
              <span className="w-2 h-2 rounded-full" style={{ background: a.color }} />{a.name} {a.unplanned.length}
            </button>
          ))}
          {!pool.length && <span className="text-xs text-muted-foreground">{areas.length ? '每一区都排进去了 🎉' : '攻略库还没有有位置的地点'}</span>}
        </div>
      </div>

      {days.map((d, i) => {
        const stops = stopsOf(state, trip, d);
        const here = areas.filter((a) => !a.scattered && a.members.some((s) => stops.some((x) => x.id === s.id)));
        const bk = bookingsForDay(state, trip, d);
        const note = bk.arrival ? `✈️ ${bk.arrival.endTime} 落地` : bk.departure ? `✈️ ${bk.departure.startTime} 起飞` : bk.fixed.length ? `${bk.fixed[0].kind === 'flight' ? '✈️' : '🚄'} ${bk.fixed[0].fixed}` : '';
        const fixedMine = stops.find((x) => String(x.planTime || '').startsWith('='));
        const tl = stops.length ? timelineOf(state, trip, d) : null;
        // Two areas on one day: are they close?
        const pair = here.length >= 2 && here[0].center && here[1].center ? travel(here[0].center, here[1].center) : null;
        return (
          <div key={d} className="rounded-2xl border border-border bg-card p-3">
            <button onClick={() => onOpenDay(d)} className="w-full text-left flex items-center gap-2">
              <span className="text-sm font-extrabold">D{i + 1}</span>
              <span className="text-xs text-muted-foreground font-semibold">{md(d)} {weekday(d)}{bk.sleepAt ? ` · 🏨 ${bk.sleepAt.title}` : ''}</span>
              <span className="ml-auto text-[11px] text-muted-foreground font-semibold shrink-0">
                {[note, fixedMine && `📌 ${fixedMine.title}`, stops.length ? `${stops.length} 站 · 到 ${tl.endTime}` : '空'].filter(Boolean).join(' · ')}
              </span>
            </button>
            <div className="flex flex-wrap gap-1.5 mt-2">
              {here.map((a) => {
                const n = a.members.filter((s) => stops.some((x) => x.id === s.id)).length;
                return <span key={a.id} className="rounded-xl px-2 py-1 text-[11px] font-bold" style={{ background: `${a.color}22`, color: a.color }}>{a.name}（{n}/{a.members.length}）</span>;
              })}
              <button onClick={() => setPickFor(d)} className="rounded-xl border-[1.5px] border-dashed border-border px-2 py-0.5 text-[11px] font-bold text-muted-foreground flex items-center gap-0.5"><Plus className="w-3 h-3" />区域</button>
            </div>
            {pair && (
              <p className={`text-[11px] font-semibold mt-1.5 ${pair.minutes <= 25 ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'}`}>
                {pair.minutes <= 25 ? `✓ 两区相邻（${pair.mode === 'walk' ? '步行' : '搭车'} ${fmtMin(pair.minutes)}）` : `⚠️ 两区比较远（搭车约 ${fmtMin(pair.minutes)}），可以考虑分开两天`}
              </p>
            )}
          </div>
        );
      })}
      {!days.length && <p className="text-sm text-muted-foreground text-center py-4">旅行还没设定日期，设好就能按天排。</p>}

      <button onClick={onTripPlan} className="w-full rounded-2xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white py-3 text-sm font-extrabold flex items-center justify-center gap-1.5">
        <Sparkles className="w-4 h-4" /> AI 帮我分区排满
      </button>
      <AreaToDaySheet area={toDay} trip={trip} onClose={() => setToDay(null)} />
      <AreaPickSheet day={pickFor} trip={trip} onClose={() => setPickFor(null)} />
    </div>
  );
}

/**
 * 这区还可以去: collected places near today's stops (≈1.5 km) that aren't on
 * this day, by 美食 / 景点 / 购物 — backups for a change of plan.
 */
export function DayBackups({ state, trip, day, stops }) {
  const anchors = stops.filter(hasCoords);
  const list = useMemo(() => {
    if (!anchors.length) return [];
    return ofTrip(state.saves, trip)
      .filter((s) => s.verdict !== 'avoid' && hasCoords(s) && !(s.inPlan && s.planDay === day))
      .map((s) => {
        let best = Infinity;
        let near = null;
        anchors.forEach((a) => { const d = km(a, s); if (d < best) { best = d; near = a; } });
        return { s, d: best, near };
      })
      .filter((x) => x.d <= 1.5)
      .sort((a, b) => a.d - b.d);
  }, [state.saves, day, anchors.map((a) => a.id).join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const groups = ['food', 'place', 'shopping', 'cafe', 'experience'].map((k) => ({ k, items: list.filter((x) => catKey(x.s) === k) })).filter((g) => g.items.length);
  const [tab, setTab] = useState(null);
  const cur = groups.find((g) => g.k === tab) || groups[0];
  if (!groups.length) return null;
  return (
    <div className="rounded-2xl border border-border bg-card p-3">
      <div className="flex items-center"><p className="text-sm font-extrabold">📍 这区还可以去（备选）</p><span className="ml-auto text-[11px] text-muted-foreground">附近、没排进今天的</span></div>
      <div className="flex gap-1.5 mt-2 overflow-x-auto no-scrollbar">
        {groups.map((g) => (
          <button key={g.k} onClick={() => setTab(g.k)} className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${cur.k === g.k ? 'bg-foreground text-background' : 'bg-muted text-muted-foreground'}`}>{CAT_META[g.k].emoji} {CAT_META[g.k].label} {g.items.length}</button>
        ))}
      </div>
      <div className="mt-1 divide-y divide-border">
        {cur.items.slice(0, 6).map(({ s, d, near }) => (
          <div key={s.id} className="flex items-center gap-2 py-2">
            <div className="flex-1 min-w-0">
              <p className="text-[13px] font-bold truncate">{s.title}</p>
              <p className="text-[11px] text-muted-foreground truncate">离{near.title.slice(0, 8)} {fmtKm(d)}{s.subtype ? ` · ${s.subtype}` : ''}{s.inPlan && s.planDay ? ` · 已排 ${md(s.planDay)}` : ''}</p>
            </div>
            <button onClick={() => { actions.addToPlan(s.id, day); toast.success(`已加进今天：${s.title}`); }} aria-label={`加 ${s.title}`}
              className="w-7 h-7 rounded-full border-2 border-border text-muted-foreground flex items-center justify-center shrink-0"><Plus className="w-4 h-4" /></button>
          </div>
        ))}
      </div>
    </div>
  );
}
