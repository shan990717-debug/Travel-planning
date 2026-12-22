import React, { useEffect, useMemo, useState } from 'react';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import { Check, Plus, Loader2, Link2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { actions, ofTrip, memberName } from '../lib/store';
import { linkPreview } from '../lib/ai';
import { splitShare, linkOf } from '../lib/parse';
import { imageUrl } from '../lib/files';
import { Sheet, Chip, Empty, PrimaryButton, inputCls } from '../components/ui';
import Attachments from '../components/Attachments';
import Wishes from './Wishes';

/*
 * 购物清单: things to buy, shared with the group — typed by hand, from a
 * screenshot, or from a link (its title and picture are filled in). Tick when
 * bought; group by where to buy.
 */

const EMPTY = { title: '', note: '', link: '', photos: [], place: '', saveId: null, qty: 1, price: '', forWhom: '', forAll: true };

function Thumb({ item }) {
  const [src, setSrc] = useState('');
  const first = (item.photos || [])[0];
  useEffect(() => { let on = true; if (first) imageUrl(first).then((u) => on && setSrc(u)); else setSrc(''); return () => { on = false; }; }, [first?.path, first?.url]); // eslint-disable-line react-hooks/exhaustive-deps
  return src ? <img src={src} alt="" referrerPolicy="no-referrer" className="w-12 h-12 rounded-xl object-cover bg-muted shrink-0" />
    : <span className="w-12 h-12 rounded-xl bg-muted flex items-center justify-center text-xl shrink-0">🛍</span>;
}

const field = 'w-full min-w-0 bg-transparent text-right text-[15px] font-semibold outline-none placeholder:text-muted-foreground/50 placeholder:font-normal';
const Row = ({ label, children }) => <div className="flex items-center gap-3 px-3 py-2 min-h-[44px]"><span className="text-[13px] text-muted-foreground font-semibold w-16 shrink-0">{label}</span><div className="flex-1 min-w-0 flex justify-end">{children}</div></div>;

/** Add or edit one thing to buy. */
function ShopItemSheet({ open, item, onClose, trip, state }) {
  const [d, setD] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setD(item ? { ...EMPTY, ...item } : EMPTY); }, [open, item?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!open) return <Sheet open={false} onClose={onClose} />;
  const set = (p) => setD((x) => ({ ...x, ...p }));
  // Shopping places from 攻略库, to pick where to buy.
  const shops = ofTrip(state.saves, trip).filter((s) => s.category === 'shopping' && s.verdict !== 'avoid').slice(0, 12);

  const pasteLink = (text) => {
    const { url, title } = splitShare(text);
    if (url && text.trim() !== url) set({ link: url, title: d.title || title });
    else set({ link: text });
    if (url && url !== linkOf(d.link)) readLink(url);
  };
  const readLink = async (u) => {
    const url = u || linkOf(d.link);
    if (!url) { if (d.link.trim()) toast('这段文字里找不到链接'); return; }
    setBusy(true);
    const r = await linkPreview(url);
    setBusy(false);
    if (!r.title && !r.image) { toast(d.title ? '链接存好了（这个平台读不到图片，可以自己加截图）' : '读不到这个链接的资料，可以自己填名称或加截图'); return; }
    setD((x) => ({
      ...x,
      title: x.title || r.title,
      photos: r.image && !x.photos.length ? [{ id: `${Date.now()}`, type: 'image', url: r.image, title: '链接图片', addedAt: Date.now() }] : x.photos,
    }));
  };
  const save = () => {
    if (!d.title.trim() && !d.link.trim() && !d.photos.length) return;
    const row = { ...d, link: linkOf(d.link) || d.link, title: d.title.trim() || (d.link ? '链接里的商品' : '截图里的商品') };
    if (item) actions.updateShopItem(item.id, row); else { actions.addShopItem(trip.id, row); toast.success(`已加进清单：${row.title}`); }
    onClose();
  };

  return (
    <Sheet open onClose={onClose} title={item ? '清单里的这一样' : '加进购物清单'}
      footer={
        <div className="space-y-2">
          <PrimaryButton onClick={save} disabled={!d.title.trim() && !d.link.trim() && !d.photos.length}>{item ? '存好' : '加进清单'}</PrimaryButton>
          {item && <button onClick={() => { if (window.confirm('从清单删掉？')) { actions.deleteShopItem(item.id); onClose(); } }} className="w-full py-2 text-sm font-semibold text-muted-foreground hover:text-destructive flex items-center justify-center gap-1.5"><Trash2 className="w-4 h-4" />删除</button>}
        </div>
      }>
      <div className="space-y-3 pb-2">
        <div className="space-y-1">
          <p className="text-[11px] font-bold text-muted-foreground px-1">链接（网店、小红书…，整段分享文字也可以直接贴）</p>
          <div className="flex gap-2">
            <input value={d.link} onChange={(e) => pasteLink(e.target.value)} className={`${inputCls} py-2`} placeholder="https://…" aria-label="链接" />
            <button onClick={() => readLink()} disabled={busy || !d.link.trim()} className="shrink-0 rounded-xl bg-primary/10 text-primary px-3 text-xs font-bold disabled:opacity-40 flex items-center gap-1">
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />}读取
            </button>
          </div>
          {linkOf(d.link) && <a href={linkOf(d.link)} target="_blank" rel="noreferrer" className="block text-center rounded-xl bg-primary/10 text-primary py-2 text-sm font-bold">↗ 打开链接</a>}
        </div>
        <div className="rounded-2xl border border-border bg-card divide-y divide-border overflow-hidden">
          <Row label="名称"><input value={d.title} onChange={(e) => set({ title: e.target.value })} className={field} placeholder="例：COSRX 面膜、Gentle Monster 墨镜" aria-label="名称" /></Row>
          <Row label="数量"><input value={d.qty} onChange={(e) => set({ qty: e.target.value.replace(/\D/g, '') || '' })} inputMode="numeric" className={field} aria-label="数量" /></Row>
          <Row label="预算"><input value={d.price} onChange={(e) => set({ price: e.target.value })} className={field} placeholder="例：₩15,000" aria-label="预算" /></Row>
          <Row label="帮谁买"><input value={d.forWhom} onChange={(e) => set({ forWhom: e.target.value })} className={field} placeholder="例：妈妈、自己" aria-label="帮谁买" /></Row>
          <Row label="在哪买"><input value={d.place} onChange={(e) => set({ place: e.target.value, saveId: null })} className={field} placeholder="例：明洞 Olive Young" aria-label="在哪买" /></Row>
        </div>
        {shops.length > 0 && (
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-5 px-5">
            {shops.map((s) => <Chip key={s.id} active={d.saveId === s.id} onClick={() => set({ place: s.title, saveId: s.id })} className="py-1 text-[11px]">🛍 {s.title.slice(0, 14)}</Chip>)}
          </div>
        )}
        <input value={d.note} onChange={(e) => set({ note: e.target.value })} className={inputCls} placeholder="备注：颜色、尺寸、型号…" aria-label="备注" />
        <div className="space-y-1">
          <p className="text-[11px] font-bold text-muted-foreground px-1">📷 截图 / 照片</p>
          <Attachments list={(d.photos || []).filter((a) => a.type === 'image')} onChange={(photos) => set({ photos })} tripId={trip.id} compact imagesOnly />
        </div>
        <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-muted p-1 text-xs font-bold">
          {[[true, '👥 大家都看得到'], [false, '🙋 我自己的']].map(([v, label]) => (
            <button key={label} onClick={() => set({ forAll: v })} className={`rounded-lg py-1.5 ${d.forAll === v ? 'bg-card shadow text-foreground' : 'text-muted-foreground'}`}>{label}</button>
          ))}
        </div>
      </div>
    </Sheet>
  );
}

