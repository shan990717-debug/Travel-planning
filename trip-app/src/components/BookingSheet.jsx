import React, { useEffect, useRef, useState } from 'react';
import { ImagePlus, Loader2, Sparkles, Trash2, X, MapPin, Plus } from 'lucide-react';
import Attachments from './Attachments';
import { uploadImage } from '../lib/files';
import { toast } from 'sonner';
import { actions } from '../lib/store';
import { readBookings, searchPoints } from '../lib/ai';
import { KINDS, kindOf } from '../lib/bookings';
import { hasCoords } from '../lib/geo';
import { Sheet, Chip, PrimaryButton, inputCls } from './ui';
import AnchorSheet from './AnchorSheet';

const EMPTY = { kind: 'flight', title: '', number: '', ref: '', startDate: '', startTime: '', endDate: '', endTime: '', from: null, to: null, place: null, seats: '', note: '', forAll: true, attachments: [] };

/** A row in a grouped settings-style list: label on the left, field on the right. */
const Row = ({ label, children }) => (
  <div className="flex items-center gap-3 px-3 py-2 min-h-[44px]">
    <span className="text-[13px] text-muted-foreground font-semibold shrink-0 w-16">{label}</span>
    <div className="flex-1 min-w-0 flex justify-end">{children}</div>
  </div>
);
const Group = ({ title, children }) => (
  <div className="space-y-1">
    {title && <p className="text-[11px] font-bold text-muted-foreground px-1">{title}</p>}
    <div className="rounded-2xl border border-border bg-card divide-y divide-border overflow-hidden">{children}</div>
  </div>
);
const field = 'w-full min-w-0 bg-transparent text-right text-[15px] font-semibold outline-none placeholder:text-muted-foreground/50 placeholder:font-normal';
const pill = 'min-w-0 max-w-full rounded-lg bg-muted px-2.5 py-1.5 text-[15px] font-semibold outline-none tabular-nums';

