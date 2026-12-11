// 🚚 Notes for the driver: kept on the order (everyone on it sees them),
// and sent to the driver on WhatsApp in one tap (drivers have no app).
import { useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { addDriverNote } from '@/lib/api';
import { dayOnly, when } from '@/lib/format';
import { t } from '@/lib/i18n';
import { C } from '@/lib/theme';
import type { Order, OrderEvent } from '@/lib/types';
import { NoteModal } from './NoteModal';
import { Btn, Card } from './ui';

// Lebanese numbers: "03 123456" -> 9613123456 (WhatsApp needs the country code)
export function waNumber(phone: string): string {
  let d = phone.replace(/[^\d]/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('961')) return d;
  else if (d.startsWith('0')) d = '961' + d.slice(1);
  else if (d.length <= 8) d = '961' + d;
  return d;
}

type Props = {
  order: Order;
  events: OrderEvent[];
  canWrite: boolean; // worker, owner, the branch's employees. The accountant only looks.
  address?: string | null; // owner / employees only: goes in the WhatsApp message
  onChanged?: () => void;
};

export function DriverNotes({ order, events, canWrite, address, onChanged }: Props) {
  const [writing, setWriting] = useState(false);
  const notes = events.filter((e) => e.kind === 'for_driver');
  const d = order.driver;
  if (!canWrite && !notes.length && !d) return null;

  function whatsapp() {
    const lines = [
      `${order.order_no ?? ''} · ${order.client_name}`,
      order.delivery_date ? t('🚚 Delivery: {0}', [dayOnly(order.delivery_date)]) : null,
      address ? `📍 ${address}` : null,
      '',
      ...notes.map((n) => `• ${n.note}`),
    ].filter((l) => l !== null);
    Linking.openURL(`https://wa.me/${waNumber(d!.phone!)}?text=${encodeURIComponent(lines.join('\n'))}`);
  }

  return (
    <Card style={st.card}>
      <Text style={st.title}>{t('🚚 Notes for the driver ({0})', [notes.length])}</Text>
      <Text style={st.driver}>
        {d ? t('Driver: {0}', [d.name]) + (d.phone ? ` · ${d.phone}` : '') : t('No driver chosen yet.')}
      </Text>
      {notes.map((n) => (
        <View key={n.id} style={st.row}>
          <Text style={st.text}>{n.note}</Text>
          <Text style={st.meta}>
            {n.who?.full_name ?? '—'} · {when(n.at)}
          </Text>
        </View>
      ))}
      {canWrite ? (
        <Btn title={t('✍️ Write a note for the driver')} kind="soft" style={{ marginTop: 10 }} onPress={() => setWriting(true)} />
      ) : null}
      {canWrite && d?.phone && notes.length ? (
        <Btn title={t('💬 Send to {0} on WhatsApp', [d.name])} kind="ghost" style={{ marginTop: 8 }} onPress={whatsapp} />
      ) : null}
      {writing ? (
        <NoteModal
          title={t('🚚 Note for the driver')}
          hint={t('Floor, elevator, fragile parts, what to bring back... It stays on this order, and you can send it to the driver on WhatsApp.')}
          label={t('Your note')}
          placeholder={t('e.g. Glass top is fragile. 3rd floor, no elevator.')}
          sendLabel={t('Save note')}
          onSend={async (m) => {
            await addDriverNote(order.id, m);
            onChanged?.();
          }}
          onClose={() => setWriting(false)}
        />
      ) : null}
    </Card>
  );
}

const st = StyleSheet.create({
  card: { backgroundColor: '#EEF4FB', borderColor: '#C9DBEF' },
  title: { fontSize: 16, fontWeight: '800', color: C.ink },
  driver: { fontSize: 14, color: C.muted, marginTop: 4 },
  row: { borderTopWidth: 1, borderTopColor: '#C9DBEF', paddingTop: 8, marginTop: 8 },
  text: { fontSize: 15, color: C.ink, lineHeight: 21 },
  meta: { fontSize: 12, color: C.muted, marginTop: 4 },
});
