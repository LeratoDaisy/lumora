import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import { Platform } from 'react-native';

import { useAuth } from '@/contexts/auth-context';
import { requireSupabase } from '@/lib/supabase';

export type UserRole = 'Patient' | 'Family Member' | 'Caregiver';
export type IllnessCategory = 'Cancer' | 'Chronic illness' | 'Other' | 'Prefer not to say';

export type OnboardingProfile = {
  userId: string;
  firstName: string;
  preferredName: string;
  role: UserRole | null;
  illnessCategory: IllnessCategory;
  spaceName: string;
  completed: boolean;
};

type OnboardingContextValue = {
  profile: OnboardingProfile;
  isLoaded: boolean;
  loadError: string | null;
  saveProfile: (patch: Partial<OnboardingProfile>) => Promise<void>;
  clearProfile: () => Promise<void>;
  refreshProfile: () => Promise<OnboardingProfile>;
};

const STORAGE_KEY = 'lumora.onboarding.v1';
const ROLE_TO_DB: Record<UserRole, string> = {
  Patient: 'patient',
  'Family Member': 'family_member',
  Caregiver: 'caregiver',
};
const ROLE_FROM_DB: Record<string, UserRole> = {
  patient: 'Patient',
  family_member: 'Family Member',
  caregiver: 'Caregiver',
};

function createInitialProfile(): OnboardingProfile {
  return {
    userId: '',
    firstName: '',
    preferredName: '',
    role: null,
    illnessCategory: 'Prefer not to say',
    spaceName: '',
    completed: false,
  };
}

const INITIAL_PROFILE = createInitialProfile();
const OnboardingContext = createContext<OnboardingContextValue | null>(null);

async function readStoredProfile() {
  if (Platform.OS === 'web') {
    if (typeof window === 'undefined') return null;
    return window.localStorage.getItem(STORAGE_KEY);
  }
  return AsyncStorage.getItem(STORAGE_KEY);
}

async function writeStoredProfile(value: string) {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') window.localStorage.setItem(STORAGE_KEY, value);
    return;
  }
  await AsyncStorage.setItem(STORAGE_KEY, value);
}

async function removeStoredProfile() {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') window.localStorage.removeItem(STORAGE_KEY);
    return;
  }
  await AsyncStorage.removeItem(STORAGE_KEY);
}

function isStoredProfile(value: unknown): value is OnboardingProfile {
  if (!value || typeof value !== 'object') return false;
  const profile = value as Record<string, unknown>;
  return (
    (profile.userId === undefined || typeof profile.userId === 'string') &&
    typeof profile.firstName === 'string' &&
    typeof profile.preferredName === 'string' &&
    (profile.role === null || profile.role === 'Patient' || profile.role === 'Family Member' || profile.role === 'Caregiver') &&
    (profile.illnessCategory === 'Cancer' ||
      profile.illnessCategory === 'Chronic illness' ||
      profile.illnessCategory === 'Other' ||
      profile.illnessCategory === 'Prefer not to say') &&
    typeof profile.spaceName === 'string' &&
    typeof profile.completed === 'boolean'
  );
}

