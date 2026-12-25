import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import { Sparkles, Loader2, Plus, ChevronUp, ChevronDown, Home, Flag, Settings2, Check, AlertTriangle, Inbox } from 'lucide-react';
import { toast } from 'sonner';
import { DndContext, closestCenter, MouseSensor, TouchSensor, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, useSortable, arrayMove, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { actions, getState, ofTrip, norm } from '../lib/store';
import { countryOf, mustKey } from '../lib/autoPlan';
import { smartOrder, orderPatch, routeIdeas } from '../lib/smartOrder';
import { fetchMustList } from '../lib/ai';
import TripPlanSheet from '../components/TripPlanSheet';
import { daysOf, stopsOf, planned, timelineOf, routeLinks, MEAL_LABEL, fmtMin, UNPLANNED, fixedTime, encodeFixed, travel } from '../lib/plan';
import { bookingsForDay } from '../lib/bookings';
import { transitEnabled, fetchLegs } from '../lib/transit';
import { tripPhase } from '../lib/tripInfo';
import { todayISO, md, weekday } from '../lib/dates';
import { categoryOf, isAiPick, timeHint, TIME_HINT, AI_BADGE, NIGHT_BADGE, linkOf } from '../lib/parse';
import { hasCoords, km, fmtKm, mapLinks } from '../lib/geo';
import AnchorSheet from '../components/AnchorSheet';
import { wishType } from '../lib/wishes';
import { Sheet, Chip, Field, Empty, inputCls } from '../components/ui';
import DaySettingsSheet from '../components/DaySettingsSheet';
import AddStopsSheet from '../components/AddStopsSheet';
import AddPlanItemSheet from '../components/AddPlanItemSheet';
import { BookingDetail } from '../components/TripEssentials';
import PlanBoard from '../components/PlanBoard';
import AddToPlanSheet from '../components/AddToPlanSheet';
import SaveSheet from '../components/SaveSheet';

const BOARD = 'board';
const STAYS = [30, 45, 60, 90, 120, 180, 240];

/** Naver / Kakao / Google directions for one leg. */
export function RouteButtons({ from, to, mode, size = 'sm' }) {
  const l = routeLinks(from, to, mode);
  const cls = size === 'lg'
    ? 'flex-1 rounded-xl py-2.5 text-xs font-bold flex items-center justify-center gap-1.5'
    : 'w-7 h-7 rounded-lg text-[11px] font-black flex items-center justify-center';
  return (
    <div className={size === 'lg' ? 'flex gap-2' : 'flex gap-1'}>
      {l.naver && <a href={l.naver} className={`${cls} bg-[#03C75A] text-white`} aria-label="Naver 路线">N{size === 'lg' && ' Naver'}</a>}
      {l.kakao && <a href={l.kakao} target="_blank" rel="noreferrer" className={`${cls} bg-[#FEE500] text-black`} aria-label="Kakao 路线">K{size === 'lg' && ' Kakao'}</a>}
      <a href={l.google} target="_blank" rel="noreferrer" className={`${cls} bg-card border border-border`} aria-label="Google 路线">G{size === 'lg' && ' Google'}</a>
    </div>
  );
}

const LEG_MODES = [['', '自动', '按距离自动选'], ['transit', '🚇 地铁公交', ''], ['taxi', '🚕 打车', ''], ['walk', '🚶 走路', '']];
const LEG_ICON = { walk: '🚶', taxi: '🚕', transit: '🚇', unknown: '🚇' };

/** Save how this leg is travelled (plan_days.legs), '' = back to automatic. */
function setLegMode(trip, set, leg, mode) {
  const legs = (set.legs || []).filter((l) => !(l.from === leg.from && l.to === leg.to));
  actions.updatePlanDay(trip.id, set.day, { legs: mode ? [...legs, { from: leg.from, to: leg.to, mode }] : legs });
}
const nameOf = (p) => p?.title || p?.name || '';

/** One thin line between two stops: how long it takes; tap › for the way and navigation. */
function Leg({ leg, onOpen }) {
  if (!leg) return null;
  if (leg.mode === 'none') return <p className="pl-[52px] py-1.5 text-[11px] text-muted-foreground">（时间已经包含来回交通）</p>;
  return (
    <div className="flex items-center gap-2 pl-[15px]">
      <div className="w-0.5 self-stretch border-l-2 border-dashed border-border" />
      <button onClick={onOpen} aria-label="选交通方式" className="flex-1 py-2 pl-3 text-left text-xs text-muted-foreground flex items-center gap-1">
        {LEG_ICON[leg.mode] || '🚇'} <b className="text-foreground">{fmtMin(leg.minutes)}</b>
        {leg.mode === 'taxi' && leg.fare ? <span className="text-foreground"> · ₩{leg.fare.toLocaleString()}</span> : null}
        {leg.mode === 'unknown' && <span>（没有位置，先估）</span>}
        <span className="text-primary font-black ml-0.5">›</span>
      </button>
    </div>
  );
}

/** How to go (自动 / 地铁公交 / 打车 / 走路, each with its time) + Naver / Kakao / Google. */
function LegSheet({ leg, from, to, trip, set, onClose }) {
  if (!leg) return <Sheet open={false} onClose={onClose} />;
  const est = (m) => (m && hasCoords(from) && hasCoords(to) ? travel(from, to, m) : null);
  return (
    <Sheet open onClose={onClose} title={`${LEG_ICON[leg.mode] || '🚇'} ${nameOf(from).slice(0, 12)} → ${nameOf(to).slice(0, 12)}`}>
      <div className="space-y-4 pb-2">
        <Field label="怎么去" hint="只影响这一段；后面的时间会自动重算">
          <div className="space-y-1.5">
            {LEG_MODES.map(([v, label, sub]) => {
              const e = est(v);
              const on = (leg.chosen || '') === v;
              const info = v === '' ? `${sub} · 现在 ${fmtMin(leg.minutes)}`
                : e ? `${fmtMin(e.minutes)}${e.km != null ? ` · ${fmtKm(e.km)}` : ''}${e.fare ? ` · 约 ₩${e.fare.toLocaleString()}` : ''}` : '';
              return (
                <button key={v} onClick={() => { setLegMode(trip, set, leg, v); onClose(); }}
                  className={`w-full rounded-xl border px-3 py-2.5 flex items-center gap-2 text-left ${on ? 'border-foreground bg-foreground text-background' : 'border-border bg-card'}`}>
                  <span className="text-sm font-bold">{label}</span>
                  <span className={`ml-auto text-xs ${on ? 'opacity-80' : 'text-muted-foreground'}`}>{info}</span>
                </button>
              );
            })}
          </div>
        </Field>
        {leg.real && leg.route?.length > 0 && <p className="text-xs text-muted-foreground">🚇 路线：{leg.route.join(' → ')}{leg.fare ? ` · ₩${leg.fare.toLocaleString()}` : ''}</p>}
        <Field label="导航"><RouteButtons from={from} to={to} mode={leg.mode} size="lg" /></Field>
      </div>
    </Sheet>
  );
}

function EndPoint({ icon: Icon, name, time, sub }) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-8 h-8 rounded-full bg-muted flex items-center justify-center shrink-0"><Icon className="w-4 h-4 text-muted-foreground" /></span>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-bold truncate">{name}</p>
        {sub && <p className="text-[11px] text-muted-foreground">{sub}</p>}
      </div>
      <span className="text-sm font-black tabular-nums">{time}</span>
    </div>
  );
}

