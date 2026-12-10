// "🏭 PDF for factory": 1) choose products  2) choose factory  3) PDF without prices (+ saved in that factory's history)
import { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { fetchFactories, fetchOrderSends, recordFactorySend } from '@/lib/api';
import { say } from '@/lib/dialog';
import { shortDate } from '@/lib/format';
import { shareOrderPdf } from '@/lib/pdf';
import { friendlyError } from '@/lib/supabase';
import { C, R } from '@/lib/theme';
import { factoryLabel, type Factory, type FactorySend, type Order, type OrderPayment, type OrderPrivate } from '@/lib/types';
import { Banner, Btn, Loading, Photo, usePhotoUrls } from './ui';
import { getLang, t, tn } from '@/lib/i18n';

type Props = {
  visible: boolean;
  order: Order;
  priv: OrderPrivate | null;
  payments: OrderPayment[];
  onClose: () => void;
  onSent?: () => void;
};

export function FactoryPdfModal({ visible, order, priv, payments, onClose, onSent }: Props) {
  const items = useMemo(() => order.items ?? [], [order.items]);
  const [step, setStep] = useState<'items' | 'factory'>('items');
  const [picked, setPicked] = useState<string[]>([]);
  const [factoryId, setFactoryId] = useState<string | null>(null);
  const [factories, setFactories] = useState<Factory[] | null>(null);
  const [sends, setSends] = useState<FactorySend[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const urls = usePhotoUrls(visible ? items.map((i) => i.photos[0]).filter((p): p is string => !!p) : []);

  // the parent mounts this fresh on every open, so state starts clean
  useEffect(() => {
    if (!visible) return;
    Promise.all([fetchFactories(), fetchOrderSends(order.id)])
      .then(([f, s]) => {
        setFactories(f);
        setSends(s);
      })
      .catch((e) => setErr(friendlyError(e)));
  }, [visible, order.id]);

  // item id -> where it was already sent: ONE line per factory (the last time), even if sent to it many times
  const sentTo = useMemo(() => {
    const m: Record<string, Map<string, { name: string; at: string }>> = {};
    for (const s of sends) {
      const name = s.factory ? (getLang() === 'ar' ? s.factory.name_ar || s.factory.name : s.factory.name) : t('Factory');
      for (const id of s.item_ids) (m[id] ??= new Map()).set(s.factory_id ?? name, { name, at: s.created_at }); // sends come oldest first
    }
    return Object.fromEntries(Object.entries(m).map(([id, byFactory]) => [id, [...byFactory.values()]]));
  }, [sends]);

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const factory = factories?.find((f) => f.id === factoryId) ?? null;

  async function makePdf() {
    if (!factory || !picked.length) return;
    setBusy(true);
    try {
      const ordered = items.filter((i) => picked.includes(i.id)).map((i) => i.id); // keep the order's item order
      await recordFactorySend(order.id, factory.id, ordered);
      onSent?.();
      onClose();
      await shareOrderPdf(order, priv, payments, { factory: { name: factory.name, nameAr: factory.name_ar, itemIds: ordered } });
    } catch (e) {
      say(t('Could not make the factory PDF'), friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top', 'bottom']}>
        <View style={st.head}>
          <Text style={st.stepNo}>{t('Step {0} of 2', [step === 'items' ? 1 : 2])}</Text>
          <Text style={st.title}>{step === 'items' ? t('Choose products') : t('Choose factory')}</Text>
          <Text style={st.sub}>
            {step === 'items' ? t('{0} · tap the products to send. Prices are never shown to the factory.', [order.order_no]) : tn(picked.length, '1 product from {1}', '{0} products from {1}', [order.order_no])}
          </Text>
        </View>

        {err ? (
          <View style={{ paddingHorizontal: 16 }}>
            <Banner tone="error" text={err} />
          </View>
        ) : null}

        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 24 }}>
          {step === 'items' ? (
            <>
              <View style={st.quick}>
                <Pressable onPress={() => setPicked(items.map((i) => i.id))} hitSlop={8}>
                  <Text style={st.link}>{t('Select all')}</Text>
                </Pressable>
                <Pressable onPress={() => setPicked(items.filter((i) => !sentTo[i.id]).map((i) => i.id))} hitSlop={8}>
                  <Text style={st.link}>{t('Not sent yet')}</Text>
                </Pressable>
                {[...new Map(items.filter((i) => i.factory && i.factory_id).map((i) => [i.factory_id!, i.factory!.name])).entries()].map(([fid, name]) => (
                  <Pressable key={fid} onPress={() => setPicked(items.filter((i) => i.factory_id === fid).map((i) => i.id))} hitSlop={8}>
                    <Text style={st.link}>{t('{0}\'s', [name])}</Text>
                  </Pressable>
                ))}
                <Pressable onPress={() => setPicked([])} hitSlop={8}>
                  <Text style={st.link}>{t('Clear')}</Text>
                </Pressable>
              </View>
              {items.map((it) => {
                const on = picked.includes(it.id);
                const first = it.photos[0];
                return (
                  <Pressable key={it.id} onPress={() => toggle(it.id)} style={[st.item, on ? st.itemOn : st.itemOff]}>
                    <View style={{ opacity: on ? 1 : 0.45 }}>
                      <Photo uri={first ? urls[first] : undefined} cacheKey={first} size={58} />
                    </View>
                    <View style={{ flex: 1, opacity: on ? 1 : 0.55 }}>
                      <Text style={st.itemName} numberOfLines={3}>
                        {it.name}
                      </Text>
                      <Text style={st.itemMeta}>
                        × {it.qty}
                        {it.color ? ` · ${it.color.split('\n')[0]}` : ''}
                      </Text>
                      {it.factory ? <Text style={st.src}>🏭 {factoryLabel(it.factory)}</Text> : null}
                      {(sentTo[it.id] ?? []).map((s, k) => (
                        <View key={k} style={st.sent}>
                          <Text style={st.sentText}>{t('✓ Sent to {0} · {1}', [s.name, shortDate(new Date(s.at))])}
                          </Text>
                        </View>
                      ))}
                    </View>
                    <View style={[st.check, on && st.checkOn]}>{on ? <Text style={st.checkMark}>✓</Text> : null}</View>
                  </Pressable>
                );
              })}
            </>
          ) : !factories ? (
            <Loading />
          ) : !factories.length ? (
            <Banner tone="warn" text={t('No factories yet. The owner can add them in 🏭 Factories.')} />
          ) : (
            factories.map((f) => {
              const on = f.id === factoryId;
              return (
                <Pressable key={f.id} onPress={() => setFactoryId(f.id)} style={[st.fac, on && st.facOn]}>
                  <View style={[st.radio, on && st.radioOn]}>{on ? <View style={st.radioDot} /> : null}</View>
                  <View style={{ flex: 1 }}>
                    <Text style={[st.facName, on && { color: C.wine }]}>{f.name}</Text>
                    {f.name_ar ? <Text style={st.facAr}>{f.name_ar}</Text> : null}
                  </View>
                  {f.phone ? <Text style={st.facPhone}>{f.phone}</Text> : null}
                </Pressable>
              );
            })
          )}
        </ScrollView>

        <View style={st.bar}>
          {step === 'items' ? (
            <>
              <Btn title={t('Cancel')} kind="ghost" style={{ flex: 1 }} onPress={onClose} />
              <Btn
                title={t('Next ({0})', [picked.length])}
                style={{ flex: 1.4 }}
                disabled={!picked.length}
                onPress={() => {
                  // all chosen products come from one factory -> it's already selected
                  const srcs = [...new Set(items.filter((i) => picked.includes(i.id)).map((i) => i.factory_id))];
                  if (srcs.length === 1 && srcs[0]) setFactoryId(srcs[0]);
                  setStep('factory');
                }}
              />
            </>
          ) : (
            <>
              <Btn title={t('Back')} kind="ghost" style={{ flex: 1 }} onPress={() => setStep('items')} />
              <Btn title={t('Make PDF')} style={{ flex: 1.4 }} busy={busy} disabled={!factory} onPress={makePdf} />
            </>
          )}
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const st = StyleSheet.create({
  head: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: C.line },
  stepNo: { fontSize: 12, fontWeight: '700', color: C.wine, letterSpacing: 1, textTransform: 'uppercase' },
  title: { fontSize: 24, fontWeight: '800', color: C.ink, marginTop: 2 },
  sub: { fontSize: 14, color: C.muted, marginTop: 4, lineHeight: 19 },
  quick: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 18, rowGap: 8, marginBottom: 12 },
  link: { color: C.wine, fontWeight: '700', fontSize: 14 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: R.lg, borderWidth: 1.5, marginBottom: 10 },
  itemOff: { borderColor: C.line, backgroundColor: '#FAFAFA' },
  itemOn: { borderColor: C.wine, backgroundColor: C.wineSoft },
  itemName: { fontSize: 15, fontWeight: '700', color: C.ink },
  itemMeta: { fontSize: 13, color: C.muted, marginTop: 2 },
  src: { fontSize: 13, color: C.ink, fontWeight: '600', marginTop: 3 },
  sent: { alignSelf: 'flex-start', backgroundColor: '#E2F4E9', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3, marginTop: 5 },
  sentText: { color: '#1E7A43', fontSize: 12, fontWeight: '700' },
  check: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: '#CFC6C4', alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: C.wine, borderColor: C.wine },
  checkMark: { color: C.white, fontWeight: '900' },
  fac: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: R.lg, borderWidth: 1.5, borderColor: C.line, marginBottom: 10 },
  facOn: { borderColor: C.wine, backgroundColor: C.wineSoft },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: '#CFC6C4', alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: C.wine },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: C.wine },
  facName: { fontSize: 16, fontWeight: '700', color: C.ink },
  facAr: { fontSize: 15, color: C.muted, marginTop: 2, writingDirection: 'rtl' },
  facPhone: { fontSize: 13, color: C.muted },
  bar: { flexDirection: 'row', gap: 10, padding: 16, borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.bg },
});
