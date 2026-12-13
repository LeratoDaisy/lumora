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
import { getCurrentSpaceId, requireSupabase } from '@/lib/supabase';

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
    const preferredName = data.preferred_name ?? local.preferredName;
    const firstName =
      data.first_name ??
      local.firstName ??
      data.preferred_name ??
      local.preferredName;
    const illnessCategory =
      (data.illness_category as IllnessCategory) || local.illnessCategory;

    let spaceName = '';
    let spaceId = await getCurrentSpaceId();
    if (spaceId) {
      const { data: space, error: spaceError } = await client
        .from('lumora_spaces')
        .select('name')
        .eq('id', spaceId)
        .maybeSingle();
      if (spaceError) throw spaceError;
      spaceName = space?.name ?? '';
    } else if (role === 'Patient') {
      // Server state is authoritative for completed accounts. Older accounts
      // may have a profile but no Space because Space persistence was added
      // later. Repair that state deterministically instead of sending the user
      // back into onboarding on every app refresh.
      const fallbackSpaceName =
        local.spaceName.trim() ||
        (preferredName.trim() ? preferredName.trim() + "'s Lumora Space" : '') ||
        (firstName.trim() ? firstName.trim() + "'s Lumora Space" : '') ||
        'My Lumora Space';

      const { data: createdSpace, error: createSpaceError } = await client.rpc(
        'create_lumora_space',
        { space_name: fallbackSpaceName },
      );
      if (createSpaceError) throw createSpaceError;
      spaceId = createdSpace?.id ?? null;
      spaceName = createdSpace?.name ?? fallbackSpaceName;
    }

    if (firstName && (!data.first_name || !data.preferred_name)) {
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
