import React, { lazy, Suspense, useMemo, useState } from 'react';
import { ChevronDown, Plus, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { actions, ofTrip, getState } from '../lib/store';
import { areasOf, CAT_META, catKey } from '../lib/areas';
import { categoryOf, isAiPick, timeHint } from '../lib/parse';
import { fmtMin } from '../lib/plan';
import { md } from '../lib/dates';
import { Chip, Empty } from './ui';
import AnchorSheet from './AnchorSheet';
import { AreaToDaySheet, Counts, tripHotel } from './AreaSheets';

const AreaMap = lazy(() => import('./AreaMap'));

/** One area card: name, counts, how far, which day; expands to its places. */
function AreaCard({ a, open, onToggle, onDay, onMap, onOpenPlace }) {
  const shown = open ? a.members : a.members.slice(0, 2);
  return (
    <div className={`rounded-2xl border bg-card p-3 ${a.scattered ? 'border-dashed border-border opacity-90' : 'border-border'}`}>
      <button onClick={onToggle} className="w-full text-left">
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: a.color }} />
          <span className="font-extrabold flex-1 min-w-0 truncate">{a.name}</span>
          {a.days.length ? <span className="text-[10px] font-bold rounded-full px-2 py-0.5 bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200 shrink-0">已排 {a.days.map(md).join('、')}</span>
            : !a.scattered && <span className="text-[10px] font-bold rounded-full px-2 py-0.5 bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200 shrink-0">还没排</span>}
        </div>
        <p className="text-[11px] text-muted-foreground mt-0.5">
          {a.members.length} 个地点{!a.scattered && ` · 都在 ${a.radius < 1 ? `${Math.round(a.radius * 1000)} m` : `${a.radius.toFixed(1)} km`} 内 · ${a.size}`}
          {a.fromHotel && ` · 离酒店${a.fromHotel.mode === 'walk' ? '步行' : '搭车'} ${fmtMin(a.fromHotel.minutes)}`}
        </p>
        <Counts counts={a.counts} className="mt-1.5" />
      </button>
      <div className="mt-2 divide-y divide-border">
        {shown.map((s) => (
          <button key={s.id} onClick={() => onOpenPlace(s.id)} className="w-full flex items-center gap-2 py-1.5 text-left text-[13px]">
            <span>{CAT_META[catKey(s)]?.emoji || categoryOf(s.category).emoji}</span>
            <span className="flex-1 min-w-0 truncate font-semibold">{s.title}{isAiPick(s) && <span className="ml-1 text-[10px] font-bold text-sky-600">🤖AI</span>}{timeHint(s) === 'night' && <span className="ml-1 text-[10px]">🌙</span>}</span>
            <span className="text-[11px] text-muted-foreground shrink-0">{s.inPlan && s.planDay ? `🗓 ${md(s.planDay)}` : s.area}</span>
          </button>
        ))}
        {!open && a.members.length > 2 && <button onClick={onToggle} className="w-full py-1.5 text-[11px] text-muted-foreground font-semibold flex items-center gap-1">还有 {a.members.length - 2} 个 <ChevronDown className="w-3 h-3" /></button>}
      </div>
      {!a.scattered && (
        <div className="flex gap-2 mt-2">
          <button onClick={onDay} className="rounded-lg bg-foreground text-background px-3 py-1.5 text-xs font-bold">整区放进某一天 ›</button>
          {onMap && <button onClick={onMap} className="rounded-lg bg-muted px-3 py-1.5 text-xs font-bold">看地图</button>}
        </div>
      )}
    </div>
  );
}

/**
 * 攻略库 → 按区域 / 地图: the places grouped by where they are, so an
 * unfamiliar city can be planned a neighbourhood at a time.
 */
export default function AreaView({ state, trip, view, onOpenPlace, onShowMap }) {
  const hotel = tripHotel(state, trip);
  const areas = useMemo(() => areasOf(state, trip, { hotel }), [state.saves, state.bookings, trip]); // eslint-disable-line react-hooks/exhaustive-deps
  const cities = [...new Set(areas.map((a) => a.city))];
  const [city, setCity] = useState(() => cities[0] || '');
  const cur = cities.includes(city) ? city : cities[0];
  const list = areas.filter((a) => a.city === cur);
  const [openArea, setOpenArea] = useState(null);
  const [selected, setSelected] = useState(null);
  const [toDay, setToDay] = useState(null);
  const [adding, setAdding] = useState(false);
  const korea = trip.regions.some((r) => /首尔|釜山|济州|庆州|江陵|韩国/.test(r));
  const sel = list.find((a) => a.id === selected);

  const addPlace = (p) => {
    actions.addSaves(trip.id, [{ title: p.name, nameLocal: p.name, region: cur || trip.regions[0] || '', area: '', category: 'place', subtype: '', address: p.address || '', lat: p.lat, lng: p.lng, geo: 'manual', platform: '手动', url: '', verdict: 'recommend', note: '' }]);
    const s = ofTrip(getState().saves, trip).find((x) => x.title === p.name);
    toast.success(`已加：${p.name}，可以点开改分类`);
    if (s) onOpenPlace(s.id);
  };

  if (!areas.length) return <Empty emoji="🗺️" title="还没有地点">收集攻略，或按「＋ 搜地点手动加」</Empty>;
  return (
    <div className="space-y-2.5">
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4">
        {cities.map((c) => <Chip key={c} active={c === cur} onClick={() => { setCity(c); setSelected(null); }}>{c} {areas.filter((a) => a.city === c).reduce((n, a) => n + a.members.length, 0)}</Chip>)}
        <Chip onClick={() => setAdding(true)}><Plus className="w-3 h-3 inline" /> 搜地点手动加</Chip>
      </div>
      {view === 'map' ? (
        <>
          <Suspense fallback={<div className="h-[420px] rounded-2xl bg-muted flex items-center justify-center"><Loader2 className="w-5 h-5 animate-spin" /></div>}>
            <AreaMap areas={list} hotel={hotel} selected={selected} onSelect={setSelected} />
          </Suspense>
          <div className="flex justify-center gap-3 text-[11px] font-semibold text-muted-foreground">
            {['food', 'place', 'shopping', 'cafe'].map((k) => <span key={k} className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full" style={{ background: CAT_META[k].color }} />{CAT_META[k].label}</span>)}
            {hotel && <span>🏨 酒店</span>}
          </div>
          {sel ? <AreaCard a={sel} open onToggle={() => {}} onDay={() => setToDay(sel)} onOpenPlace={onOpenPlace} />
            : <p className="text-xs text-muted-foreground text-center">点地图上的圈圈或点，看那一区有什么</p>}
        </>
      ) : (
        list.map((a) => (
          <AreaCard key={a.id} a={a} open={openArea === a.id} onToggle={() => setOpenArea(openArea === a.id ? null : a.id)}
            onDay={() => setToDay(a)} onMap={() => { setSelected(a.id); onShowMap(); }} onOpenPlace={onOpenPlace} />
        ))
      )}
      <AreaToDaySheet area={toDay} trip={trip} onClose={() => setToDay(null)} />
      <AnchorSheet open={adding} onClose={() => setAdding(false)} korea={korea} title="搜一个想去的地方" meHint="用现在的位置" onPick={addPlace} />
    </div>
  );
}
