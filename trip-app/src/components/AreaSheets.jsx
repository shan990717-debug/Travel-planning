import React from 'react';
import { toast } from 'sonner';
import { actions, useTripState } from '../lib/store';
import { areasOf, CAT_META } from '../lib/areas';
import { daysOf, dayTitle, stopsOf } from '../lib/plan';
import { bookingsForDay } from '../lib/bookings';
import { md } from '../lib/dates';
import { Sheet } from './ui';

export const tripHotel = (state, trip) => (state.bookings || []).find((b) => b.tripId === trip.id && b.kind === 'hotel' && b.place?.lat != null)?.place || null;

/** Put an area's places (the ones not on another day yet) on one day. */
export function addAreaToDay(area, day) {
  const todo = area.members.filter((s) => !s.inPlan || !s.planDay);
  todo.forEach((s) => actions.addToPlan(s.id, day));
  toast.success(todo.length ? `已把「${area.name}」${todo.length} 个地方放进 ${md(day)}` : '这区的地方都已经排在别天了');
}

export const Counts = ({ counts, className = '' }) => (
  <span className={`flex gap-1 flex-wrap ${className}`}>
    {Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, n]) => (
      <span key={k} className="text-[11px] font-bold rounded-lg bg-muted px-1.5 py-0.5">{CAT_META[k]?.emoji} {n}</span>
    ))}
  </span>
);

/** 整区放进某一天: which day? Shows what each day already has. */
export function AreaToDaySheet({ area, trip, onClose }) {
  const state = useTripState();
  if (!area) return <Sheet open={false} onClose={onClose} />;
  const areas = areasOf(state, trip);
  const days = daysOf(trip);
  return (
    <Sheet open onClose={onClose} title={`「${area.name}」放进哪一天？`}>
      <div className="space-y-2 pb-2">
        <p className="text-xs text-muted-foreground">会放进这区还没排的 {area.unplanned.length} 个地方；已经排在别天的不会动。</p>
        {!days.length && <p className="text-sm text-muted-foreground">旅行还没设定日期。</p>}
        {days.map((d) => {
          const stops = stopsOf(state, trip, d);
          const here = areas.filter((a) => a.members.some((s) => stops.some((x) => x.id === s.id)));
          const bk = bookingsForDay(state, trip, d);
          const note = bk.arrival ? `✈️ ${bk.arrival.endTime} 落地` : bk.departure ? `✈️ ${bk.departure.startTime} 起飞` : bk.fixed.length ? `${bk.fixed[0].kind === 'flight' ? '✈️' : '🚄'} ${bk.fixed[0].fixed}` : '';
          return (
            <button key={d} onClick={() => { addAreaToDay(area, d); onClose(); }}
              className="w-full text-left rounded-2xl border border-border bg-card p-3">
              <div className="flex items-center gap-2"><span className="text-sm font-bold flex-1">{dayTitle(trip, d)}</span>{note && <span className="text-[11px] text-muted-foreground">{note}</span>}</div>
              <div className="flex flex-wrap gap-1 mt-1">
                {here.length ? here.map((a) => <span key={a.id} className="text-[11px] font-bold rounded-lg px-1.5 py-0.5" style={{ background: `${a.color}22`, color: a.color }}>{a.name}</span>)
                  : <span className="text-[11px] text-muted-foreground">{stops.length ? `${stops.length} 站` : '还空着'}</span>}
              </div>
            </button>
          );
        })}
      </div>
    </Sheet>
  );
}

/** ＋ 区域 on a day: choose which area to add. */
export function AreaPickSheet({ day, trip, onClose }) {
  const state = useTripState();
  if (!day) return <Sheet open={false} onClose={onClose} />;
  const areas = areasOf(state, trip).filter((a) => !a.scattered);
  return (
    <Sheet open onClose={onClose} title={`${dayTitle(trip, day)} 要去哪一区？`}>
      <div className="space-y-2 pb-2">
        {areas.map((a) => (
          <button key={a.id} onClick={() => { addAreaToDay(a, day); onClose(); }} disabled={!a.unplanned.length}
            className="w-full text-left rounded-2xl border border-border bg-card p-3 disabled:opacity-50">
            <div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full" style={{ background: a.color }} /><span className="text-sm font-bold flex-1">{a.name}</span><span className="text-[11px] text-muted-foreground">{a.city}</span></div>
            <div className="flex items-center gap-2 mt-1">
              <Counts counts={a.counts} />
              <span className="text-[11px] text-muted-foreground ml-auto">{a.unplanned.length ? `还没排 ${a.unplanned.length}` : `都排了（${a.days.map(md).join('、')}）`}</span>
            </div>
          </button>
        ))}
        {!areas.length && <p className="text-sm text-muted-foreground">攻略库还没有有位置的地点。</p>}
      </div>
    </Sheet>
  );
}
