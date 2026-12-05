import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text } from 'react-native';
import { Banner, Btn, Field } from '@/components/ui';
import { ownerSignup } from '@/lib/api';
import { friendlyError, supabase, workerEmail } from '@/lib/supabase';
import { C } from '@/lib/theme';

export default function Login() {
  const { role = 'worker' } = useLocalSearchParams<{ role?: string }>();
  const isOwner = role === 'owner';
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const signup = isOwner && mode === 'signup';

  const [name, setName] = useState('');
  const [id, setId] = useState('');
  const [secret, setSecret] = useState('');
  const [secret2, setSecret2] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function login(email: string, password: string) {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) setErr(friendlyError(error));
    // success: the app moves to the right screen by itself
  }

  async function submit() {
    setErr(null);
    if (!signup) {
      if (!id.trim() || !secret) return setErr(isOwner ? 'Enter your email and password.' : 'Enter your username and PIN.');
      setBusy(true);
      await login(isOwner ? id.trim().toLowerCase() : workerEmail(id), secret);
      setBusy(false);
      return;
    }
    // new owner account
    if (name.trim().length < 2) return setErr('Enter your full name.');
    if (!id.trim()) return setErr('Enter your email.');
    if (secret.length < 8) return setErr('Password must be at least 8 characters.');
    if (secret !== secret2) return setErr('The two passwords are not the same.');
    if (!code.trim()) return setErr('Enter the owner invite code.');
    setBusy(true);
    try {
      const email = id.trim().toLowerCase();
      await ownerSignup({ full_name: name.trim(), email, password: secret, code: code.trim() });
      await login(email, secret);
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  function switchMode(m: 'login' | 'signup') {
    setMode(m);
    setErr(null);
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ title: isOwner ? (signup ? 'New owner account' : 'Owner login') : 'Worker login' }} />
      <ScrollView contentContainerStyle={{ padding: 24 }} keyboardShouldPersistTaps="handled">
        <Text style={{ fontSize: 26, fontWeight: '800', color: C.ink, marginBottom: 6 }}>
          {signup ? 'Create your account 👑' : isOwner ? 'Welcome back 👑' : 'Ready to work 🔧'}
        </Text>
        <Text style={{ color: C.muted, marginBottom: 24, fontSize: 15, lineHeight: 21 }}>
          {signup
            ? 'For owners only. You need the invite code from the owner (in his "My account" page).'
            : isOwner
              ? 'Log in with your owner email and password.'
              : 'Log in with the username and 6-digit PIN the owner gave you.'}
        </Text>
        {err ? <Banner tone="error" text={err} /> : null}

        {signup ? <Field label="Full name" value={name} onChangeText={setName} placeholder="e.g. Ahmad Rital" /> : null}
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
          placeholder={signup ? 'At least 8 characters' : isOwner ? 'Password' : '6 digits'}
          textContentType={signup ? 'newPassword' : 'password'}
          onSubmitEditing={signup ? undefined : submit}
        />
        {signup ? (
          <>
            <Field label="Repeat password" value={secret2} onChangeText={setSecret2} secureTextEntry placeholder="Same again" textContentType="newPassword" />
            <Field
              label="Owner invite code"
              value={code}
              onChangeText={(v) => setCode(v.toUpperCase())}
              autoCapitalize="characters"
              autoCorrect={false}
              placeholder="e.g. K7M2QX9P"
              onSubmitEditing={submit}
            />
          </>
        ) : null}

        <Btn title={signup ? 'Create account' : 'Log in'} onPress={submit} busy={busy} big style={{ marginTop: 8 }} />

        {isOwner ? (
          <Pressable onPress={() => switchMode(signup ? 'login' : 'signup')} hitSlop={10} style={{ marginTop: 22, alignItems: 'center' }}>
            <Text style={{ color: C.wine, fontWeight: '700', fontSize: 15 }}>
              {signup ? 'Already have an account? Log in' : 'New owner? Create an account'}
            </Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
