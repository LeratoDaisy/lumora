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
import { getCurrentSpaceId, getCurrentUserId, requireSupabase } from '@/lib/supabase';

export type CheckInFeeling =
  | 'okay'
  | 'good_day'
  | 'struggling'
  | 'need_rest'
  | 'prefer_not_to_say';

export type CheckInVisibility = 'private' | 'shared';

export type CheckIn = {
  id: string;
  creatorId: string;
  feeling: CheckInFeeling;
  note: string;
  visibility: CheckInVisibility;
  date: string;
  createdAt: string;
  updatedAt: string;
};

export type CheckInInput = Pick<CheckIn, 'feeling' | 'note' | 'visibility'>;

type CheckInContextValue = {
  checkIns: CheckIn[];
  isLoaded: boolean;
  loadError: string | null;
  saveTodayCheckIn: (input: CheckInInput) => Promise<CheckIn>;
};

const FEELINGS: CheckInFeeling[] = ['okay', 'good_day', 'struggling', 'need_rest', 'prefer_not_to_say'];
const CheckInContext = createContext<CheckInContextValue | null>(null);

function mapCheckIn(row: any): CheckIn {
  return {
    id: row.id,
    creatorId: row.creator_id,
    feeling: row.status,
    note: row.note ?? '',
    visibility: row.visibility,
    date: row.check_in_date,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function getLocalDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function CheckInProvider({ children }: PropsWithChildren) {
  const { session, isLoading: authLoading } = useAuth();
  const [checkIns, setCheckIns] = useState<CheckIn[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadCheckIns = useCallback(async () => {
    if (!session) {
      setCheckIns([]);
      setIsLoaded(true);
      return;
    }
    try {
      setIsLoaded(false);
      const { data, error } = await requireSupabase()
        .from('check_ins')
        .select('*')
        .order('check_in_date', { ascending: false })
        .order('created_at', { ascending: false });
      if (error) throw error;
      setCheckIns((data ?? []).map(mapCheckIn));
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'We could not load your check-ins.');
    } finally {
      setIsLoaded(true);
    }
  }, [session]);

  useEffect(() => {
    if (!authLoading) void loadCheckIns();
  }, [authLoading, loadCheckIns]);

  const saveTodayCheckIn = useCallback(async (input: CheckInInput) => {
    if (!isLoaded) throw new Error('Please wait for your check-ins to load, then try again.');
    const userId = await getCurrentUserId();
    const spaceId = await getCurrentSpaceId();
    if (!spaceId) throw new Error('You need to belong to a Lumora Space before checking in.');
    if (!FEELINGS.includes(input.feeling)) throw new Error('Choose a valid check-in feeling.');
    const date = getLocalDateString();

    const { data: existing, error: existingError } = await requireSupabase()
      .from('check_ins')
      .select('*')
      .eq('creator_id', userId)
      .eq('check_in_date', date)
      .maybeSingle();
    if (existingError) throw existingError;

    const payload = {
      space_id: spaceId,
      creator_id: userId,
      status: input.feeling,
      note: input.note.trim(),
      visibility: input.visibility,
      check_in_date: date,
    };
    const query = existing
      ? requireSupabase().from('check_ins').update(payload).eq('id', existing.id)
      : requireSupabase().from('check_ins').insert(payload);
    const { data, error } = await query.select('*').single();
    if (error) throw error;

    const saved = mapCheckIn(data);
    setCheckIns((current) => {
      const next = current.filter((item) => item.id !== saved.id);
      return [saved, ...next];
    });
    return saved;
  }, [isLoaded]);

  const value = useMemo(
    () => ({ checkIns, isLoaded, loadError, saveTodayCheckIn }),
    [checkIns, isLoaded, loadError, saveTodayCheckIn],
  );

  return <CheckInContext.Provider value={value}>{children}</CheckInContext.Provider>;
}

export function useCheckIns() {
  const context = useContext(CheckInContext);
  if (!context) throw new Error('useCheckIns must be used within a CheckInProvider.');
  return context;
}

export const CheckInFeelingLabels: Record<CheckInFeeling, string> = {
  okay: "I'm okay",
  good_day: "I'm having a good day",
  struggling: "I'm struggling",
  need_rest: 'I need rest',
  prefer_not_to_say: "I'd rather not say",
};