/** Far from where the day starts and ends: probably a branch in another city (a chain store). */
const FAR_KM = 40;
const farFrom = (set, s) => {
  if (!set || !hasCoords(s)) return null;
  const d = [set.start, set.end].filter(hasCoords).map((p) => km(p, s));
  return d.length ? Math.min(...d) : null;
};

/** Everything worth a look about one stop, shown together behind one ⚠️. */
function warningsOf(s, far) {
  const w = [];
  if (s.late) w.push(`按现在的交通赶不上 ${s.time}：前面少排一站，或换个交通方式`);
  if (far > FAR_KM) w.push(`离今天出发点 ${fmtKm(far)}，可能定位到别的城市的分店`);
  if (!s.fixed && timeHint(s) === 'night' && s.time < '17:00') w.push(`这里适合晚上去，现在排在 ${s.time}，可以往后挪`);
  if (!s.fixed && timeHint(s) === 'morning' && s.time >= '12:00') w.push(`这里适合早上去，现在排在 ${s.time}`);
  if (!hasCoords(s) && s.kind !== 'flight' && s.kind !== 'train') w.push('还没有位置，交通时间是估的');
  return w;
}

/** The one tag a card shows: meal, then time of day, then AI 推荐. */
function TagOf({ s }) {
  const hint = timeHint(s);
  if (s.meal) return <span className="rounded-full px-2 py-0.5 font-bold bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200">{MEAL_LABEL[s.meal]}</span>;
  if (hint) return <span className={NIGHT_BADGE}>{TIME_HINT[hint].label}</span>;
  if (isAiPick(s)) return <span className={AI_BADGE}>🤖 AI</span>;
  return null;
}