export function OnboardingProvider({ children }: PropsWithChildren) {
  const { session } = useAuth();
  const [profile, setProfile] = useState(INITIAL_PROFILE);
  const profileRef = useRef(profile);
  const [isLoaded, setIsLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  const refreshProfile = useCallback(async () => {
    if (!session?.user.id) return profileRef.current;
    const client = requireSupabase();
    const { data, error } = await client
      .from('profiles')
      .select('*')
      .eq('id', session.user.id)
      .maybeSingle();
    if (error) throw error;
    if (!data) return { ...profileRef.current, userId: session.user.id };

    // Keep any locally cached onboarding fields that predate Supabase persistence.
    // This repairs accounts created during the earlier local-only onboarding flow.
    const local = profileRef.current;
    const role = ROLE_FROM_DB[data.role] ?? local.role;
    const firstName = data.first_name ?? local.firstName;
    const preferredName = data.preferred_name ?? local.preferredName;
    const illnessCategory =
      (data.illness_category as IllnessCategory) || local.illnessCategory;

    let spaceName = '';
    // Read the signed-in user's own membership directly. This is deliberately
    // independent of cached onboarding state so a native app restart cannot
    // downgrade a completed account back to Step 3.
    const { data: membership, error: membershipError } = await client
      .from('space_members')
      .select('space_id, lumora_spaces(name)')
      .eq('user_id', session.user.id)
      .limit(1)
      .maybeSingle();
    if (membershipError) throw membershipError;

    const spaceId = membership?.space_id ?? null;
    const joinedSpace = Array.isArray(membership?.lumora_spaces)
      ? membership.lumora_spaces[0]
      : membership?.lumora_spaces;
    spaceName = joinedSpace?.name ?? '';

    if (!spaceId && role === 'Patient' && local.spaceName.trim()) {
      // One-time repair for accounts created before server persistence.
      const { data: createdSpace, error: createSpaceError } = await client.rpc(
        'create_lumora_space',
        { space_name: local.spaceName.trim() },
      );
      if (createSpaceError) throw createSpaceError;
      spaceName = createdSpace?.name ?? local.spaceName.trim();
    }

    if (firstName && !data.first_name) {
      const { error: profileRepairError } = await client
        .from('profiles')
        .upsert(
          {
            id: session.user.id,
            first_name: firstName.trim() || null,
            preferred_name: preferredName.trim() || null,
            role: role ? ROLE_TO_DB[role] : null,
            illness_category: illnessCategory,
          },
          { onConflict: 'id' },
        );
      if (profileRepairError) throw profileRepairError;
    }

    const next: OnboardingProfile = {
      userId: session.user.id,
      firstName,
      preferredName,
      role,
      illnessCategory,
      spaceName,
      completed: Boolean(role && firstName && spaceName),
    };

    await writeStoredProfile(JSON.stringify(next));
    profileRef.current = next;
    setProfile(next);
    return next;
  }, [session]);

  useEffect(() => {
    let active = true;
    async function loadLocalProfile() {
      try {
        const stored = await readStoredProfile();
        if (stored) {
          const parsed: unknown = JSON.parse(stored);
          if (!isStoredProfile(parsed)) {
            throw new Error('Saved onboarding details are not in a recognized format.');
          }
          if (active) {
            profileRef.current = parsed;
            setProfile(parsed);
          }
        }
      } catch (error) {
        if (active) {
          setLoadError(
            error instanceof Error
              ? error.message
              : "We couldn't restore your saved profile details.",
          );
        }
      } finally {
        if (active) setIsLoaded(true);
      }
    }
    void loadLocalProfile();
    return () => {
      active = false;
    };
  }, []);

  const saveProfile = useCallback(
    async (patch: Partial<OnboardingProfile>) => {
      if (!isLoaded) {
        throw new Error('Please wait for your saved details to load, then try again.');
      }

      const nextProfile = { ...profileRef.current, ...patch };
      if (session?.user.id) nextProfile.userId = session.user.id;

      if (session?.user.id) {
        const role = nextProfile.role ? ROLE_TO_DB[nextProfile.role] : null;
        const { error } = await requireSupabase()
          .from('profiles')
          .upsert(
            {
              id: session.user.id,
              first_name: nextProfile.firstName.trim() || null,
              preferred_name: nextProfile.preferredName.trim() || null,
              role,
              illness_category: nextProfile.illnessCategory,
            },
            { onConflict: 'id' },
          );
        if (error) throw error;
      }

      await writeStoredProfile(JSON.stringify(nextProfile));
      profileRef.current = nextProfile;
      setProfile(nextProfile);
      setLoadError(null);
    },
    [isLoaded, session],
  );

  const clearProfile = useCallback(async () => {
    await removeStoredProfile();
    const next = createInitialProfile();
    profileRef.current = next;
    setProfile(next);
    setLoadError(null);
  }, []);

  const value = useMemo(
    () => ({ profile, isLoaded, loadError, saveProfile, clearProfile, refreshProfile }),
    [profile, isLoaded, loadError, saveProfile, clearProfile, refreshProfile],
  );

  return <OnboardingContext.Provider value={value}>{children}</OnboardingContext.Provider>;
}

export function useOnboarding() {
  const context = useContext(OnboardingContext);
  if (!context) throw new Error('useOnboarding must be used within an OnboardingProvider.');
  return context;
}
