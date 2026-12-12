import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text } from 'react-native';
import { Banner, Btn, Field } from '@/components/ui';
import { expectRole, useAuth } from '@/lib/auth';
import { friendlyError, supabase, workerEmail } from '@/lib/supabase';
import { C } from '@/lib/theme';
import { t } from '@/lib/i18n';
import { LangToggle } from '@/components/Lang';

export default function Login() {
  const { role = 'worker' } = useLocalSearchParams<{ role?: string }>();
  const isOwner = role === 'owner';
  const isEmployee = role === 'employee';
  const isAccountant = role === 'accountant';
  const isSupervisor = role === 'supervisor';
  const isDelivery = role === 'delivery';
  const [id, setId] = useState('');
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { loginRefused, clearLoginRefused } = useAuth();
  // a refusal belongs to the page it happened on: clear it when this page opens or closes
  useEffect(() => {
    clearLoginRefused();
    return clearLoginRefused;
  }, [clearLoginRefused, role]);

  async function submit() {
    setErr(null);
    clearLoginRefused();
    if (!id.trim() || !secret) return setErr(isOwner ? t('Enter your email and password.') : t('Enter your username and PIN.'));
    setBusy(true);
    const email = isOwner ? id.trim().toLowerCase() : workerEmail(id);
    // this page only opens its own kind of account (checked as soon as the account loads)
    expectRole(isOwner ? 'owner' : isEmployee ? 'employee' : isAccountant ? 'accountant' : isSupervisor ? 'supervisor' : isDelivery ? 'delivery' : 'worker');
    const { error } = await supabase.auth.signInWithPassword({ email, password: secret });
    setBusy(false);
    if (error) {
      expectRole(null);
      setErr(friendlyError(error));
    }
    // success: the app moves to the right screen by itself
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ title: isOwner ? t('Owner login') : isEmployee ? t('Employee login') : isAccountant ? t('Accountant login') : isSupervisor ? t('Supervisor login') : isDelivery ? t('Delivery supervisor login') : t('Worker login'), headerRight: () => <LangToggle /> }} />
      <ScrollView contentContainerStyle={{ padding: 24 }} keyboardShouldPersistTaps="handled">
        <Text style={{ fontSize: 26, fontWeight: '800', color: C.ink, marginBottom: 6 }}>
          {isOwner ? t('Welcome back 👑') : isEmployee ? t('Welcome 🧾') : isAccountant ? t('Welcome 🧮') : isSupervisor ? t('Welcome 🛡️') : isDelivery ? t('Welcome 🚚') : t('Ready to work 🔧')}
        </Text>
        <Text style={{ color: C.muted, marginBottom: 24, fontSize: 15 }}>
          {isOwner ? t('Log in with your owner email and password.') : t('Log in with the username and 6-digit PIN the owner gave you.')}
        </Text>
        {err || loginRefused ? <Banner tone="error" text={(err ?? loginRefused)!} /> : null}
        <Field
          label={isOwner ? t('Email') : t('Username')}
          value={id}
          onChangeText={setId}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType={isOwner ? 'email-address' : 'default'}
          placeholder={isOwner ? t('owner@email.com') : t('e.g. ali')}
          textContentType={isOwner ? 'username' : 'none'}
        />
        <Field
          label={isOwner ? t('Password') : t('PIN')}
          value={secret}
          onChangeText={setSecret}
          secureTextEntry
          keyboardType={isOwner ? 'default' : 'number-pad'}
          maxLength={isOwner ? undefined : 6}
          placeholder={isOwner ? t('Password') : t('6 digits')}
          onSubmitEditing={submit}
        />
        <Btn title={t('Log in')} onPress={submit} busy={busy} big style={{ marginTop: 8 }} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