/** One booking's fields, grouped like a settings list; what's shown depends on the kind. */
function BookingForm({ b, onChange, onRemove, korea, tripId }) {
  const [picking, setPicking] = useState(null); // 'from' | 'to' | 'place'
  const [addr, setAddr] = useState(b.place?.address || '');
  const [finding, setFinding] = useState(false);
  const [found, setFound] = useState('');
  const set = (p) => onChange({ ...b, ...p });
  const k = b.kind;
  const move = k === 'flight' || k === 'train';
  const findAddress = async () => {
    const q = addr.trim();
    if (!q) return;
    setFinding(true); setFound('');
    try {
      const [hit] = await searchPoints(q, korea);
      if (hit) { set({ place: { name: b.title || hit.name, address: hit.address || q, lat: hit.lat, lng: hit.lng } }); setFound(hit.address || hit.name); }
      else setFound('none');
    } catch (e) { toast.error(e.message); }
    setFinding(false);
  };
  const point = (key, label) => (
    <Row label={label}>
      <div className="flex items-center gap-1.5 w-full min-w-0">
        <input value={b[key]?.name || ''} onChange={(e) => set({ [key]: { ...(b[key] || {}), name: e.target.value } })} className={field} placeholder={key === 'from' ? '例：首尔站' : '例：釜山站'} aria-label={label} />
        <button onClick={() => setPicking(key)} aria-label={`${label}位置`} className={`shrink-0 w-8 h-8 rounded-lg flex items-center justify-center ${hasCoords(b[key]) ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}><MapPin className="w-4 h-4" /></button>
      </div>
    </Row>
  );
  const when = (title, dk, tk) => (
    <Group title={title}>
      <Row label="日期"><input type="date" value={b[dk] || ''} onChange={(e) => set({ [dk]: e.target.value })} className={pill} aria-label={`${title}日期`} /></Row>
      <Row label="时间"><input type="time" value={b[tk] || ''} onChange={(e) => set({ [tk]: e.target.value })} className={pill} aria-label={`${title}时间`} /></Row>
    </Group>
  );
  return (
    <div className="space-y-3 rounded-3xl bg-muted/40 p-2.5">
      <div className="flex gap-1.5 items-center flex-wrap">
        {Object.entries(KINDS).map(([id, x]) => <Chip key={id} active={k === id} onClick={() => set({ kind: id })}>{x.emoji} {x.label}</Chip>)}
        {onRemove && <button onClick={onRemove} aria-label="不要这笔" className="ml-auto p-1.5 text-muted-foreground"><X className="w-4 h-4" /></button>}
      </div>
      {move ? (
        <>
          <Group>
            <Row label={k === 'flight' ? '航班' : '车次'}><input value={b.number} onChange={(e) => set({ number: e.target.value })} className={field} placeholder={k === 'flight' ? 'KE 672' : 'KTX 105'} aria-label="班次" /></Row>
            {point('from', '出发地')}
            {point('to', '目的地')}
          </Group>
          {when('出发', 'startDate', 'startTime')}
          {when('抵达', 'endDate', 'endTime')}
        </>
      ) : (
        <>
          <Group>
            <Row label="名称"><input value={b.title} onChange={(e) => set({ title: e.target.value, ...(k === 'hotel' && b.place ? { place: { ...b.place, name: e.target.value } } : {}) })} className={field} placeholder={k === 'hotel' ? '酒店名称' : '例：乐天世界门票'} aria-label="名称" /></Row>
          </Group>
          {when(k === 'hotel' ? '入住' : '日期', 'startDate', 'startTime')}
          {k === 'hotel' && when('退房', 'endDate', 'endTime')}
          {k === 'hotel' && (
            <Group title="地址（可以直接贴韩文 / 英文地址）">
              <div className="p-2.5 space-y-2">
                <div className="flex gap-2">
                  <input value={addr} onChange={(e) => setAddr(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && findAddress()} className={`${inputCls} py-2`} placeholder="例：서울 중구 퇴계로 123" aria-label="地址" />
                  <button onClick={findAddress} disabled={finding || !addr.trim()} className="shrink-0 rounded-xl bg-primary text-primary-foreground px-3 text-xs font-bold disabled:opacity-40 flex items-center gap-1">
                    {finding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <MapPin className="w-3.5 h-3.5" />}找位置
                  </button>
                </div>
                {found === 'none' ? <p className="text-[11px] text-amber-600 font-semibold">找不到这个地址：试试只贴「道路名 + 门牌号」，或按 📍 用酒店名称搜</p>
                  : hasCoords(b.place) ? <p className="text-[11px] text-primary font-semibold">✓ 已找到位置：{found || b.place.address || b.place.name}</p>
                    : <p className="text-[11px] text-muted-foreground">有位置，行程才能从酒店出发、算交通时间</p>}
                <button onClick={() => setPicking('place')} className="text-[11px] font-semibold text-primary">或按酒店名称搜 ›</button>
              </div>
            </Group>
          )}
        </>
      )}
      <Group>
        <Row label="状态">
          <div className="flex gap-1 rounded-lg bg-muted p-0.5 text-xs font-bold">
            {[['booked', '✅ 已订好'], ['planned', '📝 还没订']].map(([v, label]) => (
              <button key={v} onClick={() => set({ status: v })} className={`rounded-md px-2.5 py-1 ${(b.status || 'booked') === v ? 'bg-card shadow text-foreground' : 'text-muted-foreground'}`}>{label}</button>
            ))}
          </div>
        </Row>
        {(move || k === 'hotel') && <Row label={k === 'hotel' ? '房型' : '座位'}><input value={b.seats} onChange={(e) => set({ seats: e.target.value })} className={field} placeholder={k === 'flight' ? '32A 32B' : k === 'train' ? '4 号车厢 12A' : '豪华双人房'} aria-label="座位" /></Row>}
        <Row label="订单号"><input value={b.ref} onChange={(e) => set({ ref: e.target.value })} className={field} placeholder="确认号 / PNR" aria-label="订单号" /></Row>
        <Row label="备注"><input value={b.note} onChange={(e) => set({ note: e.target.value })} className={field} placeholder="行李、早餐、取消期限…" aria-label="备注" /></Row>
        <Row label="谁的">
          <div className="flex gap-1 rounded-lg bg-muted p-0.5 text-xs font-bold">
            {[[true, '👥 全员'], [false, '🙋 只有我']].map(([v, label]) => (
              <button key={label} onClick={() => set({ forAll: v })} className={`rounded-md px-2.5 py-1 ${b.forAll === v ? 'bg-card shadow text-foreground' : 'text-muted-foreground'}`}>{label}</button>
            ))}
          </div>
        </Row>
      </Group>
      <Group title="📎 附件（QR 码、截图、链接、确认邮件）">
        <div className="p-2.5"><Attachments list={b.attachments || []} onChange={(attachments) => set({ attachments })} tripId={tripId} compact /></div>
      </Group>
      <AnchorSheet open={!!picking} onClose={() => setPicking(null)} korea={korea} title={picking === 'place' ? '酒店在哪里？' : '车站 / 机场在哪里？'} meHint="用现在的位置"
        onPick={(p) => {
          const pt = { name: p.name, address: p.address || '', lat: p.lat, lng: p.lng };
          if (picking === 'place') { set({ place: { ...pt, name: b.title || p.name }, title: b.title || p.name }); setAddr(p.address || ''); setFound(p.address || p.name); }
          else set({ [picking]: { ...(b[picking] || {}), ...pt, name: b[picking]?.name || p.name } });
        }} />
    </div>
  );
}

/** Add bookings (paste / screenshot → AI, or by hand), or edit one. */
export default function BookingSheet({ open, onClose, trip, booking, kind, preset }) {
  const [text, setText] = useState('');
  const [images, setImages] = useState([]);
  const [drafts, setDrafts] = useState([]);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  const korea = trip.regions.some((r) => /首尔|釜山|济州|庆州|江陵|韩国/.test(r));
  useEffect(() => {
    if (!open) return;
    setText(''); setImages([]); setBusy(false);
    // Opened from an empty slot (回程机票, 酒店…): start with a form of that kind.
    setDrafts(booking ? [{ ...EMPTY, ...booking }] : kind ? [{ ...EMPTY, kind, ...(preset || {}) }] : []);
  }, [open, booking?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!open) return <Sheet open={false} onClose={onClose} />;

  const read = async () => {
    setBusy(true);
    try {
      const list = await readBookings({ text, images: images.map((i) => i.file), regions: trip.regions, year: (trip.startDate || '').slice(0, 4) || undefined });
      if (!list.length) toast('没读到订单，可以手动填');
      // One booking read: keep what was pasted with it (the email text, the screenshots) as its attachments.
      let attachments = [];
      if (list.length === 1) {
        if (text.trim()) attachments.push({ id: `${Date.now()}`, type: 'email', title: '确认邮件', text: text.trim().slice(0, 8000), addedAt: Date.now() });
        try { for (const i of images) attachments.push(await uploadImage(trip.id, i.file, '订单截图')); } catch { attachments = attachments.filter((a) => a.type !== 'image'); }
      }
      setDrafts((d) => [...d.filter((x) => x.title || x.number || x.place || x.from), ...list.map((b) => ({ ...EMPTY, ...b, attachments }))]);
    } catch (e) { toast.error(e.message || 'AI 暂时连不上'); }
    setBusy(false);
  };
  const save = () => {
    const ok = drafts.filter((d) => d.title || d.number || d.from?.name || d.to?.name || d.place?.name);
    if (booking) actions.updateBooking(booking.id, ok[0] || drafts[0]);
    else if (ok.length) { actions.addBookings(trip.id, ok); toast.success(`存了 ${ok.length} 笔订单`); }
    onClose();
  };

  return (
    <Sheet open onClose={onClose} title={booking ? '订单' : '加订单'}
      footer={
        <div className="space-y-2">
          <PrimaryButton onClick={save} disabled={!drafts.length}>{booking ? '存好' : drafts.length ? `存进订单（${drafts.length}）` : '先贴确认信或手动填'}</PrimaryButton>
          {booking && (
            <button onClick={() => { if (window.confirm('删除这笔订单？')) { actions.deleteBooking(booking.id); onClose(); } }}
              className="w-full py-2 text-sm font-semibold text-muted-foreground hover:text-destructive flex items-center justify-center gap-1.5">
              <Trash2 className="w-4 h-4" /> 删除
            </button>
          )}
        </div>
      }>
      <div className="space-y-3 pb-2">
        {!booking && (
          <>
            <div className="relative">
              <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} className={`${inputCls} resize-none pr-12`}
                placeholder={'贴订单确认信的内容（Agoda、Booking、Trip.com、航空公司、Korail…）\n一次贴好几张也可以'} />
              <button onClick={() => fileRef.current?.click()} aria-label="加订单截图" className="absolute right-2 top-2 w-9 h-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                <ImagePlus className="w-4 h-4" />
              </button>
              <input ref={fileRef} type="file" accept="image/*" multiple className="hidden"
                onChange={(e) => { const f = [...(e.target.files || [])].slice(0, 4 - images.length).map((file) => ({ file, url: URL.createObjectURL(file) })); setImages((x) => [...x, ...f]); e.target.value = ''; }} />
            </div>
            {images.length > 0 && (
              <div className="flex gap-2">
                {images.map((img, i) => (
                  <div key={img.url} className="relative">
                    <img src={img.url} alt="订单截图" className="w-14 h-20 rounded-lg object-cover border border-border" />
                    <button onClick={() => setImages((x) => x.filter((_, j) => j !== i))} aria-label="移除截图" className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-foreground text-background flex items-center justify-center"><X className="w-3 h-3" /></button>
                  </div>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <button onClick={read} disabled={busy || (!text.trim() && !images.length)}
                className="flex-1 rounded-xl bg-violet-600 text-white py-2.5 text-sm font-bold flex items-center justify-center gap-1.5 disabled:opacity-40">
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}{busy ? 'AI 正在读…' : 'AI 读订单'}
              </button>
              <button onClick={() => setDrafts((d) => [...d, { ...EMPTY }])} className="rounded-xl border border-border px-3 text-sm font-bold flex items-center gap-1">
                <Plus className="w-4 h-4" />手动填
              </button>
            </div>
          </>
        )}
        {drafts.map((d, i) => (
          <BookingForm key={i} b={d} korea={korea} tripId={trip.id}
            onChange={(nb) => setDrafts((x) => x.map((y, j) => (j === i ? nb : y)))}
            onRemove={booking ? null : () => setDrafts((x) => x.filter((_, j) => j !== i))} />
        ))}
        {!booking && drafts.length > 0 && <p className="text-[11px] text-muted-foreground text-center">{kindOf('hotel').emoji} 酒店会自动当住那几天的出发点；{kindOf('train').emoji} 车票会排进当天行程</p>}
      </div>
    </Sheet>
  );
}
