import { uid } from './store';

/*
 * 💆 想做的事 / 预约: beauty, hair, spa… Each wish has candidate shops; the
 * chosen one becomes a 攻略库 place on a day of the plan (fixed time once booked).
 */

export const WISH_TYPES = [
  { id: 'beauty', emoji: '✨', label: '美容', bg: 'bg-violet-100 dark:bg-violet-500/20', re: /皮肤管理|美容|护肤|医美|水光|美甲|睫毛|facial|에스테틱|피부|네일|nail/i },
  { id: 'hair', emoji: '💇', label: '理发', bg: 'bg-pink-100 dark:bg-pink-500/20', re: /理发|剪发|烫发|染发|发型|头皮|美发|hair|헤어|미용실/i },
  { id: 'massage', emoji: '💆', label: '按摩', bg: 'bg-emerald-100 dark:bg-emerald-500/20', re: /按摩|足疗|推拿|马杀鸡|massage|마사지/i },
  { id: 'spa', emoji: '♨️', label: '汗蒸·三温暖', bg: 'bg-red-100 dark:bg-red-500/20', re: /汗蒸|桑拿|三温暖|搓澡|찜질|사우나|sauna|\bspa\b|스파/i },
  { id: 'class', emoji: '🎨', label: '体验课', bg: 'bg-sky-100 dark:bg-sky-500/20', re: /体验课|课程|DIY|工作坊|workshop|调香|做香水|烘焙课|料理课|陶艺|원데이/i },
  { id: 'other', emoji: '📌', label: '其他', bg: 'bg-muted', re: null },
];
export const wishType = (id) => WISH_TYPES.find((t) => t.id === id) || WISH_TYPES.at(-1);

/** Which kind of 要做 a 攻略库 place looks like (美容 / 理发 / 汗蒸…), or '' if it's not one. */
export function detectWishType(save) {
  const text = `${save.title || ''} ${save.nameLocal || ''} ${save.subtype || ''}`;
  if (save.subtype === '汗蒸SPA') return 'spa';
  return WISH_TYPES.find((t) => t.re && t.re.test(text))?.id || '';
}

export const candidateFromSave = (s) => ({
  id: uid(), name: s.title, address: s.address || '', lat: s.lat ?? null, lng: s.lng ?? null,
  link: s.url || '', price: '', note: s.note || '', photos: [], saveId: s.id,
});

/** Status of a wish, for its colour and the filters. */
export function wishStatus(w) {
  if (w.booked && w.chosenId) return { id: 'booked', label: '已预约', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200' };
  if (w.chosenId) return { id: 'chosen', label: '还没预约', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200' };
  if (w.candidates.length) return { id: 'open', label: '还没选店', cls: 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-200' };
  return { id: 'idea', label: '还没找店', cls: 'bg-muted text-muted-foreground' };
}

/** The not-yet-decided wish of this type a new candidate shop should join, if any. */
export const openWishOfType = (wishes, tripId, type) =>
  wishes.find((w) => w.tripId === tripId && w.type === type && !w.chosenId);

/**
 * Put a 攻略库 place into 要做: as one more candidate of the open wish of its
 * type (3 hair salons → one 「理发」 to compare), or as a new wish.
 * Returns the wish id, or null if it's already a candidate somewhere.
 */
export function addSaveAsWish(state, actions, trip, save, type = detectWishType(save) || 'other') {
  const wishes = state.wishes || [];
  if (wishes.some((w) => w.tripId === trip.id && w.candidates.some((c) => c.saveId === save.id))) return null;
  const open = openWishOfType(wishes, trip.id, type);
  if (open && type !== 'other') {
    actions.updateWish(open.id, { candidates: [...open.candidates, candidateFromSave(save)] });
    return open.id;
  }
  return actions.addWish(trip.id, { title: type === 'other' ? save.title : wishType(type).label, type, region: save.region || '', candidates: [candidateFromSave(save)] });
}
