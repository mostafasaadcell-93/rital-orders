// 📅 Day filter for the order lists: "Today" by default, tap to pick a day on a calendar,
// ✕ or "All days" to see every day. Matches the day the order was made (created_at, phone's local time).
import { useMemo, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { localDay } from '@/lib/api';
import { getLang, t } from '@/lib/i18n';
import { C } from '@/lib/theme';

/** YYYY-MM-DD of an ISO time, in the phone's own time zone */
export function dayOfIso(iso: string | null | undefined): string {
  return iso ? localDay(new Date(iso)) : '';
}

/** state for one screen: today on open; null = every day */
export function useDayFilter() {
  const [day, setDay] = useState<string | null>(() => localDay(new Date()));
  return { day, setDay, match: (iso: string | null | undefined) => !day || dayOfIso(iso) === day };
}

function label(day: string | null) {
  if (!day) return t('📅 Choose a day');
  const today = localDay(new Date());
  const yesterday = localDay(new Date(Date.now() - 864e5));
  if (day === today) return t('📅 Today');
  if (day === yesterday) return t('📅 Yesterday');
  const [y, m, d] = day.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const sameYear = y === new Date().getFullYear();
  return `📅 ${dt.toLocaleDateString(getLang() === 'ar' ? 'ar-LB' : 'en-GB', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) })}`;
}

/** the chip (first in the filter row). `marked` = days that have orders (dots on the calendar) */
export function DayChip({ day, onChange, marked }: { day: string | null; onChange: (d: string | null) => void; marked?: Set<string> }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <View style={[s.chip, day ? s.chipOn : null]}>
        <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={t('Choose a day')} style={s.chipMain}>
          <Text style={[s.chipTxt, day ? { color: C.white } : null]}>{label(day)}</Text>
        </Pressable>
        {day ? (
          <Pressable onPress={() => onChange(null)} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('Every day')} style={s.x}>
            <Text style={s.xTxt}>✕</Text>
          </Pressable>
        ) : null}
      </View>
      {/* "All days" right next to the day chip */}
      <Pressable onPress={() => onChange(null)} accessibilityRole="button" style={[s.chip, s.chipMain, !day ? s.chipOn : null]}>
        <Text style={[s.chipTxt, !day ? { color: C.white } : null]}>{t('All days')}</Text>
      </Pressable>
      {open ? (
        <DayPicker
          value={day}
          marked={marked}
          onClose={() => setOpen(false)}
          onPick={(d) => {
            onChange(d);
            setOpen(false);
          }}
        />
      ) : null}
    </>
  );
}

const WEEK_EN = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const WEEK_AR = ['ن', 'ث', 'ر', 'خ', 'ج', 'س', 'ح'];

function DayPicker({ value, marked, onPick, onClose }: { value: string | null; marked?: Set<string>; onPick: (d: string | null) => void; onClose: () => void }) {
  const [today] = useState(() => localDay(new Date()));
  const [month, setMonth] = useState(() => {
    const base = value ?? today;
    const [y, m] = base.split('-').map(Number);
    return { y, m: m - 1 };
  });
  const cells = useMemo(() => {
    const first = new Date(month.y, month.m, 1);
    const lead = (first.getDay() + 6) % 7; // Monday first
    const days = new Date(month.y, month.m + 1, 0).getDate();
    const out: (string | null)[] = Array.from({ length: lead }, () => null);
    for (let d = 1; d <= days; d++) out.push(localDay(new Date(month.y, month.m, d)));
    while (out.length % 7) out.push(null);
    return out;
  }, [month]);
  const ar = getLang() === 'ar';
  const title = new Date(month.y, month.m, 1).toLocaleDateString(ar ? 'ar-LB' : 'en-GB', { month: 'long', year: 'numeric' });
  const move = (n: number) => setMonth(({ y, m }) => ({ y: m + n < 0 ? y - 1 : m + n > 11 ? y + 1 : y, m: (m + n + 12) % 12 }));

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose}>
        <Pressable style={s.sheet} onPress={() => {}}>
          <View style={s.head}>
            <Pressable onPress={() => move(-1)} hitSlop={10} style={s.arrow} accessibilityLabel={t('Previous month')}>
              <Text style={s.arrowTxt}>‹</Text>
            </Pressable>
            <Text style={s.month}>{title}</Text>
            <Pressable onPress={() => move(1)} hitSlop={10} style={s.arrow} accessibilityLabel={t('Next month')}>
              <Text style={s.arrowTxt}>›</Text>
            </Pressable>
          </View>
          <View style={s.row}>
            {(ar ? WEEK_AR : WEEK_EN).map((w) => (
              <Text key={w} style={s.week}>{w}</Text>
            ))}
          </View>
          <View style={s.grid}>
            {cells.map((d, i) =>
              d ? (
                <Pressable key={d} style={s.cell} onPress={() => onPick(d)} accessibilityRole="button" accessibilityLabel={d}>
                  <View style={[s.dayBox, d === value && s.daySel, d === today && d !== value && s.dayToday]}>
                    <Text style={[s.dayTxt, d === value && { color: C.white, fontWeight: '800' }, d > today && { color: '#B9B1AF' }]}>{Number(d.slice(8))}</Text>
                  </View>
                  <View style={[s.dot, marked?.has(d) ? { backgroundColor: C.wine } : null]} />
                </Pressable>
              ) : (
                <View key={`e${i}`} style={s.cell} />
              ),
            )}
          </View>
          <View style={s.foot}>
            <Pressable style={s.footBtn} onPress={() => onPick(null)} accessibilityRole="button">
              <Text style={s.footTxt}>{t('Every day')}</Text>
            </Pressable>
            <Pressable style={[s.footBtn, s.footMain]} onPress={() => onPick(today)} accessibilityRole="button">
              <Text style={[s.footTxt, { color: C.white }]}>{t('Today')}</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

