import React from 'react';
import { Plus } from 'lucide-react';
import { essentials, kindOf, bookingTitle, bookingWhen, gapLabel } from '../lib/bookings';
import { memberName, actions } from '../lib/store';
import { md } from '../lib/dates';
import { Sheet } from './ui';
import Attachments from './Attachments';

/** One slot of 出行基本资料: a booking, or an empty slot to fill. */
function Slot({ kind, label, b, onOpen, onAdd, sub, state, trip }) {
  const k = kindOf(kind);
  const me = state.user?.id || 'local';
  if (!b) {
    return (
      <button onClick={onAdd} className="w-full flex items-center gap-3 rounded-xl border-[1.5px] border-dashed border-red-300 bg-red-50/60 dark:bg-red-500/10 px-2.5 py-2 text-left">
        <span className={`w-9 h-9 rounded-xl flex items-center justify-center text-lg shrink-0 ${k.bg}`}>{k.emoji}</span>
        <span className="flex-1 min-w-0"><span className="block text-sm font-bold">{label}</span><span className="block text-[11px] text-red-600 font-semibold">{sub || '还没加'}</span></span>
        <span className="rounded-full bg-primary text-primary-foreground text-xs font-bold px-3 py-1 flex items-center gap-0.5"><Plus className="w-3.5 h-3.5" />加</span>
      </button>
    );
  }
  const who = b.forAll ? '' : b.ownerId === me ? '只有我' : `${memberName(state, trip.id, b.ownerId) || '旅伴'} 的`;
  const n = (b.attachments || []).length;
  const planned = b.status === 'planned';
  return (
    <div className={`w-full flex items-center gap-3 py-2 ${planned ? 'rounded-xl border-[1.5px] border-dashed border-amber-300 bg-amber-50/70 dark:bg-amber-500/10 px-2.5 my-0.5' : ''}`}>
    <button onClick={() => onOpen(b.id)} className="flex-1 min-w-0 flex items-center gap-3 text-left">
      <span className={`w-9 h-9 rounded-xl flex items-center justify-center text-lg shrink-0 ${k.bg}`}>{k.emoji}</span>
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-bold leading-snug">
          {label && <span className="text-muted-foreground font-semibold">{label} · </span>}{bookingTitle(b)}
          {n > 0 && <span className="ml-1.5 text-[10px] font-bold rounded-full px-1.5 py-0.5 bg-muted text-muted-foreground">📎 {n}</span>}
          {who && <span className="ml-1.5 text-[10px] font-bold rounded-full px-1.5 py-0.5 bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200">{who}</span>}
        </span>
        <span className={`block text-[11px] font-semibold tabular-nums ${planned ? 'text-amber-700 dark:text-amber-300' : 'text-primary'}`}>{planned ? '📝 还没订 · ' : ''}{bookingWhen(b) || (planned ? '时间未定' : '')}</span>
      </span>
      {!planned && <span className="text-primary text-sm font-bold">✓</span>}
    </button>
    {planned && <button onClick={() => actions.updateBooking(b.id, { status: 'booked' })} className="rounded-full bg-amber-500 text-white text-[11px] font-bold px-2.5 py-1 shrink-0">订好了 ✓</button>}
    </div>
  );
}

/** A new train booking prefilled for one leg of the route. */
export const moveDraft = (l) => ({ startDate: l.date, endDate: l.date, from: { name: `${l.from}站` }, to: { name: `${l.to}站` } });

/**
 * 出行基本资料 (top of 总览): flights out and home, a hotel for every night,
 * transport between cities, other tickets. Empty slots are red with ＋ 加.
 */
