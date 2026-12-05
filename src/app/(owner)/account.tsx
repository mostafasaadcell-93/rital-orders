import { useCallback, useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Banner, Btn, Card, Field, Section } from '@/components/ui';
import { fetchOwnerSettings, setOwnerCode } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { friendlyError, supabase } from '@/lib/supabase';
import { C } from '@/lib/theme';
import { ask, say } from '@/lib/dialog';

export default function Account() {
  const { session, profile, signOut } = useAuth();
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [owners, setOwners] = useState<{ code: string | null; max: number; owners: number } | null>(null);
  const [codeBusy, setCodeBusy] = useState(false);

  const loadOwners = useCallback(() => {
    fetchOwnerSettings()
      .then(setOwners)
      .catch(() => {});
  }, []);
  useEffect(() => {
    loadOwners();
  }, [loadOwners]);

  async function newCode() {
    // 8 characters, no look-alikes (0/O, 1/I)
    const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const code = Array.from({ length: 8 }, () => abc[Math.floor(Math.random() * abc.length)]).join('');
    setCodeBusy(true);
    try {
      await setOwnerCode(code);
      loadOwners();
    } catch (e) {
      say('Could not save', friendlyError(e));
    } finally {
      setCodeBusy(false);
    }
  }

  async function closeSignup() {
    if (!(await ask('Close owner sign-up?', 'The current code stops working. Nobody new can create an owner account until you make a new code.', 'Close it'))) return;
    setCodeBusy(true);
    try {
      await setOwnerCode(null);
      loadOwners();
    } catch (e) {
      say('Could not save', friendlyError(e));
    } finally {
      setCodeBusy(false);
    }
  }

  async function change() {
    if (pw.length < 8) return say('Password', 'Use at least 8 characters.');
    if (pw !== pw2) return say('Password', 'The two passwords are not the same.');
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) {
      const m = /different from the old/i.test(error.message) ? 'That is already your password.' : friendlyError(error);
      return say('Could not change it', m);
    }
    setPw('');
    setPw2('');
    say('Done ✅', 'Your password was changed. Use the new one next time you log in.');
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="automatic">
        <Card>
          <Text style={st.name}>{profile?.full_name}</Text>
          <Text style={st.email}>{session?.user.email}</Text>
          <Text style={st.role}>👑 Owner</Text>
        </Card>

        <Section title={`Owners${owners ? ` · ${owners.owners} of ${owners.max}` : ''}`}>
          <Card>
            {owners?.code ? (
              <>
                <Text style={st.codeLabel}>Owner invite code</Text>
                <Text style={st.code} selectable>
                  {owners.code}
                </Text>
                <Text style={st.hint}>
                  Give it only to the other owners. On the owner login they tap “New owner? Create an account”.
                </Text>
              </>
            ) : (
              <Text style={st.hint}>Owner sign-up is closed. Make a code to let another owner create an account.</Text>
            )}
            {owners && owners.owners >= owners.max ? (
              <View style={{ marginTop: 10 }}>
                <Banner tone="warn" text={`All ${owners.max} owner places are used, so the code won't create more accounts.`} />
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
              <Btn title={owners?.code ? 'New code' : 'Make a code'} kind="soft" busy={codeBusy} onPress={newCode} style={{ flex: 1 }} />
              {owners?.code ? <Btn title="Close sign-up" kind="ghost" onPress={closeSignup} style={{ flex: 1 }} /> : null}
            </View>
          </Card>
        </Section>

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
  hint: { fontSize: 13, color: C.muted, marginTop: 8, lineHeight: 19 },
  codeLabel: { fontSize: 13, color: C.muted, fontWeight: '600' },
  code: { fontSize: 30, fontWeight: '900', letterSpacing: 4, color: C.wine, marginTop: 4 },
});