function StopCard({ s, i, onOpen, warn }) {
  const cat = categoryOf(s.category);
  return (
    <div className={`flex gap-3 items-start ${s.visited ? 'opacity-60' : ''}`}>
      <button onClick={() => actions.updateSave(s.id, { visited: !s.visited })} aria-label={s.visited ? '取消去过' : '去过了'}
        className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-xs font-black ${s.visited ? 'bg-emerald-500 text-white' : 'bg-primary text-primary-foreground'}`}>
        {s.visited ? <Check className="w-4 h-4" /> : i + 1}
      </button>
      <button onClick={onOpen} className="flex-1 min-w-0 rounded-2xl border border-border bg-card px-3 py-2.5 text-left relative">
        {warn.length > 0 && <span className="absolute top-2 right-2 rounded-full bg-destructive/10 text-destructive text-[11px] font-black px-1.5" aria-label="要注意">⚠️</span>}
        <p className="text-[11px] font-bold text-primary tabular-nums">{s.time} · 待 {fmtMin(s.stay)}</p>
        <p className={`font-bold leading-snug truncate pr-6 ${s.visited ? 'line-through' : ''}`}>{cat.emoji} {s.title}</p>
        <div className="flex items-center gap-1.5 mt-1 text-[11px] text-muted-foreground min-w-0">
          <TagOf s={s} />
          <span className="truncate">{s.area || s.region || s.subtype || cat.label}</span>
        </div>
      </button>
    </div>
  );
}

/** A fixed plan: your own (📌, opens the stop sheet) or a booked train / flight (opens the booking). */
function FixedCard({ s, onOpen, warn, booked }) {
  const mine = s.kind === 'event';
  return (
    <div className="flex gap-3 items-start">
      <span className="w-8 h-8 rounded-full bg-orange-100 dark:bg-orange-500/20 flex items-center justify-center shrink-0 text-base">{mine ? (booked || categoryOf(s.category).emoji) : s.kind === 'flight' ? '✈️' : '🚄'}</span>
      <div onClick={onOpen} role={onOpen ? 'button' : undefined} className="flex-1 min-w-0 rounded-2xl border-[1.5px] border-orange-300 bg-orange-50 dark:bg-orange-500/10 px-3 py-2.5 relative">
        {mine && warn.length > 0 && <span className="absolute top-2 right-2 rounded-full bg-destructive/10 text-destructive text-[11px] font-black px-1.5" aria-label="要注意">⚠️</span>}
        <p className="text-[11px] font-bold text-orange-700 dark:text-orange-300 tabular-nums">{s.time}{s.endTime ? ` → ${s.endTime}` : ''} · {mine ? (booked ? '✅ 已预约' : '⏰ 固定时间') : '订单'}</p>
        <p className="font-bold leading-snug pr-6">{s.title}</p>
        {s.seats && <p className="text-[11px] text-muted-foreground mt-0.5">{s.seats}</p>}
        {!mine && s.late && <p className="text-[11px] font-bold text-destructive mt-1">⚠️ 按现在的交通赶不上 {s.time}，前面少排一站</p>}
      </div>
    </div>
  );
}

/** A flight shown for reference at the start / end of the day (arrival, departure, connections). */
function FlightRow({ f, sub }) {
  return (
    <div className="flex items-center gap-3 py-1.5">
      <span className="w-8 h-8 rounded-full bg-sky-100 dark:bg-sky-500/20 flex items-center justify-center shrink-0">✈️</span>
      <div className="flex-1 min-w-0 rounded-xl border border-sky-200 dark:border-sky-500/30 bg-sky-50 dark:bg-sky-500/10 px-3 py-1.5">
        <p className="text-[11px] font-bold text-sky-700 dark:text-sky-300 tabular-nums">{f.startTime}{f.endTime ? ` → ${f.endTime}` : ''}{sub ? ` · ${sub}` : ''}</p>
        <p className="text-sm font-bold truncate">{f.number} {f.from?.name} → {f.to?.name}</p>
      </div>
    </div>
  );
}

/** One stop (with the leg leading to it) that can be long-pressed and dragged to a new place. Fixed ones stay put. */
function SortRow({ id, fixed, children }) {
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id, disabled: fixed ? { draggable: true } : false });
  return (
    <div ref={setNodeRef} {...attributes} {...listeners}
      style={{ transform: CSS.Translate.toString(transform), transition, touchAction: 'manipulation', position: 'relative', zIndex: isDragging ? 20 : undefined }}
      className={isDragging ? 'opacity-90 [&_.rounded-2xl]:shadow-xl [&_.rounded-2xl]:ring-2 [&_.rounded-2xl]:ring-primary/40' : ''}>
      {children}
    </div>
  );
}

const Sec = ({ title, children, tone }) => (
  <div className={`rounded-2xl border p-3 space-y-2 ${tone || 'border-border'}`}>
    <p className="text-xs font-extrabold text-muted-foreground">{title}</p>
    {children}
  </div>
);

/** The one sheet for a stop: ⚠️ what to check · ⏰ time · 📍 where · 📖 the post. */
function StopSheet({ stop, onClose, onMoveDay, onOpenInfo, onMove, order, set, korea }) {
  const start = set?.start;
  const startLabel = set?.startLabel;
  const [custom, setCustom] = useState('');
  const [moving, setMoving] = useState(false);
  // Time, stay, meal and name are edited here and only written on 保存.
  const initial = (x) => (x ? { planTime: x.planTime || '', planStay: x.stay, planMeal: x.meal || '', title: x.title } : null);
  const [draft, setDraft] = useState(() => initial(stop));
  useEffect(() => { setCustom(''); setDraft(initial(stop)); }, [stop?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!stop || !draft) return <Sheet open={false} onClose={onClose} />;
  const base = initial(stop);
  const dirty = Object.keys(base).some((k) => base[k] !== draft[k]);
  const put = (p) => setDraft((d) => ({ ...d, ...p }));
  const save = () => {
    const patch = Object.fromEntries(Object.keys(base).filter((k) => base[k] !== draft[k]).map((k) => [k, draft[k]]));
    if ('title' in patch && !patch.title.trim()) delete patch.title; else if (patch.title) patch.title = patch.title.trim();
    actions.updateSave(stop.id, patch);
    toast.success('已保存');
    onClose();
  };
  const close = () => { if (!dirty || window.confirm('还没保存，要放弃这次修改吗？')) onClose(); };
  const ft = fixedTime({ planTime: draft.planTime });
  const mine = stop.platform === '我的安排';
  const far = farFrom(set, stop);
  const warn = warningsOf(stop, far);
  const post = linkOf(stop.url);
  const map = mapLinks(stop);
  return (
    <Sheet open onClose={close} title={`${categoryOf(stop.category).emoji} 这一站`}
      footer={<button onClick={save} disabled={!dirty} className="w-full rounded-2xl bg-primary text-primary-foreground py-3 text-sm font-extrabold disabled:bg-muted disabled:text-muted-foreground">{dirty ? '保存' : '没有改动'}</button>}>
      <div className="space-y-3 pb-2">
        {mine ? (
          <input value={draft.title} onChange={(e) => put({ title: e.target.value })} className={`${inputCls} font-bold`} aria-label="名称" />
        ) : <p className="text-lg font-extrabold leading-snug">{stop.title}</p>}

        {warn.length > 0 && (
          <Sec title="⚠️ 要注意" tone="border-destructive/40 bg-destructive/5">
            {warn.map((w) => <p key={w} className="text-xs text-destructive font-semibold">· {w}</p>)}
          </Sec>
        )}

        <Sec title="⏰ 时间">
          <div className="flex items-center gap-2">
            <input type="time" value={ft?.time || ''} aria-label="固定时间" className={`${inputCls} w-36 tabular-nums`}
              onChange={(e) => put({ planTime: encodeFixed(e.target.value, ft?.door) })} />
            {ft ? <button onClick={() => put({ planTime: '' })} className="text-xs font-semibold text-muted-foreground">不固定</button>
              : <span className="text-[11px] text-muted-foreground">门票、预约才设；不设就自动 {stop.time}</span>}
          </div>
          {ft && (
            <button onClick={() => put({ planTime: encodeFixed(ft.time, !ft.door) })} className="flex items-center gap-2 text-xs">
              <span className={`w-4 h-4 rounded border-2 flex items-center justify-center ${ft.door ? 'bg-primary border-primary text-primary-foreground' : 'border-muted-foreground/40'}`}>{ft.door && <Check className="w-3 h-3" />}</span>
              时间已经包含来回交通（从酒店出门到回来）
            </button>
          )}
          <div className="flex flex-wrap gap-1.5 items-center">
            <span className="text-[11px] text-muted-foreground mr-0.5">待</span>
            {[...new Set([...STAYS, ...(STAYS.includes(draft.planStay) ? [] : [draft.planStay])])].sort((a, b) => a - b).map((m) => <Chip key={m} active={draft.planStay === m} onClick={() => put({ planStay: m })} className="py-1 text-[11px]">{fmtMin(m)}</Chip>)}
            <input value={custom} onChange={(e) => setCustom(e.target.value.replace(/\D/g, ''))} inputMode="numeric" placeholder="自己填"
              onBlur={() => Number(custom) > 0 && put({ planStay: Math.min(900, Math.round(Number(custom))) })}
              className="w-16 rounded-full border border-border bg-card px-2.5 py-1 text-[11px]" aria-label="分钟" />
          </div>
          <div className="flex gap-1.5 items-center">
            {[['', '不是正餐'], ['breakfast', MEAL_LABEL.breakfast], ['lunch', MEAL_LABEL.lunch], ['dinner', MEAL_LABEL.dinner]].map(([v, label]) => (
              <Chip key={v} active={draft.planMeal === v} onClick={() => put({ planMeal: v })} className="py-1 text-[11px]">{label}</Chip>
            ))}
          </div>
          {order && !ft && (
            <div className="flex gap-1.5 items-center">
              <span className="text-[11px] text-muted-foreground mr-0.5">顺序</span>
              <Chip onClick={() => onMove(-1)} className={`py-1 text-[11px] ${order.i === 0 ? 'opacity-30 pointer-events-none' : ''}`}><ChevronUp className="w-3 h-3 inline" /> 往前</Chip>
              <Chip onClick={() => onMove(1)} className={`py-1 text-[11px] ${order.i === order.n - 1 ? 'opacity-30 pointer-events-none' : ''}`}><ChevronDown className="w-3 h-3 inline" /> 往后</Chip>
              <span className="text-[11px] text-muted-foreground">第 {order.i + 1} / {order.n} 站</span>
            </div>
          )}
        </Sec>

        <Sec title="📍 位置" tone={far > FAR_KM ? 'border-destructive/40' : undefined}>
          <p className="text-xs font-semibold">{stop.address || (hasCoords(stop) ? '已定位' : '还没有位置')}</p>
          {far != null && <p className={`text-[11px] ${far > FAR_KM ? 'text-destructive font-bold' : 'text-muted-foreground'}`}>离{startLabel ? startLabel.replace(/^.*·\s*/, '') : '今天出发点'} {fmtKm(far)}</p>}
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => setMoving(true)} className="rounded-xl bg-primary/10 text-primary py-2 text-xs font-bold">换分店 / 改位置</button>
            <div className="flex gap-1">
              <a href={map.naver} target="_blank" rel="noreferrer" className="flex-1 rounded-xl bg-[#03C75A] text-white py-2 text-xs font-black text-center">N</a>
              <a href={map.kakao} target="_blank" rel="noreferrer" className="flex-1 rounded-xl bg-[#FEE500] text-black py-2 text-xs font-black text-center">K</a>
              <a href={map.google} target="_blank" rel="noreferrer" className="flex-1 rounded-xl border border-border py-2 text-xs font-black text-center">G</a>
            </div>
          </div>
        </Sec>

        <Sec title="📖 攻略">
          {(isAiPick(stop) || timeHint(stop)) && (
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              {isAiPick(stop) && <span className={AI_BADGE}>🤖 AI 推荐的，不是我们收藏的</span>}
              {timeHint(stop) && <span className={NIGHT_BADGE}>{TIME_HINT[timeHint(stop)].label}</span>}
            </div>
          )}
          {stop.note && <p className="text-xs text-violet-700 dark:text-violet-300 leading-snug">✨ {stop.note.replace(/^(适合晚上|适合早上|时段不限)｜/, '')}</p>}
          {stop.planReason && <p className="text-[11px] text-muted-foreground">AI 为什么排这里：{stop.planReason}</p>}
          <div className="grid grid-cols-2 gap-2">
            {post ? <a href={post} target="_blank" rel="noreferrer" className="rounded-xl bg-primary/10 text-primary py-2 text-xs font-bold text-center">看原贴文{stop.platform && stop.platform !== '我的安排' && stop.platform !== 'AI 推荐' ? `（${stop.platform}）` : ''}</a>
              : <a href={map.google} target="_blank" rel="noreferrer" className="rounded-xl bg-muted py-2 text-xs font-bold text-center">⭐ Google 评论</a>}
            <button onClick={onOpenInfo} className="rounded-xl bg-muted py-2 text-xs font-bold">{post ? '⭐ 评论 · 完整详情 ›' : '完整详情 ›'}</button>
          </div>
        </Sec>

        <div className="grid grid-cols-2 gap-2">
          <button onClick={onMoveDay} className="rounded-xl border border-border py-2.5 text-sm font-semibold">换到别天</button>
          <button onClick={() => { actions.removeFromPlan(stop.id); toast('已移出行程'); onClose(); }} className="rounded-xl border border-border py-2.5 text-sm font-semibold text-destructive">移出行程</button>
        </div>
      </div>
      <AnchorSheet open={moving} onClose={() => setMoving(false)} korea={korea} title="换哪一家分店？" meHint="用我现在的位置"
        near={hasCoords(start) ? start : null} nearLabel={startLabel ? startLabel.replace(/^.*·\s*/, '') : '今天出发点'} initialQuery={stop.nameLocal || stop.title}
        onPick={(p) => {
          actions.updateSave(stop.id, { lat: p.lat, lng: p.lng, address: p.address || p.name, geo: 'manual', placeUrl: '' });
          toast.success(`位置改成：${p.name}`);
        }} />
    </Sheet>
  );
}

/** 🔀 智能排序: the order of the places you picked that needs the least travel; preview first. */
function SmartOrderSheet({ open, onClose, state, trip, day }) {
  if (!open) return <Sheet open={false} onClose={onClose} />;
  const r = smartOrder(state, trip, day);
  const was = new Map(r.stops.map((s, i) => [s.id, i]));
  const apply = () => { actions.setDayStops(orderPatch(r.stops, r.order)); toast.success(`排好了，交通省了约 ${fmtMin(r.before - r.after)}`); onClose(); };
  return (
    <Sheet open onClose={onClose} title="🔀 智能排序"
      footer={r.changed ? (
        <div className="grid grid-cols-[1fr_2fr] gap-2">
          <button onClick={onClose} className="rounded-2xl border border-border py-3 text-sm font-bold">保持原样</button>
          <button onClick={apply} className="rounded-2xl bg-primary text-primary-foreground py-3 text-sm font-extrabold">用这个顺序</button>
        </div>
      ) : null}>
      <div className="space-y-3 pb-2">
        <p className="text-xs text-muted-foreground">只调你排进来的地点的顺序，不加不减。早餐 / 🌅 适合早上的放前面，🌙 适合晚上的放最后；固定时间和订单不动。</p>
        {r.few ? <p className="text-sm text-center py-6 text-muted-foreground">这天有 2 个以上地点才需要排</p> : !r.changed ? (
          <p className="rounded-2xl bg-emerald-50 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-200 text-sm font-bold px-3 py-3 text-center">👍 现在的顺序已经是最顺路的了（交通约 {fmtMin(r.before)}）</p>
        ) : (
          <>
            <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-500/10 px-3 py-2.5 text-sm">
              交通约 <b className="line-through text-muted-foreground">{fmtMin(r.before)}</b> → <b className="text-emerald-700 dark:text-emerald-300">{fmtMin(r.after)}</b>
              <span className="text-emerald-700 dark:text-emerald-300 font-bold">（省 {fmtMin(r.before - r.after)}）</span>
            </div>
            <div className="rounded-2xl border border-border bg-card divide-y divide-border">
              {r.order.map((s, i) => {
                const d = was.get(s.id) - i;
                return (
                  <div key={s.id} className="flex items-center gap-3 px-3 py-2">
                    <span className="w-6 h-6 rounded-full bg-primary text-primary-foreground text-[11px] font-black flex items-center justify-center shrink-0">{i + 1}</span>
                    <span className="flex-1 min-w-0 text-sm font-bold truncate">{categoryOf(s.category).emoji} {s.title}</span>
                    <TagOf s={s} />
                    <span className={`text-[11px] font-bold w-12 text-right ${d > 0 ? 'text-emerald-600' : d < 0 ? 'text-amber-600' : 'text-muted-foreground'}`}>{d > 0 ? `↑ ${d}` : d < 0 ? `↓ ${-d}` : '不变'}</span>
                  </div>
                );
              })}
            </div>
            <p className="text-[11px] text-muted-foreground">交通时间按距离估算（有地铁资料的用实际时间）。</p>
          </>
        )}
      </div>
    </Sheet>
  );
}

const SOURCE_TAG = { lib: '📖 攻略库', ai: '🤖 AI 推荐', must: '🌟 必去' };

/** 📍 顺路还能去哪: places from 攻略库 / 必去 that sit along today's route, by how much detour they add. */
function IdeasSheet({ open, onClose, state, trip, day, city }) {
  const [busy, setBusy] = useState(false);
  if (!open) return <Sheet open={false} onClose={onClose} />;
  const ideas = routeIdeas(state, trip, day);
  const hasMust = (state.mustLists || []).some((m) => m.tripId === trip.id && m.city.split('|')[0] === city);
  const add = (c) => {
    let id = c.save?.id;
    if (!id && c.must) {
      const p = c.must;
      actions.addSaves(trip.id, [{
        title: p.name, nameLocal: p.nameLocal, region: p.city, area: p.area, country: countryOf(p.city), category: p.category || 'place',
        subtype: p.subtype, note: p.tip, lat: p.lat, lng: p.lng, address: p.address, geo: p.geo, placeUrl: p.placeUrl,
        platform: 'AI 推荐', url: '', verdict: 'recommend', ai: true, unsure: false,
      }]);
      id = ofTrip(getState().saves, trip).find((x) => norm(x.title) === norm(p.name))?.id;
    }
    if (!id) return;
    actions.addToPlan(id, day);
    toast.success(`已加进 ${md(day)}，排在最顺路的位置：${c.title}`);
  };
  const loadMust = async () => {
    setBusy(true);
    try {
      const data = await fetchMustList(city, countryOf(city), []);
      if (!data.places?.length) throw new Error('AI 没有列出地点，稍后再试');
      actions.setMustList(trip.id, mustKey(city, []), data);
    } catch (e) { toast.error(e.message || 'AI 暂时连不上'); }
    setBusy(false);
  };
  return (
    <Sheet open onClose={onClose} title="📍 顺路还能去哪">
      <div className="space-y-3 pb-2">
        <p className="text-xs text-muted-foreground">按今天的路线，加进来要多绕多久。点 ＋ 会自动插在最顺路的位置。</p>
        {ideas.length ? (
          <div className="rounded-2xl border border-border bg-card divide-y divide-border">
            {ideas.map((c) => (
              <div key={c.key} className="flex items-center gap-2.5 px-3 py-2.5">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold truncate">{categoryOf(c.category).emoji} {c.title}</p>
                  <p className="text-[11px] text-muted-foreground truncate">
                    <span className={c.detour <= 10 ? 'text-emerald-600 font-bold' : ''}>{c.detour <= 3 ? '几乎不用绕路' : `多绕约 ${c.detour} 分`}</span>
                    {` · ${SOURCE_TAG[c.source]}`}{c.area ? ` · ${c.area}` : ''}{c.save?.inPlan && c.save.planDay ? ` · 已排 ${md(c.save.planDay)}` : ''}
                  </p>
                </div>
                <button onClick={() => add(c)} aria-label={`加 ${c.title}`} className="w-8 h-8 rounded-full border-2 border-primary/50 text-primary flex items-center justify-center shrink-0"><Plus className="w-4 h-4" /></button>
              </div>
            ))}
          </div>
        ) : <p className="text-sm text-center text-muted-foreground py-4">今天的路线附近没有别的收藏。</p>}
        {city && !hasMust && (
          <button onClick={loadMust} disabled={busy} className="w-full rounded-2xl border border-violet-300 bg-violet-50 dark:bg-violet-500/10 py-2.5 text-sm font-bold text-violet-700 dark:text-violet-200 flex items-center justify-center gap-1.5 disabled:opacity-60">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}{busy ? 'AI 正在列…' : `让 AI 列出 ${city} 必去，一起比较`}
          </button>
        )}
      </div>
    </Sheet>
  );
}

/** ＋ 加: from 攻略库 · nearby backups · your own plan · 清单「要做」. */
function AddMenu({ open, onClose, day, unplanned, wishCount, onLibrary, onOwn, onWishes, onIdeas }) {
  if (!open) return <Sheet open={false} onClose={onClose} />;
  const opt = (emoji, title, sub, on) => (
    <button onClick={on} className="w-full rounded-2xl border border-border bg-card px-3 py-3 flex items-center gap-3 text-left">
      <span className="text-2xl">{emoji}</span>
      <span className="flex-1 min-w-0"><span className="block text-sm font-bold">{title}</span><span className="block text-[11px] text-muted-foreground">{sub}</span></span>
      <span className="text-muted-foreground">›</span>
    </button>
  );
  return (
    <Sheet open onClose={onClose} title={`＋ 加到 ${md(day)}`}>
      <div className="space-y-2 pb-2">
        {opt('📖', '从攻略库选', unplanned ? `待安排 ${unplanned} 个 · 按离今天出发点远近排` : '按离今天出发点远近排', onLibrary)}
        {opt('📍', '顺路还能去哪', '攻略库、必去里离今天路线近的，标多绕几分钟', onIdeas)}
        {opt('📌', '自己加一个行程', '门票、预约、倒数… 可以设固定时间', onOwn)}
        {opt('💆', '从清单「要做」', wishCount ? `${wishCount} 件还没排（理发、美容…）` : '理发、美容、汗蒸… 选好店再排进来', onWishes)}
        <p className="text-[11px] text-muted-foreground text-center pt-1">新加的地点会自动按顺路插进去</p>
      </div>
    </Sheet>
  );
}

export default function Plan() {
  const { state, trip, openSettings } = useOutletContext();
  const navigate = useNavigate();
  const days = daysOf(trip);
  const [params, setParams] = useSearchParams();
  const phase = tripPhase(trip);
  const fallbackDay = phase.mode === 'during' && days.includes(todayISO()) ? todayISO() : days[0] ?? BOARD;
  const raw = params.get('day');
  const day = raw === BOARD || raw === UNPLANNED ? BOARD : raw && days.includes(raw) ? raw : fallbackDay;
  const isDay = day !== BOARD;
  const lastDay = useRef(isDay ? day : days[0]);
  if (isDay) lastDay.current = day;
  const pick = (d) => setParams(d === fallbackDay ? {} : { day: d }, { replace: true });

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [libOpen, setLibOpen] = useState(false);
  const [ownOpen, setOwnOpen] = useState(false);
  const [bookingView, setBookingView] = useState(null);
  const [moreId, setMoreId] = useState(null);
  const [legAt, setLegAt] = useState(null);
  const [moveId, setMoveId] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [sortOpen, setSortOpen] = useState(false);
  const [ideasOpen, setIdeasOpen] = useState(false);
  const [tripPlanOpen, setTripPlanOpen] = useState(false);
  const [poolOpen, setPoolOpen] = useState(false);
  const pills = useRef(null);

  // Keep the chosen day's pill in view.
  useEffect(() => { pills.current?.querySelector('[data-on="1"]')?.scrollIntoView({ inline: 'center', block: 'nearest' }); }, [day]);

  const unplanned = stopsOf(state, trip, UNPLANNED);
  const tl = isDay ? timelineOf(state, trip, day) : null;
  const set = tl?.settings;
  const stops = tl?.stops || [];
  const userStops = stops.filter((s) => !s.fixed);
  const korea = trip.regions.some((r) => /首尔|釜山|济州|庆州|江陵|韩国/.test(r)) || planned(state, trip).some((s) => s.geo === 'kakao');
  const wishCount = (state.wishes || []).filter((w) => w.tripId === trip.id && !w.saveId).length;

  const move = (i, dir) => {
    // Swap the two stops' order numbers; fixed-time plans keep theirs.
    const a = userStops[i];
    const b = userStops[i + dir];
    if (!a || !b) return;
    if (a.planOrder != null && b.planOrder != null && a.planOrder !== b.planOrder) {
      actions.setDayStops([{ id: a.id, planOrder: b.planOrder, planReason: '' }, { id: b.id, planOrder: a.planOrder, planReason: '' }]);
      return;
    }
    const list = userStops.map((s) => s.id);
    [list[i], list[i + dir]] = [list[i + dir], list[i]];
    actions.setDayStops(list.map((id, k) => ({ id, planOrder: k + 1, planReason: '' })));
  };

  // Long-press (phone) or drag (mouse) a stop to a new place; fixed plans keep their time.
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 6 } }), useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }));
  const onDragStart = () => navigator.vibrate?.(12);
  const onDragEnd = ({ active, over }) => {
    if (!over || active.id === over.id) return;
    const ids = stops.map((x) => x.id);
    const next = arrayMove(ids, ids.indexOf(active.id), ids.indexOf(over.id));
    const saveIds = new Set(state.saves.map((x) => x.id));
    actions.setDayStops(next.filter((id) => saveIds.has(id)).map((id, k) => ({ id, planOrder: k + 1, planReason: '' })));
  };
  const bookedIds = new Map((state.wishes || []).filter((w) => w.tripId === trip.id && w.booked && w.saveId).map((w) => [w.saveId, wishType(w.type).emoji]));

  const moreStop = stops.find((s) => s.id === moreId) || null;
  const farOf = (s) => farFrom(set, s);
  const moveSave = state.saves.find((s) => s.id === moveId) || null;
  const openSave = state.saves.find((s) => s.id === openId) || null;
  const pointOf = (id) => {
    if (id === 'start') return set.start;
    if (id === 'end') return set.end;
    const s = stops.find((x) => x.id === id);
    return s?.after || s;
  };
  const legOpen = tl && legAt != null ? tl.legs[legAt] : null;

  // Real subway / bus times for this day's legs (ODsay), fetched once and cached on the phone.
  const [, setRouted] = useState(0);
  const legKey = tl ? tl.legs.map((l) => `${l.from}>${l.to}:${l.mode}`).join('|') : '';
  useEffect(() => {
    if (!tl || !transitEnabled) return;
    const pairs = tl.legs.filter((l) => l.mode === 'transit' && !l.real).map((l) => [pointOf(l.from), pointOf(l.to)]);
    if (pairs.length) fetchLegs(pairs).then((n) => n && setRouted((x) => x + 1));
  }, [day, legKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const hotel = set && (() => {
    const { wokeUpAt: a, sleepAt: b } = set.bookings;
    if (a && b && a.id !== b.id) return `${a.title} → ${b.title}`;
    return set.start ? set.startLabel.replace(/^.*·\s*/, '') : '';
  })();
  const hotelBooking = set && (set.bookings.sleepAt || set.bookings.wokeUpAt);
  // The day's city: where most of its places are, else the trip's first city.
  const dayCity = (() => {
    if (!isDay) return '';
    const n = {};
    stops.forEach((x) => { if (x.region && trip.regions.includes(x.region)) n[x.region] = (n[x.region] || 0) + 1; });
    return Object.keys(n).sort((a, b) => n[b] - n[a])[0] || trip.regions.find((r) => (hotel || '').includes(r)) || trip.regions[0] || '';
  })();

  return (
    <div className="pt-3 pb-4 space-y-3">
      {state.planMissing && (
        <div className="mx-4 rounded-2xl border border-amber-300 bg-amber-50 dark:bg-amber-500/10 p-3 text-xs">
          🛠️ 资料库还没更新：请在 Supabase 的 SQL Editor 跑一次 <b>migrations/004_plan.sql</b>，行程才能存。
        </div>
      )}

      {/* 🧩 整体 / 📅 每天 */}
      <div className="px-4">
        <div className="grid grid-cols-2 gap-1 rounded-2xl bg-muted p-1 text-sm font-bold">
          <button onClick={() => pick(BOARD)} className={`rounded-xl py-2 ${!isDay ? 'bg-card shadow text-foreground' : 'text-muted-foreground'}`}>🧩 整体</button>
          <button onClick={() => days.length && pick(lastDay.current || days[0])} className={`rounded-xl py-2 ${isDay ? 'bg-card shadow text-foreground' : 'text-muted-foreground'}`}>📅 每天</button>
        </div>
      </div>

      {!days.length && (
        <div className="mx-4 rounded-2xl border border-border bg-card p-3 flex items-center gap-3 text-sm">
          <span className="flex-1">旅行还没设定日期，设好就能按天排。</span>
          <button onClick={openSettings} className="rounded-xl bg-primary text-primary-foreground px-3 py-2 text-xs font-bold">设定日期</button>
        </div>
      )}

      {!isDay ? (
        <div className="space-y-2.5">
          {days.length > 0 && (
            <div className="px-4">
              <button onClick={() => setTripPlanOpen(true)} className="w-full rounded-2xl bg-gradient-to-br from-violet-600 to-indigo-600 text-white px-3.5 py-3 flex items-center gap-3 text-left">
                <Sparkles className="w-5 h-5 shrink-0" />
                <span className="flex-1 min-w-0"><span className="block text-sm font-extrabold">AI 帮我排</span><span className="block text-[11px] opacity-85">整个旅行，或只排某几天 · 攻略库 + 订单 + 必去 + 要做</span></span>
                <span className="shrink-0 rounded-xl bg-white text-violet-700 px-3 py-1.5 text-xs font-black">开始</span>
              </button>
            </div>
          )}
          <PlanBoard state={state} trip={trip} onOpenDay={pick} />
          {unplanned.length > 0 && (
            <div className="px-4">
              <div className="rounded-2xl border border-border bg-card">
                <button onClick={() => setPoolOpen(!poolOpen)} className="w-full px-3 py-2.5 flex items-center gap-2 text-left">
                  <Inbox className="w-4 h-4 text-muted-foreground" />
                  <span className="flex-1 text-sm font-bold">待安排的地点 {unplanned.length}</span>
                  <span className="text-xs text-muted-foreground">{poolOpen ? '收起' : '展开'}</span>
                </button>
                {poolOpen && (
                  <div className="border-t border-border divide-y divide-border">
                    {unplanned.map((s) => (
                      <div key={s.id} className="px-3 py-2 flex items-center gap-3">
                        <button onClick={() => setOpenId(s.id)} className="flex-1 min-w-0 text-left">
                          <p className="text-sm font-bold truncate">{categoryOf(s.category).emoji} {s.title}</p>
                          <p className="text-[11px] text-muted-foreground truncate">{s.subtype || categoryOf(s.category).label} · {s.area || s.region || '—'}</p>
                        </button>
                        <button onClick={() => setMoveId(s.id)} className="shrink-0 rounded-xl bg-primary/10 text-primary px-3 py-1.5 text-xs font-bold">排到哪天</button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Day pills */}
          <div ref={pills} className="flex gap-1.5 overflow-x-auto no-scrollbar px-4">
            {days.map((d, i) => {
              const on = d === day;
              const n = stopsOf(state, trip, d).length;
              const bk = bookingsForDay(state, trip, d);
              const icons = `${bk.arrival || bk.departure ? '✈️' : ''}${bk.fixed.map((f) => (f.kind === 'flight' ? '✈️' : '🚄')).join('')}`;
              return (
                <button key={d} onClick={() => pick(d)} data-on={on ? '1' : '0'}
                  className={`shrink-0 rounded-2xl border px-3 py-1.5 text-center min-w-[64px] ${on ? 'bg-foreground text-background border-foreground' : d === todayISO() ? 'bg-emerald-50 border-emerald-300 dark:bg-emerald-500/10' : 'bg-card border-border'}`}>
                  <p className="text-[11px] font-bold">D{i + 1} · {md(d)}{icons && ` ${icons}`}</p>
                  <p className={`text-[10px] ${on ? 'opacity-70' : 'text-muted-foreground'}`}>{weekday(d)} · {n ? `${n} 站` : '空'}</p>
                </button>
              );
            })}
          </div>

          <div className="px-4 space-y-3">
            {/* One line: hotel · times · ⚙ (settings, AI 重排 inside) */}
            <button onClick={() => setSettingsOpen(true)} className="w-full rounded-2xl border border-border bg-card px-3 py-2.5 flex items-center gap-2.5 text-left">
              <span className="text-base">🏨</span>
              <span className="flex-1 min-w-0">
                <span className={`block text-sm font-bold truncate ${hotel ? '' : 'text-muted-foreground'}`}>{hotel || '先设定从哪里出发（酒店）'}</span>
                <span className="block text-[11px] text-muted-foreground truncate">
                  {set.startTime} 出门 · {set.endTime} 前{set.endSource === 'back' ? '回' : '结束'}
                  {set.bookings.arrival ? ` · ✈️ ${set.bookings.arrival.endTime} 落地` : ''}
                  {set.bookings.departure ? ` · ✈️ ${set.bookings.departure.startTime} 起飞` : ''}
                </span>
              </span>
              <Settings2 className="w-4 h-4 text-muted-foreground shrink-0" />
            </button>

            {/* Timeline */}
            {stops.length > 0 || set.bookings.departure || set.bookings.arrival ? (
              <div className="space-y-0">
                {[...set.bookings.connections.filter((c) => c !== set.bookings.departure && set.bookings.arrival && `${c.startDate}${c.startTime}` < `${set.bookings.arrival.startDate}${set.bookings.arrival.startTime}`), ...(set.bookings.arrival ? [set.bookings.arrival] : [])]
                  .map((f) => <FlightRow key={f.id} f={f} />)}
                <EndPoint icon={Home} name={set.start ? '出门' : '出发点（还没设定）'} time={set.startTime} sub={set.leaveBy ? `最晚 ${set.leaveBy} 出门` : ''} />
                <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={onDragStart} onDragEnd={onDragEnd}>
                  <SortableContext items={stops.map((x) => x.id)} strategy={verticalListSortingStrategy}>
                    {stops.map((s, i) => {
                      const j = userStops.indexOf(s);
                      const warn = warningsOf(s, farOf(s));
                      return (
                        <SortRow key={s.id} id={s.id} fixed={!!s.fixed}>
                          <Leg leg={tl.legs[i]} onOpen={() => setLegAt(i)} />
                          {s.fixed ? <FixedCard s={s} warn={warn} booked={bookedIds.get(s.id)} onOpen={s.kind === 'event' ? () => setMoreId(s.id) : s.bookingId ? () => setBookingView(s.bookingId) : undefined} />
                            : <StopCard s={s} i={j} warn={warn} onOpen={() => setMoreId(s.id)} />}
                        </SortRow>
                      );
                    })}
                  </SortableContext>
                </DndContext>
                {set.end && tl.legs[stops.length] && (
                  <>
                    <Leg leg={tl.legs[stops.length]} onOpen={() => setLegAt(stops.length)} />
                    <EndPoint icon={set.endSource === 'back' ? Home : Flag} name={set.endSource === 'back' ? '回酒店' : set.endLabel} time={tl.endTime} sub={set.bookings.departure ? `要在 ${set.endTime} 前到` : ''} />
                  </>
                )}
                {set.bookings.departure && [set.bookings.departure, ...set.bookings.connections.filter((c) => `${c.startDate}${c.startTime}` >= `${set.bookings.departure.startDate}${set.bookings.departure.startTime}`)]
                  .map((f, i) => <FlightRow key={f.id} f={f} sub={i ? '转机' : '回程'} />)}
                {tl.late && (
                  <p className="mt-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-200 text-xs px-3 py-2 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />大约 {tl.endTime} 才结束，比 {set.endTime} 晚：可以把一两站换到别天
                  </p>
                )}
              </div>
            ) : (
              <Empty emoji="🗺️" title="这天还没有地点">
                <p>按下面「＋ 加」，或到 🧩 整体 让 AI 帮你排。</p>
              </Empty>
            )}

            <button onClick={() => setAddOpen(true)} className="w-full rounded-2xl border-2 border-dashed border-primary/50 py-3 text-sm font-bold text-primary flex items-center justify-center gap-1.5">
              <Plus className="w-4 h-4" /> 加
            </button>
            {stops.length > 0 && (
              <p className="text-[11px] text-muted-foreground text-center">
                步行 {fmtMin(tl.walkMin)} · 搭车 {fmtMin(tl.transitMin)}{tl.legs.some((l) => l.mode === 'transit' && !l.real) ? ' · 部分交通按距离估算' : ''}{userStops.length > 1 ? ' · 按住地点拖动可以换顺序' : ''}
              </p>
            )}
          </div>

          <DaySettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} trip={trip} day={day} settings={set} korea={korea}>
            {hotelBooking && (
              <button onClick={() => { setSettingsOpen(false); setBookingView(hotelBooking.id); }} className="w-full rounded-xl border border-violet-200 dark:border-violet-500/30 bg-violet-50 dark:bg-violet-500/10 px-3 py-2 text-left text-xs font-bold text-violet-800 dark:text-violet-200">
                🏨 {hotelBooking.title} · {(hotelBooking.attachments || []).length ? `看订房 QR / 订单（${hotelBooking.attachments.length}）` : '看订单'} ›
              </button>
            )}
            <div className="rounded-2xl border border-border bg-card p-3 space-y-2">
              <p className="text-sm font-extrabold">🧭 帮我排这天</p>
              <p className="text-[11px] text-muted-foreground -mt-1">你决定去哪，app 帮你算顺序、找顺路的地方。</p>
              <div className="grid grid-cols-2 gap-2">
                <button onClick={() => { setSettingsOpen(false); setSortOpen(true); }} disabled={userStops.length < 2} className="rounded-xl bg-primary/10 text-primary px-2 py-2.5 text-left disabled:opacity-40">
                  <span className="block text-sm font-extrabold">🔀 智能排序</span><span className="block text-[10px] opacity-80">排成最顺路的顺序</span>
                </button>
                <button onClick={() => { setSettingsOpen(false); setIdeasOpen(true); }} className="rounded-xl bg-violet-50 dark:bg-violet-500/10 text-violet-700 dark:text-violet-200 px-2 py-2.5 text-left">
                  <span className="block text-sm font-extrabold">📍 顺路还能去哪</span><span className="block text-[10px] opacity-80">攻略库 + 必去，标绕路几分</span>
                </button>
              </div>
            </div>
          </DaySettingsSheet>
          <AddMenu open={addOpen} onClose={() => setAddOpen(false)} day={day} unplanned={unplanned.length} wishCount={wishCount}
            onLibrary={() => { setAddOpen(false); setLibOpen(true); }} onOwn={() => { setAddOpen(false); setOwnOpen(true); }}
            onWishes={() => navigate(`/t/${trip.id}/library/shop?seg=do`)}
            onIdeas={() => { setAddOpen(false); setIdeasOpen(true); }} />
          <SmartOrderSheet open={sortOpen} onClose={() => setSortOpen(false)} state={state} trip={trip} day={day} />
          <IdeasSheet open={ideasOpen} onClose={() => setIdeasOpen(false)} state={state} trip={trip} day={day} city={dayCity} />
          <AddPlanItemSheet open={ownOpen} onClose={() => setOwnOpen(false)} trip={trip} day={day} dayLabel={md(day)} korea={korea} />
          <AddStopsSheet open={libOpen} onClose={() => setLibOpen(false)} trip={trip} day={day} from={set.start} />
          <LegSheet leg={legOpen} from={legOpen && pointOf(legOpen.from)} to={legOpen && (legOpen.to === 'end' ? set.end : stops.find((x) => x.id === legOpen.to))} trip={trip} set={set} onClose={() => setLegAt(null)} />
        </>
      )}

      <TripPlanSheet open={tripPlanOpen} onClose={() => setTripPlanOpen(false)} trip={trip} />
      <BookingDetail booking={bookingView ? state.bookings.find((b) => b.id === bookingView) : null} trip={trip} onClose={() => setBookingView(null)}
        onEdit={() => { setBookingView(null); toast('到「总览 → 出行基本资料」编辑订单'); }} />
      <StopSheet stop={moreStop} onClose={() => setMoreId(null)} onMoveDay={() => { setMoveId(moreId); setMoreId(null); }}
        onOpenInfo={() => { setOpenId(moreId); setMoreId(null); }} set={set} korea={korea}
        order={moreStop && !moreStop.fixed ? { i: userStops.indexOf(moreStop), n: userStops.length } : null}
        onMove={(dir) => move(userStops.indexOf(moreStop), dir)} />
      <AddToPlanSheet save={moveSave} trip={trip} onClose={() => setMoveId(null)} />
      <SaveSheet save={openSave} onClose={() => setOpenId(null)} trip={trip} />
    </div>
  );
}
