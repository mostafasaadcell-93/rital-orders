import { cachedBranches } from './api';
// In-app notifications (no push, works in Expo Go): listens to every new order event
// and shows a banner to whoever should know about it.
//   Owner  -> the worker switched a product ON/OFF, reported a problem, or the order is in stock / delivered
//   Worker -> a new order arrived, or the owner changed an order / fixed a problem
import { useRouter } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from './auth';
import { supabase } from './supabase';
import { C, R } from './theme';
import { eventText } from './event-text';
import { ownerLike, type OrderEvent, type StaffReport } from './types';
import { t } from '@/lib/i18n';

type Toast = { id: number; icon: string; title: string; body: string; href: string };

type Brief = {
  id: string;
  order_no: string | null;
  client_name: string;
  title: string;
  taken_by: string | null;
  taker: { full_name: string } | null;
  branch: { name: string } | null;
  items: { id: string; name: string; received_at: string | null }[] | null;
};

let nextToastId = 0;
const Ctx = createContext<{ tick: number }>({ tick: 0 });
// `tick` goes up on every event, so screens (like the owner's 🔔 badge) can refresh.
export const useLiveTick = () => useContext(Ctx).tick;

async function brief(orderId: string): Promise<Brief | null> {
  const { data } = await supabase
    .from('orders')
    .select(
      'id, order_no, client_name, title, taken_by, taker:profiles!orders_taken_by_fkey(full_name), branch:branches(name), items:order_items(id, name, received_at)',
    )
    .eq('id', orderId)
    .maybeSingle();
  return (data as unknown as Brief) ?? null;
}

const itemName = (ev: OrderEvent, o: Brief) => (o.items ?? []).find((i) => i.id === ev.item_id)?.name.split('\n')[0] ?? t('a product');

function ownerToast(ev: OrderEvent, o: Brief, who: string): Omit<Toast, 'id'> | null {
  const href = `/order/${o.id}`;
  const items = o.items ?? [];
  const progress = t('{0}/{1} received', [items.filter((i) => i.received_at).length, items.length]);
  if (ev.kind === 'item_received') return { icon: '☑️', title: t('{0}: {1} arrived', [o.order_no, itemName(ev, o)]), body: `${who} · ${progress} · ${o.client_name}`, href };
  if (ev.kind === 'item_unreceived') return { icon: '↩️', title: t('{0}: {1} switched OFF', [o.order_no, itemName(ev, o)]), body: `${who} · ${progress}`, href };
  if (ev.kind === 'driver_set') return { icon: '🚚', title: t('{0}: driver {1}', [o.order_no, ev.note ?? '']), body: `${who} · ${o.client_name}`, href };
  if (ev.kind === 'note') return { icon: '📝', title: t('Note on {0}', [o.order_no]), body: `${who}: ${ev.note ?? ''}`, href };
  if (ev.kind === 'delivery_undone') return { icon: '↩️', title: t('{0}: delivery undone', [o.order_no]), body: `${who}: ${ev.note ?? ''}`, href };
  if (ev.kind === 'pending') return { icon: '↩️', title: t('{0} is back to Pending', [o.order_no]), body: t('A product was switched OFF · {0}', [progress]), href };
  if (ev.kind === 'item_issue') return { icon: '⚠️', title: t('Problem on {0}: {1}', [o.order_no, itemName(ev, o)]), body: `${who}: ${ev.note ?? ''}`, href };
  if (ev.kind === 'taken') return { icon: '👷', title: t('{0} took {1}', [who, o.order_no]), body: `${o.client_name} · ${o.branch?.name ? t(o.branch.name) : ''}`, href };
  if (ev.kind === 'in_stock') return { icon: '📦', title: t('{0} is all in stock', [o.order_no]), body: t('Every product received · {0}', [o.client_name]), href };
  if (ev.kind === 'delivered') return { icon: '✅', title: t('{0} delivered', [o.order_no]), body: `${who} · ${o.client_name}`, href };
  return null;
}

// there is one worker: he hears about every change the owner/employees make (not his own)
function workerToast(ev: OrderEvent, o: Brief): Omit<Toast, 'id'> | null {
  const href = `/job/${o.id}`;
  if (ev.kind === 'created') return { icon: '🆕', title: t('New order {0}', [o.order_no ?? '']), body: `${o.branch?.name ? t(o.branch.name) : ''} · ${o.title}`, href };
  if (ev.kind === 'edited') return { icon: '✏️', title: t('{0} was edited', [o.order_no]), body: t('The owner changed this order. Check the details.'), href };
  if (ev.kind === 'item_issue_fixed') return { icon: '👍', title: t('{0}: problem fixed', [o.order_no]), body: eventText({ ...ev, item: { name: itemName(ev, o) } }).label, href };
  if (ev.kind === 'pending' || ev.kind === 'in_stock' || ev.kind === 'delivered') {
    const label = t(ev.kind === 'pending' ? 'Pending' : ev.kind === 'in_stock' ? 'In Stock' : 'Delivered');
    return { icon: '⚠️', title: t('{0} set to {1}', [o.order_no, label]), body: t('The owner changed the status.'), href };
  }
  return null;
}

