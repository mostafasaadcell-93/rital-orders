import type { DraftOrder, Order, OrderPrivate } from './types';
import { productsTotal } from './format';

// Server order -> editable form
export function orderToDraft(o: Order, p: OrderPrivate | null): DraftOrder {
  const s = (v: number | null | undefined) => (v ? String(v) : '');
  return {
    id: o.id,
    isNew: false,
    branch_id: o.branch_id,
    client_name: o.client_name,
    client_phone: p?.client_phone ?? '',
    client_phone2: p?.client_phone2 ?? '',
    client_address: p?.client_address ?? '',
    title: o.title,
    notes: o.notes ?? '',
    owner_notes: p?.owner_notes ?? '',
    delivery_date: o.delivery_date ?? '',
    factory_date: o.factory_date ?? '',
    payment_method: p?.payment_method ?? '',
    total: p ? s(productsTotal(p, o.items ?? [])) : '',
    discount: s(p?.discount),
    delivery_fee: s(p?.delivery_fee),
    deposit: s(p?.deposit),
    items: (o.items ?? []).map((it) => ({
      id: it.id,
      name: it.name,
      code: it.code ?? '',
      color: it.color ?? '',
      dimensions: it.dimensions ?? '',
      custom_notes: it.custom_notes ?? '',
      qty: String(it.qty),
      factory_id: it.factory_id ?? '',
      photos: it.photos.map((path) => ({ path })),
    })),
    removedPhotos: [],
  };
}

export function readAutosave(key: string): DraftOrder | null {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as DraftOrder) : null;
  } catch {
    return null;
  }
}

// The order's list title, built from the items (no separate "description" field):
// first line of each item name, e.g. "Salon Perla + Coffee table".
export function titleFromItems(items: { name: string }[]): string {
  const names = items.map((i) => i.name.split('\n')[0].trim()).filter(Boolean);
  const t = names.join(' + ') || 'Order';
  return t.length > 90 ? t.slice(0, 87).trimEnd() + '…' : t;
}