export default function TripEssentials({ state, trip, onOpen, onAdd }) {
  const e = essentials(state, trip);
  const pct = e.total ? Math.round((e.done / e.total) * 100) : 0;
  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-extrabold">🧳 出行基本资料</h3>
        <span className="text-xs font-bold text-primary">{e.done} / {e.total} 已订</span>
      </div>
      <div className="h-1.5 rounded-full bg-muted overflow-hidden mt-2 mb-2"><div className="h-full bg-primary rounded-full" style={{ width: `${pct}%` }} /></div>
      {state.bookingsMissing && <p className="text-xs text-amber-600 mb-2">🛠️ 请先在 Supabase 跑一次 <b>migrations/005_bookings.sql</b>，订单才能存。</p>}
      <div className="divide-y divide-border">
        <div className="py-1"><Slot kind="flight" label="去程" b={e.outbound} onOpen={onOpen} onAdd={() => onAdd('flight', { endDate: trip.startDate })} state={state} trip={trip} /></div>
        <div className="py-1"><Slot kind="flight" label="回程" b={e.inbound} onOpen={onOpen} onAdd={() => onAdd('flight', { startDate: trip.endDate })} state={state} trip={trip} /></div>
        <div className="py-1">
          {e.hotels.map((h) => <Slot key={h.id} kind="hotel" b={h} onOpen={onOpen} state={state} trip={trip} />)}
          {e.nights.length > 0 && (
            <div className="pl-12 pr-1 pb-1">
              <div className="flex gap-0.5">{e.covered.map((c, i) => <span key={e.nights[i]} title={md(e.nights[i])} className={`h-2 flex-1 rounded-sm ${c ? 'bg-emerald-300 dark:bg-emerald-500/60' : 'bg-red-300 dark:bg-red-500/60'}`} />)}</div>
              <div className="flex justify-between text-[10px] text-muted-foreground mt-0.5"><span>{md(e.nights[0])}</span><span>每一晚</span><span>{md(e.nights.at(-1))}</span></div>
            </div>
          )}
          {(e.gaps.length > 0 || (!e.nights.length && !e.hotels.length)) && (
            <Slot kind="hotel" label={e.hotels.length ? '还缺酒店' : '酒店'} sub={e.gaps.length ? `${e.gaps.map(gapLabel).join('、')} 还没有酒店` : ''}
              onAdd={() => onAdd('hotel', e.gaps[0] ? { startDate: e.gaps[0][0], endDate: e.gaps[0][1] } : {})} state={state} trip={trip} />
          )}
        </div>
        {e.routeKnown ? (
          <div className="py-1">
            <p className="text-[11px] font-bold text-muted-foreground pt-1 pl-1">🧭 路线（按酒店顺序）：{[e.legs[0]?.from, ...e.legs.map((l) => l.to)].filter(Boolean).join(' → ') || '同一个城市'}</p>
            {e.legs.map((l) => (
              <Slot key={l.key} kind={l.booking?.kind || 'train'} label={`${md(l.date)} ${l.from} → ${l.to}`} b={l.booking} sub="还没有交通 · KTX / 航班 / 巴士"
                onOpen={onOpen} onAdd={() => onAdd('train', moveDraft(l))} state={state} trip={trip} />
            ))}
            {e.extraMoves.map((m) => <Slot key={m.id} kind={m.kind} b={m} onOpen={onOpen} state={state} trip={trip} />)}
          </div>
        ) : e.multiCity && (
          <div className="py-1">
            {e.moves.map((m) => <Slot key={m.id} kind={m.kind} b={m} onOpen={onOpen} state={state} trip={trip} />)}
            {!e.moves.length && <Slot kind="train" label={`${trip.regions.slice(0, 2).join(' → ')} 的交通`} sub="KTX / 国内航班 / 巴士" onAdd={() => onAdd('train')} state={state} trip={trip} />}
          </div>
        )}
        {e.others.length > 0 && <div className="py-1">{e.others.map((o) => <Slot key={o.id} kind="other" b={o} onOpen={onOpen} state={state} trip={trip} />)}</div>}
      </div>
      <button onClick={() => onAdd()} className="mt-2 w-full rounded-xl border-[1.5px] border-dashed border-border py-2.5 text-sm font-bold text-primary">
        ＋ 加订单（贴确认信 / 截图 / 手动填）
      </button>
    </section>
  );
}

/** Read-only view of one booking with its attachments (QR full screen, links, emails). */
export function BookingDetail({ booking: b, onClose, onEdit, trip }) {
  if (!b) return <Sheet open={false} onClose={onClose} />;
  const k = kindOf(b.kind);
  const move = b.kind === 'flight' || b.kind === 'train';
  const cell = (label, v) => v ? <div className="rounded-xl bg-muted px-3 py-2"><p className="text-[10px] font-bold text-muted-foreground">{label}</p><p className="text-sm font-bold break-words">{v}</p></div> : null;
  return (
    <Sheet open onClose={onClose} title={`${k.emoji} ${k.label}`}
      footer={<button onClick={onEdit} className="w-full rounded-xl border border-border py-2.5 text-sm font-bold">编辑订单 / 加附件</button>}>
      <div className="space-y-3 pb-2">
        <div className="rounded-2xl border border-border bg-card p-4">
          {move ? (
            <>
              <p className="text-[11px] font-bold text-sky-600">{k.emoji} {b.number}</p>
              <div className="flex items-end justify-between mt-1 gap-2">
                <div className="min-w-0"><p className="text-2xl font-black truncate">{b.from?.code || b.from?.name || '?'}</p><p className="text-xs text-muted-foreground font-semibold">{b.from?.code ? `${b.from.name} ` : ''}{b.startTime}</p></div>
                <span className="text-muted-foreground pb-3">→</span>
                <div className="min-w-0 text-right"><p className="text-2xl font-black truncate">{b.to?.code || b.to?.name || '?'}</p><p className="text-xs text-muted-foreground font-semibold">{b.endTime} {b.to?.code ? b.to.name : ''}</p></div>
              </div>
            </>
          ) : (
            <>
              <p className="text-lg font-black">{b.title || b.place?.name}</p>
              {b.place?.address && <p className="text-xs text-muted-foreground mt-0.5">📍 {b.place.address}</p>}
            </>
          )}
          <div className="grid grid-cols-2 gap-2 mt-3">
            {cell(b.kind === 'hotel' ? '入住' : '日期', [b.startDate && md(b.startDate), b.startTime].filter(Boolean).join(' '))}
            {cell(b.kind === 'hotel' ? '退房' : '抵达', [b.endDate && md(b.endDate), b.endTime].filter(Boolean).join(' '))}
            {cell(b.kind === 'hotel' ? '房型' : '座位', b.seats)}
            {cell('订单号', b.ref)}
          </div>
          {b.note && <p className="text-xs text-muted-foreground mt-2">📝 {b.note}</p>}
        </div>
        <p className="text-xs font-bold text-muted-foreground px-1">📎 附件{(b.attachments || []).length ? '（点图片全屏，柜台直接扫）' : ''}</p>
        {(b.attachments || []).length ? <Attachments list={b.attachments} tripId={trip.id} />
          : <p className="text-xs text-muted-foreground px-1">还没有附件。按下面「编辑订单 / 加附件」放登机证 QR、订房截图、确认邮件或链接。</p>}
      </div>
    </Sheet>
  );
}