// 🚚 the delivery supervisor: new orders to plan, orders that became ready, changes to the plan
function deliveryToast(ev: OrderEvent, o: Brief): Omit<Toast, 'id'> | null {
  const href = `/dispatch/${o.id}`;
  const where = `${o.branch?.name ? t(o.branch.name) : ''} · ${o.client_name}`;
  if (ev.kind === 'created') return { icon: '🆕', title: t('New order {0}: choose a driver', [o.order_no ?? '']), body: where, href };
  if (ev.kind === 'in_stock') return { icon: '📦', title: t('{0} is ready to deliver', [o.order_no]), body: t('All products are in stock. {0}', [where]), href };
  if (ev.kind === 'edited') return { icon: '✏️', title: t('{0} was edited', [o.order_no]), body: t('Check the delivery date and address.'), href };
  if (ev.kind === 'delivered') return { icon: '✅', title: t('{0} delivered', [o.order_no]), body: where, href };
  if (ev.kind === 'delivery_undone' || ev.kind === 'pending') return { icon: '↩️', title: t('{0} is back to Pending', [o.order_no]), body: where, href };
  if (ev.kind === 'driver_set' || ev.kind === 'driver_removed')
    return { icon: '🚚', title: t('Driver changed on {0}', [o.order_no]), body: ev.kind === 'driver_set' ? t('Driver: {0}', [ev.note ?? '']) : t('Driver removed'), href };
  return null;
}

async function whoName(id: string | null | undefined) {
  if (!id) return t('The worker');
  const { data } = await supabase.from('profiles').select('full_name').eq('id', id).maybeSingle();
  return (data?.full_name as string | undefined) ?? t('The worker');
}

