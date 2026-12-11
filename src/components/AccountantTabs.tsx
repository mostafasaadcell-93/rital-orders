// The accountant's two screens: 💰 Money | 📦 Stock (both look only)
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { t } from '@/lib/i18n';
import { C } from '@/lib/theme';

export function AccountantTabs({ active }: { active: 'money' | 'stock' }) {
  const router = useRouter();
  const tab = (key: 'money' | 'stock', label: string) => (
    <Pressable
      key={key}
      onPress={() => active !== key && router.replace(key === 'money' ? '/money' : '/stock')}
      style={[st.tab, active === key && st.on]}
      accessibilityRole="tab"
      accessibilityState={{ selected: active === key }}>
      <Text style={[st.txt, active === key && st.txtOn]}>{label}</Text>
    </Pressable>
  );
  return <View style={st.wrap}>{[tab('money', t('💰 Money')), tab('stock', t('📦 Stock'))]}</View>;
}

const st = StyleSheet.create({
  wrap: { flexDirection: 'row', backgroundColor: C.stone, borderRadius: 999, padding: 4, marginBottom: 16 },
  tab: { flex: 1, paddingVertical: 10, borderRadius: 999, alignItems: 'center' },
  on: { backgroundColor: C.wine },
  txt: { fontSize: 15, fontWeight: '800', color: C.ink },
  txtOn: { color: C.white },
});
