// 🔔 Android app: ask once for notifications, keep this phone saved, and open the right screen on tap.
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { onLangChange } from '@/lib/i18n';
import { syncPush } from '@/lib/push';

let opened = ''; // the last notification we already opened (survives screen changes)

export function NativePush() {
  const router = useRouter();
  const last = Notifications.useLastNotificationResponse();

  useEffect(() => {
    void syncPush();
    const off = onLangChange(() => void syncPush());
    return () => off?.();
  }, []);

  useEffect(() => {
    if (!last || last.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const id = last.notification.request.identifier;
    const url = last.notification.request.content.data?.url;
    if (id === opened || typeof url !== 'string') return;
    opened = id;
    router.push(url as never);
  }, [last, router]);

  return null;
}
