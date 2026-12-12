import { useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Banner, Btn, Logo } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { isConfigured } from '@/lib/supabase';
import { C, R } from '@/lib/theme';
import { t } from '@/lib/i18n';
import { LangToggle } from '@/components/Lang';

export default function Welcome() {
  const router = useRouter();
  const { session, profileError, signOut } = useAuth();

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={st.wrap}>
        <View style={st.langRow}>
          <LangToggle />
        </View>
        <View style={st.head}>
          <Logo width={150} />
          <Text style={st.brand}>{t('RITAL ORDERS')}</Text>
          <Text style={st.tag}>{t('Everything your home deserves')}</Text>
        </View>

        {!isConfigured ? (
          <Banner tone="error" text={t('The app is not connected yet: add EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY to the .env file.')} />
        ) : null}
        {session && profileError ? (
          <View style={{ marginBottom: 16 }}>
            <Banner tone="warn" text={profileError} />
            <Btn title={t('Log out')} kind="ghost" onPress={signOut} />
          </View>
        ) : null}

        <Text style={st.q}>{t('Who is using the app?')}</Text>

        <Pressable style={({ pressed }) => [st.role, st.owner, pressed && st.pressed]} onPress={() => router.push('/login?role=owner')}>
          <Text style={st.emoji}>👑</Text>
          <View style={{ flex: 1 }}>
            <Text style={[st.roleTitle, { color: C.white }]}>{t('I’m the Owner')}</Text>
            <Text style={[st.roleText, { color: '#F3D9DA' }]}>{t('Create orders, choose the branch, watch every order live')}</Text>
          </View>
        </Pressable>

        <Pressable style={({ pressed }) => [st.role, st.supervisor, pressed && st.pressed]} onPress={() => router.push('/login?role=supervisor')}>
          <Text style={st.emoji}>🛡️</Text>
          <View style={{ flex: 1 }}>
            <Text style={[st.roleTitle, { color: C.wine }]}>{t('I’m a Supervisor')}</Text>
            <Text style={st.roleText}>{t('Same as the owner, when the owner is away')}</Text>
          </View>
        </Pressable>

        <Pressable style={({ pressed }) => [st.role, st.employee, pressed && st.pressed]} onPress={() => router.push('/login?role=employee')}>
          <Text style={st.emoji}>🧾</Text>
          <View style={{ flex: 1 }}>
            <Text style={st.roleTitle}>{t('I’m an Employee')}</Text>
            <Text style={st.roleText}>{t('Create and follow the orders of your branch')}</Text>
          </View>
        </Pressable>

        <Pressable style={({ pressed }) => [st.role, st.worker, pressed && st.pressed]} onPress={() => router.push('/login?role=worker')}>
          <Text style={st.emoji}>🔧</Text>
          <View style={{ flex: 1 }}>
            <Text style={st.roleTitle}>{t('I’m a Worker')}</Text>
            <Text style={st.roleText}>{t('Check products from all branches as they arrive')}</Text>
          </View>
        </Pressable>

        <Pressable style={({ pressed }) => [st.role, st.worker, pressed && st.pressed]} onPress={() => router.push('/login?role=delivery')}>
          <Text style={st.emoji}>🚚</Text>
          <View style={{ flex: 1 }}>
            <Text style={st.roleTitle}>{t('I’m the Delivery supervisor')}</Text>
            <Text style={st.roleText}>{t('Choose the driver for every order')}</Text>
          </View>
        </Pressable>

        <Pressable style={({ pressed }) => [st.role, st.worker, pressed && st.pressed]} onPress={() => router.push('/login?role=accountant')}>
          <Text style={st.emoji}>🧮</Text>
          <View style={{ flex: 1 }}>
            <Text style={st.roleTitle}>{t('I’m the Accountant')}</Text>
            <Text style={st.roleText}>{t('Review the money of all branches')}</Text>
          </View>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  wrap: { padding: 24, paddingTop: 16, flexGrow: 1 },
  langRow: { flexDirection: 'row', justifyContent: 'flex-end', marginBottom: 16 },
  head: { alignItems: 'center', marginBottom: 36 },
  brand: { marginTop: 14, fontSize: 22, fontWeight: '800', letterSpacing: 4, color: C.wine },
  tag: { marginTop: 4, color: C.grey, fontSize: 14 },
  q: { fontSize: 20, fontWeight: '800', color: C.ink, marginBottom: 14 },
  role: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 20, borderRadius: R.lg, marginBottom: 14 },
  owner: { backgroundColor: C.wine },
  employee: { backgroundColor: C.sandSoft, borderWidth: 1, borderColor: '#EAD6C0' },
  supervisor: { backgroundColor: C.wineSoft, borderWidth: 1.5, borderColor: C.wine },
  worker: { backgroundColor: C.stone, borderWidth: 1, borderColor: C.line },
  pressed: { opacity: 0.85, transform: [{ scale: 0.99 }] },
  emoji: { fontSize: 30 },
  roleTitle: { fontSize: 18, fontWeight: '800', color: C.ink },
  roleText: { fontSize: 14, color: C.muted, marginTop: 3, lineHeight: 19 },
});
