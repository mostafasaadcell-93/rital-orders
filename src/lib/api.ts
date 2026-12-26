import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { productsTotal } from './format';
import { PhotoMissing, uploadLocalPhoto } from './photos';
import { supabase } from './supabase';
import type { ActivityItem, Branch, Driver, Factory, FactorySend, Order, OrderEvent, OrderPayment, OrderPrivate, OrderStatus, Profile, StaffReport, AccessRequest, EditState, StockArrival, ArrivalDraftItem, AvailableItem, SendTarget } from './types';
import { t } from './i18n';

const ORDER_SELECT =
  '*, items:order_items(*, factory:factories(name, name_ar), issuer:profiles!order_items_issue_by_fkey(full_name)), taker:profiles!orders_taken_by_fkey(full_name), seller:profiles!orders_created_by_fkey(full_name), branch:branches(name, phone, brand)';

// owner / employees also get the order's driver (falls back without it until 0011 is run)
let driversReady = true;
const managerSelect = () => (driversReady ? `${ORDER_SELECT}, driver:drivers(id, name, phone)` : ORDER_SELECT);
async function withDriver<T>(run: (sel: string) => PromiseLike<{ data: T; error: { message: string } | null }>) {
  let r = await run(managerSelect());
  if (r.error && driversReady && /driver/i.test(r.error.message)) {
    driversReady = false;
    r = await run(managerSelect());
  }
  return r;
}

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

// Supabase gives at most 1000 rows per request: load a whole list page by page, nothing left out.
// `page(from, to)` must be a query with a stable order (e.g. by id).
export async function fetchAllRows<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const SIZE = 1000;
  const out: T[] = [];
  for (let from = 0; ; from += SIZE) {
    const { data, error } = await page(from, from + SIZE - 1);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < SIZE) return out;
  }
}

// ---------- orders ----------
// a branch's list: EVERY open order + the last 300 delivered + any older delivered order that still owes money
// (so nothing pending or unpaid ever drops out of the list, however many orders the branch has)
export async function fetchBranchOrders(branchId: string): Promise<Order[]> {
  const [open, done, owingIds] = await Promise.all([
    withDriver((sel) =>
      supabase.from('orders').select(sel).eq('branch_id', branchId).neq('status', 'delivered').order('created_at', { ascending: false }).limit(1000),
    ),
    withDriver((sel) =>
      supabase.from('orders').select(sel).eq('branch_id', branchId).eq('status', 'delivered').order('created_at', { ascending: false }).limit(300),
    ),
    supabase.rpc('owing_order_ids', { p_branch: branchId }),
  ]);
  if (open.error) throw open.error;
  if (done.error) throw done.error;
  const list = [...(open.data as unknown as Order[]), ...(done.data as unknown as Order[])];
  const have = new Set(list.map((o) => o.id));
  const missing = ((owingIds.error ? [] : owingIds.data) as unknown as (string | { owing_order_ids: string })[])
    .map((r) => (typeof r === 'string' ? r : r.owing_order_ids))
    .filter((id) => !have.has(id));
  for (let i = 0; i < missing.length; i += 100) {
    const { data, error } = await withDriver((sel) => supabase.from('orders').select(sel).in('id', missing.slice(i, i + 100)));
    if (!error) list.push(...(data as unknown as Order[]));
  }
  return list.sort((a, b) => b.created_at.localeCompare(a.created_at)).map(sortItems);
}

