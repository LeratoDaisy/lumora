import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react';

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
  const { session, isLoading: authLoading } = useAuth();
  const [profile, setProfile] = useState(INITIAL_PROFILE);
  const [isLoaded, setIsLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function loadLocalProfile() {
      try {
        const stored = await AsyncStorage.getItem(STORAGE_KEY);
        if (stored) {
          const parsed: unknown = JSON.parse(stored);
          if (!isStoredProfile(parsed)) throw new Error('Saved onboarding details are not in a recognized format.');
          if (active) setProfile({ ...parsed, userId: typeof parsed.userId === 'string' ? parsed.userId : '' });
        }
      } catch (error) {
        if (active) setLoadError(error instanceof Error ? error.message : "We couldn't restore your saved profile details.");
      } finally {
        if (active) setIsLoaded(true);
      }
    }
    void loadLocalProfile();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (authLoading || !session || !isLoaded) return;
    let active = true;
    async function loadServerProfile() {
      try {
        if (!active) return;
        await refreshProfile();
      } catch (error) {
        if (active) setLoadError(error instanceof Error ? error.message : "We couldn't restore your profile from Supabase.");
      }
    }
    void loadServerProfile();
    return () => { active = false; };
  }, [authLoading, isLoaded, session, refreshProfile]);

  const refreshProfile = useCallback(async () => {
    if (!session?.user.id) return profile;
    const client = requireSupabase();
    const { data, error } = await client.from('profiles').select('*').eq('id', session.user.id).maybeSingle();
    if (error) throw error;
    if (!data) return { ...profile, userId: session.user.id };

    let spaceName = '';
    const spaceId = await getCurrentSpaceId();
    if (spaceId) {
      const { data: space, error: spaceError } = await client.from('lumora_spaces').select('name').eq('id', spaceId).maybeSingle();
      if (spaceError) throw spaceError;
      spaceName = space?.name ?? '';
    }
    const next: OnboardingProfile = {
      userId: session.user.id,
      firstName: data.first_name ?? '',
      preferredName: data.preferred_name ?? '',
      role: ROLE_FROM_DB[data.role] ?? null,
      illnessCategory: (data.illness_category as IllnessCategory) || 'Prefer not to say',
      spaceName,
      completed: Boolean(data.role && data.first_name && spaceName),
    };
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    setProfile(next);
    return next;
  }, [profile, session]);

  const saveProfile = useCallback(async (patch: Partial<OnboardingProfile>) => {
    if (!isLoaded) throw new Error('Please wait for your saved details to load, then try again.');
    const nextProfile = { ...profile, ...patch };
    if (session?.user.id) nextProfile.userId = session.user.id;
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(nextProfile));
    setProfile(nextProfile);

    if (session?.user.id) {
      const role = nextProfile.role ? ROLE_TO_DB[nextProfile.role] : null;
      const { error } = await requireSupabase().from('profiles').upsert({
        id: session.user.id,
        first_name: nextProfile.firstName.trim() || null,
        preferred_name: nextProfile.preferredName.trim() || null,
        role,
        illness_category: nextProfile.illnessCategory,
      });
      if (error) throw error;
    }
    setLoadError(null);
  }, [isLoaded, profile, session]);

  const clearProfile = useCallback(async () => {
    await AsyncStorage.removeItem(STORAGE_KEY);
    setProfile(createInitialProfile());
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
