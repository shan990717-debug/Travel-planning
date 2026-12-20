import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ImagePlus, Link2, Mail, X, Loader2, ExternalLink, ChevronDown } from 'lucide-react';
import { toast } from 'sonner';
import { uid } from '../lib/store';
import { uploadImage, imageUrl, removeFile } from '../lib/files';
import { inputCls } from './ui';

/*
 * 订单附件: QR codes / screenshots (stored in the trip's private bucket),
 * links that open the airline / booking app, and pasted confirmation emails.
 */

const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

function Img({ a, className, onClick }) {
  const [src, setSrc] = useState(a.url && !a.path ? a.url : '');
  useEffect(() => { let on = true; imageUrl(a).then((u) => on && setSrc(u)); return () => { on = false; }; }, [a.path, a.url]); // eslint-disable-line react-hooks/exhaustive-deps
  return src ? <img src={src} alt={a.title || '附件'} referrerPolicy="no-referrer" className={className} onClick={onClick} />
    : <div className={`${className} bg-muted flex items-center justify-center`}><Loader2 className="w-4 h-4 animate-spin text-muted-foreground" /></div>;
}

/** Full screen on white, so a QR code can be scanned at the counter. */
function Viewer({ a, onClose }) {
  if (!a) return null;
  return createPortal(
    <div className="fixed inset-0 z-[60] bg-white flex flex-col" onClick={onClose}>
      <div className="flex items-center justify-between px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-2 text-black">
        <span className="text-sm font-bold">{a.title || '附件'}</span>
        <button aria-label="关闭" className="w-9 h-9 rounded-full bg-black/5 flex items-center justify-center"><X className="w-5 h-5" /></button>
      </div>
      <div className="flex-1 flex items-center justify-center p-4"><Img a={a} className="max-w-full max-h-full object-contain" /></div>
      <p className="text-center text-xs text-black/50 pb-[max(1rem,env(safe-area-inset-bottom))]">扫码前把手机亮度调高 · 点一下关闭</p>
    </div>,
    document.body,
  );
}

