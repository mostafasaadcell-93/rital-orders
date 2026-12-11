// Unread count for the owner's 🔔: workers' updates since he last opened Activity.
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { countUnread, countUnseenReports } from './api';
import { useAuth } from './auth';
import { useLiveTick } from './live-events';
import { ownerLike } from './types';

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
  const role = profile?.role;

  const refresh = useCallback(() => {
    if (!me) return;
    // workers' updates + the accountant's unread reports (owner / supervisor only)
    Promise.all([countUnread(seenSince(), me), ownerLike(role) ? countUnseenReports() : Promise.resolve(0)])
      .then(([a, b]) => setN(a + b))
      .catch(() => {});
  }, [me, role]);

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
