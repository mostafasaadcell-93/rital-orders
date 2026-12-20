import 'expo-sqlite/localStorage/install';
import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';
import { t } from './i18n';

// Public values (safe in the app). Fallbacks so a phone update (eas update) never ships without them.
export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://syobaadjnsuqpydrjudr.supabase.co';
// Accept either name: the new "publishable" key or the legacy "anon" key both work here.
const SUPABASE_KEY =
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
  'sb_publishable_ED_5fR-WeokTWnX7mq54yQ_Yw3XHVLW';
export const isConfigured = !!SUPABASE_URL && !!SUPABASE_KEY;

export const supabase = createClient(SUPABASE_URL || 'https://not-configured.supabase.co', SUPABASE_KEY || 'missing', {
  auth: {
    storage: localStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}

// Workers type a username; Supabase needs an email. Same rule as the edge function.
export const WORKER_DOMAIN = 'workers.ritalorders.app';
export const workerEmail = (username: string) => `${username.trim().toLowerCase()}@${WORKER_DOMAIN}`;

// Turn database errors into words a worker understands
export function friendlyError(e: unknown): string {
  const msg = (e as { message?: string })?.message ?? String(e);
  if (msg.includes('ALREADY_TAKEN:')) return t('Already taken by {0}. Pick another order.', [msg.split('ALREADY_TAKEN:')[1].trim()]);
  if (msg.includes('NOT_YOURS_OR_WRONG_STEP')) return t('This order changed. Pull down to refresh.');
  if (msg.includes('ALREADY_DELIVERED')) return t('This order is already delivered.');
  if (msg.includes('NOT_ALL_RECEIVED')) return t('Switch ON every product first.');
  if (msg.includes('EMPTY_MESSAGE')) return t('Write what the problem is.');
  if (/set_item_received|report_item_issue|clear_item_issue/.test(msg) && /function|schema cache/i.test(msg))
    return t('The database needs the latest update (0008). Ask the owner to run it in Supabase.');
  if (msg.includes('SAME_BRANCH')) return t('The order is already in this branch.');
  if (msg.includes('ALREADY_RESTORED')) return t('This order was already restored.');
  if (msg.includes('ORDER_NO_TAKEN')) return t('Another order already uses this number.');
  if (msg.includes('CHOOSE_GALLERY')) return t('Choose which gallery.');
  if (msg.includes('CHOOSE_BRANCH')) return t('Choose the branch these products are for.');
  if (msg.includes('CHOOSE_FACTORY')) return t('Choose the factory it came from.');
  if (msg.includes('NO_PRODUCTS')) return t('Add at least one product.');
  if (msg.includes('PRODUCT_NAME_MISSING')) return t('Every product needs a name.');
  if (msg.includes('CHOOSE_PAYER')) return t('Choose who paid for these products.');
  if (msg.includes('NOT_ENOUGH_LEFT')) return t('Not that many left in the warehouse. Refresh and try again.');
  if (msg.includes('NOT_YOUR_BRANCH')) return t('You can only send to your own branch and its clients.');
  if (msg.includes('ORDER_DELIVERED')) return t('That order is already delivered.');
  if (msg.includes('CHOOSE_ORDER')) return t('Choose the client order.');
  if (msg.includes('CHOOSE_PRODUCT')) return t('Choose which product of the order this is.');
  if (msg.includes('QTY_BELOW_SENT')) return t('Some of these were already sent out: the quantity cannot go below that.');
  if (msg.includes('ALREADY_SENT')) return t('Some of these products were already sent out, so they stay in the history. Undo the send-out first.');
  if (msg.includes('MONEY_LOCKED')) return t('Prices and money are locked. Tap "Ask for access" on the order.');
  if (msg.includes('EDIT_LOCKED')) return t('Editing is closed for this order. Tap "Ask for access" on the order.');
  if (msg.includes('NOT_YOUR_ORDER')) return t('Only the employee who created this order can ask to edit it.');
  if (msg.includes('NOT_ALLOWED')) return t('Your account is not allowed to do this.');
  if (msg.includes('NOT_FOUND')) return t('This order no longer exists.');
  if (msg.includes('Invalid login credentials')) return t('Wrong login details.');
  if (/network|fetch|Failed to fetch|timed? ?out/i.test(msg)) return t('No internet. Try again when you are connected.');
  return msg;
}
