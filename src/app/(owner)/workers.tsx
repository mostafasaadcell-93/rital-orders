// Team page (owner only): workers (all branches, no prices) + employees (one branch, full access there)
import { Redirect, Stack } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BranchTag } from '@/components/order-bits';
import { Banner, Btn, Card, Chips, Empty, Field, Loading, Section, Tag } from '@/components/ui';
import { cachedBranches, fetchBranches, fetchWorkers, manageWorkers } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ask, say } from '@/lib/dialog';
import { dayOnly } from '@/lib/format';
import { friendlyError } from '@/lib/supabase';
import { C } from '@/lib/theme';
import type { Branch, Profile } from '@/lib/types';
import { t } from '@/lib/i18n';
import { ownerLike } from '@/lib/types';

const randomPin = () => String(Math.floor(100000 + Math.random() * 900000));
type Kind = 'worker' | 'employee' | 'accountant' | 'supervisor' | 'delivery';
const KIND_LABEL: Record<string, string> = { worker: 'Worker', employee: 'Employee', accountant: 'Accountant', supervisor: 'Supervisor', delivery: 'Delivery supervisor' };

export default function Team() {
  const { profile } = useAuth();
  const [team, setTeam] = useState<Profile[] | null>(null);
  const [branches, setBranches] = useState<Branch[]>(cachedBranches);
  const [err, setErr] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [kind, setKind] = useState<Kind>('worker');
  const [branchId, setBranchId] = useState<string>('');
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [pin, setPin] = useState(randomPin);
  const [busy, setBusy] = useState<string | null>(null);
  const [moving, setMoving] = useState<string | null>(null); // employee id whose branch is being changed

  const load = useCallback(async () => {
    try {
      setTeam(await fetchWorkers());
      setErr(null);
    } catch (e) {
      setErr(friendlyError(e));
    }
  }, []);
  useEffect(() => {
    fetchWorkers()
      .then(setTeam)
      .catch((e) => setErr(friendlyError(e)));
    fetchBranches()
      .then(setBranches)
      .catch(() => {});
  }, []);

  const branchName = useCallback((id: string | null) => branches.find((b) => b.id === id)?.name ?? '', [branches]);
  const branchShown = useCallback((id: string | null) => (branchName(id) ? t(branchName(id)) : t('No branch')), [branchName]);
  const employees = useMemo(() => (team ?? []).filter((p) => p.role === 'employee' && !p.removed_at), [team]);
  const workers = useMemo(() => (team ?? []).filter((p) => p.role === 'worker' && !p.removed_at), [team]);
  const accountants = useMemo(() => (team ?? []).filter((p) => p.role === 'accountant' && !p.removed_at), [team]);
  const supervisors = useMemo(() => (team ?? []).filter((p) => p.role === 'supervisor' && !p.removed_at), [team]);
  const dispatchers = useMemo(() => (team ?? []).filter((p) => p.role === 'delivery' && !p.removed_at), [team]);
  const iAmOwner = profile?.role === 'owner'; // only the owner manages supervisors
  const removed = useMemo(() => (team ?? []).filter((p) => !!p.removed_at), [team]);
  const [showRemoved, setShowRemoved] = useState(false);

  async function remove(p: Profile) {
    const ok = await ask(
      t('Remove {0}?', [p.full_name]),
      t(
        'Their login is deleted for good: they can never log in again and they leave the team list. Their name stays on every order they worked on. This cannot be undone.',
      ),
      t('Remove'),
      true,
    );
    if (!ok) return;
    setBusy(p.id);
    try {
      await manageWorkers({ action: 'remove', id: p.id });
      say(t('Done'), t('{0} was removed. Old orders still show the name.', [p.full_name]));
      await load();
    } catch (e) {
      const m = friendlyError(e);
      say(t('Could not remove'), /Unknown action/.test(m) ? t('Update the manage-workers function in Supabase first (see the 0010 step).') : m);
    } finally {
      setBusy(null);
    }
  }

  if (!ownerLike(profile?.role)) return <Redirect href="/orders" />;

  async function add() {
    if (kind === 'employee' && !branchId) return say(t('Branch'), t('Choose which branch this employee works in.'));
    setBusy('add');
    try {
      const u = username.trim().toLowerCase();
      await manageWorkers({
        action: 'create',
        role: kind,
        branch_id: kind === 'employee' ? branchId : undefined,
        full_name: name.trim(),
        username: u,
        pin,
      });
      const where = kind === 'employee' ? t('\nBranch: {0}', [branchShown(branchId)]) : '';
      say(t('{0} added ✅', [t(KIND_LABEL[kind])]), t('Send these to {0}:\n\nUsername: {1}\nPIN: {2}{3}', [name.trim(), u, pin, where]));
      setName('');
      setUsername('');
      setPin(randomPin());
      await load();
    } catch (e) {
      say(t('Could not add'), friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  async function update(p: Profile, body: Record<string, unknown>, done?: string) {
    setBusy(p.id);
    try {
      await manageWorkers({ action: 'update', id: p.id, ...body });
      if (done) say(t('Done'), done);
      setMoving(null);
      await load();
    } catch (e) {
      say(t('Could not update'), friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  const person = (p: Profile) => (
    <Card key={p.id} style={!p.active && { opacity: 0.6 }}>
      <View style={st.head}>
        <View style={{ flex: 1 }}>
          <Text style={st.name}>{p.full_name}</Text>
          <Text style={st.user}>@{p.username}</Text>
        </View>
        {p.active ? <Tag text={t('Active')} color="#1E7A43" bg="#E2F4E9" /> : <Tag text={t('Disabled')} />}
      </View>
      {p.role === 'employee' ? (
        <View style={{ marginTop: 10 }}>
          {moving === p.id ? (
            <Chips
              value={p.branch_id ?? ''}
              onChange={(b) => b !== p.branch_id && update(p, { branch_id: b }, t('{0} now works in {1}.', [p.full_name, branchShown(b)]))}
              options={branches.map((b) => ({ value: b.id, label: t(b.name) }))}
            />
          ) : (
            <BranchTag id={p.branch_id ?? ''} name={branchName(p.branch_id) || t('No branch')} />
          )}
        </View>
      ) : null}
      {p.role === 'supervisor' && !iAmOwner ? (
        <Text style={[st.user, { marginTop: 10 }]}>{t('Only the owner can change supervisors.')}</Text>
      ) : (
        <>
          <View style={st.btns}>
            <Btn
              title={t('New PIN')}
              kind="soft"
              style={{ flex: 1 }}
              busy={busy === p.id}
              onPress={() => {
                const n = randomPin();
                update(p, { pin: n }, t('New PIN for {0}: {1}', [p.full_name, n]));
              }}
            />
            {p.role === 'employee' ? (
              <Btn
                title={moving === p.id ? t('Cancel') : t('Change branch')}
                kind="ghost"
                style={{ flex: 1 }}
                onPress={() => setMoving(moving === p.id ? null : p.id)}
              />
            ) : null}
            <Btn
              title={p.active ? t('Disable') : t('Enable')}
              kind={p.active ? 'ghost' : 'primary'}
              style={{ flex: 1 }}
              busy={busy === p.id}
              onPress={() => update(p, { active: !p.active })}
            />
          </View>
          <Pressable onPress={() => remove(p)} hitSlop={8} style={{ alignSelf: 'flex-start', marginTop: 12 }} disabled={busy === p.id}>
            <Text style={st.remove}>{t('🗑️ Remove from the team')}</Text>
          </Pressable>
        </>
      )}
    </Card>
  );

  return (
    <ScrollView
      contentContainerStyle={{ padding: 16, paddingBottom: 60 }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={C.wine}
          onRefresh={async () => {
            setRefreshing(true);
            await load();
            setRefreshing(false);
          }}
        />
      }>
      <Stack.Screen options={{ title: t('Team') }} />

      <Section title={t('Add to the team')}>
        <Card>
          <Chips<Kind>
            value={kind}
            onChange={setKind}
            options={[
              { value: 'worker', label: t('🔧 Worker') },
              { value: 'employee', label: t('🧾 Employee') },
              { value: 'accountant', label: t('🧮 Accountant') },
              { value: 'delivery', label: t('🚚 Delivery supervisor') },
              ...(iAmOwner ? [{ value: 'supervisor' as Kind, label: t('🛡️ Supervisor') }] : []),
            ]}
          />
          <Text style={st.explain}>
            {kind === 'worker'
              ? t('Stock team: sees orders from all 3 branches (no prices), switches each product ON when it arrives, and delivers.')
              : kind === 'accountant'
                ? t('Looks only: sees the money of all 3 branches (totals, payments, who owes) and ticks ✓ Reviewed. Cannot change anything.')
                : kind === 'supervisor'
                  ? t('Your assistant: can do everything you can (all branches, prices, payments, team), except managing supervisors and your account.')
                  : kind === 'delivery'
                    ? t('Chooses the driver of every order, all 3 branches. Sees products, delivery dates and client address + phone. No prices, cannot change orders.')
                    : t('Branch staff: creates and follows orders of ONE branch only, with prices and payments. Cannot delete orders or see other branches.')}
          </Text>
          {kind === 'employee' ? (
            <View style={{ marginBottom: 12 }}>
              <Text style={st.label}>{t('Branch')}</Text>
              <Chips value={branchId} onChange={setBranchId} options={branches.map((b) => ({ value: b.id, label: t(b.name) }))} />
            </View>
          ) : null}
          <Field
            label={t('Full name')}
            value={name}
            onChangeText={setName}
            placeholder={t('e.g. Ali Hassan')}
            hint={t('Shown on the orders he or she handles.')}
          />
          <Field
            label={t('Username')}
            value={username}
            onChangeText={(v) => setUsername(v.replace(/\s/g, '').toLowerCase())}
            autoCapitalize="none"
            placeholder={t('e.g. ali')}
          />
          <Field label={t('6-digit PIN')} value={pin} onChangeText={(v) => setPin(v.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" />
          <Btn
            title={
              kind === 'employee'
                ? t('Add employee')
                : kind === 'accountant'
                  ? t('Add accountant')
                  : kind === 'supervisor'
                    ? t('Add supervisor')
                    : kind === 'delivery'
                      ? t('Add delivery supervisor')
                      : t('Add worker')
            }
            onPress={add}
            busy={busy === 'add'}
            disabled={!name.trim() || username.length < 3 || pin.length !== 6 || (kind === 'employee' && !branchId)}
          />
        </Card>
      </Section>

      {err ? <Banner tone="error" text={err} /> : null}
      {!team && !err ? <Loading /> : null}

      {team ? (
        <>
          {supervisors.length ? <Section title={t('Supervisors ({0})', [supervisors.length])}>{supervisors.map(person)}</Section> : null}
          <Section title={t('Employees ({0})', [employees.length])}>
            {employees.length ? (
              branches.map((b) => {
                const list = employees.filter((e) => e.branch_id === b.id);
                if (!list.length) return null;
                return (
                  <View key={b.id}>
                    <Text style={st.group}>{t(b.name)}</Text>
                    {list.map(person)}
                  </View>
                );
              })
            ) : (
              <Empty title={t('No employees yet')} text={t('Add one above and choose the branch.')} />
            )}
          </Section>
          <Section title={t('Workers ({0})', [workers.length])}>{workers.length ? workers.map(person) : <Empty title={t('No workers yet')} />}</Section>
          {dispatchers.length ? <Section title={t('🚚 Delivery supervisor ({0})', [dispatchers.length])}>{dispatchers.map(person)}</Section> : null}
          {accountants.length ? <Section title={t('Accountant ({0})', [accountants.length])}>{accountants.map(person)}</Section> : null}
          {removed.length ? (
            <View style={{ marginTop: 8 }}>
              <Pressable onPress={() => setShowRemoved(!showRemoved)} hitSlop={8}>
                <Text style={st.removedHead}>
                  {showRemoved ? '▾' : '▸'} {t('Removed ({0})', [removed.length])}
                </Text>
              </Pressable>
              {showRemoved
                ? removed.map((p) => (
                    <View key={p.id} style={st.removedRow}>
                      <Text style={st.removedName}>{p.full_name}</Text>
                      <Text style={st.user}>
                        {t(KIND_LABEL[p.role] ?? 'Worker')} · {t('removed {0}', [dayOnly(p.removed_at?.slice(0, 10))])}
                      </Text>
                    </View>
                  ))
                : null}
            </View>
          ) : null}
        </>
      ) : null}
      <Text style={st.note}>{t('Disabled accounts are logged out and see nothing. Their name stays on the orders they handled.')}</Text>
    </ScrollView>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center' },
  name: { fontSize: 17, fontWeight: '800', color: C.ink },
  user: { fontSize: 14, color: C.muted, marginTop: 2 },
  btns: { flexDirection: 'row', gap: 8, marginTop: 12 },
  remove: { color: C.danger, fontWeight: '700', fontSize: 14 },
  removedHead: { fontSize: 15, fontWeight: '800', color: C.muted },
  removedRow: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line },
  removedName: { fontSize: 16, fontWeight: '700', color: C.muted },
  explain: { fontSize: 13, color: C.muted, lineHeight: 19, marginTop: 10, marginBottom: 12 },
  label: { fontSize: 13, fontWeight: '600', color: C.muted, marginBottom: 6 },
  group: { fontSize: 14, fontWeight: '800', color: C.ink, marginBottom: 8, marginTop: 4 },
  note: { fontSize: 13, color: C.muted, marginTop: 4, lineHeight: 19 },
});
