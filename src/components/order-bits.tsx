import { Image } from 'expo-image';
import { useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { GALLERY_ZAATAR_LOGO_SVG, MAISON_DU_RITAL_LOGO, MAISON_DU_RITAL_LOGO_RATIO } from '@/lib/brand-assets';
import { money } from '@/lib/format';
import { C } from '@/lib/theme';
import { factoryLabel, type OrderItem } from '@/lib/types';
import { Card, Logo, Photo, usePhotoUrls } from './ui';
import { iso, t, tn } from '@/lib/i18n';

const BRANCH_COLORS: Record<string, { fg: string; bg: string }> = {
  'rital-aramoun': { fg: C.wine, bg: C.wineSoft },
  'rital-damour': { fg: '#6B3F1F', bg: '#F3E6D5' }, // Maison du Rital walnut + beige
  'zaatar-beirut': { fg: '#C1272D', bg: '#F1F1F1' }, // Gallery Zaatar red + grey
};

export function BranchTag({ id, name }: { id: string; name?: string | null }) {
  const c = BRANCH_COLORS[id] ?? { fg: C.grey, bg: C.stone };
  return (
    <View style={[st.tag, { backgroundColor: c.bg }]}>
      <Text style={[st.tagText, { color: c.fg }]}>📍 {name ? t(name) : id}</Text>
    </View>
  );
}

// "📦 2 of 4 received" with a little bar (+ problems count)
export function ReceivedProgress({ got, total, issues = 0, compact }: { got: number; total: number; issues?: number; compact?: boolean }) {
  if (!total) return null;
  const all = got === total;
  return (
    <View style={{ marginTop: compact ? 8 : 0 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={[st.progText, compact && { fontSize: 13 }, all && { color: '#1E7A43' }]}>
          {all ? '✅' : '📦'} {compact ? t('{0}/{1} received', [got, total]) : total === 1 ? t('{0} of 1 product received', [got]) : t('{0} of {1} products received', [got, total])}
        </Text>
        {issues ? <Text style={[st.progIssue, compact && { fontSize: 12 }]}>{tn(issues, '⚠️ 1 problem', '⚠️ {0} problems')}</Text> : null}
      </View>
      <View style={[st.bar, compact && { height: 6 }]}>
        <View style={[st.barFill, { width: `${Math.round((got / total) * 100)}%` }, all && { backgroundColor: '#2E9E5B' }]} />
      </View>
    </View>
  );
}

// Items with photos. Pass `prices` only on the owner side: workers never get them.
export function ItemsView({
  items,
  prices,
  currency = 'USD',
  footer,
}: {
  items: OrderItem[];
  prices?: Record<string, number>;
  currency?: string;
  footer?: (it: OrderItem) => ReactNode; // e.g. the worker's "received" switch
}) {
  const urls = usePhotoUrls(items.flatMap((i) => i.photos));
  const [zoom, setZoom] = useState<string | null>(null);

  return (
    <>
      {items.map((it, idx) => {
        const unit = prices?.[it.id];
        return (
          <Card key={it.id} style={it.issue ? { borderColor: '#F2C3BC', borderWidth: 1.5 } : undefined}>
            <View style={st.row}>
              <Text style={st.idx}>{idx + 1}</Text>
              <View style={{ flex: 1 }}>
                <Text style={st.name}>
                  {it.name} <Text style={st.qty}>× {it.qty}</Text>
                </Text>
                {it.factory ? <Detail k={t('🏭 Factory')} v={factoryLabel(it.factory)} /> : null}
                {it.code ? <Detail k={t('Code')} v={it.code} /> : null}
                {it.color ? <Detail k={t('Color')} v={it.color} /> : null}
                {it.dimensions ? <Detail k={t('Size')} v={it.dimensions} /> : null}
                {it.custom_notes ? <Detail k={t('Special')} v={it.custom_notes} strong /> : null}
              </View>
              {prices ? (
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={st.price}>{money((unit ?? 0) * it.qty, currency)}</Text>
                  <Text style={st.unit}>{t('{0} each', [money(unit ?? 0, currency)])}</Text>
                </View>
              ) : null}
            </View>
            {it.photos.length ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, marginTop: 10 }}>
                {it.photos.map((p) => (
                  <Photo key={p} uri={urls[p]} cacheKey={p} size={88} onPress={() => urls[p] && setZoom(p)} />
                ))}
              </ScrollView>
            ) : null}
            {footer?.(it)}
          </Card>
        );
      })}
      <Modal visible={!!zoom} transparent animationType="fade" onRequestClose={() => setZoom(null)}>
        <Pressable style={st.zoomBg} onPress={() => setZoom(null)}>
          {zoom ? (
            <Image source={{ uri: urls[zoom], cacheKey: zoom }} style={{ width: '100%', height: '80%' }} contentFit="contain" />
          ) : null}
          <Text style={st.zoomHint}>{t('Tap to close')}</Text>
        </Pressable>
      </Modal>
    </>
  );
}

function Detail({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <Text style={[st.detail, strong && st.detailStrong]}>
      <Text style={st.k}>{k}: </Text>
      {iso(v)}
    </Text>
  );
}

const st = StyleSheet.create({
  tag: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  tagText: { fontSize: 12, fontWeight: '700' },
  row: { flexDirection: 'row', gap: 10 },
  idx: { width: 22, height: 22, borderRadius: 11, backgroundColor: C.stone, textAlign: 'center', lineHeight: 22, fontSize: 12, fontWeight: '700', color: C.grey, overflow: 'hidden' },
  name: { fontSize: 16, fontWeight: '700', color: C.ink },
  qty: { color: C.wine, fontWeight: '800' },
  detail: { fontSize: 14, color: C.muted, marginTop: 3, lineHeight: 19 },
  detailStrong: { color: C.ink, backgroundColor: '#FDF1D8', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 3, overflow: 'hidden' },
  k: { color: C.wine, fontWeight: '700' },
  price: { fontSize: 15, fontWeight: '800', color: C.ink },
  unit: { fontSize: 12, color: C.muted, marginTop: 2 },
  progText: { fontSize: 15, fontWeight: '800', color: C.ink },
  progIssue: { fontSize: 13, fontWeight: '800', color: C.danger },
  bar: { height: 8, borderRadius: 4, backgroundColor: C.stone, marginTop: 6, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 4, backgroundColor: C.wine },
  zoomBg: { flex: 1, backgroundColor: 'rgba(0,0,0,.92)', alignItems: 'center', justifyContent: 'center', padding: 12 },
  zoomHint: { color: '#bbb', marginTop: 12 },
});


// Each branch's own logo (used on the owner's branch picker)
export function BranchLogo({ id, height = 44 }: { id: string; height?: number }) {
  if (id === 'rital-damour')
    return (
      <Image
        source={{ uri: MAISON_DU_RITAL_LOGO }}
        style={{ height, width: height * MAISON_DU_RITAL_LOGO_RATIO, borderRadius: 6 }}
        contentFit="cover"
      />
    );
  if (id === 'zaatar-beirut') return <SvgXml xml={GALLERY_ZAATAR_LOGO_SVG} height={height} width={height * (523 / 268)} />;
  return <Logo width={height * 3} />;
}
