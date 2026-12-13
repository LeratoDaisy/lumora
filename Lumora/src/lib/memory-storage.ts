import { requireSupabase } from '@/lib/supabase';

export const MEMORY_PHOTOS_BUCKET = 'memory-photos';
const SIGNED_URL_TTL_SECONDS = 60 * 60;

export function isStoragePath(value: string | null | undefined) {
  return Boolean(value) && !/^(https?:|file:|blob:|data:)/i.test(value as string);
}

export async function getMemoryPhotoUrl(path: string | null | undefined) {
  if (!path) return null;
  if (!isStoragePath(path)) return path;

  const { data, error } = await requireSupabase()
    .storage
    .from(MEMORY_PHOTOS_BUCKET)
    .createSignedUrl(path, SIGNED_URL_TTL_SECONDS);

  if (error) throw error;
  return data.signedUrl;
}

export async function uploadMemoryPhoto({
  path,
  localUri,
  contentType = 'image/jpeg',
  upsert = false,
}: {
  path: string;
  localUri: string;
  contentType?: string;
  upsert?: boolean;
}) {
  const arrayBuffer = await fetch(localUri).then((response) => {
    if (!response.ok) throw new Error('We could not read the selected photo.');
    return response.arrayBuffer();
  });

  const { data, error } = await requireSupabase()
    .storage
    .from(MEMORY_PHOTOS_BUCKET)
    .upload(path, arrayBuffer, {
      contentType,
      cacheControl: '3600',
      upsert,
    });

  if (error) throw error;
  return data.path;
}

export async function removeMemoryPhotos(paths: string[]) {
  const storagePaths = paths.filter((path) => isStoragePath(path));
  if (!storagePaths.length) return;

  const { error } = await requireSupabase()
    .storage
    .from(MEMORY_PHOTOS_BUCKET)
    .remove(storagePaths);

  if (error) throw error;
}
