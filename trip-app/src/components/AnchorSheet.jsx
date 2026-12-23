import React, { useEffect, useState } from 'react';
import { LocateFixed, Search, Loader2, MapPin } from 'lucide-react';
import { toast } from 'sonner';
import { searchPoints } from '../lib/ai';
import { myPosition, km, fmtKm } from '../lib/geo';
import { Sheet, inputCls } from './ui';
import { useTripState, ofTrip } from '../lib/store';
import { hasCoords } from '../lib/geo';
import { md } from '../lib/dates';

/** Places the trip already knows: 订单 (hotels, stations, airports), then 行程 and 攻略. */
function ourPlaces(state, trip) {
  if (!trip) return [];
  const out = [];
  const seen = new Set();
  const add = (p, tag, kind) => {
    if (!p?.name || !hasCoords(p)) return;
    const key = `${p.name}|${p.lat.toFixed(3)}|${p.lng.toFixed(3)}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ name: p.name, address: p.address || '', lat: p.lat, lng: p.lng, tag, kind, extra: p.extra || '' });
  };
  (state.bookings || []).filter((b) => b.tripId === trip.id).sort((a, b) => String(a.startDate).localeCompare(String(b.startDate))).forEach((b) => {
    if (b.kind === 'hotel') add({ ...b.place, name: b.title || b.place?.name }, `🏨 订单 · ${md(b.startDate)}–${md(b.endDate)}`, 'booking');
    else ['from', 'to'].forEach((k) => add(b[k], `${b.kind === 'flight' ? '✈️' : '🚄'} 订单 · ${b.number || ''} ${md(b.startDate)}`.trim(), 'booking'));
  });
  ofTrip(state.saves, trip).filter((x) => x.verdict !== 'avoid').forEach((x) => add({ name: x.title, address: x.address, lat: x.lat, lng: x.lng, extra: x.nameLocal }, x.inPlan && x.planDay ? `📅 行程 · ${md(x.planDay)}` : '📖 攻略', 'save'));
  return out;
}

const RECENT = 'tripaa_recent_points';
const readRecent = () => { try { return JSON.parse(localStorage.getItem(RECENT) || '[]'); } catch { return []; } };

/**
 * Where to measure 距离 from: the phone's current location, or a searched
 * point such as the hotel. Recent points are remembered on this device.
 */
export default function AnchorSheet({ open, onClose, onPick, korea, title = '从哪里算距离？', meHint = '到了当地，找附近有什么', near = null, nearLabel = '', initialQuery = '', trip = null }) {
  const state = useTripState();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [busy, setBusy] = useState('');
  const [recent, setRecent] = useState(readRecent);
  useEffect(() => { if (open) { setResults([]); setRecent(readRecent()); setQuery(initialQuery); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const ours = open && trip ? ourPlaces(state, trip) : [];
  const q = query.trim().toLowerCase();
  const ourHits = q ? ours.filter((p) => `${p.name} ${p.address} ${p.extra}`.toLowerCase().includes(q)).slice(0, 8) : ours.filter((p) => p.kind === 'booking').slice(0, 6);

  const pick = (p) => {
    const next = [p, ...recent.filter((r) => r.name !== p.name)].slice(0, 5);
    try { localStorage.setItem(RECENT, JSON.stringify(next)); } catch { /* ignore */ }
    onPick({ type: 'point', ...p });
    onClose();
  };

  const useMe = async () => {
    setBusy('me');
    try { onPick({ type: 'me', name: '我的位置', ...(await myPosition()) }); onClose(); } catch (e) { toast.error(e.message); }
    setBusy('');
  };

  const search = async () => {
    if (!query.trim()) return;
    setBusy('search');
    try {
      const r = await searchPoints(query.trim(), korea, near);
      // Closest to the hotel / day's start first: picks the right branch of a chain.
      setResults(near ? r.map((p) => ({ ...p, dist: km(near, p) })).sort((a, b) => (a.dist ?? 1e9) - (b.dist ?? 1e9)) : r);
      if (!r.length) toast('找不到这个地方，换个关键字试试（韩国的地方用韩文最准）');
    } catch (e) { toast.error(e.message); }
    setBusy('');
  };

  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <div className="space-y-4 pb-2">
        <button onClick={useMe} disabled={busy === 'me'}
          className="w-full rounded-2xl border border-primary/40 bg-primary/5 p-3 flex items-center gap-3 text-left">
          {busy === 'me' ? <Loader2 className="w-5 h-5 text-primary animate-spin" /> : <LocateFixed className="w-5 h-5 text-primary" />}
          <span>
            <span className="block font-bold text-sm">我现在的位置</span>
            <span className="block text-[11px] text-muted-foreground">{meHint}</span>
          </span>
        </button>

        <div>
          <p className="text-xs font-semibold text-muted-foreground mb-1.5">或搜一个地方（例如酒店、车站）</p>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); search(); }}>
            <input value={query} onChange={(e) => setQuery(e.target.value)} className={inputCls} placeholder={trip ? '打字先找订单、行程、攻略里的地点' : '例：弘大 L7 酒店'} />
            <button type="submit" disabled={!query.trim() || busy === 'search'} aria-label="搜索"
              className="shrink-0 w-12 rounded-xl bg-primary text-primary-foreground flex items-center justify-center disabled:opacity-40">
              {busy === 'search' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            </button>
          </form>
        </div>

        {trip && (ourHits.length > 0 || q) && (
          <div>
            <p className="text-xs font-semibold text-muted-foreground mb-1.5">{q ? '📌 我们的地点（订单 · 行程 · 攻略）' : '🏨 我们订的（酒店 · 车站 · 机场）'}</p>
            {ourHits.length ? (
              <div className="rounded-2xl border border-primary/30 bg-card divide-y divide-border">
                {ourHits.map((p, i) => (
                  <button key={`${p.name}-${i}`} onClick={() => pick({ name: p.name, address: p.address, lat: p.lat, lng: p.lng })} className="w-full text-left p-3 flex items-start gap-2.5">
                    <MapPin className="w-4 h-4 text-primary mt-0.5 shrink-0" />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold truncate">{p.name}</span>
                      <span className="block text-[11px] text-muted-foreground truncate">{p.tag}{p.address ? ` · ${p.address}` : ''}</span>
                    </span>
                  </button>
                ))}
              </div>
            ) : <p className="text-[11px] text-muted-foreground">订单、行程、攻略里没有「{query.trim()}」，按 🔍 在地图上搜</p>}
          </div>
        )}

        {[['地图搜索结果', results], ['最近用过', results.length || q ? [] : recent]].map(([label, list]) => list.length > 0 && (
          <div key={label}>
            <p className="text-xs font-semibold text-muted-foreground mb-1.5">{label}</p>
            <div className="rounded-2xl border border-border bg-card divide-y divide-border">
              {list.map((p, i) => (
                <button key={`${p.name}-${i}`} onClick={() => pick(p)} className="w-full text-left p-3 flex items-start gap-2.5">
                  <MapPin className="w-4 h-4 text-muted-foreground mt-0.5 shrink-0" />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold truncate">{p.name}</span>
                    {p.address && <span className="block text-[11px] text-muted-foreground truncate">{p.address}</span>}
                    {p.dist != null && <span className="block text-[11px] font-semibold text-primary">离{nearLabel || '出发点'} {fmtKm(p.dist)}</span>}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Sheet>
  );
}
