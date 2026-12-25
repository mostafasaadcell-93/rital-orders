import { markDelivered, markReceived } from './api';
import { friendlyError } from './supabase';
import type { Order } from './types';
import { ask, say } from '@/lib/dialog';
import { t } from '@/lib/i18n';

// needsDriver: the worker picks the driver (🚚 sheet) and that is the confirmation
export type NextAction = { label: string; run: (driverId?: string) => Promise<void>; confirm?: string; needsDriver?: boolean } | null;

// What the worker can do next with this order (the database checks it again).
// No "take" step: products are switched ON one by one inside the order; when all are ON
// the order is In Stock by itself, then he delivers it.
export function nextAction(o: Order): NextAction {
  if (o.status === 'delivered') return null;
  if (o.status === 'pending') {
    if ((o.items?.length ?? 0) > 0) return null; // the product switches do it
    return { label: t('📦 Received from factory'), run: () => markReceived(o.id), confirm: t('The furniture arrived in the stock?') };
  }
  return { label: t('🚚 Packaged & on the truck'), run: (driverId) => markDelivered(o.id, driverId), needsDriver: true };
}

// "2/4" received
export function receivedCount(o: Order) {
  const items = o.items ?? [];
  return { got: items.filter((i) => !!i.received_at).length, total: items.length, issues: items.filter((i) => !!i.issue).length };
}

export async function doAction(a: NonNullable<NextAction>): Promise<boolean> {
  if (a.confirm && !(await ask(t('Are you sure?'), a.confirm, t('Yes')))) return false;
  try {
    await a.run();
    return true;
  } catch (e) {
    const m = friendlyError(e);
    say(t('Could not update'), m);
    return false;
  }
}
