import { supabase, sharedMode } from './supabase';
import { uid } from './store';

/*
 * 订单附件 files (QR codes, screenshots). Shared mode: Supabase Storage bucket
 * 'trip-files', under <trip id>/…, readable only by the trip's members
 * (migration 006); shown through short-lived signed URLs. Trial mode: kept
 * inline as a data URL.
 */

const BUCKET = 'trip-files';
const signed = new Map(); // path → { url, until }

/** Keep QR codes sharp: PNG stays PNG unless huge; photos go to 2000px JPEG. */
async function prepare(file) {
  if (file.type === 'image/png' && file.size < 3e6) return file;
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((res) => c.toBlob((b) => res(new File([b], 'image.jpg', { type: 'image/jpeg' })), 'image/jpeg', 0.9));
}

const toDataUrl = (f) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(f); });

/** Upload one image; returns an attachment { id, type: 'image', path | url, title }. */
export async function uploadImage(tripId, file, title = '') {
  const f = await prepare(file);
  const id = uid();
  if (!sharedMode) return { id, type: 'image', url: await toDataUrl(f), title, addedAt: Date.now() };
  const path = `${tripId}/${id}.${f.type === 'image/png' ? 'png' : 'jpg'}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, f, { contentType: f.type, upsert: false });
  if (error) throw new Error(/bucket|not found/i.test(error.message) ? '资料库还没更新：请在 Supabase 跑一次 migrations/006_attachments.sql' : `上传失败：${error.message}`);
  return { id, type: 'image', path, title, addedAt: Date.now() };
}

/** A URL the browser can show for an image attachment. */
export async function imageUrl(a) {
  if (!a.path) return a.url || '';
  const hit = signed.get(a.path);
  if (hit && hit.until > Date.now()) return hit.url;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(a.path, 3600);
  if (error) return '';
  signed.set(a.path, { url: data.signedUrl, until: Date.now() + 55 * 60e3 });
  return data.signedUrl;
}

export async function removeFile(a) {
  if (sharedMode && a.path) await supabase.storage.from(BUCKET).remove([a.path]);
}
