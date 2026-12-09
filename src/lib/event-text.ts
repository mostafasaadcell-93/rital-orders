// One place for how a history line reads (order history, Activity page, live banners).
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
};

export function eventText(e: Pick<OrderEvent, 'kind' | 'item' | 'note'>) {
  const t = BASE[e.kind] ?? { icon: '•', label: e.kind };
  const product = e.item?.name ? e.item.name.split('\n')[0] : e.kind.startsWith('item_') ? 'a removed product' : null;
  return {
    icon: t.icon,
    label: product ? `${t.label}: ${product}` : t.label,
    note: e.kind === 'item_issue' && e.note ? e.note : null, // the worker's message
  };
}
