import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { OrderForm } from '@/components/OrderForm';
import { Banner, Loading } from '@/components/ui';
import { cachedBranches, fetchOrder, fetchPrivate } from '@/lib/api';
import { orderToDraft, readAutosave } from '@/lib/drafts';
import { outboxJob, saveToOutbox } from '@/lib/outbox';
import type { DraftOrder } from '@/lib/types';
import { t } from '@/lib/i18n';

export default function EditOrder() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const key = `ro.unsaved.${id}`;
  const [draft, setDraft] = useState<DraftOrder | null>(() => readAutosave(key) ?? outboxJob(id)?.draft ?? null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (draft) return;
    Promise.all([fetchOrder(id), fetchPrivate(id)])
      .then(([o, p]) => (o ? setDraft(orderToDraft(o, p)) : setErr(t('This order no longer exists.'))))
      .catch(() => setErr(t('No internet: this order is not saved on this phone, so it cannot be edited offline.')));
  }, [id, draft]);

  if (err) return <Banner tone="error" text={err} />;
  if (!draft) return <Loading />;
  return (
    <OrderForm
      initial={draft}
      autosaveKey={key}
      branchName={t(cachedBranches().find((b) => b.id === draft.branch_id)?.name ?? '')}
      onSave={(d) => {
        saveToOutbox(d);
        router.back();
      }}
    />
  );
}
