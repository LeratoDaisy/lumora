import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react';

import { useCheckIns } from '@/contexts/check-in-context';
import { useMemories } from '@/contexts/memory-context';
import { useAuth } from '@/contexts/auth-context';
import { getCurrentUserId, requireSupabase } from '@/lib/supabase';

export type ReactionType = 'love' | 'laugh' | 'care' | 'support';
export type SharedContentType = 'memory' | 'check-in';

export type Reaction = {
  id: string;
  contentId: string;
  userId: string;
  type: ReactionType;
  createdAt: string;
};

export type Comment = {
  id: string;
  contentId: string;
  userId: string;
  text: string;
  createdAt: string;
};

type EngagementState = { reactions: Reaction[]; comments: Comment[] };
type EngagementContextValue = EngagementState & {
  isLoaded: boolean;
  loadError: string | null;
  getReactions: (contentId: string) => Reaction[];
  getComments: (contentId: string) => Comment[];
  setReaction: (contentId: string, type: ReactionType) => Promise<void>;
  addComment: (contentId: string, text: string) => Promise<Comment>;
  deleteComment: (commentId: string) => Promise<void>;
};

const REACTION_TYPES: ReactionType[] = ['love', 'laugh', 'care', 'support'];
const EMPTY_ENGAGEMENT: EngagementState = { reactions: [], comments: [] };
const EngagementContext = createContext<EngagementContextValue | null>(null);

export function makeContentId(type: SharedContentType, id: string) {
  return `${type}:${id}`;
}

function parseContentId(contentId: string) {
  const separator = contentId.indexOf(':');
  if (separator < 0) return null;
  const type = contentId.slice(0, separator);
  const id = contentId.slice(separator + 1);
  if ((type !== 'memory' && type !== 'check-in') || !id) return null;
  return { type: type as SharedContentType, id };
}

function mapReaction(row: any): Reaction {
  return {
    id: row.id,
    contentId: row.memory_id ? makeContentId('memory', row.memory_id) : makeContentId('check-in', row.check_in_id),
    userId: row.user_id,
    type: row.type,
    createdAt: row.created_at,
  };
}

function mapComment(row: any): Comment {
  return {
    id: row.id,
    contentId: row.memory_id ? makeContentId('memory', row.memory_id) : makeContentId('check-in', row.check_in_id),
    userId: row.user_id,
    text: row.text,
    createdAt: row.created_at,
  };
}