/** 清单: 🛍 要买 / 💆 要做. */
export default function Shopping() {
  const { state, trip } = useOutletContext();
  const [params, setParams] = useSearchParams();
  const seg = params.get('seg') === 'do' ? 'do' : 'buy';
  const me = state.user?.id || 'local';
  const buyN = ofTrip(state.shopItems || [], trip).filter((x) => (x.forAll || x.ownerId === me) && !x.bought).length;
  const doN = ofTrip(state.wishes || [], trip).filter((x) => (x.forAll || x.ownerId === me) && !(x.booked && x.chosenId)).length;
  return (
    <div className="pt-3 px-4 space-y-3 pb-4">
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1 text-sm font-extrabold">
        {[['buy', `🛍 要买${buyN ? ` ${buyN}` : ''}`], ['do', `💆 要做${doN ? ` ${doN}` : ''}`]].map(([v, l]) => (
          <button key={v} onClick={() => setParams(v === 'do' ? { seg: 'do' } : {}, { replace: true })} className={`rounded-lg py-1.5 ${seg === v ? 'bg-card shadow text-foreground' : 'text-muted-foreground'}`}>{l}</button>
        ))}
      </div>
      {seg === 'do' ? <Wishes state={state} trip={trip} openBook={params.get('book')} /> : <BuyList state={state} trip={trip} />}
    </div>
  );
}