export function LiveEventsProvider({ children }: { children: ReactNode }) {
  const { session, profile } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [tick, setTick] = useState(0);
  const [queue, setQueue] = useState<Toast[]>([]);
  const [slide] = useState(() => new Animated.Value(-160));
  const toast = queue[0] ?? null;

  const push = useCallback((t: Omit<Toast, 'id'>) => {
    nextToastId += 1;
    const id = nextToastId;
    setQueue((q) => [...q, { ...t, id }]);
  }, []);

  const closing = useRef(false);
  const close = useCallback(() => {
    if (closing.current) return; // tapped ✕ while it was already closing
    closing.current = true;
    Animated.timing(slide, { toValue: -160, duration: 200, useNativeDriver: true }).start(() => {
      closing.current = false;
      setQueue((q) => q.slice(1));
    });
  }, [slide]);

  // show the first banner in the queue for 4.5 seconds, then the next one
  const currentId = toast?.id;
  useEffect(() => {
    if (!currentId) return;
    slide.setValue(-160);
    Animated.spring(slide, { toValue: 0, useNativeDriver: true, friction: 9 }).start();
    const t = setTimeout(close, 4500);
    return () => clearTimeout(t);
  }, [currentId, slide, close]);

  const me = session ? profile?.id : undefined;
  const role = profile?.role;

  useEffect(() => {
    if (!me || !role || role === 'accountant') return; // the accountant only looks at money
    const ch = supabase
      .channel(`events-${me}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'order_events' }, async (payload) => {
        const ev = payload.new as OrderEvent;
        setTick((n) => n + 1);
        if (!ev.order_id || ev.by_user === me) return; // never tell people about their own actions
        const o = await brief(ev.order_id);
        if (!o) return;
        const toastNow =
          role === 'worker' ? workerToast(ev, o) : role === 'delivery' ? deliveryToast(ev, o) : ownerToast(ev, o, await whoName(ev.by_user)); // owners + employees
        if (toastNow) push(toastNow);
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [me, role, push]);

  // edit access: requests reach the owner / supervisor, answers reach the employee
  useEffect(() => {
    if (!me || !(ownerLike(role) || role === 'employee')) return;
    const ch = supabase
      .channel(`access-${me}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'edit_access' }, async (payload) => {
        const r = payload.new as { order_id: string; requested_by: string; status: string; until: string | null; kind?: string; from_branch?: string | null; to_branch?: string | null };
        const bname = (id?: string | null) => t(cachedBranches().find((b) => b.id === id)?.name ?? id ?? '');
        if (!r?.order_id) return;
        setTick((n) => n + 1);
        const { data: o } = await supabase.from('orders').select('order_no, client_name').eq('id', r.order_id).maybeSingle();
        const no = (o?.order_no as string | undefined) ?? '';
        if (ownerLike(role) && payload.eventType === 'INSERT' && r.kind === 'branch')
          push({
            icon: '🔀',
            title: t('Move order: {0} · {1}', [await whoName(r.requested_by), no]),
            body: `${bname(r.from_branch)} → ${bname(r.to_branch)}`,
            href: `/order/${r.order_id}`,
          });
        else if (ownerLike(role) && payload.eventType === 'INSERT')
          push({
            icon: r.kind === 'price' ? '💰' : r.kind === 'order' ? '✏️' : '🔑',
            title:
              r.kind === 'price'
                ? t('Permission to edit price: {0} · {1}', [await whoName(r.requested_by), no])
                : r.kind === 'order'
                  ? t('Permission to edit order: {0} · {1}', [await whoName(r.requested_by), no])
                  : t('{0} asks to edit {1}', [await whoName(r.requested_by), no]),
            body: (o?.client_name as string | undefined) ?? '',
            href: `/order/${r.order_id}`,
          });
        if (role === 'employee' && payload.eventType === 'UPDATE' && r.requested_by === me && r.kind === 'branch') {
          if (r.status === 'granted') push({ icon: '🔀', title: t('Order moved: {0}', [no]), body: t('Now in {0}.', [bname(r.to_branch)]), href: '/orders' });
          if (r.status === 'refused') push({ icon: '✕', title: t('Move refused: {0}', [no]), body: t('It stays in {0}.', [bname(r.from_branch)]), href: `/order/${r.order_id}` });
        } else if (role === 'employee' && payload.eventType === 'UPDATE' && r.requested_by === me) {
          if (r.status === 'granted')
            push({
              icon: '🔓',
              title: t('Access given: {0}', [no]),
              body:
                r.kind === 'price'
                  ? t('You can edit the price and payments for 30 minutes.')
                  : r.kind === 'order'
                    ? t('You can edit the order details for 30 minutes.')
                    : t('You can edit everything, prices too, for 30 minutes.'),
              href: `/order/${r.order_id}`,
            });
          if (r.status === 'refused') push({ icon: '✕', title: t('Access refused: {0}', [no]), body: t('The owner said no.'), href: `/order/${r.order_id}` });
        }
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [me, role, push]);

  // 📥 warehouse arrivals: the owner / supervisor hear about new ones
  useEffect(() => {
    if (!me || !(ownerLike(role) || role === 'employee')) return; // employees: only their branch reaches them
    const ch = supabase
      .channel(`arrivals-${me}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'stock_arrivals' }, async (payload) => {
        const r = payload.new as { id: string; arrival_no: string; received_by: string | null; factory_id: string | null };
        setTick((n) => n + 1);
        if (r.received_by === me) return;
        const { data: f } = await supabase.from('factories').select('name').eq('id', r.factory_id ?? '').maybeSingle();
        push({
          icon: '📥',
          title: t('New in the warehouse: {0}', [r.arrival_no]),
          body: t('{0} · from {1}', [await whoName(r.received_by ?? ''), (f?.name as string | undefined) ?? '—']),
          href: `/warehouse/${r.id}`,
        });
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [me, role, push]);

  // the accountant's reports: only the owner and the supervisor hear about them
  useEffect(() => {
    if (!me || !ownerLike(role)) return;
    const ch = supabase
      .channel(`reports-${me}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'staff_reports' }, async (payload) => {
        const r = payload.new as StaffReport;
        setTick((n) => n + 1);
        const who = await whoName(r.by_user);
        if (r.driver_id) {
          const { data: d } = await supabase.from('drivers').select('name').eq('id', r.driver_id).maybeSingle();
          push({ icon: '🚚', title: t('Report about driver {0}', [(d?.name as string | undefined) ?? '']), body: `${who}: ${r.body}`, href: r.order_id ? `/order/${r.order_id}` : '/activity?tab=reports' });
        } else push({ icon: '📝', title: t('Report from {0}', [who]), body: r.body, href: '/activity?tab=reports' });
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [me, role, push]);


  return (
    <Ctx.Provider value={{ tick }}>
      {children}
      {toast ? (
        <Animated.View pointerEvents="box-none" style={[st.wrap, { top: insets.top + 6, transform: [{ translateY: slide }] }]}>
          <Pressable
            style={({ pressed }) => [st.card, pressed && { opacity: 0.9 }]}
            onPress={() => {
              const href = toast.href;
              close();
              router.push(href as never);
            }}>
            <Text style={st.icon}>{toast.icon}</Text>
            <View style={{ flex: 1 }}>
              <Text style={st.title} numberOfLines={1}>
                {toast.title}
              </Text>
              {toast.body ? (
                <Text style={st.body} numberOfLines={2}>
                  {toast.body}
                </Text>
              ) : null}
            </View>
            <Pressable onPress={close} hitSlop={12}>
              <Text style={st.x}>✕</Text>
            </Pressable>
          </Pressable>
        </Animated.View>
      ) : null}
    </Ctx.Provider>
  );
}

const st = StyleSheet.create({
  wrap: { position: 'absolute', left: 10, right: 10, zIndex: 1000 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: C.ink,
    borderRadius: R.lg,
    paddingVertical: 12,
    paddingHorizontal: 14,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  icon: { fontSize: 24 },
  title: { color: C.white, fontWeight: '800', fontSize: 15 },
  body: { color: '#D9CFCD', fontSize: 13, marginTop: 2 },
  x: { color: '#9E9391', fontSize: 15, fontWeight: '700', paddingLeft: 4 },
});
