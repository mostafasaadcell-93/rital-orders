// The accountant's screens: 💰 Money | 📦 Stock (look only) | 📝 Reports (her notes to the owner)
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { t } from '@/lib/i18n';
import { C } from '@/lib/theme';

type Tab = 'money' | 'stock' | 'reports';

export function AccountantTabs({ active }: { active: Tab }) {
  const router = useRouter();
  const tab = (key: Tab, label: string) => (
    <Pressable
      key={key}
      onPress={() => active !== key && router.replace(`/${key}`)}
      style={[st.tab, active === key && st.on]}
      accessibilityRole="tab"
      accessibilityState={{ selected: active === key }}>
      <Text style={[st.txt, active === key && st.txtOn]}>{label}</Text>
    </Pressable>
  );
  return <View style={st.wrap}>{[tab('money', t('💰 Money')), tab('stock', t('📦 Stock')), tab('reports', t('📝 Reports'))]}</View>;
}

const st = StyleSheet.create({
  wrap: { flexDirection: 'row', backgroundColor: C.stone, borderRadius: 999, padding: 4, marginBottom: 16 },
  tab: { flex: 1, paddingVertical: 10, borderRadius: 999, alignItems: 'center' },
  on: { backgroundColor: C.wine },
  txt: { fontSize: 14, fontWeight: '800', color: C.ink },
  txtOn: { color: C.white },
});
