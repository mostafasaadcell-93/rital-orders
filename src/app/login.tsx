import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text } from 'react-native';
import { Banner, Btn, Field } from '@/components/ui';
import { friendlyError, supabase, workerEmail } from '@/lib/supabase';
import { C } from '@/lib/theme';

export default function Login() {
  const { role = 'worker' } = useLocalSearchParams<{ role?: string }>();
  const isOwner = role === 'owner';
  const isEmployee = role === 'employee';
  const [id, setId] = useState('');
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit() {
    setErr(null);
    if (!id.trim() || !secret) return setErr(isOwner ? 'Enter your email and password.' : 'Enter your username and PIN.');
    setBusy(true);
    const email = isOwner ? id.trim().toLowerCase() : workerEmail(id);
    const { error } = await supabase.auth.signInWithPassword({ email, password: secret });
    setBusy(false);
    if (error) setErr(friendlyError(error));
    // success: the app moves to the right screen by itself
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ title: isOwner ? 'Owner login' : isEmployee ? 'Employee login' : 'Worker login' }} />
      <ScrollView contentContainerStyle={{ padding: 24 }} keyboardShouldPersistTaps="handled">
        <Text style={{ fontSize: 26, fontWeight: '800', color: C.ink, marginBottom: 6 }}>
          {isOwner ? 'Welcome back 👑' : isEmployee ? 'Welcome 🧾' : 'Ready to work 🔧'}
        </Text>
        <Text style={{ color: C.muted, marginBottom: 24, fontSize: 15 }}>
          {isOwner ? 'Log in with your owner email and password.' : 'Log in with the username and 6-digit PIN the owner gave you.'}
        </Text>
        {err ? <Banner tone="error" text={err} /> : null}
        <Field
          label={isOwner ? 'Email' : 'Username'}
          value={id}
          onChangeText={setId}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType={isOwner ? 'email-address' : 'default'}
          placeholder={isOwner ? 'owner@email.com' : 'e.g. ali'}
          textContentType={isOwner ? 'username' : 'none'}
        />
        <Field
          label={isOwner ? 'Password' : 'PIN'}
          value={secret}
          onChangeText={setSecret}
          secureTextEntry
          keyboardType={isOwner ? 'default' : 'number-pad'}
          maxLength={isOwner ? undefined : 6}
          placeholder={isOwner ? 'Password' : '6 digits'}
          onSubmitEditing={submit}
        />
        <Btn title="Log in" onPress={submit} busy={busy} big style={{ marginTop: 8 }} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
