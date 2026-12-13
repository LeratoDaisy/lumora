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

import { useAuth } from '@/contexts/auth-context';
import { getCurrentSpaceId, getCurrentUserId, requireSupabase } from '@/lib/supabase';

export type MemoryVisibility = 'private' | 'shared';

export type Memory = {
  id: string;
  creatorId: string;
  title: string;
  caption: string;
  imageUri: string | null;
  occasion: string;
  date: string;
  location: string;
  visibility: MemoryVisibility;
  createdAt: string;
  updatedAt: string;
};

export type MemoryInput = Omit<Memory, 'id' | 'creatorId' | 'createdAt' | 'updatedAt'>;

type MemoryContextValue = {
  memories: Memory[];
  isLoaded: boolean;
  loadError: string | null;
  createMemory: (input: MemoryInput) => Promise<Memory>;
  updateMemory: (id: string, input: MemoryInput) => Promise<void>;
  deleteMemory: (id: string) => Promise<void>;
};

const MemoryContext = createContext<MemoryContextValue | null>(null);

function mapMemory(row: any): Memory {
  return {
    id: row.id,
    creatorId: row.creator_id,
    title: row.title,
    caption: row.caption ?? '',
    imageUri: row.image_url ?? null,
    occasion: row.occasion ?? '',
    date: row.memory_date ?? '',
    location: row.location ?? '',
    visibility: row.visibility,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function MemoryProvider({ children }: PropsWithChildren) {
  const { session, isLoading: authLoading } = useAuth();
  const [memories, setMemories] = useState<Memory[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const memoriesRef = useRef<Memory[]>([]);

  const loadMemories = useCallback(async () => {
    if (!session) {
      memoriesRef.current = [];
      setMemories([]);
      setIsLoaded(true);
      return;
    }
    try {
      setIsLoaded(false);
      const client = requireSupabase();
      const { data, error } = await client
        .from('memories')
        .select('*')
        .order('memory_date', { ascending: false })
        .order('created_at', { ascending: false });
      if (error) throw error;
      const mapped = (data ?? []).map(mapMemory);
      memoriesRef.current = mapped;
      setMemories(mapped);
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'We could not load your memories.');
    } finally {
      setIsLoaded(true);
    }
  }, [session]);

  useEffect(() => {
    if (!authLoading) void loadMemories();
  }, [authLoading, loadMemories]);

  const createMemory = useCallback(async (input: MemoryInput) => {
    if (!isLoaded) throw new Error('Please wait for your memories to load, then try again.');
    const userId = await getCurrentUserId();
    const spaceId = await getCurrentSpaceId();
    if (!spaceId) throw new Error('You need to belong to a Lumora Space before creating memories.');
    const { data, error } = await requireSupabase()
      .from('memories')
      .insert({
        space_id: spaceId,
        creator_id: userId,
        title: input.title,
        caption: input.caption,
        image_url: input.imageUri,
        occasion: input.occasion,
        memory_date: input.date || null,
        location: input.location,
        visibility: input.visibility,
      })
      .select('*')
      .single();
    if (error) throw error;
    const memory = mapMemory(data);
    const next = [memory, ...memoriesRef.current];
    memoriesRef.current = next;
    setMemories(next);
    return memory;
  }, [isLoaded]);

  const updateMemory = useCallback(async (id: string, input: MemoryInput) => {
    const userId = await getCurrentUserId();
    const { data, error } = await requireSupabase()
      .from('memories')
      .update({
        title: input.title,
        caption: input.caption,
        image_url: input.imageUri,
        occasion: input.occasion,
        memory_date: input.date || null,
        location: input.location,
        visibility: input.visibility,
      })
      .eq('id', id)
      .eq('creator_id', userId)
      .select('*')
      .single();
    if (error || !data) throw new Error(error?.message ?? "You can't edit this memory.");
    const updated = mapMemory(data);
    const next = memoriesRef.current.map((memory) => (memory.id === id ? updated : memory));
    memoriesRef.current = next;
    setMemories(next);
  }, []);

  const deleteMemory = useCallback(async (id: string) => {
    const userId = await getCurrentUserId();
    const { error } = await requireSupabase()
      .from('memories')
      .delete()
      .eq('id', id)
      .eq('creator_id', userId);
    if (error) throw error;
    const next = memoriesRef.current.filter((memory) => memory.id !== id);
    memoriesRef.current = next;
    setMemories(next);
  }, []);

  const value = useMemo(
    () => ({ memories, isLoaded, loadError, createMemory, updateMemory, deleteMemory }),
    [memories, isLoaded, loadError, createMemory, updateMemory, deleteMemory],
  );

  return <MemoryContext.Provider value={value}>{children}</MemoryContext.Provider>;
}

export function useMemories() {
  const context = useContext(MemoryContext);
  if (!context) throw new Error('useMemories must be used within a MemoryProvider.');
  return context;
}
