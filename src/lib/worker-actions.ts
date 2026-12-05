import { markDelivered, markReceived, takeOrder } from './api';
import { friendlyError } from './supabase';
import type { Order } from './types';
import { ask, say } from '@/lib/dialog';

export type NextAction = { label: string; run: () => Promise<void>; confirm?: string } | null;

// What the worker can do next with this order (the database checks it again).
export function nextAction(o: Order, myId: string): NextAction {
  if (o.status === 'delivered') return null;
  if (!o.taken_by) return { label: '✋ Take this order', run: () => takeOrder(o.id) };
  if (o.taken_by !== myId) return null;
  if (o.status === 'pending') return { label: '📦 Received from factory', run: () => markReceived(o.id), confirm: 'The furniture arrived in the stock?' };
  return { label: '🚚 Packaged & on the truck', run: () => markDelivered(o.id), confirm: 'Packaged and handed to the truck? This finishes the order.' };
}


export async function doAction(a: NonNullable<NextAction>): Promise<boolean> {
  if (a.confirm && !(await ask('Are you sure?', a.confirm, 'Yes'))) return false;
  try {
    await a.run();
    return true;
  } catch (e) {
    const m = friendlyError(e);
    say(m.startsWith('Already taken') ? 'Too late 😅' : 'Could not update', m);
    return false;
  }
}