function BuyList({ state, trip }) {
  const me = state.user?.id || 'local';
  const [filter, setFilter] = useState('todo');
  const [group, setGroup] = useState(true);
  const [edit, setEdit] = useState(null); // 'new' | item id
  const all = ofTrip(state.shopItems || [], trip).filter((x) => x.forAll || x.ownerId === me);
  const shown = all.filter((x) => (filter === 'todo' ? !x.bought : filter === 'done' ? x.bought : true));
  const groups = useMemo(() => {
    if (!group) return [['', shown]];
    const m = new Map();
    shown.forEach((x) => { const k = x.place || '还没决定在哪买'; if (!m.has(k)) m.set(k, []); m.get(k).push(x); });
    return [...m.entries()].sort((a, b) => (a[0] === '还没决定在哪买') - (b[0] === '还没决定在哪买'));
  }, [shown, group]);

  return (
    <div className="space-y-3">
      {state.shopMissing && <p className="text-xs text-amber-600 rounded-xl bg-amber-50 dark:bg-amber-500/10 p-2.5">🛠️ 请先在 Supabase 跑一次 <b>migrations/007_shopping.sql</b>，清单才能存。</p>}
      <div className="flex items-center gap-1.5">
        {[['todo', `还没买 ${all.filter((x) => !x.bought).length}`], ['done', `已买 ${all.filter((x) => x.bought).length}`], ['all', '全部']].map(([v, l]) => <Chip key={v} active={filter === v} onClick={() => setFilter(v)}>{l}</Chip>)}
        <button onClick={() => setGroup(!group)} className="ml-auto text-[11px] font-bold text-muted-foreground">{group ? '按在哪买分 ✓' : '按在哪买分'}</button>
      </div>
      <button onClick={() => setEdit('new')} className="w-full rounded-2xl border-2 border-dashed border-primary/50 py-3 text-sm font-bold text-primary flex items-center justify-center gap-1.5">
        <Plus className="w-4 h-4" /> 加一样（手动 / 截图 / 链接）
      </button>
      {!all.length ? (
        <Empty emoji="🛍" title="购物清单是空的"><p>想买的东西记在这里：打名字、放截图，或贴网店 / 小红书链接。到了当地按「在哪买」一家一家打勾。</p></Empty>
      ) : !shown.length ? <Empty emoji="🎉" title={filter === 'todo' ? '都买好了' : '还没有'} /> : groups.map(([k, items]) => (
        <section key={k || 'all'} className="space-y-1.5">
          {k && <h3 className="text-xs font-extrabold text-muted-foreground px-1">📍 {k} · {items.length}</h3>}
          {items.map((x) => (
            <div key={x.id} className={`rounded-2xl border border-border bg-card p-2.5 flex items-center gap-3 ${x.bought ? 'opacity-60' : ''}`}>
              <button onClick={() => actions.toggleBought(x.id)} aria-label={x.bought ? '取消已买' : '买到了'}
                className={`w-7 h-7 rounded-full border-2 flex items-center justify-center shrink-0 ${x.bought ? 'bg-primary border-primary text-primary-foreground' : 'border-muted-foreground/40'}`}>
                {x.bought && <Check className="w-4 h-4" />}
              </button>
              <button onClick={() => setEdit(x.id)} className="flex-1 min-w-0 flex items-center gap-3 text-left">
                <Thumb item={x} />
                <span className="flex-1 min-w-0">
                  <span className={`block text-sm font-bold truncate ${x.bought ? 'line-through' : ''}`}>{x.title}{x.qty > 1 ? ` × ${x.qty}` : ''}</span>
                  <span className="block text-[11px] text-muted-foreground truncate">
                    {[x.price, x.forWhom && `给${x.forWhom}`, x.note, !x.forAll && '我自己的', x.bought && x.boughtBy && x.boughtBy !== me && `${memberName(state, trip.id, x.boughtBy) || '旅伴'} 买了`].filter(Boolean).join(' · ') || (x.link ? '有链接' : '')}
                  </span>
                </span>
              </button>
              {linkOf(x.link) && <a href={linkOf(x.link)} target="_blank" rel="noreferrer" aria-label="打开链接" className="w-8 h-8 rounded-lg bg-muted flex items-center justify-center shrink-0 text-muted-foreground"><Link2 className="w-4 h-4" /></a>}
            </div>
          ))}
        </section>
      ))}
      <ShopItemSheet open={!!edit} item={edit && edit !== 'new' ? all.find((x) => x.id === edit) : null} onClose={() => setEdit(null)} trip={trip} state={state} />
    </div>
  );
}
