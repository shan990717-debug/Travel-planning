import React, { useEffect, useState } from 'react';
import { MapPin, ChevronRight, X } from 'lucide-react';
import { toast } from 'sonner';
import { actions } from '../lib/store';
import { encodeFixed, fmtMin } from '../lib/plan';
import { CATEGORIES } from '../lib/parse';
import { Sheet, Field, Chip, PrimaryButton, inputCls } from './ui';
import AnchorSheet from './AnchorSheet';

const STAYS = [30, 60, 90, 120, 180, 240];

/**
 * 自己加一个行程 straight into a day — a ticket you bought (天空胶囊列车 11:00),
 * a booking, a haircut, anything that isn't in 攻略库. With a time it's fixed
 * and the rest of the day is planned around it.
 */
export default function AddPlanItemSheet({ open, onClose, trip, day, dayLabel, korea }) {
  const [title, setTitle] = useState('');
  const [time, setTime] = useState('');
  const [stay, setStay] = useState(60);
  const [custom, setCustom] = useState('');
  const [category, setCategory] = useState('experience');
  const [note, setNote] = useState('');
  const [place, setPlace] = useState(null);
  const [picking, setPicking] = useState(false);
  useEffect(() => {
    if (!open) return;
    setTitle(''); setTime(''); setStay(60); setCustom(''); setCategory('experience'); setNote(''); setPlace(null);
  }, [open]);
  if (!open) return <Sheet open={false} onClose={onClose} />;

  const minutes = Number(custom) > 0 ? Math.min(900, Math.round(Number(custom))) : stay;
  const save = () => {
    if (!title.trim()) return;
    actions.addPlanEvent(trip.id, {
      title: title.trim(), category, note: note.trim(), region: '', area: place?.name || '',
      lat: place?.lat ?? null, lng: place?.lng ?? null, address: place?.address || '', geo: place ? 'manual' : '', placeUrl: '',
    }, day, { planTime: encodeFixed(time, false), planStay: minutes });
    toast.success(time ? `已加：${time} ${title.trim()}` : `已加：${title.trim()}`);
    onClose();
  };

  return (
    <>
      <Sheet open onClose={onClose} title={`自己加一个行程${dayLabel ? ` · ${dayLabel}` : ''}`}
        footer={<PrimaryButton onClick={save} disabled={!title.trim()}>加进这一天</PrimaryButton>}>
        <div className="space-y-4 pb-2">
          <Field label="要做什么">
            <input value={title} onChange={(e) => setTitle(e.target.value)} className={`${inputCls} font-semibold`} placeholder="例：海云台天空胶囊列车、剪头发、NANTA 秀" aria-label="名称" autoFocus />
          </Field>
          <Field label="几点（有门票 / 预约就填）" hint={time ? '固定时间：其他地点会排在它前后' : '不填就当成一般的一站，可以自由调顺序'}>
            <div className="flex items-center gap-2">
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={`${inputCls} w-40 tabular-nums`} aria-label="几点" />
              {time && <button onClick={() => setTime('')} className="text-xs font-semibold text-muted-foreground flex items-center gap-0.5"><X className="w-3.5 h-3.5" />不固定</button>}
            </div>
          </Field>
          <Field label="大概多久">
            <div className="flex flex-wrap gap-1.5 items-center">
              {STAYS.map((m) => <Chip key={m} active={!custom && stay === m} onClick={() => { setStay(m); setCustom(''); }}>{fmtMin(m)}</Chip>)}
              <input value={custom} onChange={(e) => setCustom(e.target.value.replace(/\D/g, ''))} inputMode="numeric" placeholder="自己填"
                className="w-20 rounded-full border border-border bg-card px-3 py-1.5 text-xs" aria-label="分钟" />
              <span className="text-xs text-muted-foreground">分</span>
            </div>
          </Field>
          <Field label="在哪里">
            <button onClick={() => setPicking(true)} className="w-full rounded-xl border border-border bg-card px-3 py-2.5 flex items-center gap-2 text-left text-sm">
              <MapPin className={`w-4 h-4 shrink-0 ${place ? 'text-primary' : 'text-muted-foreground'}`} />
              <span className={`flex-1 truncate ${place ? 'font-semibold' : 'text-muted-foreground'}`}>{place ? place.name : '搜地点（有位置才算得出交通时间）'}</span>
              <ChevronRight className="w-4 h-4 text-muted-foreground" />
            </button>
          </Field>
          <Field label="类型">
            <div className="flex flex-wrap gap-1.5">{CATEGORIES.map((c) => <Chip key={c.id} active={category === c.id} onClick={() => setCategory(c.id)}>{c.emoji} {c.label}</Chip>)}</div>
          </Field>
          <Field label="备注">
            <input value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} placeholder="例：已买票，订单 12345；提早 15 分到" aria-label="备注" />
          </Field>
        </div>
      </Sheet>
      <AnchorSheet open={picking} onClose={() => setPicking(false)} korea={korea} trip={trip} title="在哪里？" meHint="用现在的位置"
        onPick={(p) => { setPlace({ name: p.name, address: p.address || '', lat: p.lat, lng: p.lng }); if (!title.trim()) setTitle(p.name); }} />
    </>
  );
}
