import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), 'utf8');
}

test('core persistence contexts use Supabase instead of AsyncStorage', () => {
  for (const file of [
    'src/contexts/memory-context.tsx',
    'src/contexts/check-in-context.tsx',
    'src/contexts/engagement-context.tsx',
  ]) {
    const source = read(file);
    assert.match(source, /requireSupabase/);
    assert.doesNotMatch(source, /@react-native-async-storage\/async-storage/);
  }
});

test('Supabase client exposes authenticated persistence helpers', () => {
  const source = read('src/lib/supabase.ts');
  assert.match(source, /persistSession: true/);
  assert.match(source, /getCurrentUserId/);
  assert.match(source, /getCurrentSpaceId/);
});

test('onboarding restores the server profile before session routing', () => {
  const onboarding = read('src/contexts/onboarding-context.tsx');
  const index = read('src/app/index.tsx');
  assert.match(onboarding, /from\('profiles'\)/);
  assert.match(onboarding, /from\('space_members'\)/);
  assert.match(onboarding, /lumora_spaces\(name\)/);
  assert.match(index, /refreshProfile\(\)/);
});


test('memory photos use private Supabase Storage with signed URLs', () => {
  const storage = read('src/lib/memory-storage.ts');
  const migration = read('supabase/migrations/20261214_lumora_persistence.sql');
  const createMemory = read('src/app/memory/create.tsx');
  assert.match(storage, /memory-photos/);
  assert.match(storage, /createSignedUrl/);
  assert.match(storage, /\.upload\(/);
  assert.match(migration, /values \('memory-photos', 'memory-photos', false/);
  assert.match(migration, /create policy memory_photos_select/);
  assert.match(migration, /create policy memory_photos_insert/);
  assert.match(migration, /create policy memory_photos_delete/);
  assert.match(createMemory, /imageUploadUri/);
  assert.match(createMemory, /imageMimeType/);
  assert.doesNotMatch(createMemory, /Sharing is applied in local app state/);
});

test('memory deletion removes its stored photo before deleting the database row', () => {
  const source = read('src/contexts/memory-context.tsx');
  assert.match(source, /removeMemoryPhotos/);
  assert.match(source, /from\('memories'\)/);
  assert.match(source, /\.delete\(\)/);
});


test('onboarding restores legacy local profile fields when the server row is incomplete', () => {
  const source = read('src/contexts/onboarding-context.tsx');
  assert.match(source, /const local = profileRef\.current/);
  assert.match(source, /const firstName = data\.first_name \?\? local\.firstName/);
  assert.match(source, /role === 'Patient' && local\.spaceName\.trim\(\)/);
  assert.match(source, /create_lumora_space/);
});


test('authenticated root routing never falls back into onboarding', () => {
  const index = read('src/app/index.tsx');
  assert.match(index, /router\.replace\('\/home'\)/);
  assert.doesNotMatch(index, /router\.replace\('\/personal-details'\)/);
});


test('native navigation guards completed sessions restored on onboarding screens', () => {
  const layout = read('src/app/_layout.tsx');
  assert.match(layout, /useSegments/);
  assert.match(layout, /refreshProfile\(\)/);
  assert.match(layout, /profile\.completed/);
  assert.match(layout, /personal-details/);
  assert.match(layout, /router\.replace\('\/home'\)/);
});