// 📅 Calendars: orders whose date falls between two days (YYYY-MM-DD), plus the late ones.
//   client  = 🚚 client delivery date; late = date passed, not delivered yet
//   factory = 🏭 factory delivery date; late = date passed, not all products in the stock yet
// Employees only get their branch (the database decides).
export type CalendarKind = 'client' | 'factory';
export async function fetchDeliveries(kind: CalendarKind, from: string, to: string): Promise<{ inRange: Order[]; late: Order[] }> {
  const today = localDay(new Date());
  const col = kind === 'factory' ? 'factory_date' : 'delivery_date';
  const [a, b] = await Promise.all([
    withDriver((sel) => supabase.from('orders').select(sel).gte(col, from).lte(col, to).order(col).limit(1000)),
    withDriver((sel) => {
      const q = supabase.from('orders').select(sel).lt(col, today);
      return (kind === 'factory' ? q.eq('status', 'pending') : q.neq('status', 'delivered')).order(col).limit(300);
    }),
  ]);
  if (a.error) throw a.error;
  if (b.error) throw b.error;
  return { inRange: (a.data as unknown as Order[]).map(sortItems), late: (b.data as unknown as Order[]).map(sortItems) };
}
// the phone's own calendar day as YYYY-MM-DD (not UTC: 1 AM in Beirut is still "today")
export function localDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// 🚚 delivery supervisor: every order not delivered yet (all branches, with the driver) + delivered in the last 30 days
export async function fetchDispatchOrders(): Promise<Order[]> {
  const since = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
  const [open, done] = await Promise.all([
    withDriver((sel) => supabase.from('orders').select(sel).neq('status', 'delivered').order('created_at', { ascending: true }).limit(1000)),
    withDriver((sel) =>
      supabase.from('orders').select(sel).eq('status', 'delivered').gte('delivered_at', since).order('delivered_at', { ascending: false }).limit(300),
    ),
  ]);
  if (open.error) throw open.error;
  if (done.error) throw done.error;
  return [...(open.data as unknown as Order[]), ...(done.data as unknown as Order[])].map(sortItems);
}
// where to deliver: address + phone only, never prices (0023)
export type DeliveryInfo = { client_phone: string | null; client_phone2?: string | null; client_address: string | null };
export async function fetchDeliveryInfo(ids: string[]): Promise<Record<string, DeliveryInfo>> {
  const out: Record<string, DeliveryInfo> = {};
  for (let i = 0; i < ids.length; i += 500) {
    const { data, error } = await supabase.rpc('delivery_info', { p_ids: ids.slice(i, i + 500) });
    if (error) return out;
    for (const r of (data ?? []) as ({ order_id: string } & DeliveryInfo)[]) out[r.order_id] = r;
  }
  return out;
}

// Workers: all 3 branches together. Open + in progress, plus recently delivered.
// ---------- search (0017): ids of every order that matches, phone included (matched in the database) ----------
// [] before 0017 is run or offline: the search inside the app still works
export async function searchOrderIds(q: string): Promise<string[]> {
  const { data, error } = await supabase.rpc('search_orders', { p_q: q });
  if (error) return [];
  return (data as unknown as (string | { search_orders: string })[]).map((r) => (typeof r === 'string' ? r : r.search_orders));
}
export async function fetchOrdersByIds(ids: string[]): Promise<Order[]> {
  if (!ids.length) return [];
  const { data, error } = await supabase.from('orders').select(ORDER_SELECT).in('id', ids.slice(0, 100));
  if (error) return [];
  return (data as unknown as Order[]).map(sortItems);
}

export async function fetchWorkerOrders(): Promise<Order[]> {
  const since = new Date(Date.now() - 90 * 24 * 3600 * 1000).toISOString(); // worker's History: last 3 months
  const [active, done] = await Promise.all([
    supabase.from('orders').select(ORDER_SELECT).neq('status', 'delivered').order('created_at', { ascending: true }),
    supabase
      .from('orders')
      .select(ORDER_SELECT)
      .eq('status', 'delivered')
      .gte('delivered_at', since)
      .order('delivered_at', { ascending: false })
      .limit(300),
  ]);
  if (active.error) throw active.error;
  if (done.error) throw done.error;
  return [...(active.data as Order[]), ...(done.data as Order[])].map(sortItems);
}

export async function fetchOrder(id: string): Promise<Order | null> {
  // workers can't read drivers: the driver simply comes back empty for them
  const { data, error } = await withDriver((sel) => supabase.from('orders').select(sel).eq('id', id).maybeSingle());
  if (error) throw error;
  return data ? sortItems(data as unknown as Order) : null;
}

