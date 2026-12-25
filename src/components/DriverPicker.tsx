// 🚚 Choose the driver of an order, or add a new one (owner + employees).
import { useEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { addDriver, cachedDrivers, fetchDrivers, setOrderDriver } from '@/lib/api';
import { ask, say } from '@/lib/dialog';
import { useAuth } from '@/lib/auth';
import { t } from '@/lib/i18n';
import { friendlyError } from '@/lib/supabase';
import { C, R } from '@/lib/theme';
import { ownerLike, type Driver, type Order } from '@/lib/types';
import { Banner, Btn, Field } from './ui';

type Props = { order: Pick<Order, 'id' | 'order_no' | 'driver_id'>; onClose: () => void; onDone: () => void };

export function DriverPicker({ order, onClose, onDone }: Props) {
  const [drivers, setDrivers] = useState<Driver[]>(cachedDrivers);
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    fetchDrivers()
      .then((d) => {
        setDrivers(d);
        if (!d.length) setAdding(true); // first time ever: straight to "add a driver"
      })
      .catch(() => {});
  }, []);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? drivers.filter((d) => d.name.toLowerCase().includes(s) || (d.phone ?? '').includes(s)) : drivers;
  }, [drivers, q]);

  async function choose(id: string | null) {
    setBusy(id ?? 'none');
    try {
      await setOrderDriver(order.id, id);
      onDone();
      onClose();
    } catch (e) {
      say(t('Could not save'), friendlyError(e));
      setBusy(null);
    }
  }

  async function addAndChoose() {
    if (name.trim().length < 2) return say(t('Driver name'), t('Write the driver’s name.'));
    setBusy('add');
    try {
      const d = await addDriver(name, phone);
      await setOrderDriver(order.id, d.id);
      onDone();
      onClose();
    } catch (e) {
      say(t('Could not add'), friendlyError(e));
      setBusy(null);
    }
  }

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top', 'bottom']}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={st.head}>
            <Text style={st.title}>{t('🚚 Choose the driver')}</Text>
            <Text style={st.sub}>{t('{0} · who is taking this order to the client?', [order.order_no ?? ''])}</Text>
          </View>
          <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
            {drivers.length > 6 ? (
              <TextInput value={q} onChangeText={setQ} placeholder={t('Search driver...')} placeholderTextColor="#A9A1A0" style={st.search} />
            ) : null}
            {!drivers.length ? <Banner tone="warn" text={t('No drivers yet. Add the first one below.')} /> : null}
            {shown.map((d) => {
              const on = d.id === order.driver_id;
              return (
                <Pressable key={d.id} onPress={() => choose(d.id)} disabled={!!busy} style={[st.row, on && st.rowOn]}>
                  <View style={[st.radio, on && st.radioOn]}>{on ? <View style={st.dot} /> : null}</View>
                  <View style={{ flex: 1 }}>
                    <Text style={[st.name, on && { color: C.wine }]}>{d.name}</Text>
                    {d.phone ? <Text style={st.phone}>{d.phone}</Text> : null}
                  </View>
                  {busy === d.id ? <Text style={st.phone}>…</Text> : null}
                </Pressable>
              );
            })}

            {adding ? (
              <View style={st.addBox}>
                <Text style={st.addTitle}>{t('＋ New driver')}</Text>
                <Field label={t('Driver name')} value={name} onChangeText={setName} placeholder={t('e.g. Ahmad')} />
                <Field label={t('Phone (optional)')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="+961 70 000 000" />
                <Btn title={t('Add & choose this driver')} busy={busy === 'add'} onPress={addAndChoose} />
              </View>
            ) : (
              <Btn title={t('＋ Add a new driver')} kind="soft" style={{ marginTop: 6 }} onPress={() => setAdding(true)} />
            )}

            {order.driver_id ? (
              <Pressable
                style={{ alignSelf: 'center', marginTop: 18 }}
                hitSlop={8}
                onPress={async () => {
                  if (await ask(t('Remove the driver?'), t('This order will have no driver.'), t('Remove'), true)) choose(null);
                }}>
                <Text style={st.removeTxt}>{t('Remove the driver from this order')}</Text>
              </Pressable>
            ) : null}
          </ScrollView>
          <View style={st.bar}>
            <Btn title={t('Cancel')} kind="ghost" onPress={onClose} />
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

// 🚚 "Which driver took it?": pick one (or add a new one), then confirm.
// Used when the worker finishes an order and when stock is sent out of the warehouse.
export function DriverConfirm({
  title,
  sub,
  initial,
  confirmLabel,
  onConfirm,
  onClose,
}: {
  title: string;
  sub?: string;
  initial?: string | null;
  confirmLabel: (driverName: string) => string;
  onConfirm: (driverId: string, driverName: string) => Promise<void>;
  onClose: () => void;
}) {
  const [drivers, setDrivers] = useState<Driver[]>(cachedDrivers);
  const [pick, setPick] = useState<string | null>(initial ?? null);
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchDrivers()
      .then((d) => {
        setDrivers(d);
        if (!d.length) setAdding(true);
      })
      .catch(() => {});
  }, []);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? drivers.filter((d) => d.name.toLowerCase().includes(s) || (d.phone ?? '').includes(s)) : drivers;
  }, [drivers, q]);
  const chosen = drivers.find((d) => d.id === pick) ?? null;

  async function add() {
    if (name.trim().length < 2) return say(t('Driver name'), t('Write the driver’s name.'));
    setBusy(true);
    try {
      const d = await addDriver(name, phone);
      setDrivers((list) => [...list, d].sort((a, b) => a.name.localeCompare(b.name)));
      setPick(d.id);
      setAdding(false);
      setName('');
      setPhone('');
    } catch (e) {
      say(t('Could not add'), friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!pick) return;
    setBusy(true);
    try {
      await onConfirm(pick, chosen?.name ?? '');
      onClose();
    } catch (e) {
      say(t('Could not save'), friendlyError(e));
      setBusy(false);
    }
  }

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top', 'bottom']}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={st.head}>
            <Text style={st.title}>{title}</Text>
            {sub ? <Text style={st.sub}>{sub}</Text> : null}
          </View>
          <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
            {drivers.length > 6 ? (
              <TextInput value={q} onChangeText={setQ} placeholder={t('Search driver...')} placeholderTextColor="#A9A1A0" style={st.search} />
            ) : null}
            {!drivers.length ? <Banner tone="warn" text={t('No drivers yet. Add the first one below.')} /> : null}
            {shown.map((d) => {
              const on = d.id === pick;
              return (
                <Pressable key={d.id} onPress={() => setPick(d.id)} disabled={busy} style={[st.row, on && st.rowOn]}>
                  <View style={[st.radio, on && st.radioOn]}>{on ? <View style={st.dot} /> : null}</View>
                  <View style={{ flex: 1 }}>
                    <Text style={[st.name, on && { color: C.wine }]}>{d.name}</Text>
                    {d.phone ? <Text style={st.phone}>{d.phone}</Text> : null}
                  </View>
                </Pressable>
              );
            })}
            {adding ? (
              <View style={st.addBox}>
                <Text style={st.addTitle}>{t('＋ New driver')}</Text>
                <Field label={t('Driver name')} value={name} onChangeText={setName} placeholder={t('e.g. Ahmad')} />
                <Field label={t('Phone (optional)')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="+961 70 000 000" />
                <Btn title={t('Add this driver')} busy={busy} onPress={add} />
              </View>
            ) : (
              <Btn title={t('＋ Add a new driver')} kind="soft" style={{ marginTop: 6 }} onPress={() => setAdding(true)} />
            )}
          </ScrollView>
          <View style={[st.bar, { gap: 10 }]}>
            <Btn title={chosen ? confirmLabel(chosen.name) : t('Choose the driver first')} big busy={busy} disabled={!chosen} onPress={confirm} />
            <Btn title={t('Cancel')} kind="ghost" onPress={onClose} />
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

// The driver line on an order: "🚚 Ahmad · 📞" + change, or "🚚 Choose a driver"
// owner / supervisor / 🚚 delivery supervisor choose; everyone else (employees) only sees who it is
export function DriverLine({ order, onChanged }: { order: Order; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const role = useAuth().profile?.role;
  const canChoose = ownerLike(role) || role === 'delivery';
  const d = order.driver;
  if (!canChoose)
    return d ? (
      <View style={st.line}>
        <View style={{ flex: 1 }}>
          <Text style={st.lineLabel}>{t('🚚 Driver')}</Text>
          <Text style={st.lineName}>{d.name}</Text>
        </View>
        {d.phone ? <Btn title="📞" kind="soft" style={{ paddingHorizontal: 16 }} onPress={() => Linking.openURL(`tel:${d.phone}`)} /> : null}
      </View>
    ) : (
      <Text style={st.lineLabel}>{t('🚚 No driver yet. The delivery supervisor chooses it.')}</Text>
    );
  return (
    <>
      {d ? (
        <View style={st.line}>
          <Pressable style={{ flex: 1 }} onPress={() => setOpen(true)} hitSlop={6}>
            <Text style={st.lineLabel}>{t('🚚 Driver')}</Text>
            <Text style={st.lineName}>{d.name}</Text>
          </Pressable>
          {d.phone ? <Btn title="📞" kind="soft" style={{ paddingHorizontal: 16 }} onPress={() => Linking.openURL(`tel:${d.phone}`)} /> : null}
          <Btn title={t('Change')} kind="ghost" style={{ marginLeft: 8 }} onPress={() => setOpen(true)} />
        </View>
      ) : (
        <Btn title={t('🚚 Choose a driver')} kind="soft" onPress={() => setOpen(true)} />
      )}
      {open ? <DriverPicker order={order} onClose={() => setOpen(false)} onDone={onChanged} /> : null}
    </>
  );
}

const st = StyleSheet.create({
  head: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: C.line },
  title: { fontSize: 22, fontWeight: '800', color: C.ink },
  sub: { fontSize: 14, color: C.muted, marginTop: 4 },
  search: { borderWidth: 1.5, borderColor: C.line, borderRadius: R.md, paddingHorizontal: 14, paddingVertical: 11, fontSize: 16, backgroundColor: C.white, marginBottom: 12, color: C.ink },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 15, borderRadius: R.lg, borderWidth: 1.5, borderColor: C.line, marginBottom: 9, backgroundColor: C.white },
  rowOn: { borderColor: C.wine, backgroundColor: C.wineSoft },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: '#CFC6C4', alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: C.wine },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: C.wine },
  name: { fontSize: 16, fontWeight: '700', color: C.ink },
  phone: { fontSize: 14, color: C.muted, marginTop: 2 },
  addBox: { borderWidth: 1.5, borderColor: C.wine, borderStyle: 'dashed', borderRadius: R.lg, padding: 14, marginTop: 6, backgroundColor: C.white },
  addTitle: { fontSize: 16, fontWeight: '800', color: C.wine, marginBottom: 10 },
  removeTxt: { color: C.danger, fontWeight: '700', fontSize: 14 },
  bar: { padding: 16, borderTopWidth: 1, borderTopColor: C.line },
  line: { flexDirection: 'row', alignItems: 'center' },
  lineLabel: { fontSize: 13, color: C.muted, fontWeight: '600' },
  lineName: { fontSize: 17, color: C.ink, fontWeight: '800', marginTop: 2 },
});
