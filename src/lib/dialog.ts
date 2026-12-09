// Pop-ups that work everywhere: native alerts on phones, browser dialogs on the web app.
import { Alert, Platform } from 'react-native';
import { t } from '@/lib/i18n';

export function say(title: string, message = ''): void {
  if (Platform.OS === 'web') {
    window.alert(message ? `${title}\n\n${message}` : title);
    return;
  }
  Alert.alert(title, message);
}

export function ask(title: string, message: string, okText = t('OK'), danger = false): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(`${title}\n\n${message}`));
  return new Promise((resolve) =>
    Alert.alert(title, message, [
      { text: t('Cancel'), style: 'cancel', onPress: () => resolve(false) },
      { text: okText, style: danger ? 'destructive' : 'default', onPress: () => resolve(true) },
    ]),
  );
}
