import { Alert, Platform } from 'react-native';
import { markDelivered, markReceived, takeOrder } from './api';
import { friendlyError } from './supabase';
import type { Order } from './types';

export type NextAction = { label: string; run: () => Promise<void>; confirm?: string } | null;

// What the worker can do next with this order (the database checks it again).
export function nextAction(o: Order, myId: string): NextAction {
  if (o.status === 'delivered') return null;
  if (!o.taken_by) return { label: '✋ Take this order', run: () => takeOrder(o.id) };
  if (o.taken_by !== myId) return null;
  if (o.status === 'pending') return { label: '📦 Received from factory', run: () => markReceived(o.id), confirm: 'The furniture arrived in the stock?' };
  return { label: '🚚 Packaged & on the truck', run: () => markDelivered(o.id), confirm: 'Packaged and handed to the truck? This finishes the order.' };
}

const ask = (msg: string) =>
  Platform.OS === 'web'
    ? Promise.resolve(window.confirm(msg))
    : new Promise<boolean>((res) =>
        Alert.alert('Are you sure?', msg, [
          { text: 'No', style: 'cancel', onPress: () => res(false) },
          { text: 'Yes', onPress: () => res(true) },
        ]),
      );

export async function doAction(a: NonNullable<NextAction>): Promise<boolean> {
  if (a.confirm && !(await ask(a.confirm))) return false;
  try {
    await a.run();
    return true;
  } catch (e) {
    const m = friendlyError(e);
    if (Platform.OS === 'web') window.alert(m);
    else Alert.alert(m.startsWith('Already taken') ? 'Too late 😅' : 'Could not update', m);
    return false;
  }
}
