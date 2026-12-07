import { Redirect, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BranchLogo } from '@/components/order-bits';
import { Banner, Btn, Loading, Logo } from '@/components/ui';
import { cachedBranches, fetchBranches } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { C, R } from '@/lib/theme';
import type { Branch } from '@/lib/types';

export default function Branches() {
  const router = useRouter();
  const { profile, branchId, setBranch } = useAuth();
  const [branches, setBranches] = useState<Branch[]>(cachedBranches);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    fetchBranches()
      .then(setBranches)
      .catch((e) => setErr(e.message));
  }, []);

  function choose(b: Branch) {
    setBranch(b.id);
    router.replace('/orders');
  }

  if (profile?.role === 'employee') return <Redirect href="/orders" />;

  return (
    <ScrollView contentContainerStyle={{ padding: 20 }} contentInsetAdjustmentBehavior="automatic">
      <View style={{ alignItems: 'center', marginVertical: 12 }}>
        <Logo width={110} />
        <Text style={st.hello}>Hi {profile?.full_name?.split(' ')[0] ?? ''} 👋</Text>
        <Text style={st.sub}>Which branch are you working on?</Text>
      </View>
      {err && !branches.length ? <Banner tone="error" text={err} /> : null}
      {!branches.length && !err ? <Loading /> : null}
      {branches.map((b) => (
        <Pressable key={b.id} onPress={() => choose(b)} style={({ pressed }) => [st.card, b.id === branchId && st.on, pressed && { opacity: 0.85 }]}>
          <View style={st.logoTile}>
            <BranchLogo id={b.id} height={40} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[st.name, b.id === branchId && { color: C.white }]}>{b.name}</Text>
            <Text style={[st.brand, b.id === branchId && { color: '#F3D9DA' }]}>
              {b.brand} · orders {b.short}-0001
            </Text>
          </View>
          <Text style={[st.arrow, b.id === branchId && { color: C.white }]}>›</Text>
        </Pressable>
      ))}
      <View style={{ marginTop: 24, gap: 10 }}>
        <Btn title="🔔 Activity (all branches)" kind="ghost" onPress={() => router.push('/activity')} />
        <Btn title="🏭 Factories" kind="ghost" onPress={() => router.push('/factories')} />
        <Btn title="👥 Team (workers & employees)" kind="ghost" onPress={() => router.push('/workers')} />
        <Btn title="👤 My account & password" kind="soft" onPress={() => router.push('/account')} />
      </View>
    </ScrollView>
  );
}

const st = StyleSheet.create({
  hello: { fontSize: 24, fontWeight: '800', color: C.ink, marginTop: 14 },
  sub: { fontSize: 15, color: C.muted, marginTop: 4, marginBottom: 12 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 18, borderRadius: R.lg, backgroundColor: C.stone, marginBottom: 12, borderWidth: 1, borderColor: C.line },
  on: { backgroundColor: C.wine, borderColor: C.wine },
  logoTile: { width: 104, height: 56, borderRadius: R.md, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  name: { fontSize: 18, fontWeight: '800', color: C.ink },
  brand: { fontSize: 13, color: C.muted, marginTop: 2 },
  arrow: { fontSize: 30, color: C.grey, fontWeight: '300' },
});
