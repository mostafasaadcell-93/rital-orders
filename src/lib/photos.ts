import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';
import { supabase } from './supabase';
import { say } from '@/lib/dialog';
import { t } from '@/lib/i18n';

export const BUCKET = 'order-photos';

// Photos waiting to upload live here, so they survive the app closing.
function pendingDir(): Directory {
  const dir = new Directory(Paths.document, 'pending-photos');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

// Shrink to max 1280px JPEG (a phone photo goes from ~4 MB to ~200 KB) and keep a safe copy.
async function prepare(uri: string): Promise<string> {
  const ctx = ImageManipulator.manipulate(uri, { maxWidth: 1280 });
  const img = await ctx.renderAsync();
  if (Platform.OS === 'web') {
    // web app: keep the photo itself (not a temporary blob link that dies when the app closes)
    const saved = await img.saveAsync({ format: SaveFormat.JPEG, compress: 0.72, base64: true });
    return saved.base64 ? `data:image/jpeg;base64,${saved.base64}` : saved.uri;
  }
  const saved = await img.saveAsync({ format: SaveFormat.JPEG, compress: 0.72 });
  const dest = new File(pendingDir(), `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`);
  await new File(saved.uri).copy(dest);
  return dest.uri;
}

export async function pickPhotos(source: 'camera' | 'library'): Promise<string[]> {
  let result: ImagePicker.ImagePickerResult;
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      say(t('Camera'), t('Allow camera access in Settings to take photos.'));
      return [];
    }
    result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 });
  } else {
    result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: 10,
      quality: 1,
    });
  }
  if (result.canceled) return [];
  const out: string[] = [];
  for (const a of result.assets) out.push(await prepare(a.uri));
  return out;
}

// The photo on the phone can no longer be read (e.g. an old temporary link): it is skipped, the order still uploads.
export class PhotoMissing extends Error {}

async function readLocal(localUri: string): Promise<Blob | ArrayBuffer> {
  try {
    if (Platform.OS === 'web') return await (await fetch(localUri)).blob();
    return await new File(localUri).arrayBuffer();
  } catch {
    throw new PhotoMissing('photo missing');
  }
}

export async function uploadLocalPhoto(localUri: string, orderId: string): Promise<string> {
  const path = `${orderId}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.jpg`;
  const body = await readLocal(localUri);
  // a plain new file (not "replace"): employees may only add photos, the order does not exist yet at this point
  const { error } = await supabase.storage.from(BUCKET).upload(path, body, { contentType: 'image/jpeg', upsert: false });
  if (error) throw error;
  return path;
}

export function deleteLocalPhoto(localUri: string) {
  if (Platform.OS === 'web') return;
  try {
    const f = new File(localUri);
    if (f.exists) f.delete();
  } catch {
    // already gone
  }
}

// Signed links for private photos, cached for 50 minutes (links last 60).
const cache = new Map<string, { url: string; until: number }>();
export async function photoUrls(paths: string[]): Promise<Record<string, string>> {
  const now = Date.now();
  const out: Record<string, string> = {};
  const missing: string[] = [];
  for (const p of paths) {
    const c = cache.get(p);
    if (c && c.until > now) out[p] = c.url;
    else missing.push(p);
  }
  if (missing.length) {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrls(missing, 3600);
    for (const row of data ?? []) {
      if (row.path && row.signedUrl) {
        out[row.path] = row.signedUrl;
        cache.set(row.path, { url: row.signedUrl, until: now + 50 * 60 * 1000 });
      }
    }
  }
  return out;
}
