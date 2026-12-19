import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { forgetPush } from './push';
import { supabase } from './supabase';
import type { Profile, Role } from './types';
import { t } from './i18n';

type AuthState = {
  ready: boolean;
  session: Session | null;
  profile: Profile | null;
  profileError: string | null;
  branchId: string | null;
  setBranch: (id: string | null) => void;
  signOut: () => Promise<void>;
  loginRefused: string | null; // logged in through the wrong page (e.g. an employee on the Worker login)
  clearLoginRefused: () => void;
};

// The login page says which kind of account it accepts, right before signing in.
// (kept in an object on purpose: the web build's minifier mis-optimised a plain variable here)
const pendingLogin: { role: Role | null } = { role: null };
export function expectRole(r: Role | null) {
  pendingLogin.role = r;
}
const WRONG_DOOR: Record<string, string> = {
  owner: 'This is the owner account. Go back and tap "I’m the Owner".',
  employee: 'This is an employee account. Go back and tap "I’m an Employee".',
  worker: 'This is a worker account. Go back and tap "I’m a Worker".',
  accountant: 'This is the accountant account. Go back and tap "I’m the Accountant".',
  supervisor: 'This is a supervisor account. Go back and tap "I’m a Supervisor".',
  delivery: 'This is the delivery supervisor account. Go back and tap "I’m the Delivery supervisor".',
};

const Ctx = createContext<AuthState | null>(null);
const PROFILE_KEY = 'ro.profile';
const BRANCH_KEY = 'ro.branch';

const readJSON = <T,>(key: string): T | null => {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [loginRefused, setLoginRefused] = useState<string | null>(null);
  const [branchId, setBranchId] = useState<string | null>(() => localStorage.getItem(BRANCH_KEY));

  const loadProfile = useCallback(async (s: Session | null) => {
    if (!s) {
      setProfile(null);
      setProfileError(null);
      return;
    }
    const { data, error } = await supabase
      .from('profiles')
      .select('id, full_name, username, role, active, branch_id')
      .eq('id', s.user.id)
      .maybeSingle();
    if (data) {
      const want: Role | null = pendingLogin.role;
      pendingLogin.role = null;
      if (want !== null && data.role !== want) {
        // wrong login page: never open the app, sign straight back out
        localStorage.removeItem(PROFILE_KEY);
        setProfile(null);
        setProfileError(null);
        setLoginRefused(t(WRONG_DOOR[data.role] ?? 'Your account is not allowed to do this.'));
        await supabase.auth.signOut();
        return;
      }
      setProfile(data as Profile);
      setProfileError(null);
      localStorage.setItem(PROFILE_KEY, JSON.stringify(data));
    } else if (error) {
      // offline: keep working with the last known profile
      const cached = readJSON<Profile>(PROFILE_KEY);
      if (cached && cached.id === s.user.id) setProfile(cached);
      else setProfileError(t('Could not load your account. Check the internet.'));
    } else {
      setProfile(null);
      setProfileError(t('This login has no account in the app yet. Ask the owner.'));
    }
  }, []);

  useEffect(() => {
    let alive = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!alive) return;
      setSession(data.session);
      await loadProfile(data.session);
      if (alive) setReady(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') loadProfile(s);
    });
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, [loadProfile]);

  const setBranch = useCallback((id: string | null) => {
    setBranchId(id);
    if (id) localStorage.setItem(BRANCH_KEY, id);
    else localStorage.removeItem(BRANCH_KEY);
  }, []);

  const signOut = useCallback(async () => {
    await forgetPush(); // this phone stops getting this person's notifications
    localStorage.removeItem(PROFILE_KEY);
    setBranch(null);
    await supabase.auth.signOut();
    setProfile(null);
  }, [setBranch]);

  // employees are locked to their own branch, whatever was picked before
  const effectiveBranch = profile?.role === 'employee' ? profile.branch_id : branchId;
  const clearLoginRefused = useCallback(() => setLoginRefused(null), []);
  const value = useMemo(
    () => ({ ready, session, profile, profileError, branchId: effectiveBranch, setBranch, signOut, loginRefused, clearLoginRefused }),
    [ready, session, profile, profileError, effectiveBranch, setBranch, signOut, loginRefused, clearLoginRefused],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
