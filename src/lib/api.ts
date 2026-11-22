import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { BUCKET } from './photos';
import { supabase } from './supabase';
import type { Branch, Order, OrderEvent, OrderPrivate, OrderStatus, Profile } from './types';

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
export async function manageWorkers(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('manage-workers', { body });
  if (error) {
    // the function's own message is inside the response
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === 'function') {
      const j = await ctx.json().catch(() => null);
      if (j?.error) throw new Error(j.error);
    }
    throw error;
  }
  return data;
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
