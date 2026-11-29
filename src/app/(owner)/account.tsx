import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text } from 'react-native';
import { Btn, Card, Field, Section } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { friendlyError, supabase } from '@/lib/supabase';
import { C } from '@/lib/theme';

export default function Account() {
  const { session, profile, signOut } = useAuth();
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);

  async function change() {
    if (pw.length < 8) return Alert.alert('Password', 'Use at least 8 characters.');
    if (pw !== pw2) return Alert.alert('Password', 'The two passwords are not the same.');
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) {
      const m = /different from the old/i.test(error.message) ? 'That is already your password.' : friendlyError(error);
      return Alert.alert('Could not change it', m);
    }
    setPw('');
    setPw2('');
    Alert.alert('Done ✅', 'Your password was changed. Use the new one next time you log in.');
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="automatic">
        <Card>
          <Text style={st.name}>{profile?.full_name}</Text>
          <Text style={st.email}>{session?.user.email}</Text>
          <Text style={st.role}>👑 Owner</Text>
        </Card>

        <Section title="Change password">
          <Field label="New password" value={pw} onChangeText={setPw} secureTextEntry placeholder="At least 8 characters" textContentType="newPassword" />
          <Field label="Repeat new password" value={pw2} onChangeText={setPw2} secureTextEntry placeholder="Same again" textContentType="newPassword" />
          <Btn title="Change password" busy={busy} onPress={change} disabled={!pw || !pw2} />
          <Text style={st.hint}>Needs internet. Your other phones stay logged in.</Text>
        </Section>

        <Btn title="Log out" kind="ghost" onPress={signOut} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const st = StyleSheet.create({
  name: { fontSize: 20, fontWeight: '800', color: C.ink },
  email: { fontSize: 15, color: C.muted, marginTop: 2 },
  role: { fontSize: 14, color: C.wine, fontWeight: '700', marginTop: 8 },
  hint: { fontSize: 13, color: C.muted, marginTop: 8 },
});
