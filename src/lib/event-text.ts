// One place for how a history line reads (order history, Activity page, live banners).
import { t } from './i18n';
import type { OrderEvent } from './types';

const BASE: Record<string, { icon: string; label: string }> = {
  created: { icon: '🆕', label: 'Order created' },
  taken: { icon: '👷', label: 'Taken' },
  released: { icon: '↩️', label: 'Freed (no worker)' },
  pending: { icon: '🟡', label: 'Back to Pending' },
  in_stock: { icon: '📦', label: 'All products received, in stock' },
  delivered: { icon: '✅', label: 'Delivered' },
  edited: { icon: '✏️', label: 'Edited' },
  item_received: { icon: '☑️', label: 'Product received' },
  item_unreceived: { icon: '↩️', label: 'Product switched back OFF' },
  item_issue: { icon: '⚠️', label: 'Problem reported' },
  item_issue_fixed: { icon: '👍', label: 'Problem marked fixed' },
  note: { icon: '📝', label: 'Note to the owner' },
  delivery_undone: { icon: '↩️', label: 'Delivery undone' },
  for_driver: { icon: '🚚', label: 'Note for the driver' },
  driver_set: { icon: '🚚', label: 'Driver: {0}' },
  driver_removed: { icon: '🚚', label: 'Driver removed: {0}' },
};

export function eventText(e: Pick<OrderEvent, 'kind' | 'item' | 'note'>) {
  const base = BASE[e.kind] ?? { icon: '•', label: e.kind };
  const product = e.item?.name ? e.item.name.split('\n')[0] : e.kind.startsWith('item_') ? t('a removed product') : null;
  const label = (e.kind === 'driver_set' || e.kind === 'driver_removed') ? t(base.label, [e.note ?? '']) : t(base.label);
  return {
    icon: base.icon,
    label: product ? `${label}: ${product}` : label,
    note: (e.kind === 'item_issue' || e.kind === 'note' || e.kind === 'delivery_undone' || e.kind === 'for_driver') && e.note ? e.note : null, // the worker's message
  };
}