/** Show attachments; with onChange they can be added and removed. */
export default function Attachments({ list = [], onChange, tripId, compact, imagesOnly }) {
  const [view, setView] = useState(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(''); // 'link' | 'email'
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [open, setOpen] = useState(null);
  const file = useRef(null);
  const images = list.filter((a) => a.type === 'image');
  const links = list.filter((a) => a.type === 'link');
  const emails = list.filter((a) => a.type === 'email');
  const edit = !!onChange;

  const addImages = async (files) => {
    setBusy(true);
    try {
      const out = [];
      for (const f of [...files].slice(0, 6)) out.push(await uploadImage(tripId, f, ''));
      onChange([...list, ...out]);
    } catch (e) { toast.error(e.message); }
    setBusy(false);
  };
  const addLink = () => {
    const u = url.trim();
    if (!/^https?:\/\//i.test(u)) { toast('链接要以 http 开头'); return; }
    onChange([...list, { id: uid(), type: 'link', url: u, title: title.trim() || host(u), addedAt: Date.now() }]);
    setUrl(''); setTitle(''); setAdding('');
  };
  const addEmail = () => {
    if (!text.trim()) return;
    onChange([...list, { id: uid(), type: 'email', text: text.trim().slice(0, 8000), title: title.trim() || '确认邮件', addedAt: Date.now() }]);
    setText(''); setTitle(''); setAdding('');
  };
  const remove = (a) => { removeFile(a).catch(() => {}); onChange(list.filter((x) => x.id !== a.id)); };

  if (!edit && !list.length) return null;
  return (
    <div className="space-y-2">
      {(images.length > 0 || edit) && (
        <div className="flex gap-2 flex-wrap">
          {images.map((a) => (
            <div key={a.id} className="relative">
              <Img a={a} onClick={() => setView(a)} className={`${compact ? 'w-16 h-16' : 'w-24 h-24'} rounded-xl object-cover border border-border cursor-pointer`} />
              {edit && <button onClick={() => remove(a)} aria-label="删掉附件" className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-foreground text-background flex items-center justify-center"><X className="w-3 h-3" /></button>}
            </div>
          ))}
          {edit && (
            <button onClick={() => file.current?.click()} disabled={busy} aria-label="加图片"
              className={`${compact ? 'w-16 h-16' : 'w-24 h-24'} rounded-xl border-[1.5px] border-dashed border-border flex flex-col items-center justify-center gap-1 text-muted-foreground text-[10px] font-bold`}>
              {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <ImagePlus className="w-5 h-5" />}QR / 截图
            </button>
          )}
          <input ref={file} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { addImages(e.target.files || []); e.target.value = ''; }} />
        </div>
      )}
      {links.map((a) => (
        <div key={a.id} className="flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2.5">
          <span className="w-7 h-7 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0"><Link2 className="w-4 h-4" /></span>
          <a href={a.url} target="_blank" rel="noreferrer" className="flex-1 min-w-0">
            <span className="block text-sm font-bold truncate">{a.title}</span>
            <span className="block text-[11px] text-muted-foreground truncate">{host(a.url)}</span>
          </a>
          {edit ? <button onClick={() => remove(a)} aria-label="删掉链接" className="p-1 text-muted-foreground"><X className="w-4 h-4" /></button>
            : <a href={a.url} target="_blank" rel="noreferrer" className="text-xs font-bold text-primary flex items-center gap-0.5">打开<ExternalLink className="w-3 h-3" /></a>}
        </div>
      ))}
      {emails.map((a) => (
        <div key={a.id} className="rounded-xl border border-border bg-card px-3 py-2.5">
          <div className="flex items-center gap-2">
            <Mail className="w-4 h-4 text-muted-foreground shrink-0" />
            <button onClick={() => setOpen(open === a.id ? null : a.id)} className="flex-1 text-left text-sm font-bold flex items-center gap-1">{a.title}<ChevronDown className={`w-3.5 h-3.5 transition ${open === a.id ? 'rotate-180' : ''}`} /></button>
            {edit && <button onClick={() => remove(a)} aria-label="删掉邮件" className="p-1 text-muted-foreground"><X className="w-4 h-4" /></button>}
          </div>
          <p className={`text-[12px] text-muted-foreground mt-1 whitespace-pre-wrap break-words ${open === a.id ? '' : 'line-clamp-2'}`}>{a.text}</p>
        </div>
      ))}
      {edit && !adding && !imagesOnly && (
        <div className="flex gap-2">
          <button onClick={() => setAdding('link')} className="flex-1 rounded-xl border border-dashed border-border py-2 text-xs font-bold text-muted-foreground flex items-center justify-center gap-1"><Link2 className="w-3.5 h-3.5" />贴链接</button>
          <button onClick={() => setAdding('email')} className="flex-1 rounded-xl border border-dashed border-border py-2 text-xs font-bold text-muted-foreground flex items-center justify-center gap-1"><Mail className="w-3.5 h-3.5" />贴邮件</button>
        </div>
      )}
      {adding === 'link' && (
        <div className="rounded-xl border border-border bg-card p-2.5 space-y-2">
          <input value={url} onChange={(e) => setUrl(e.target.value)} className={inputCls} placeholder="https://… 订单页 / 航空公司 / 值机链接" aria-label="链接" />
          <input value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} placeholder="名称（可不填），例：大韩航空值机" aria-label="链接名称" />
          <div className="flex justify-end gap-2"><button onClick={() => setAdding('')} className="text-xs text-muted-foreground px-2">取消</button><button onClick={addLink} className="rounded-lg bg-primary text-primary-foreground px-3 py-1.5 text-xs font-bold">加</button></div>
        </div>
      )}
      {adding === 'email' && (
        <div className="rounded-xl border border-border bg-card p-2.5 space-y-2">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} className={`${inputCls} resize-none`} placeholder="把确认邮件的内容贴在这里" aria-label="邮件内容" />
          <input value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} placeholder="名称（可不填）" aria-label="邮件名称" />
          <div className="flex justify-end gap-2"><button onClick={() => setAdding('')} className="text-xs text-muted-foreground px-2">取消</button><button onClick={addEmail} className="rounded-lg bg-primary text-primary-foreground px-3 py-1.5 text-xs font-bold">加</button></div>
        </div>
      )}
      <Viewer a={view} onClose={() => setView(null)} />
    </div>
  );
}