// ⬇️ Newest first / ⬆️ Oldest first: one chip, tap to flip
export type SortDir = 'new' | 'old';
let lastDir: SortDir = 'new'; // remembered while the app is open
export function useSortDir() {
  const [dir, setDir] = useState<SortDir>(lastDir);
  return {
    dir,
    setDir: (d: SortDir) => {
      lastDir = d;
      setDir(d);
    },
  };
}
export function sortByDate<T>(list: T[], dir: SortDir, date: (x: T) => string | null | undefined): T[] {
  return [...list].sort((a, b) => {
    const x = date(a) ?? '';
    const y = date(b) ?? '';
    return dir === 'new' ? y.localeCompare(x) : x.localeCompare(y);
  });
}
export function SortChip({ dir, onChange }: { dir: SortDir; onChange: (d: SortDir) => void }) {
  return (
    <Pressable
      onPress={() => onChange(dir === 'new' ? 'old' : 'new')}
      accessibilityRole="button"
      style={[s.chip, s.chipMain, s.sortChip]}>
      <Text style={[s.chipTxt, { color: C.wine }]}>{dir === 'new' ? t('⬇️ Newest first') : t('⬆️ Oldest first')}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  chip: { flexDirection: 'row', alignItems: 'center', borderRadius: 999, backgroundColor: C.stone },
  chipOn: { backgroundColor: C.wine },
  chipMain: { paddingHorizontal: 14, paddingVertical: 8 },
  sortChip: { borderWidth: 1.5, borderColor: C.wine, backgroundColor: C.white },
  chipTxt: { fontSize: 15, fontWeight: '700', color: C.ink },
  x: { paddingRight: 12, paddingLeft: 2, paddingVertical: 8 },
  xTxt: { color: C.white, fontWeight: '900', fontSize: 13 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center', padding: 18 },
  sheet: { width: '100%', maxWidth: 380, backgroundColor: C.white, borderRadius: 20, padding: 16 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  arrow: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: C.stone },
  arrowTxt: { fontSize: 24, fontWeight: '800', color: C.wine, marginTop: -2 },
  month: { fontSize: 17, fontWeight: '800', color: C.ink },
  row: { flexDirection: 'row' },
  week: { flex: 1, textAlign: 'center', color: C.muted, fontSize: 12, fontWeight: '700', paddingVertical: 6 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, alignItems: 'center', paddingVertical: 3 },
  dayBox: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  daySel: { backgroundColor: C.wine },
  dayToday: { borderWidth: 1.5, borderColor: C.wine },
  dayTxt: { fontSize: 15, color: C.ink, fontWeight: '600' },
  dot: { width: 5, height: 5, borderRadius: 3, marginTop: 2 },
  foot: { flexDirection: 'row', gap: 10, marginTop: 12 },
  footBtn: { flex: 1, minHeight: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: C.stone },
  footMain: { backgroundColor: C.wine },
  footTxt: { fontWeight: '800', fontSize: 15, color: C.ink },
});
