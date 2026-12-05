import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { BUCKET } from './photos';
import { supabase } from './supabase';
import type { ActivityItem, Branch, Order, OrderEvent, OrderPayment, OrderPrivate, OrderStatus, Profile } from './types';

const ORDER_SELECT =
  '*, items:order_items(*), taker:profiles!orders_taken_by_fkey(full_name), branch:branches(name, phone, brand)';

const sortItems = (o: Order): Order => ({
  ...o,
  items: [...(o.items ?? [])].sort((a, b) => a.position - b.position),
});

// ---------- branches (cached so the branch picker works offline) ----------
const BRANCHES_KEY = 'ro.branches';
export function cachedBranches(): Branch[] {
  try {
    return JSON.parse(localStorage.getItem(BRANCHES_KEY) ?? '[]') as Branch[];
  } catch {
    return [];
  }
}
export async function fetchBranches(): Promise<Branch[]> {
  const { data, error } = await supabase.from('branches').select('*').order('sort');
  if (error) {
    const cached = cachedBranches();
    if (cached.length) return cached;
    throw error;
  }
  localStorage.setItem(BRANCHES_KEY, JSON.stringify(data));
  return data as Branch[];
}

// ---------- orders ----------
export async function fetchBranchOrders(branchId: string): Promise<Order[]> {
  const { data, error } = await supabase
    .from('orders')
    .select(ORDER_SELECT)
    .eq('branch_id', branchId)
    .order('created_at', { ascending: false })
    .limit(300);
  if (error) throw error;
  return (data as Order[]).map(sortItems);
}

// Workers: all 3 branches together. Open + in progress, plus recently delivered.
export async function fetchWorkerOrders(): Promise<Order[]> {
  const since = new Date(Date.now() - 14 * 24 * 3600 * 1000).toISOString();
  const [active, done] = await Promise.all([
    supabase.from('orders').select(ORDER_SELECT).neq('status', 'delivered').order('created_at', { ascending: true }),
    supabase
      .from('orders')
      .select(ORDER_SELECT)
      .eq('status', 'delivered')
      .gte('delivered_at', since)
      .order('delivered_at', { ascending: false })
      .limit(100),
  ]);
  if (active.error) throw active.error;
  if (done.error) throw done.error;
  return [...(active.data as Order[]), ...(done.data as Order[])].map(sortItems);
}

export async function fetchOrder(id: string): Promise<Order | null> {
  const { data, error } = await supabase.from('orders').select(ORDER_SELECT).eq('id', id).maybeSingle();
  if (error) throw error;
  return data ? sortItems(data as Order) : null;
}

export async function fetchPrivate(id: string): Promise<OrderPrivate | null> {
  const { data, error } = await supabase.from('order_private').select('*').eq('order_id', id).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    ...data,
    discount: Number(data.discount),
    delivery_fee: Number(data.delivery_fee),
    deposit: Number(data.deposit),
  } as OrderPrivate;
}

export async function fetchEvents(id: string): Promise<OrderEvent[]> {
  const { data, error } = await supabase
    .from('order_events')
    .select('id, kind, at, who:profiles(full_name)')
    .eq('order_id', id)
    .order('at', { ascending: true });
  if (error) throw error;
  return data as unknown as OrderEvent[];
}

// ---------- worker actions (all checked again by the database) ----------
export async function takeOrder(id: string) {
  const { error } = await supabase.rpc('take_order', { p_order: id });
  if (error) throw error;
}
export async function markReceived(id: string) {
  const { error } = await supabase.rpc('mark_received', { p_order: id });
  if (error) throw error;
}
export async function markDelivered(id: string) {
  const { error } = await supabase.rpc('mark_delivered', { p_order: id });
  if (error) throw error;
}

// ---------- owner overrides (urgent situations) ----------
export async function ownerSetStatus(id: string, status: OrderStatus) {
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { status };
  if (status === 'pending') Object.assign(patch, { received_at: null, delivered_at: null });
  if (status === 'in_stock') Object.assign(patch, { received_at: now, delivered_at: null });
  if (status === 'delivered') Object.assign(patch, { delivered_at: now });
  const { error } = await supabase.from('orders').update(patch).eq('id', id);
  if (error) throw error;
}
export async function ownerRelease(id: string) {
  const { error } = await supabase.from('orders').update({ taken_by: null, taken_at: null }).eq('id', id);
  if (error) throw error;
}
export async function deleteOrder(order: Order) {
  const paths = (order.items ?? []).flatMap((i) => i.photos);
  const { error } = await supabase.from('orders').delete().eq('id', order.id);
  if (error) throw error;
  if (paths.length) await supabase.storage.from(BUCKET).remove(paths);
}

// ---------- workers (owner) ----------
export async function fetchWorkers(): Promise<Profile[]> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, username, role, active')
    .eq('role', 'worker')
    .order('full_name');
  if (error) throw error;
  return data as Profile[];
}
// Calls an Edge Function and surfaces its own error message ("Wrong invite code", ...)
async function invokeFn(name: string, body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === 'function') {
      const j = await ctx.json().catch(() => null);
      if (j?.error) throw new Error(j.error);
    }
    throw error;
  }
  return data;
}
export const manageWorkers = (body: Record<string, unknown>) => invokeFn('manage-workers', body);

// ---------- owners: sign-up with invite code ----------
export const ownerSignup = (body: { full_name: string; email: string; password: string; code: string }) => invokeFn('owner-signup', body);

