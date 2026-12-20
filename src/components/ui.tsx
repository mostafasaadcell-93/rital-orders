import type React from 'react';
import { Image } from 'expo-image';
import { useEffect, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import { photoUrls } from '@/lib/photos';
import { C, R, STATUS } from '@/lib/theme';
import type { OrderStatus } from '@/lib/types';
import { t } from '@/lib/i18n';

// ---------- logo (same 3 circles as the website) ----------
export function Logo({ width = 120 }: { width?: number }) {
  return (
    <Svg width={width} height={(width * 32) / 96} viewBox="0 0 96 32">
      <Circle cx={16} cy={16} r={15} fill={C.wine} />
      <G fill="#fff">
        <Rect x={7} y={11} width={18} height={3} rx={1} />
        <Rect x={9} y={14} width={2.2} height={9} />
        <Rect x={20.8} y={14} width={2.2} height={9} />
        <Rect x={9} y={18} width={14} height={1.6} />
      </G>
      <Circle cx={48} cy={16} r={15} fill={C.grey} />
      <G fill="#fff">
        <Rect x={41} y={8.5} width={14} height={9} rx={2} />
        <Rect x={37.5} y={13.5} width={4.5} height={9} rx={1.5} />
        <Rect x={54} y={13.5} width={4.5} height={9} rx={1.5} />
        <Rect x={41} y={17} width={14} height={4.5} rx={1} />
        <Rect x={39} y={22.5} width={1.6} height={2.5} />
        <Rect x={55.4} y={22.5} width={1.6} height={2.5} />
      </G>
      <Circle cx={80} cy={16} r={15} fill={C.wine} />
      <G fill="none" stroke="#fff" strokeWidth={1.6}>
        <Rect x={72.5} y={8} width={15} height={15} rx={1.2} />
        <Path d="M72.5 13h15M72.5 18h15" />
      </G>
      <G fill="#fff">
        <Rect x={79} y={10} width={2} height={1.2} rx={0.6} />
        <Rect x={79} y={15} width={2} height={1.2} rx={0.6} />
        <Rect x={79} y={20} width={2} height={1.2} rx={0.6} />
        <Rect x={73.5} y={23} width={1.6} height={2.5} />
        <Rect x={84.9} y={23} width={1.6} height={2.5} />
      </G>
    </Svg>
  );
}

// ---------- buttons ----------
type BtnProps = {
  title: string;
  onPress: () => void;
  kind?: 'primary' | 'ghost' | 'danger' | 'soft';
  busy?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  big?: boolean;
};
export function Btn({ title, onPress, kind = 'primary', busy, disabled, style, big }: BtnProps) {
  const bg = kind === 'primary' ? C.wine : kind === 'danger' ? C.danger : kind === 'soft' ? C.wineSoft : 'transparent';
  const fg = kind === 'primary' || kind === 'danger' ? C.white : C.wine;
  const off = disabled || busy;
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      style={({ pressed }) => [
        s.btn,
        big && s.btnBig,
        { backgroundColor: bg, opacity: off ? 0.55 : pressed ? 0.85 : 1 },
        kind === 'ghost' && s.btnGhost,
        style,
      ]}>
      {busy ? <ActivityIndicator color={fg} /> : <Text style={[s.btnText, big && s.btnTextBig, { color: fg }]}>{title}</Text>}
    </Pressable>
  );
}

// ---------- inputs ----------
// `lines`: a short box where Enter makes a new line (item names, colors, sizes, address)
export function Field({ label, hint, lines, style, ...props }: TextInputProps & { label: string; hint?: string; lines?: boolean }) {
  const multi = props.multiline || lines;
  return (
    <View style={s.field}>
      <Text style={s.label}>{label}</Text>
      <TextInput
        placeholderTextColor="#A9A1A0"
        style={[s.input, props.multiline ? s.inputMulti : lines ? s.inputLines : null, style]}
        {...props}
        multiline={multi}
        submitBehavior={multi ? 'newline' : props.submitBehavior}
      />
      {hint ? <Text style={s.hint}>{hint}</Text> : null}
    </View>
  );
}

export function Section({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <View style={s.section}>
      <View style={s.sectionHead}>
        <Text style={s.sectionTitle}>{title}</Text>
        {right}
      </View>
      {children}
    </View>
  );
}

export function Card({ children, style, onPress }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  if (!onPress) return <View style={[s.card, style]}>{children}</View>;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.card, style, pressed && { opacity: 0.8 }]}>
      {children}
    </Pressable>
  );
}

