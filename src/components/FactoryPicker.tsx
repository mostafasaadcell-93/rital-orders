// "🏭 Factory" chooser: a button + a list of the existing factories (used by 📥 Warehouse arrivals).
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { C, R } from '@/lib/theme';
import type { Factory } from '@/lib/types';
import { Banner, Btn } from './ui';
import { t } from '@/lib/i18n';

export function FactoryField({
  factories,
  value,
  onChange,
  label = t('🏭 Factory it came from *'),
  sub = t('Only factories already in the list. The owner adds new ones in 🏭 Factories.'),
}: {
  factories: Factory[];
  value: string;
  onChange: (id: string) => void;
  label?: string;
  sub?: string;
}) {
  const [open, setOpen] = useState(false);
  const chosen = factories.find((f) => f.id === value) ?? null;
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={st.label}>{label}</Text>
      <Pressable onPress={() => setOpen(true)} style={({ pressed }) => [st.field, !chosen && st.fieldEmpty, pressed && { opacity: 0.8 }]}>
        {chosen ? (
          <View style={{ flex: 1 }}>
            <Text style={st.name}>{chosen.name}</Text>
            {chosen.name_ar ? <Text style={st.ar}>{chosen.name_ar}</Text> : null}
          </View>
        ) : (
          <Text style={[st.name, { color: C.wine, flex: 1 }]}>{value ? t('Factory removed, choose again') : t('Choose the factory')}</Text>
        )}
        <Text style={st.chev}>▾</Text>
      </Pressable>
      {open ? (
        <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setOpen(false)}>
          <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top', 'bottom']}>
            <View style={st.head}>
              <Text style={st.title}>{t('Which factory did it come from?')}</Text>
              <Text style={st.sub}>{sub}</Text>
            </View>
            <ScrollView contentContainerStyle={{ padding: 16 }}>
              {!factories.length ? <Banner tone="warn" text={t('No factories yet. The owner can add them in 🏭 Factories.')} /> : null}
              {factories.map((f) => {
                const on = f.id === value;
                return (
                  <Pressable
                    key={f.id}
                    onPress={() => {
                      onChange(f.id);
                      setOpen(false);
                    }}
                    style={[st.row, on && st.rowOn]}>
                    <View style={[st.radio, on && st.radioOn]}>{on ? <View style={st.dot} /> : null}</View>
                    <Text style={[st.rowName, on && { color: C.wine }]}>{f.name}</Text>
                    {f.name_ar ? <Text style={st.rowAr}>{f.name_ar}</Text> : null}
                  </Pressable>
                );
              })}
            </ScrollView>
            <View style={st.bar}>
              <Btn title={t('Cancel')} kind="ghost" onPress={() => setOpen(false)} />
            </View>
          </SafeAreaView>
        </Modal>
      ) : null}
    </View>
  );
}

const st = StyleSheet.create({
  label: { fontSize: 13, fontWeight: '600', color: C.muted, marginBottom: 6 },
  field: { flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderColor: C.line, borderRadius: R.md, paddingHorizontal: 14, paddingVertical: 11, backgroundColor: C.white },
  fieldEmpty: { borderColor: C.wine, borderStyle: 'dashed', backgroundColor: C.wineSoft },
  name: { fontSize: 16, fontWeight: '700', color: C.ink },
  ar: { fontSize: 14, color: C.muted, marginTop: 1, writingDirection: 'rtl' },
  chev: { fontSize: 16, color: C.muted, marginLeft: 8 },
  head: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: C.line },
  title: { fontSize: 22, fontWeight: '800', color: C.ink },
  sub: { fontSize: 14, color: C.muted, marginTop: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 15, borderRadius: R.lg, borderWidth: 1.5, borderColor: C.line, marginBottom: 9, backgroundColor: C.white },
  rowOn: { borderColor: C.wine, backgroundColor: C.wineSoft },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: '#CFC6C4', alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: C.wine },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: C.wine },
  rowName: { flex: 1, fontSize: 16, fontWeight: '700', color: C.ink },
  rowAr: { fontSize: 15, color: C.muted, writingDirection: 'rtl' },
  bar: { padding: 16, borderTopWidth: 1, borderTopColor: C.line },
});
