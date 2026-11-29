// Unread count for the owner's 🔔: workers' updates since he last opened Activity.
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { countUnread } from './api';
import { useAuth } from './auth';
import { useLiveTick } from './live-events';

const KEY = 'ro.activitySeen';
const listeners = new Set<() => void>();

export function markActivitySeen() {
  localStorage.setItem(KEY, new Date().toISOString());
  listeners.forEach((l) => l());
}

function seenSince(): string {
  // first time: count the last 3 days
  return localStorage.getItem(KEY) ?? new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString();
}

export function useUnread(): number {
  const { profile } = useAuth();
  const tick = useLiveTick();
  const [n, setN] = useState(0);
  const me = profile?.id;

  const refresh = useCallback(() => {
    if (!me) return;
    countUnread(seenSince(), me)
      .then(setN)
      .catch(() => {});
  }, [me]);

  useEffect(() => {
    refresh();
  }, [refresh, tick]);
  useEffect(() => {
    listeners.add(refresh);
    return () => {
      listeners.delete(refresh);
    };
  }, [refresh]);
  useFocusEffect(refresh);
  return n;
}