export function EngagementProvider({ children }: PropsWithChildren) {
  const { session, isLoading: authLoading } = useAuth();
  const { memories } = useMemories();
  const { checkIns } = useCheckIns();
  const [engagement, setEngagement] = useState<EngagementState>(EMPTY_ENGAGEMENT);
  const [isLoaded, setIsLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadEngagement = useCallback(async () => {
    if (!session) {
      setEngagement(EMPTY_ENGAGEMENT);
      setIsLoaded(true);
      return;
    }
    try {
      setIsLoaded(false);
      const client = requireSupabase();
      const [reactionsResult, commentsResult] = await Promise.all([
        client.from('reactions').select('*').order('created_at', { ascending: true }),
        client.from('comments').select('*').order('created_at', { ascending: true }),
      ]);
      if (reactionsResult.error) throw reactionsResult.error;
      if (commentsResult.error) throw commentsResult.error;
      setEngagement({
        reactions: (reactionsResult.data ?? []).map(mapReaction),
        comments: (commentsResult.data ?? []).map(mapComment),
      });
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'We could not load shared engagement.');
    } finally {
      setIsLoaded(true);
    }
  }, [session]);

  useEffect(() => {
    if (!authLoading) void loadEngagement();
  }, [authLoading, loadEngagement]);

  const isSharedContent = useCallback((contentId: string) => {
    const parsed = parseContentId(contentId);
    if (!parsed) return false;
    if (parsed.type === 'memory') {
      return memories.some((memory) => memory.id === parsed.id && memory.visibility === 'shared');
    }
    return checkIns.some((checkIn) => checkIn.id === parsed.id && checkIn.visibility === 'shared');
  }, [checkIns, memories]);

  const setReaction = useCallback(async (contentId: string, type: ReactionType) => {
    if (!isLoaded) throw new Error('Please wait for shared content to load, then try again.');
    if (!REACTION_TYPES.includes(type)) throw new Error('Choose a valid reaction.');
    if (!isSharedContent(contentId)) throw new Error('Reactions are available only on shared content.');

    const parsed = parseContentId(contentId);
    if (!parsed) throw new Error('Invalid shared content.');
    const userId = await getCurrentUserId();
    const client = requireSupabase();

    const column = parsed.type === 'memory' ? 'memory_id' : 'check_in_id';
    const { data: existing, error: existingError } = await client
      .from('reactions')
      .select('*')
      .eq(column, parsed.id)
      .eq('user_id', userId)
      .maybeSingle();
    if (existingError) throw existingError;

    if (existing?.type === type) {
      const { error } = await client.from('reactions').delete().eq('id', existing.id);
      if (error) throw error;
    } else if (existing) {
      const { data, error } = await client
        .from('reactions')
        .update({ type })
        .eq('id', existing.id)
        .select('*')
        .single();
      if (error) throw error;
      setEngagement((current) => ({
        ...current,
        reactions: current.reactions.map((item) => item.id === existing.id ? mapReaction(data) : item),
      }));
      return;
    } else {
      const { data, error } = await client
        .from('reactions')
        .insert({ [column]: parsed.id, user_id: userId, type })
        .select('*')
        .single();
      if (error) throw error;
      setEngagement((current) => ({ ...current, reactions: [...current.reactions, mapReaction(data)] }));
      return;
    }

    setEngagement((current) => ({
      ...current,
      reactions: current.reactions.filter((item) => item.id !== existing.id),
    }));
  }, [isLoaded, isSharedContent]);

  const addComment = useCallback(async (contentId: string, text: string) => {
    if (!isLoaded) throw new Error('Please wait for shared content to load, then try again.');
    if (!isSharedContent(contentId)) throw new Error('Comments are available only on shared content.');
    const parsed = parseContentId(contentId);
    if (!parsed) throw new Error('Invalid shared content.');
    const trimmedText = text.trim();
    if (!trimmedText) throw new Error('Write a comment before posting.');
    if (trimmedText.length > 500) throw new Error('Comments must be 500 characters or fewer.');

    const userId = await getCurrentUserId();
    const column = parsed.type === 'memory' ? 'memory_id' : 'check_in_id';
    const { data, error } = await requireSupabase()
      .from('comments')
      .insert({ [column]: parsed.id, user_id: userId, text: trimmedText })
      .select('*')
      .single();
    if (error) throw error;

    const comment = mapComment(data);
    setEngagement((current) => ({ ...current, comments: [...current.comments, comment] }));
    return comment;
  }, [isLoaded, isSharedContent]);

  const deleteComment = useCallback(async (commentId: string) => {
    const userId = await getCurrentUserId();
    const { error } = await requireSupabase().from('comments').delete().eq('id', commentId).eq('user_id', userId);
    if (error) throw error;
    setEngagement((current) => ({
      ...current,
      comments: current.comments.filter((comment) => comment.id !== commentId),
    }));
  }, []);

  const getReactions = useCallback(
    (contentId: string) => engagement.reactions.filter((reaction) => reaction.contentId === contentId),
    [engagement.reactions],
  );
  const getComments = useCallback(
    (contentId: string) => engagement.comments.filter((comment) => comment.contentId === contentId),
    [engagement.comments],
  );

  const value = useMemo(
    () => ({ ...engagement, isLoaded, loadError, getReactions, getComments, setReaction, addComment, deleteComment }),
    [engagement, isLoaded, loadError, getReactions, getComments, setReaction, addComment, deleteComment],
  );

  return <EngagementContext.Provider value={value}>{children}</EngagementContext.Provider>;
}

export function useEngagement() {
  const context = useContext(EngagementContext);
  if (!context) throw new Error('useEngagement must be used within an EngagementProvider.');
  return context;
}

export const reactionOptions: { type: ReactionType; emoji: string; label: string }[] = [
  { type: 'love', emoji: '❤️', label: 'Love' },
  { type: 'laugh', emoji: '😂', label: 'Laugh' },
  { type: 'care', emoji: '🤍', label: 'Care' },
  { type: 'support', emoji: '🙏', label: 'Support' },
];
