// A small "write a message" sheet: notes to the owner, the reason for undoing a delivery...
import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { say } from '@/lib/dialog';
import { t } from '@/lib/i18n';
import { friendlyError } from '@/lib/supabase';
import { C } from '@/lib/theme';
import { Btn, Field } from './ui';

type Props = {
  title: string;
  hint: string;
  label: string;
  placeholder: string;
  sendLabel: string;
  onSend: (message: string) => Promise<void>;
  onClose: () => void;
};

export function NoteModal({ title, hint, label, placeholder, sendLabel, onSend, onClose }: Props) {
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  async function send() {
    if (!msg.trim()) return say(t('Write something first'), hint);
    setBusy(true);
    try {
      await onSend(msg.trim());
      onClose();
    } catch (e) {
      say(t('Could not send'), friendlyError(e));
      setBusy(false);
    }
  }
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top', 'bottom']}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={{ padding: 16, flex: 1 }}>
            <Text style={st.title}>{title}</Text>
            <Text style={st.hint}>{hint}</Text>
            <Field label={label} value={msg} onChangeText={setMsg} multiline autoFocus placeholder={placeholder} />
          </View>
          <View style={st.bar}>
            <Btn title={t('Cancel')} kind="ghost" style={{ flex: 1 }} onPress={onClose} />
            <Btn title={sendLabel} style={{ flex: 1.4 }} busy={busy} onPress={send} />
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const st = StyleSheet.create({
  title: { fontSize: 22, fontWeight: '800', color: C.ink },
  hint: { fontSize: 14, color: C.muted, marginTop: 6, marginBottom: 14, lineHeight: 20 },
  bar: { flexDirection: 'row', gap: 10, padding: 16, borderTopWidth: 1, borderTopColor: C.line },
});
