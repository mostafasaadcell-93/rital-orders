import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { newDraft, OrderForm } from '@/components/OrderForm';
import { Banner, Btn } from '@/components/ui';
import { cachedBranches } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { readAutosave } from '@/lib/drafts';
import { saveToOutbox } from '@/lib/outbox';
import { t } from '@/lib/i18n';

const KEY = 'ro.unsaved.new';

export default function NewOrder() {
  const router = useRouter();
  const { branchId } = useAuth();
  const branchName = cachedBranches().find((b) => b.id === branchId)?.name ?? '';

  // if the app closed in the middle of typing, bring that order back
  const [restored] = useState(() => {
    const d = readAutosave(KEY);
    return d && d.branch_id === branchId && (d.client_name || d.title || d.items.some((i) => i.name)) ? d : null;
  });
  const [formKey, setFormKey] = useState(0);
  const [initial, setInitial] = useState(() => restored ?? newDraft(branchId!));

  function startFresh() {
    localStorage.removeItem(KEY);
    setInitial(newDraft(branchId!));
    setFormKey((k) => k + 1);
  }

  return (
    <View style={{ flex: 1 }}>
      {restored && formKey === 0 ? (
        <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
          <Banner tone="warn" text={t('We brought back the order you were typing before. Continue, or start a new one.')} />
          <Btn title={t('Start fresh')} kind="ghost" onPress={startFresh} />
        </View>
      ) : null}
      <OrderForm
        key={formKey}
        initial={initial}
        autosaveKey={KEY}
        branchName={branchName}
        onSave={(d) => {
          saveToOutbox(d);
          router.replace(`/order/${d.id}`);
        }}
      />
    </View>
  );
}