// ---------- drivers ----------
const DRIVERS_KEY = 'ro.drivers';
export function cachedDrivers(): Driver[] {
  try {
    return JSON.parse(localStorage.getItem(DRIVERS_KEY) ?? '[]') as Driver[];
  } catch {
    return [];
  }
}
export async function fetchDrivers(): Promise<Driver[]> {
  const { data, error } = await supabase.from('drivers').select('*').eq('active', true).order('name');
  if (error) throw error;
  localStorage.setItem(DRIVERS_KEY, JSON.stringify(data));
  return data as Driver[];
}
export async function addDriver(name: string, phone: string): Promise<Driver> {
  const { data, error } = await supabase
    .from('drivers')
    .insert({ name: name.trim(), phone: phone.trim() || null })
    .select('*')
    .single();
  if (error) throw error.code === '23505' ? new Error(t('A driver with this name already exists')) : error;
  return data as Driver;
}
export async function updateDriver(id: string, patch: Partial<Pick<Driver, 'name' | 'phone' | 'active'>>) {
  const { error } = await supabase.from('drivers').update(patch).eq('id', id);
  if (error) throw error.code === '23505' ? new Error(t('A driver with this name already exists')) : error;
}
export async function setOrderDriver(orderId: string, driverId: string | null) {
  const { error } = await supabase.rpc('set_order_driver', { p_order: orderId, p_driver: driverId });
  if (error) throw error;
}
// every order a driver took (all branches; owner only)
export async function fetchDriverOrders(driverId: string): Promise<Order[]> {
  const { data, error } = await supabase
    .from('orders')
    .select(managerSelect())
    .eq('driver_id', driverId)
    .order('driver_set_at', { ascending: false, nullsFirst: false })
    .limit(500);
  if (error) throw error;
  return (data as unknown as Order[]).map(sortItems);
}
export async function countDriverOrders(): Promise<Record<string, number>> {
  const { data, error } = await supabase.from('orders').select('driver_id').not('driver_id', 'is', null);
  if (error) throw error;
  const m: Record<string, number> = {};
  for (const r of data as { driver_id: string }[]) m[r.driver_id] = (m[r.driver_id] ?? 0) + 1;
  return m;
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
    .select('id, kind, at, note, item_id, who:profiles(full_name), item:order_items(name)')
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
// one product arrived from its factory (ON) or not (OFF). All ON -> the order is In Stock.
export async function setItemReceived(itemId: string, on: boolean): Promise<OrderStatus | null> {
  const { data, error } = await supabase.rpc('set_item_received', { p_item: itemId, p_on: on });
  if (error) throw error;
  return ((data as { status?: OrderStatus } | null)?.status as OrderStatus) ?? null;
}
export async function reportItemIssue(itemId: string, message: string) {
  const { error } = await supabase.rpc('report_item_issue', { p_item: itemId, p_msg: message });
  if (error) throw error;
}
export async function clearItemIssue(itemId: string) {
  const { error } = await supabase.rpc('clear_item_issue', { p_item: itemId });
  if (error) throw error;
}
// truck came back / client refused: Delivered -> In Stock (reason required)
export async function undoDelivery(orderId: string, reason: string) {
  const { error } = await supabase.rpc('undo_delivery', { p_order: orderId, p_msg: reason });
  if (error) throw error;
}
// a note to the owner about the whole order (never printed for the client)
export async function addOrderNote(orderId: string, message: string) {
  const { error } = await supabase.rpc('add_order_note', { p_order: orderId, p_msg: message });
  if (error) throw error;
}

// ---------- employees: editing lock + "Ask for access" (0016) ----------
// null = the database doesn't have 0016 yet (everything works like before)
export async function fetchEditState(orderId: string): Promise<EditState | null> {
  const { data, error } = await supabase.rpc('edit_state', { p_order: orderId });
  if (error) {
    if ((error as { code?: string }).code === 'PGRST202') return null; // only when the function really doesn't exist
    throw error;
  }
  return data as EditState;
}
export async function requestEditAccess(orderId: string, kind: 'order' | 'price') {
  const { error } = await supabase.rpc('request_edit_access', { p_order: orderId, p_kind: kind });
  if (error) throw error;
}
export async function decideEditAccess(id: number, give: boolean): Promise<string> {
  const { data, error } = await supabase.rpc('decide_edit_access', { p_id: id, p_give: give });
  if (error) throw error;
  return data as string;
}
// owner / supervisor: requests still waiting (optionally for one order)
export async function fetchAccessRequests(orderId?: string): Promise<AccessRequest[]> {
  let q = supabase
    .from('edit_access')
    .select('id, order_id, kind, requested_at, from_branch, to_branch, who:profiles!edit_access_requested_by_fkey(full_name), order:orders(id, order_no, client_name, branch_id)')
    .eq('status', 'pending')
    .order('requested_at', { ascending: true });
  if (orderId) q = q.eq('order_id', orderId);
  const first = await q;
  let data: unknown = first.data;
  let error = first.error;
  if (error && /from_branch|to_branch/.test(error.message)) {
    // before 0035
    let q2 = supabase
      .from('edit_access')
      .select('id, order_id, kind, requested_at, who:profiles!edit_access_requested_by_fkey(full_name), order:orders(id, order_no, client_name, branch_id)')
      .eq('status', 'pending')
      .order('requested_at', { ascending: true });
    if (orderId) q2 = q2.eq('order_id', orderId);
    const second = await q2;
    data = second.data;
    error = second.error;
  }
  if (error) return []; // before 0016
  return data as unknown as AccessRequest[];
}

// 🔀 move an order to another branch (0035): owner / supervisor now, employee asks
export async function moveOrderBranch(orderId: string, to: string): Promise<string> {
  const { data, error } = await supabase.rpc('move_order_branch', { p_order: orderId, p_to: to });
  if (error) throw error;
  return data as string;
}
export async function requestBranchMove(orderId: string, to: string) {
  const { error } = await supabase.rpc('request_branch_move', { p_order: orderId, p_to: to });
  if (error) throw error;
}
export type MyBranchMove = { id: number; status: 'pending' | 'granted' | 'refused'; to_branch: string; requested_at: string; decided_at: string | null } | null;
export async function fetchMyBranchMove(orderId: string): Promise<MyBranchMove> {
  const { data, error } = await supabase.rpc('my_branch_move', { p_order: orderId });
  if (error) return null; // before 0035
  return (data as MyBranchMove) ?? null;
}

// ---------- the accountant's reports to the owner (0015) ----------
// owner / supervisor: everything. The accountant / the worker: only their own (the database decides).
export async function fetchReports(f: { orderId?: string; driverId?: string } = {}): Promise<StaffReport[]> {
  let q = supabase
    .from('staff_reports')
    .select('id, body, created_at, seen_at, by_user, driver_id, order_id, who:profiles!staff_reports_by_user_fkey(full_name), driver:drivers(name), order:orders(id, order_no)')
    .order('created_at', { ascending: false })
    .limit(200);
  if (f.orderId) q = q.eq('order_id', f.orderId);
  if (f.driverId) q = q.eq('driver_id', f.driverId);
  const { data, error } = await q;
  if (error) throw error;
  return data as unknown as StaffReport[];
}
// no driver = the accountant's general report. With a driver = the worker's report about him.
export async function sendReport(message: string, driverId?: string, orderId?: string) {
  const { error } = await supabase.rpc('send_report', { p_msg: message, p_driver: driverId ?? null, p_order: orderId ?? null });
  if (error) throw error;
}
export async function markReportsSeen() {
  const { error } = await supabase.rpc('mark_reports_seen');
  if (error) throw error;
}
// unread reports for the owner's 🔔 (0 until 0015 is run)
export async function countUnseenReports(): Promise<number> {
  const [a, b] = await Promise.all([
    supabase.from('staff_reports').select('id', { count: 'exact', head: true }).is('seen_at', null),
    supabase.from('edit_access').select('id', { count: 'exact', head: true }).eq('status', 'pending'), // + access requests
  ]);
  return (a.error ? 0 : (a.count ?? 0)) + (b.error ? 0 : (b.count ?? 0));
}
export async function markDelivered(id: string, driverId?: string | null) {
  const { error } = await supabase.rpc('mark_delivered', { p_order: id, p_driver: driverId ?? null });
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
  if (status !== 'pending') {
    // the owner says it's here: switch every product ON too, so the worker's screen matches
    await supabase.from('order_items').update({ received_at: now }).eq('order_id', id).is('received_at', null);
  }
}
export async function ownerRelease(id: string) {
  const { error } = await supabase.from('orders').update({ taken_by: null, taken_at: null }).eq('id', id);
  if (error) throw error;
}
// 🗑️ The database keeps a full copy (0033) and the photos stay, so the order can be restored.
export async function deleteOrder(order: Order) {
  const { error } = await supabase.from('orders').delete().eq('id', order.id);
  if (error) throw error;
}

export type DeletedOrder = {
  id: number;
  order_id: string;
  order_no: string | null;
  branch_id: string | null;
  client_name: string | null;
  deleted_at: string;
  deleted_by: string | null;
  who?: string | null;
  title?: string | null;
  items?: number;
};
export async function fetchDeletedOrders(): Promise<DeletedOrder[]> {
  const { data, error } = await supabase
    .from('deleted_orders')
    .select('id, order_id, order_no, branch_id, client_name, deleted_at, deleted_by, title:data->order->>title, items:data->items')
    .is('restored_at', null)
    .order('deleted_at', { ascending: false })
    .limit(200);
  if (error) throw error;
  const rows = (data ?? []) as unknown as (DeletedOrder & { items: unknown[] | null })[];
  const ids = [...new Set(rows.map((r) => r.deleted_by).filter(Boolean))] as string[];
  const names = new Map<string, string>();
  if (ids.length) {
    const { data: ps } = await supabase.from('profiles').select('id, full_name').in('id', ids);
    for (const p of ps ?? []) names.set(p.id as string, p.full_name as string);
  }
  return rows.map((r) => ({ ...r, items: Array.isArray(r.items) ? r.items.length : 0, who: r.deleted_by ? names.get(r.deleted_by) ?? null : null }));
}
export async function restoreDeletedOrder(id: number): Promise<string> {
  const { data, error } = await supabase.rpc('restore_deleted_order', { p_id: id });
  if (error) throw error;
  return data as string;
}

// ---------- workers (owner) ----------
// the owner's team: everyone except the owner (workers, employees, accountant, supervisors, delivery supervisor)
export async function fetchWorkers(): Promise<Profile[]> {
  let roles = ['worker', 'employee', 'accountant', 'supervisor', 'delivery'];
  const q = (cols: string) => supabase.from('profiles').select(cols).in('role', roles).order('full_name');
  let { data, error } = await q('id, full_name, username, role, active, branch_id, removed_at');
  if (error && /enum|delivery/i.test(error.message)) {
    roles = roles.filter((r) => r !== 'delivery'); // before 0023 the database doesn't know this role yet
    ({ data, error } = await q('id, full_name, username, role, active, branch_id, removed_at'));
  }
  if (error && /removed_at/.test(error.message)) ({ data, error } = await q('id, full_name, username, role, active, branch_id')); // before 0010
  if (error) throw error;
  return data as unknown as Profile[];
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
export function useLive<T>(load: () => Promise<T>, deps: unknown[], channelKey: string, table = 'orders') {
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
      setError((e as Error)?.message ?? t('Could not load'));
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
      .on('postgres_changes', { event: '*', schema: 'public', table }, soon)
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
  const q = (cols: string) => supabase.from('order_payments').select(cols).eq('order_id', orderId).order('paid_at', { ascending: true });
  let { data, error } = await q('id, order_id, amount, method, note, paid_at, reviewed_at, who:profiles!order_payments_by_user_fkey(full_name)');
  if (error && /who|relationship|by_user/i.test(error.message)) ({ data, error } = await q('id, order_id, amount, method, note, paid_at, reviewed_at'));
  if (error && /reviewed_at/.test(error.message)) ({ data, error } = await q('id, order_id, amount, method, note, paid_at')); // before 0012
  if (error) throw error;
  return ((data ?? []) as unknown as OrderPayment[]).map((p) => ({ ...p, amount: Number(p.amount) }));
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
  // page by page: a branch with thousands of orders still gets every balance right
  const [privRows, payRows] = await Promise.all([
    fetchAllRows<Record<string, unknown>>((a, b) =>
      supabase.from('order_private').select('*, orders!inner(branch_id)').eq('orders.branch_id', branchId).order('order_id').range(a, b),
    ),
    fetchAllRows<{ order_id: string; amount: number }>((a, b) =>
      supabase.from('order_payments').select('id, order_id, amount, orders!inner(branch_id)').eq('orders.branch_id', branchId).order('id').range(a, b),
    ),
  ]);
  const paidExtra: Record<string, number> = {};
  for (const p of payRows) paidExtra[p.order_id] = (paidExtra[p.order_id] ?? 0) + Number(p.amount);
  const privs = new Map(privRows.map((p) => [p.order_id as string, p as { item_prices: unknown; discount: number; delivery_fee: number; deposit: number }]));
  const out: Record<string, Money> = {};
  for (const o of orders) {
    const p = privs.get(o.id);
    if (!p) continue;
    const subtotal = productsTotal(p as { total?: number | null; item_prices?: Record<string, number> }, o.items ?? []);
    const total = subtotal - Number(p.discount) + Number(p.delivery_fee);
    const paid = Number(p.deposit) + (paidExtra[o.id] ?? 0);
    out[o.id] = { total, paid, balance: Math.round((total - paid) * 100) / 100 };
  }
  return out;
}

// ---------- 🧾 order history of one employee (who created = who sold) ----------
export type SoldOrder = {
  id: string;
  order_no: string | null;
  client_name: string;
  title: string;
  status: OrderStatus;
  branch_id: string;
  created_at: string;
  delivered_at: string | null;
  total: number; // what the client pays (products - discount + delivery)
  paid: number;
  balance: number;
  currency: string;
  itemIds: string[]; // to tell ⏳ Pending from 🏭 At factory
};
export async function fetchSoldOrders(userId: string | string[]): Promise<SoldOrder[]> {
  const ids = Array.isArray(userId) ? userId : [userId];
  if (!ids.length) return [];
  type Row = {
    id: string;
    order_no: string | null;
    client_name: string;
    title: string;
    status: OrderStatus;
    branch_id: string;
    created_at: string;
    delivered_at: string | null;
    items: { id: string; qty: number }[];
    priv: { total: number | null; discount: number; delivery_fee: number; deposit: number; item_prices: Record<string, number> | null; currency: string | null } | null;
    payments: { amount: number }[];
  };
  const rows = await fetchAllRows<Row>((a, b) =>
    supabase
      .from('orders')
      .select(
        'id, order_no, client_name, title, status, branch_id, created_at, delivered_at, items:order_items(id, qty), priv:order_private(total, discount, delivery_fee, deposit, item_prices, currency), payments:order_payments(amount)',
      )
      .in('created_by', ids)
      .order('created_at', { ascending: false })
      .range(a, b) as unknown as PromiseLike<{ data: Row[] | null; error: { message: string } | null }>,
  );
  return rows.map((r) => {
    const p = Array.isArray(r.priv) ? (r.priv[0] ?? null) : r.priv;
    const products = p ? productsTotal({ total: p.total, item_prices: p.item_prices ?? {} }, r.items ?? []) : 0;
    const total = p ? products - Number(p.discount) + Number(p.delivery_fee) : 0;
    const paid = p ? Number(p.deposit) + (r.payments ?? []).reduce((n, x) => n + Number(x.amount), 0) : 0;
    return {
      id: r.id,
      order_no: r.order_no,
      client_name: r.client_name,
      title: r.title,
      status: r.status,
      branch_id: r.branch_id,
      created_at: r.created_at,
      delivered_at: r.delivered_at,
      total,
      paid,
      balance: Math.round((total - paid) * 100) / 100,
      currency: p?.currency ?? 'USD',
      itemIds: (r.items ?? []).map((i) => i.id),
    };
  });
}

// ---------- activity (owner) ----------
export const OWNER_ALERT_KINDS = ['taken', 'in_stock', 'delivered', 'item_received', 'item_unreceived', 'item_issue', 'note', 'delivery_undone', 'pending'];

export async function fetchActivity(limit = 120): Promise<ActivityItem[]> {
  const { data, error } = await supabase
    .from('order_events')
    .select(
      'id, kind, at, order_id, by_user, prev_taker, note, item_id, who:profiles(full_name), item:order_items(name), order:orders(id, order_no, client_name, branch_id, branch:branches(name))',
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
  const subtotal = productsTotal(priv, order.items ?? []);
  const total = subtotal - (priv?.discount ?? 0) + (priv?.delivery_fee ?? 0);
  const deposit = priv?.deposit ?? 0;
  const extra = payments.reduce((s, p) => s + p.amount, 0);
  const paid = deposit + extra;
  return { total, paid, deposit, extra, balance: Math.round((total - paid) * 100) / 100 };
}

// ---------- factories (owner + employees) ----------
// (cached so the order form can still pick factories with no internet)
const FACTORIES_KEY = 'ro.factories';
export function cachedFactories(): Factory[] {
  try {
    return JSON.parse(localStorage.getItem(FACTORIES_KEY) ?? '[]') as Factory[];
  } catch {
    return [];
  }
}
export async function fetchFactories(): Promise<Factory[]> {
  const { data, error } = await supabase.from('factories').select('*').eq('active', true).order('sort').order('name');
  if (error) throw error;
  localStorage.setItem(FACTORIES_KEY, JSON.stringify(data));
  return data as Factory[];
}
export async function addFactory(name: string, phone: string | null, nameAr: string | null = null) {
  const { data: last } = await supabase.from('factories').select('sort').order('sort', { ascending: false }).limit(1);
  const sort = ((last?.[0]?.sort as number | undefined) ?? 0) + 1;
  const { error } = await supabase.from('factories').insert({ name: name.trim(), name_ar: nameAr?.trim() || null, phone: phone?.trim() || null, sort });
  if (error) throw error.code === '23505' ? new Error(t('A factory with this name already exists')) : error;
}
export async function updateFactory(id: string, patch: Partial<Pick<Factory, 'name' | 'name_ar' | 'phone' | 'active'>>) {
  const { error } = await supabase.from('factories').update(patch).eq('id', id);
  if (error) throw error;
}
// what was already sent from this order, and to which factory
export async function fetchOrderSends(orderId: string): Promise<FactorySend[]> {
  const { data, error } = await supabase
    .from('factory_sends')
    .select('id, order_id, factory_id, item_ids, created_at, factory:factories(name, name_ar)')
    .eq('order_id', orderId)
    .order('created_at');
  if (error) throw error;
  return data as unknown as FactorySend[];
}
// which products of these orders were already sent to a factory (🏭 At factory vs ⏳ Pending)
export async function fetchSentItemIds(orderIds: string[]): Promise<string[]> {
  const out = new Set<string>();
  for (let i = 0; i < orderIds.length; i += 150) {
    const { data, error } = await supabase.from('factory_sends').select('item_ids').in('order_id', orderIds.slice(i, i + 150));
    if (error) throw error;
    for (const r of data ?? []) for (const x of (r.item_ids as string[]) ?? []) out.add(x);
  }
  return [...out];
}
// a factory's history of PDFs
export async function fetchFactorySends(factoryId: string): Promise<FactorySend[]> {
  const { data, error } = await supabase
    .from('factory_sends')
    .select(
      'id, order_id, factory_id, item_ids, created_at, who:profiles(full_name), order:orders(id, order_no, client_name, branch_id, branch:branches(name), items:order_items(id, name))',
    )
    .eq('factory_id', factoryId)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw error;
  return data as unknown as FactorySend[];
}
export async function countFactorySends(): Promise<Record<string, number>> {
  const { data, error } = await supabase.from('factory_sends').select('factory_id');
  if (error) throw error;
  const out: Record<string, number> = {};
  for (const r of data ?? []) out[r.factory_id] = (out[r.factory_id] ?? 0) + 1;
  return out;
}
export async function recordFactorySend(orderId: string, factoryId: string, itemIds: string[]) {
  const { error } = await supabase.from('factory_sends').insert({ order_id: orderId, factory_id: factoryId, item_ids: itemIds });
  if (error) throw error;
}

// ---------- 📥 Warehouse arrivals (0018) ----------
const ARRIVAL_SELECT =
  'id, arrival_no, factory_id, branch_id, paid_by, notes, received_at, edited_at, factory:factories(name, name_ar), branch:branches(name), who:profiles!stock_arrivals_received_by_fkey(full_name), editor:profiles!stock_arrivals_edited_by_fkey(full_name), items:stock_arrival_items(id, name, qty, color, dimensions, notes, photos, position, moves:stock_moves(id, qty, kind, to_branch, to_place, to_order, order_no, client_name, added, note, at, undone_at, driver:drivers(name), who:profiles!stock_moves_by_user_fkey(full_name), undoer:profiles!stock_moves_undone_by_fkey(full_name), branch:branches(name)))';
const sortArrival = (a: StockArrival) => ({
  ...a,
  items: [...(a.items ?? [])]
    .sort((x, y) => x.position - y.position)
    .map((i) => ({ ...i, moves: [...(i.moves ?? [])].sort((x, y) => x.at.localeCompare(y.at)) })),
});

export async function fetchArrivals(factoryId?: string): Promise<StockArrival[]> {
  let q = supabase.from('stock_arrivals').select(ARRIVAL_SELECT).order('received_at', { ascending: false }).limit(300);
  if (factoryId) q = q.eq('factory_id', factoryId);
  const { data, error } = await q;
  if (error) throw error;
  return (data as unknown as StockArrival[]).map(sortArrival);
}
export async function fetchArrival(id: string): Promise<StockArrival> {
  const { data, error } = await supabase.from('stock_arrivals').select(ARRIVAL_SELECT).eq('id', id).single();
  if (error) throw error;
  return sortArrival(data as unknown as StockArrival);
}
// uploads the new photos (arrivals/<folder>/...), then saves everything in one go. Needs internet.
export async function saveArrival(
  a: { id: string | null; factoryId: string; paidBy: string; notes: string; items: ArrivalDraftItem[] },
  folder: string,
): Promise<string> {
  const items = [];
  for (const it of a.items) {
    const photos: string[] = [];
    for (const p of it.photos) {
      if (p.path) photos.push(p.path);
      else if (p.localUri) {
        try {
          photos.push(await uploadLocalPhoto(p.localUri, `arrivals/${folder}`));
        } catch (e) {
          if (!(e instanceof PhotoMissing)) throw e; // a photo the phone lost: skipped
        }
      }
    }
    items.push({ id: it.id, name: it.name, qty: Number(it.qty) || 1, color: it.color, dimensions: it.dimensions, notes: it.notes, photos });
  }
  const { data, error } = await supabase.rpc('save_stock_arrival', { p_id: a.id, p_factory: a.factoryId, p_branch: null, p_notes: a.notes, p_items: items, p_paid_by: a.paidBy || null });
  if (error) throw error;
  return data as string;
}
export async function deleteArrival(id: string) {
  const { error } = await supabase.rpc('delete_stock_arrival', { p_id: id });
  if (error) throw error;
}

// ---------- 🟡 Available in the warehouse + ➡️ Send out (0028) ----------
// how many pieces of a product are still in the warehouse
export const leftOf = (i: { qty: number; moves?: { qty: number; undone_at: string | null }[] }) =>
  i.qty - (i.moves ?? []).reduce((n, m) => n + (m.undone_at ? 0 : m.qty), 0);

export async function fetchAvailable(): Promise<AvailableItem[]> {
  const { data, error } = await supabase
    .from('stock_available')
    .select('item_id, arrival_id, name, qty, left_qty, color, dimensions, photos, arrival_no, factory_id, received_at, paid_by')
    .gt('left_qty', 0)
    .order('received_at', { ascending: true })
    .limit(1000);
  if (error) throw error;
  return data as AvailableItem[];
}
// open orders a product can go to (employees only get their branch: the database decides)
export async function fetchSendTargets(): Promise<SendTarget[]> {
  const { data, error } = await supabase
    .from('orders')
    .select('id, order_no, client_name, title, branch_id, status, items:order_items(id, name, qty, received_at, position)')
    .neq('status', 'delivered')
    .order('created_at', { ascending: false })
    .limit(500);
  if (error) throw error;
  return (data as unknown as SendTarget[]).map((o) => ({ ...o, items: [...o.items].sort((x, y) => x.position - y.position) }));
}
export async function sendStock(a: {
  itemId: string;
  qty: number;
  kind: 'showroom' | 'client' | 'gallery';
  branchId?: string | null; // the showroom, or the gallery key
  orderId?: string | null;
  orderItemId?: string | null;
  add?: boolean;
  note?: string;
  driverId?: string | null; // 🚚 who carried it
}) {
  const { data, error } = await supabase.rpc('send_stock', {
    p_item: a.itemId,
    p_qty: a.qty,
    p_kind: a.kind,
    p_branch: a.branchId ?? null,
    p_order: a.orderId ?? null,
    p_order_item: a.orderItemId ?? null,
    p_add: !!a.add,
    p_note: a.note ?? null,
  });
  if (error) throw error;
  if (a.driverId && data != null) {
    const r = await supabase.rpc('set_move_driver', { p_move: data as number, p_driver: a.driverId });
    if (r.error) throw r.error;
  }
}
export async function undoStockMove(id: number) {
  const { error } = await supabase.rpc('undo_stock_move', { p_id: id });
  if (error) throw error;
}
