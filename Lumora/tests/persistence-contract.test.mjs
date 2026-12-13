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
  assert.match(onboarding, /from\('lumora_spaces'\)/);
  assert.match(index, /refreshProfile\(\)/);
});
