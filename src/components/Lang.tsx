// The language wrapper (direction + re-render on switch) and the EN / ع button.
import { LocaleProvider } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { getLang, onLangChange, setLang, type Lang } from '@/lib/i18n';
import { C } from '@/lib/theme';

export function useLang(): Lang {
  const [lang, set] = useState<Lang>(getLang);
  useEffect(() => onLangChange(set), []);
  return lang;
}

// Everything inside is rebuilt when the language changes, so every text is redrawn in the new language.
export function LangRoot({ children }: { children: ReactNode }) {
  const lang = useLang();
  const direction = lang === 'ar' ? 'rtl' : 'ltr';
  return (
    <LocaleProvider direction={direction}>
      <View key={lang} style={{ flex: 1, direction }}>
        {children}
      </View>
    </LocaleProvider>
  );
}

// [ EN | ع ] switch
export function LangToggle({ light, compact }: { light?: boolean; compact?: boolean }) {
  const lang = useLang();
  const opt = (l: Lang, label: string) => {
    const on = lang === l;
    return (
      <Pressable
        key={l}
        onPress={() => setLang(l)}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={l === 'ar' ? 'العربية' : 'English'}
        style={[st.opt, compact && st.optCompact, on && (light ? st.optOnLight : st.optOn)]}>
        <Text style={[st.txt, { color: light ? C.white : C.wine }, on && { color: light ? C.wine : C.white }, l === 'ar' && st.ar]}>{label}</Text>
      </Pressable>
    );
  };
  return <View style={[st.wrap, light && { borderColor: 'rgba(255,255,255,.7)' }]}>{[opt('en', 'EN'), opt('ar', 'ع')]}</View>;
}

const st = StyleSheet.create({
  wrap: { flexDirection: 'row', borderWidth: 1.5, borderColor: C.wine, borderRadius: 999, padding: 2, alignSelf: 'center' },
  opt: { paddingHorizontal: 11, paddingVertical: 4, borderRadius: 999, minWidth: 38, alignItems: 'center' },
  optCompact: { paddingHorizontal: 7, minWidth: 30 },
  optOn: { backgroundColor: C.wine },
  optOnLight: { backgroundColor: C.white },
  txt: { fontWeight: '800', fontSize: 13 },
  ar: { fontSize: 15, lineHeight: 18 },
});