export function StatusPill({ status }: { status: OrderStatus }) {
  const st = STATUS[status];
  return (
    <View style={[s.pill, { backgroundColor: st.bg }]}>
      <Text style={[s.pillText, { color: st.fg }]}>{t(st.label)}</Text>
    </View>
  );
}

export function Tag({ text, color = C.grey, bg = C.stone }: { text: string; color?: string; bg?: string }) {
  return (
    <View style={[s.pill, { backgroundColor: bg }]}>
      <Text style={[s.pillText, { color }]}>{text}</Text>
    </View>
  );
}

export function Chips<T extends string>({
  options,
  value,
  onChange,
  leading,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  leading?: React.ReactNode;
}) {
  return (
    <View style={s.chips}>
      {leading}
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} onPress={() => onChange(o.value)} style={[s.chip, on && s.chipOn]}>
            <Text style={[s.chipText, on && s.chipTextOn]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Empty({ title, text }: { title: string; text?: string }) {
  return (
    <View style={s.empty}>
      <Text style={s.emptyTitle}>{title}</Text>
      {text ? <Text style={s.emptyText}>{text}</Text> : null}
    </View>
  );
}

export function Banner({ text, tone = 'info' }: { text: string; tone?: 'info' | 'warn' | 'error' }) {
  const bg = tone === 'error' ? '#FBE9E7' : tone === 'warn' ? '#FDF1D8' : C.stone;
  const fg = tone === 'error' ? C.danger : tone === 'warn' ? '#8A5A00' : C.muted;
  return (
    <View style={[s.banner, { backgroundColor: bg }]}>
      <Text style={{ color: fg, fontSize: 13, lineHeight: 18 }}>{text}</Text>
    </View>
  );
}

// ---------- photos (private bucket -> signed links; cached on disk by path) ----------
export function usePhotoUrls(paths: string[]) {
  const key = paths.join('|');
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    let alive = true;
    if (!paths.length) return;
    photoUrls(paths)
      .then((u) => alive && setUrls(u))
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return urls;
}

export function Photo({ uri, cacheKey, size = 72, onPress }: { uri?: string; cacheKey?: string; size?: number; onPress?: () => void }) {
  const img = (
    <Image
      source={uri ? { uri, cacheKey } : undefined}
      style={{ width: size, height: size, borderRadius: R.sm, backgroundColor: C.stone }}
      contentFit="cover"
      cachePolicy="disk"
      transition={150}
    />
  );
  return onPress ? <Pressable onPress={onPress}>{img}</Pressable> : img;
}

export function Loading() {
  return (
    <View style={s.empty}>
      <ActivityIndicator color={C.wine} />
    </View>
  );
}

export const s = StyleSheet.create({
  btn: { minHeight: 46, paddingHorizontal: 18, borderRadius: R.md, alignItems: 'center', justifyContent: 'center' },
  btnBig: { minHeight: 58, borderRadius: R.lg },
  btnGhost: { borderWidth: 1.5, borderColor: C.wine },
  btnText: { fontSize: 15, fontWeight: '700' },
  btnTextBig: { fontSize: 17 },
  field: { marginBottom: 12 },
  label: { fontSize: 13, fontWeight: '600', color: C.muted, marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: R.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: C.ink,
    backgroundColor: C.white,
  },
  inputMulti: { minHeight: 84, textAlignVertical: 'top' },
  inputLines: { minHeight: 48, textAlignVertical: 'top' },
  hint: { fontSize: 12, color: C.muted, marginTop: 4 },
  section: { marginBottom: 18 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  sectionTitle: { fontSize: 13, fontWeight: '800', letterSpacing: 1.2, color: C.wine, textTransform: 'uppercase' },
  card: { backgroundColor: C.white, borderRadius: R.lg, borderWidth: 1, borderColor: C.line, padding: 14, marginBottom: 12 },
  pill: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  pillText: { fontSize: 12, fontWeight: '700' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: C.stone },
  chipOn: { backgroundColor: C.wine },
  chipText: { fontSize: 14, fontWeight: '600', color: C.ink },
  chipTextOn: { color: C.white },
  empty: { alignItems: 'center', paddingVertical: 48, paddingHorizontal: 24 },
  emptyTitle: { fontSize: 17, fontWeight: '700', color: C.ink, textAlign: 'center' },
  emptyText: { fontSize: 14, color: C.muted, marginTop: 6, textAlign: 'center', lineHeight: 20 },
  banner: { borderRadius: R.md, padding: 12, marginBottom: 12 },
});
