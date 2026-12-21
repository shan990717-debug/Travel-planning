import React, { useEffect, useState } from 'react';
import { Plus, Loader2, Link2, Trash2, Search, ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { actions, ofTrip, uid, getState } from '../lib/store';
import { aiExtract } from '../lib/ai';
import { splitShare, linkOf, detectPlatform } from '../lib/parse';
import { imageUrl } from '../lib/files';
import { tripDates, md, weekday } from '../lib/dates';
import { encodeFixed, fmtMin } from '../lib/plan';
import { hasCoords, km, fmtKm } from '../lib/geo';
import { WISH_TYPES, wishType, wishStatus, candidateFromSave, detectWishType, addSaveAsWish } from '../lib/wishes';
import { Sheet, Chip, Empty, PrimaryButton, inputCls } from '../components/ui';
import Attachments from '../components/Attachments';
import AnchorSheet from '../components/AnchorSheet';
import { tripHotel } from '../components/AreaSheets';

/*
 * 💆 要做: things to do that need a shop and often a booking (美容、理发、汗蒸…).
 * Compare candidate shops → 选这家 → put on a day (fixed time once booked).
 */

const field = 'w-full min-w-0 bg-transparent text-right text-[15px] font-semibold outline-none placeholder:text-muted-foreground/50 placeholder:font-normal';
const Row = ({ label, children }) => <div className="flex items-center gap-3 px-3 py-2 min-h-[44px]"><span className="text-[13px] text-muted-foreground font-semibold w-16 shrink-0">{label}</span><div className="flex-1 min-w-0 flex justify-end">{children}</div></div>;
const Label = ({ children }) => <p className="text-[11px] font-bold text-muted-foreground px-1">{children}</p>;
const STAYS = [60, 90, 120, 180];

function Thumb({ c, emoji }) {
  const [src, setSrc] = useState('');
  const first = (c.photos || [])[0];
  useEffect(() => { let on = true; if (first) imageUrl(first).then((u) => on && setSrc(u)); else setSrc(''); return () => { on = false; }; }, [first?.path, first?.url]); // eslint-disable-line react-hooks/exhaustive-deps
  return src ? <img src={src} alt="" referrerPolicy="no-referrer" className="w-11 h-11 rounded-xl object-cover bg-muted shrink-0" />
    : <span className="w-11 h-11 rounded-xl bg-muted flex items-center justify-center text-lg shrink-0">{emoji}</span>;
}

/** Name to show: older rows saved the whole share text as the link and 「链接里的店」 as the name. */
export const candName = (c) => (/^(链接|截图)里的店$/.test(c.name || '') && splitShare(c.link).title) || c.name;

const candInfo = (c, hotel) => [
  c.price, c.note, hasCoords(c) && hotel ? `离酒店 ${fmtKm(km(hotel, c))}` : '',
  (c.photos || []).length && `📷 ${c.photos.length}`, c.saveId && '📖 攻略库',
].filter(Boolean).join(' · ');

/** Edit one candidate shop: name, price, note, link (reads title + picture), place, screenshots. */
function CandSheet({ open, cand, onClose, onSave, onDelete, trip, focus }) {
  const [c, setC] = useState(cand || {});
  const [busy, setBusy] = useState(false);
  const [finding, setFinding] = useState(false);
  const [raw, setRaw] = useState(''); // the pasted share text, for the AI read
  useEffect(() => { if (open) setRaw(''); if (open) setC(cand ? { ...cand, name: candName(cand) || '', link: linkOf(cand.link) || cand.link || '' } : {}); }, [open, cand?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!open) return <Sheet open={false} onClose={onClose} />;
  const set = (p) => setC((x) => ({ ...x, ...p }));
  // Pasting a whole 小红书 share text: keep just the link, its words become the name.
  // Pasting a whole 小红书 share text: keep just the link (its words are a first guess at the name), then read it like 收集 does.
  const pasteLink = (text) => {
    const { url, title } = splitShare(text);
    if (url && text.trim() !== url) { set({ link: url, name: c.name || title }); setRaw(text); }
    else set({ link: text });
    if (url && url !== linkOf(c.link)) readLink(url, text);
  };
  const readLink = async (u, text) => {
    const url = u || linkOf(c.link);
    if (!url) { if ((c.link || '').trim()) toast('这段文字里找不到链接'); return; }
    setBusy(true);
    try {
      // Same AI read as 收集攻略: opens the post, finds the shop's name, address and location.
      const { places, post } = await aiExtract({ text: text || raw || url, url, tripRegions: trip.regions });
      const p = places[0];
      const cover = post?.cover || p?.thumbnail || '';
      setC((x) => ({
        ...x,
        ...(p ? { name: p.title, address: p.address || x.address || '', lat: p.lat ?? x.lat ?? null, lng: p.lng ?? x.lng ?? null, note: x.note || p.note || '' } : {}),
        photos: cover && !(x.photos || []).length ? [{ id: `${Date.now()}`, type: 'image', url: cover, title: '贴文封面', addedAt: Date.now() }] : x.photos,
      }));
      if (p) toast.success(places.length > 1 ? `认出 ${places.length} 家，先用了「${p.title}」` : `认出：${p.title}`);
      else toast('AI 没认出店名，链接已存好，店名可以自己改');
    } catch {
      toast('现在读不到，链接已存好，店名可以自己改');
    }
    setBusy(false);
  };
  const ok = (c.name || '').trim() || (c.link || '').trim() || (c.photos || []).length;
  const save = () => { if (!ok) return; onSave({ ...c, link: linkOf(c.link) || c.link || '', name: (c.name || '').trim() || (c.link ? '链接里的店' : '截图里的店') }); onClose(); };
  return (
    <Sheet open onClose={onClose} title={cand?.name ? '候选店' : '加一家候选店'}
      footer={
        <div className="space-y-2">
          <PrimaryButton onClick={save} disabled={!ok}>{cand?.name ? '存好' : '加进候选'}</PrimaryButton>
          {onDelete && <button onClick={() => { onDelete(); onClose(); }} className="w-full py-2 text-sm font-semibold text-muted-foreground hover:text-destructive flex items-center justify-center gap-1.5"><Trash2 className="w-4 h-4" />从候选删掉</button>}
        </div>
      }>
      <div className="space-y-3 pb-2">
        <div className="space-y-1">
          <Label>链接（直接贴小红书分享的整段文字也可以，会自动读出店名和地址）</Label>
          <div className="flex gap-2">
            <input value={c.link || ''} onChange={(e) => pasteLink(e.target.value)} autoFocus={focus === 'link'} className={`${inputCls} py-2`} placeholder="https://…" aria-label="链接" />
            <button onClick={() => readLink()} disabled={busy || !(c.link || '').trim()} className="shrink-0 rounded-xl bg-primary/10 text-primary px-3 text-xs font-bold disabled:opacity-40 flex items-center gap-1">
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />}{busy ? '读取中' : 'AI 读取'}
            </button>
          </div>
          {busy && <p className="text-[11px] text-primary px-1">AI 正在读贴文，找店名和地址…</p>}
          {linkOf(c.link) && (
            <a href={linkOf(c.link)} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-2 rounded-xl bg-primary/10 text-primary py-2.5 text-sm font-bold">
              <ExternalLink className="w-4 h-4" /> 看原贴文{detectPlatform(c.link) ? `（${detectPlatform(c.link)}）` : ''}
            </a>
          )}
        </div>
        <div className="rounded-2xl border border-border bg-card divide-y divide-border overflow-hidden">
          <Row label="店名"><input value={c.name || ''} onChange={(e) => set({ name: e.target.value })} className={field} placeholder="例：Juno Hair 弘大店" aria-label="店名" /></Row>
          <Row label="价格"><input value={c.price || ''} onChange={(e) => set({ price: e.target.value })} className={field} placeholder="例：₩80,000" aria-label="价格" /></Row>
          <Row label="备注"><input value={c.note || ''} onChange={(e) => set({ note: e.target.value })} className={field} placeholder="会中文、要先付订金…" aria-label="备注" /></Row>
          <Row label="位置">
            <button onClick={() => setFinding(true)} className="min-w-0 text-right text-[13px] font-semibold text-primary truncate flex items-center gap-1">
              <Search className="w-3.5 h-3.5 shrink-0" /><span className="truncate">{c.address || (hasCoords(c) ? '已定位' : '找位置')}</span>
            </button>
          </Row>
        </div>
        <div className="space-y-1">
          <Label>📷 截图 / 价目表</Label>
          <Attachments list={(c.photos || []).filter((a) => a.type === 'image')} onChange={(photos) => set({ photos })} tripId={trip.id} compact imagesOnly />
        </div>
      </div>
      <AnchorSheet open={finding} onClose={() => setFinding(false)} korea={/韩国|首尔|釜山|济州/.test(trip.regions.join(''))} title="这家店在哪里？" meHint="用现在的位置"
        onPick={(p) => { set({ name: c.name || p.name, address: p.address || p.name, lat: p.lat, lng: p.lng }); setFinding(false); }} />
    </Sheet>
  );
}

/** Pick candidate shops from 攻略库 (体验 first). */
function LibraryPick({ open, onClose, onPick, state, trip, taken }) {
  const [q, setQ] = useState('');
  if (!open) return <Sheet open={false} onClose={onClose} />;
  const list = ofTrip(state.saves, trip)
    .filter((s) => s.verdict !== 'avoid' && s.platform !== '我的安排' && !taken.includes(s.id))
    .filter((s) => !q || `${s.title} ${s.nameLocal || ''} ${s.address || ''}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (!!detectWishType(b) - !!detectWishType(a)) || ((b.category === 'experience') - (a.category === 'experience')))
    .slice(0, 40);
  return (
    <Sheet open onClose={onClose} title="从攻略库选候选店">
      <div className="space-y-2 pb-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} className={inputCls} placeholder="搜店名" aria-label="搜攻略库" />
        {!list.length && <p className="text-sm text-muted-foreground px-1">攻略库里没有合适的地点。</p>}
        {list.map((s) => (
          <button key={s.id} onClick={() => { onPick(s); onClose(); }} className="w-full flex items-center gap-3 rounded-xl border border-border bg-card px-3 py-2 text-left">
            <span className="text-lg">{wishType(detectWishType(s)).emoji}</span>
            <span className="flex-1 min-w-0"><span className="block text-sm font-bold truncate">{s.title}</span><span className="block text-[11px] text-muted-foreground truncate">{[s.region, s.subtype, s.address].filter(Boolean).join(' · ')}</span></span>
            <Plus className="w-4 h-4 text-primary shrink-0" />
          </button>
        ))}
      </div>
    </Sheet>
  );
}

/** 选这家 → which day, booked or not, time, how long. */
function ChooseSheet({ open, wish, cand, onClose, state, trip, book }) {
  const [day, setDay] = useState('');
  const [booked, setBooked] = useState(false);
  const [time, setTime] = useState('');
  const [stay, setStay] = useState(120);
  const [ref, setRef] = useState('');
  useEffect(() => {
    if (!open || !wish) return;
    setDay(wish.day || wish.days?.[0] || '');
    setBooked(!!book || !!wish.booked);
    setTime(wish.time || '');
    setStay(wish.stay || 120);
    setRef(wish.ref || '');
  }, [open, wish?.id, cand?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!open || !wish || !cand) return <Sheet open={false} onClose={onClose} />;
  const days = tripDates(trip);
  const near = (d) => (hasCoords(cand)
    ? ofTrip(state.saves, trip).filter((s) => s.inPlan && s.planDay === d && hasCoords(s) && km(s, cand) < 1.5).length : 0);
  const best = days.filter((d) => near(d) > 0).sort((a, b) => near(b) - near(a))[0];

  const confirm = () => {
    if (!day) { toast('先选一天'); return; }
    if (booked && !time) { toast('已经预约了的话，填一下预约时间'); return; }
    const t = wishType(wish.type);
    let sid = cand.saveId && getState().saves.some((s) => s.id === cand.saveId) ? cand.saveId : null;
    if (wish.saveId && wish.saveId !== sid) actions.removeFromPlan(wish.saveId);
    if (!sid) {
      sid = uid();
      actions.addSaves(trip.id, [{
        id: sid, title: cand.name, nameLocal: cand.name, region: wish.region || trip.regions[0] || '', area: '', category: 'experience',
        subtype: wish.type === 'spa' ? '汗蒸SPA' : wish.type === 'class' ? '课程DIY' : '体验', address: cand.address || '', lat: cand.lat ?? null, lng: cand.lng ?? null,
        geo: hasCoords(cand) ? 'manual' : '', platform: '手动', url: linkOf(cand.link), verdict: 'recommend', note: `${t.emoji} ${wish.title}${cand.price ? ` · ${cand.price}` : ''}`, noWish: true,
      }]);
    }
    actions.addToPlan(sid, day);
    actions.updateSave(sid, { planTime: booked ? encodeFixed(time) : '', planStay: stay });
    actions.updateWish(wish.id, {
      chosenId: cand.id, saveId: sid, day, time, stay, booked, ref,
      candidates: wish.candidates.map((c) => (c.id === cand.id ? { ...c, saveId: sid } : c)),
    });
    toast.success(`${cand.name} 排进 ${md(day)}${booked ? ` ${time}（固定）` : '，记得去预约'}`);
    onClose();
  };

  return (
    <Sheet open onClose={onClose} title={`选了 ${cand.name} · 排进哪天？`}
      footer={<PrimaryButton onClick={confirm}>{day ? `排进 ${md(day)}` : '选一天'}</PrimaryButton>}>
      <div className="space-y-3 pb-2">
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-5 px-5 pb-1">
          {days.map((d) => {
            const want = (wish.days || []).includes(d);
            const n = near(d);
            return (
              <button key={d} onClick={() => setDay(d)} aria-label={`选 ${md(d)}`}
                className={`shrink-0 w-[60px] rounded-xl border py-1.5 text-center ${day === d ? 'border-2 border-primary bg-primary/10' : 'border-border'} ${want ? 'bg-yellow-50 dark:bg-yellow-500/10' : ''}`}>
                <span className="block text-sm font-black">{md(d)}</span>
                <span className="block text-[10px] text-muted-foreground font-bold whitespace-nowrap">{weekday(d)}{n ? ` 📍${n}` : ''}</span>
              </button>
            );
          })}
        </div>
        <p className="text-[11px] text-muted-foreground px-1">
          {(wish.days || []).length > 0 && '🟡 = 你想去的日子 · '}{best ? `${md(best)} 附近已经排了 ${near(best)} 个点，顺路 👍` : '📍 = 那天附近 1.5 km 内已经排了几个点'}
        </p>
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1 text-xs font-bold">
          {[[false, '📝 还没预约'], [true, '✅ 已经预约了']].map(([v, l]) => (
            <button key={l} onClick={() => setBooked(v)} className={`rounded-lg py-2 ${booked === v ? 'bg-card shadow text-foreground' : 'text-muted-foreground'}`}>{l}</button>
          ))}
        </div>
        <div className="rounded-2xl border border-border bg-card divide-y divide-border overflow-hidden">
          <Row label={booked ? '预约时间' : '大概几点'}><input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="rounded-lg bg-muted px-2 py-1 text-sm font-bold" aria-label="时间" /></Row>
          <Row label="要多久">
            <div className="flex gap-1">{STAYS.map((m) => <Chip key={m} active={stay === m} onClick={() => setStay(m)} className="py-1 px-2 text-[11px]">{fmtMin(m)}</Chip>)}</div>
          </Row>
          {booked && <Row label="预约号"><input value={ref} onChange={(e) => setRef(e.target.value)} className={field} placeholder="选填" aria-label="预约号" /></Row>}
        </div>
        <p className="text-[11px] text-muted-foreground px-1 leading-relaxed">
          {booked ? <>✅ 行程里变成 <b>固定 {time || '时间'}</b>，其他点会绕着它排。</> : <>📝 先放进那天，总览「待办」会提醒「预约 {cand.name}」，约好按「约好了」就变固定时间。</>}
          <br />店会存进攻略库「体验」，其他候选店留着，随时可以换。
        </p>
      </div>
    </Sheet>
  );
}

/** Mark a chosen wish as booked: fixed time in the plan. Returns false if it needs a time first. */
export function markWishBooked(w) {
  if (!w.time || !w.saveId) return false;
  actions.updateSave(w.saveId, { planTime: encodeFixed(w.time) });
  actions.updateWish(w.id, { booked: true });
  return true;
}

/** Undo 选这家: off the plan (the place stays in 攻略库). */
const unchoose = (w) => {
  if (w.saveId) actions.removeFromPlan(w.saveId);
  actions.updateWish(w.id, { chosenId: null, saveId: null, booked: false, day: '', time: '', ref: '' });
};

/** One wish: type, candidates to compare, wanted days. */
function WishSheet({ open, wish, onClose, state, trip, onChoose }) {
  const isNew = !wish;
  const [d, setD] = useState(null);
  const [cand, setCand] = useState(null); // { c, focus } being edited
  const [picking, setPicking] = useState('');
  useEffect(() => { if (open) setD(wish ? { ...wish } : { title: '', type: 'hair', note: '', days: [], region: trip.regions[0] || '', forWhom: '', candidates: [] }); }, [open, wish?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Live wish (choose / book changes it underneath).
  const live = wish ? state.wishes.find((x) => x.id === wish.id) || wish : null;
  if (!open || !d) return <Sheet open={false} onClose={onClose} />;
  const set = (p) => setD((x) => ({ ...x, ...p }));
  const t = wishType(d.type);
  const hotel = tripHotel(state, trip);
  const days = tripDates(trip);
  const persist = (patch = {}) => {
    const row = { ...d, ...patch, title: (d.title || '').trim() || t.label };
    const { chosenId, saveId, day, time, stay, booked, ref, ...rest } = row; // eslint-disable-line no-unused-vars
    if (live) actions.updateWish(live.id, rest);
    return row;
  };
  const putCand = (c) => {
    const list = d.candidates.some((x) => x.id === c.id) ? d.candidates.map((x) => (x.id === c.id ? c : x)) : [...d.candidates, c];
    set({ candidates: list });
    if (live) actions.updateWish(live.id, { candidates: list });
  };
  const dropCand = (id) => {
    if (live?.chosenId === id) unchoose(live);
    const list = d.candidates.filter((x) => x.id !== id);
    set({ candidates: list });
    if (live) actions.updateWish(live.id, { candidates: list });
  };
  const close = () => { if (live) persist(); onClose(); };
  const create = () => {
    const row = persist();
    actions.addWish(trip.id, row);
    toast.success(`已加：${row.title}`);
    onClose();
  };
  const choose = (c) => {
    const row = persist();
    onChoose(live ? live.id : actions.addWish(trip.id, row), c.id);
    onClose();
  };

  return (
    <Sheet open onClose={close} title={`${t.emoji} ${isNew ? '加一件想做的事' : d.title || t.label}`}
      footer={
        isNew ? <PrimaryButton onClick={create}>加进「要做」</PrimaryButton> : (
          <button onClick={() => { if (window.confirm('删掉这件想做的事？（排进行程的店会留在攻略库）')) { if (live.saveId) actions.removeFromPlan(live.saveId); actions.deleteWish(live.id); onClose(); } }}
            className="w-full py-2 text-sm font-semibold text-muted-foreground hover:text-destructive flex items-center justify-center gap-1.5"><Trash2 className="w-4 h-4" />删除</button>
        )
      }>
      <div className="space-y-3 pb-2">
        <Label>类型</Label>
        <div className="flex flex-wrap gap-1.5">
          {WISH_TYPES.map((x) => <Chip key={x.id} active={d.type === x.id} onClick={() => set({ type: x.id, title: !d.title || WISH_TYPES.some((y) => y.label === d.title) ? (x.id === 'other' ? '' : x.label) : d.title })} className="py-1 text-[12px]">{x.emoji} {x.label}</Chip>)}
        </div>
        <div className="rounded-2xl border border-border bg-card divide-y divide-border overflow-hidden">
          <Row label="想做什么"><input value={d.title} onChange={(e) => set({ title: e.target.value })} className={field} placeholder={`例：${t.id === 'other' ? '做香水、拍证件照' : `${t.label}`}`} aria-label="想做什么" /></Row>
          <Row label="谁要做"><input value={d.forWhom} onChange={(e) => set({ forWhom: e.target.value })} className={field} placeholder="例：我、小美" aria-label="谁要做" /></Row>
          {trip.regions.length > 1 && (
            <Row label="在哪个城市"><div className="flex gap-1">{trip.regions.map((r) => <Chip key={r} active={d.region === r} onClick={() => set({ region: r })} className="py-1 px-2 text-[11px]">{r}</Chip>)}</div></Row>
          )}
        </div>

        <Label>候选店（{d.candidates.length}）{d.candidates.length > 1 ? '· 比较完选一家' : ''}</Label>
        {d.candidates.map((c) => {
          const chosen = live?.chosenId === c.id;
          return (
            <div key={c.id} className={`rounded-2xl border p-2.5 flex items-center gap-2.5 ${chosen ? 'border-2 border-primary bg-primary/5' : 'border-border bg-card'}`}>
              <button onClick={() => setCand({ c })} className="flex-1 min-w-0 flex items-center gap-2.5 text-left">
                <Thumb c={c} emoji={t.emoji} />
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-bold truncate">{candName(c)}</span>
                  <span className="block text-[11px] text-muted-foreground line-clamp-2">{candInfo(c, hotel) || '点开加价格、备注、截图'}</span>
                </span>
              </button>
              {linkOf(c.link) && <a href={linkOf(c.link)} target="_blank" rel="noreferrer" aria-label="打开链接" className="rounded-lg bg-primary/10 text-primary px-2 py-1.5 text-[11px] font-bold shrink-0 flex items-center gap-1"><ExternalLink className="w-3.5 h-3.5" />{detectPlatform(c.link) || '链接'}</a>}
              {chosen
                ? <span className="text-[11px] font-bold text-primary shrink-0">✓ 已选</span>
                : <button onClick={() => choose(c)} className={`shrink-0 rounded-full px-3 py-1.5 text-[11px] font-bold ${live?.chosenId ? 'bg-muted text-foreground' : 'bg-primary text-primary-foreground'}`}>{live?.chosenId ? '换成这家' : '选这家'}</button>}
            </div>
          );
        })}
        <Label>＋ 加候选店</Label>
        <div className="grid grid-cols-4 gap-1.5">
          {[['library', '📖', '攻略库'], ['map', '🗺', '搜地图'], ['link', '🔗', '贴链接'], ['photo', '📷', '截图 / 手动']].map(([k, e, l]) => (
            <button key={k} aria-label={l} onClick={() => (k === 'library' || k === 'map' ? setPicking(k) : setCand({ c: { id: uid(), name: '', photos: [] }, focus: k }))}
              className="rounded-xl bg-muted py-2 text-[11px] font-bold text-foreground/80"><span className="block text-base">{e}</span>{l}</button>
          ))}
        </div>

        <Label>想在哪几天（可不填）</Label>
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-5 px-5">
          {days.map((x) => <Chip key={x} active={d.days.includes(x)} onClick={() => set({ days: d.days.includes(x) ? d.days.filter((y) => y !== x) : [...d.days, x].sort() })} className="py-1 text-[11px] shrink-0">{md(x)}</Chip>)}
        </div>
        <input value={d.note} onChange={(e) => set({ note: e.target.value })} className={inputCls} placeholder="备注：想要的发型、预算…" aria-label="备注" />
        {live?.chosenId && (
          <button onClick={() => { unchoose(live); toast('已取消，店还在候选里'); }} className="w-full text-[12px] font-bold text-muted-foreground py-1">取消选店（从行程拿掉）</button>
        )}
      </div>
      <CandSheet open={!!cand} cand={cand?.c} focus={cand?.focus} trip={trip} onClose={() => setCand(null)} onSave={putCand}
        onDelete={cand && d.candidates.some((x) => x.id === cand.c.id) ? () => dropCand(cand.c.id) : null} />
      <LibraryPick open={picking === 'library'} onClose={() => setPicking('')} state={state} trip={trip} taken={d.candidates.map((c) => c.saveId).filter(Boolean)}
        onPick={(s) => putCand(candidateFromSave(s))} />
      <AnchorSheet open={picking === 'map'} onClose={() => setPicking('')} korea={/韩国|首尔|釜山|济州/.test(trip.regions.join(''))} title="搜一家店" meHint="用现在的位置"
        onPick={(p) => { putCand({ id: uid(), name: p.name, address: p.address || '', lat: p.lat, lng: p.lng, link: '', price: '', note: '', photos: [] }); setPicking(''); }} />
    </Sheet>
  );
}

const FILTERS = [['all', '全部'], ['open', '还没选店'], ['chosen', '还没预约'], ['booked', '搞定了']];

export default function Wishes({ state, trip, openBook }) {
  const [filter, setFilter] = useState('all');
  const [edit, setEdit] = useState(null); // 'new' | wish id
  const [choosing, setChoosing] = useState(null); // { wishId, candId }
  const me = state.user?.id || 'local';
  const all = ofTrip(state.wishes || [], trip).filter((x) => x.forAll || x.ownerId === me);
  const shown = all.filter((w) => {
    const s = wishStatus(w).id;
    return filter === 'all' || s === filter || (filter === 'open' && s === 'idea');
  });
  // Deep link from 待办 「约好了」 when no time is known yet.
  useEffect(() => {
    const w = openBook && all.find((x) => x.id === openBook);
    if (w?.chosenId) setChoosing({ wishId: w.id, candId: w.chosenId, book: true });
  }, [openBook]); // eslint-disable-line react-hooks/exhaustive-deps
  const chWish = choosing && all.find((x) => x.id === choosing.wishId);
  const chCand = chWish?.candidates.find((c) => c.id === choosing.candId);
  // Places already in 攻略库 that look like 要做 (saved before this list existed, or added by hand).
  const taken = new Set(ofTrip(state.wishes || [], trip).flatMap((w) => w.candidates.map((c) => c.saveId)));
  const found = ofTrip(state.saves, trip).filter((s) => !taken.has(s.id) && s.verdict !== 'avoid' && !s.noWish && s.platform !== '我的安排' && detectWishType(s));
  const importFound = () => {
    found.forEach((s) => addSaveAsWish(getState(), actions, trip, s));
    toast.success(`加进了 ${found.length} 家候选店`);
  };
  const book = (w) => { if (!markWishBooked(w)) setChoosing({ wishId: w.id, candId: w.chosenId, book: true }); else toast.success('已预约，行程里变成固定时间'); };

  return (
    <div className="space-y-3">
      {state.wishMissing && <p className="text-xs text-amber-600 rounded-xl bg-amber-50 dark:bg-amber-500/10 p-2.5">🛠️ 请先在 Supabase 跑一次 <b>migrations/007_shopping.sql</b>，「要做」才能存。</p>}
      {found.length > 0 && (
        <div className="rounded-2xl border border-violet-200 bg-violet-50 dark:bg-violet-500/10 dark:border-violet-500/30 p-3">
          <p className="text-[13px] font-bold">📖 攻略库里有 {found.length} 个像「要做」的地点</p>
          <p className="text-[11px] text-muted-foreground mt-0.5 truncate">{found.map((s) => `${wishType(detectWishType(s)).emoji} ${s.title}`).join('、')}</p>
          <button onClick={importFound} className="mt-2 rounded-lg bg-violet-600 text-white text-[12px] font-bold px-3 py-1.5">全部加进来当候选店</button>
        </div>
      )}
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
        {FILTERS.map(([v, l]) => <Chip key={v} active={filter === v} onClick={() => setFilter(v)} className="shrink-0">{l}</Chip>)}
      </div>
      <button onClick={() => setEdit('new')} className="w-full rounded-2xl border-2 border-dashed border-primary/50 py-3 text-sm font-bold text-primary flex items-center justify-center gap-1.5">
        <Plus className="w-4 h-4" /> 加一件想做的事（美容 / 理发 / 汗蒸…）
      </button>
      {!all.length ? (
        <Empty emoji="💆" title="还没有想做的事">
          <p>想预约的美容、理发、汗蒸、按摩、体验课记在这里。找到好几家店就都放进候选，比较完「选这家」排进行程。用链接收集的这类攻略也会自动出现在这里。</p>
        </Empty>
      ) : !shown.length ? <Empty emoji="🎉" title="这里没有" /> : shown.map((w) => {
        const t = wishType(w.type);
        const st = wishStatus(w);
        const ch = w.candidates.find((c) => c.id === w.chosenId);
        return (
          <div key={w.id} className="rounded-2xl border border-border bg-card p-3">
            <button onClick={() => setEdit(w.id)} className="w-full text-left">
              <span className="flex items-center gap-2">
                <span className={`w-8 h-8 rounded-xl flex items-center justify-center text-base shrink-0 ${t.bg}`}>{t.emoji}</span>
                <span className="flex-1 min-w-0 text-[15px] font-extrabold truncate">{w.title || t.label}</span>
                <span className={`text-[10px] font-bold rounded-full px-2 py-0.5 shrink-0 ${st.cls}`}>{st.label}</span>
              </span>
              <span className="block text-[11px] text-muted-foreground mt-1">
                {ch ? <>✓ 选了 <b className="text-foreground">{candName(ch)}</b> · {md(w.day)}{w.time ? ` ${w.time}` : ''}{w.booked ? ' 固定' : ''}{w.ref ? ` · 预约号 ${w.ref}` : ''}</>
                  : [w.region && trip.regions.length > 1 && `想在 ${w.region}`, w.days.length && w.days.map(md).join('、'), w.forWhom, w.note].filter(Boolean).join(' · ') || (w.candidates.length ? '' : '只是想法，先记着')}
              </span>
              {w.candidates.length > 0 && !w.booked && (
                <span className="flex flex-wrap gap-1 mt-1.5">
                  {w.candidates.map((c) => <span key={c.id} className={`text-[10.5px] font-bold rounded-lg px-1.5 py-0.5 ${c.id === w.chosenId ? 'bg-foreground text-background' : 'bg-muted'}`}>{candName(c)}{c.price ? ` ${c.price}` : ''}</span>)}
                </span>
              )}
            </button>
            {st.id !== 'booked' && (
              <div className="flex gap-1.5 mt-2">
                {st.id === 'chosen' && <button onClick={() => book(w)} className="rounded-lg bg-amber-500 text-white text-[11px] font-bold px-2.5 py-1.5">✓ 约好了</button>}
                {st.id === 'chosen' && w.candidates.length > 1 && <button onClick={() => setEdit(w.id)} className="rounded-lg bg-muted text-[11px] font-bold px-2.5 py-1.5">换一家</button>}
                {st.id === 'open' && <button onClick={() => setEdit(w.id)} className="rounded-lg bg-primary text-primary-foreground text-[11px] font-bold px-2.5 py-1.5">{w.candidates.length > 1 ? `比较 ${w.candidates.length} 家 →` : '选店 →'}</button>}
                {st.id === 'idea' && <button onClick={() => setEdit(w.id)} className="rounded-lg bg-muted text-[11px] font-bold px-2.5 py-1.5">＋ 找候选店</button>}
              </div>
            )}
          </div>
        );
      })}
      <WishSheet open={!!edit} wish={edit && edit !== 'new' ? all.find((x) => x.id === edit) : null} onClose={() => setEdit(null)} state={state} trip={trip}
        onChoose={(wishId, candId) => setChoosing({ wishId, candId })} />
      <ChooseSheet open={!!chCand} wish={chWish} cand={chCand} book={choosing?.book} state={state} trip={trip} onClose={() => setChoosing(null)} />
    </div>
  );
}