export async function fetchOwnerSettings(): Promise<{ code: string | null; max: number; owners: number }> {
  const [set, cnt] = await Promise.all([
    supabase.from('app_settings').select('key, value').in('key', ['owner_code', 'max_owners']),
    supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'owner').eq('active', true),
  ]);
  if (set.error) throw set.error;
  const get = (k: string) => set.data?.find((r) => r.key === k)?.value;
  return { code: get('owner_code') ?? null, max: parseInt(get('max_owners') ?? '3', 10) || 3, owners: cnt.count ?? 0 };
}

export async function setOwnerCode(code: string | null) {
  const { error } = code
    ? await supabase.from('app_settings').upsert({ key: 'owner_code', value: code })
    : await supabase.from('app_settings').delete().eq('key', 'owner_code');
  if (error) throw error;
}

// ---------- live updates ----------
// Calls load() now, whenever any order changes in the database, and when the app comes back to front.
export function useLive<T>(load: () => Promise<T>, deps: unknown[], channelKey: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });

  const reload = useCallback(async () => {
    try {
      const v = await loadRef.current();
      setData(v);
      setError(null);
    } catch (e) {
      setError((e as Error)?.message ?? 'Could not load');
    }
  }, []);

  const pullToRefresh = useCallback(async () => {
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  }, [reload]);

  useEffect(() => {
    reload();
    let t: ReturnType<typeof setTimeout> | null = null;
    const soon = () => {
      if (t) clearTimeout(t);
      t = setTimeout(reload, 250);
    };
    const ch = supabase
      .channel(`live-${channelKey}-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, soon)
      .subscribe();
    const app = AppState.addEventListener('change', (s) => s === 'active' && reload());
    return () => {
      if (t) clearTimeout(t);
      supabase.removeChannel(ch);
      app.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { data, error, reload, refreshing, pullToRefresh };
}

// ---------- payments (owner only) ----------
export async function fetchPayments(orderId: string): Promise<OrderPayment[]> {
  const { data, error } = await supabase
    .from('order_payments')
    .select('id, order_id, amount, method, note, paid_at')
    .eq('order_id', orderId)
    .order('paid_at', { ascending: true });
  if (error) throw error;
  return (data ?? []).map((p) => ({ ...p, amount: Number(p.amount) })) as OrderPayment[];
}
export async function addPayment(orderId: string, amount: number, method: string | null, note: string | null) {
  const { error } = await supabase.from('order_payments').insert({ order_id: orderId, amount, method, note });
  if (error) throw error;
}
export async function deletePayment(id: number) {
  const { error } = await supabase.from('order_payments').delete().eq('id', id);
  if (error) throw error;
}

// Money per order for one branch: what's owed after deposit + payments
export type Money = { total: number; paid: number; balance: number };
export async function fetchBranchMoney(branchId: string, orders: Order[]): Promise<Record<string, Money>> {
  const [privRes, payRes] = await Promise.all([
    supabase.from('order_private').select('*, orders!inner(branch_id)').eq('orders.branch_id', branchId),
    supabase.from('order_payments').select('order_id, amount, orders!inner(branch_id)').eq('orders.branch_id', branchId),
  ]);
  if (privRes.error) throw privRes.error;
  if (payRes.error) throw payRes.error;
  const paidExtra: Record<string, number> = {};
  for (const p of payRes.data ?? []) paidExtra[p.order_id] = (paidExtra[p.order_id] ?? 0) + Number(p.amount);
  const privs = new Map((privRes.data ?? []).map((p) => [p.order_id as string, p]));
  const out: Record<string, Money> = {};
  for (const o of orders) {
    const p = privs.get(o.id);
    if (!p) continue;
    const prices = (p.item_prices ?? {}) as Record<string, number>;
    const subtotal = (o.items ?? []).reduce((s, it) => s + it.qty * Number(prices[it.id] ?? 0), 0);
    const total = subtotal - Number(p.discount) + Number(p.delivery_fee);
    const paid = Number(p.deposit) + (paidExtra[o.id] ?? 0);
    out[o.id] = { total, paid, balance: Math.round((total - paid) * 100) / 100 };
  }
  return out;
}

// ---------- activity (owner) ----------
export const OWNER_ALERT_KINDS = ['taken', 'in_stock', 'delivered'];

export async function fetchActivity(limit = 120): Promise<ActivityItem[]> {
  const { data, error } = await supabase
    .from('order_events')
    .select(
      'id, kind, at, order_id, by_user, prev_taker, who:profiles(full_name), order:orders(id, order_no, client_name, branch_id, branch:branches(name))',
    )
    .order('at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data as unknown as ActivityItem[];
}

export async function countUnread(sinceIso: string, myId: string): Promise<number> {
  const { count, error } = await supabase
    .from('order_events')
    .select('id', { count: 'exact', head: true })
    .gt('at', sinceIso)
    .in('kind', OWNER_ALERT_KINDS)
    .or(`by_user.is.null,by_user.neq.${myId}`);
  if (error) throw error;
  return count ?? 0;
}

export function computeMoney(order: Order, priv: OrderPrivate | null, payments: OrderPayment[]): Money & { deposit: number; extra: number } {
  const prices = priv?.item_prices ?? {};
  const subtotal = (order.items ?? []).reduce((s, it) => s + it.qty * Number(prices[it.id] ?? 0), 0);
  const total = subtotal - (priv?.discount ?? 0) + (priv?.delivery_fee ?? 0);
  const deposit = priv?.deposit ?? 0;
  const extra = payments.reduce((s, p) => s + p.amount, 0);
  const paid = deposit + extra;
  return { total, paid, deposit, extra, balance: Math.round((total - paid) * 100) / 100 };
}
