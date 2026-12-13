-- Lumora persistence schema/RLS source of truth. Safe to run on a fresh Supabase project.
create table if not exists public.profiles (id uuid primary key references auth.users(id) on delete cascade, first_name text, preferred_name text, date_of_birth date, role text check (role in ('patient','family_member','caregiver')), illness_category text, theme text not null default 'default', created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table if not exists public.lumora_spaces (id uuid primary key default gen_random_uuid(), name text not null, owner_id uuid not null references auth.users(id) on delete cascade, invite_code text unique, created_at timestamptz not null default now());
create table if not exists public.space_members (id uuid primary key default gen_random_uuid(), space_id uuid not null references public.lumora_spaces(id) on delete cascade, user_id uuid not null references auth.users(id) on delete cascade, role text not null check (role in ('patient','family_member','caregiver')), created_at timestamptz not null default now(), unique(space_id,user_id));
create table if not exists public.memories (id uuid primary key default gen_random_uuid(), space_id uuid not null references public.lumora_spaces(id) on delete cascade, creator_id uuid not null references auth.users(id) on delete cascade, title text not null, caption text, image_url text, occasion text, memory_date date, location text, visibility text not null default 'private' check (visibility in ('private','shared')), created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table if not exists public.check_ins (id uuid primary key default gen_random_uuid(), space_id uuid not null references public.lumora_spaces(id) on delete cascade, creator_id uuid not null references auth.users(id) on delete cascade, status text not null check (status in ('okay','good_day','struggling','need_rest','prefer_not_to_say')), note text, visibility text not null default 'private' check (visibility in ('private','shared')), check_in_date date not null default current_date, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(creator_id,check_in_date));
create table if not exists public.comments (id uuid primary key default gen_random_uuid(), memory_id uuid references public.memories(id) on delete cascade, check_in_id uuid references public.check_ins(id) on delete cascade, user_id uuid not null references auth.users(id) on delete cascade, text text not null check (char_length(trim(text)) > 0), created_at timestamptz not null default now(), check ((memory_id is not null) <> (check_in_id is not null)));
create table if not exists public.reactions (id uuid primary key default gen_random_uuid(), memory_id uuid references public.memories(id) on delete cascade, check_in_id uuid references public.check_ins(id) on delete cascade, user_id uuid not null references auth.users(id) on delete cascade, type text not null check (type in ('love','laugh','care','support')), created_at timestamptz not null default now(), check ((memory_id is not null) <> (check_in_id is not null)));
create unique index if not exists reactions_memory_user_idx on public.reactions(memory_id,user_id) where memory_id is not null;
create unique index if not exists reactions_check_in_user_idx on public.reactions(check_in_id,user_id) where check_in_id is not null;
create or replace function private.user_space_ids() returns setof uuid language sql stable security definer set search_path=public as $$ select space_id from public.space_members where user_id=auth.uid(); $$;
create or replace function private.user_space_role(target_space_id uuid) returns text language sql stable security definer set search_path=public as $$ select role from public.space_members where space_id=target_space_id and user_id=auth.uid() limit 1; $$;
alter table public.profiles enable row level security;
alter table public.lumora_spaces enable row level security;
alter table public.space_members enable row level security;
alter table public.memories enable row level security;
alter table public.check_ins enable row level security;
alter table public.comments enable row level security;
alter table public.reactions enable row level security;
drop policy if exists profiles_select_own on public.profiles; create policy profiles_select_own on public.profiles for select to authenticated using (id=auth.uid());
drop policy if exists profiles_insert_own on public.profiles; create policy profiles_insert_own on public.profiles for insert to authenticated with check (id=auth.uid());
drop policy if exists profiles_update_own on public.profiles; create policy profiles_update_own on public.profiles for update to authenticated using (id=auth.uid()) with check (id=auth.uid());
drop policy if exists spaces_select_member on public.lumora_spaces; create policy spaces_select_member on public.lumora_spaces for select to authenticated using (id in (select private.user_space_ids()));
drop policy if exists spaces_insert_owner on public.lumora_spaces; create policy spaces_insert_owner on public.lumora_spaces for insert to authenticated with check (owner_id=auth.uid());
drop policy if exists spaces_update_owner on public.lumora_spaces; create policy spaces_update_owner on public.lumora_spaces for update to authenticated using (owner_id=auth.uid()) with check (owner_id=auth.uid());
drop policy if exists members_select_same_space on public.space_members; create policy members_select_same_space on public.space_members for select to authenticated using (space_id in (select private.user_space_ids()));
drop policy if exists memories_select_visible on public.memories; create policy memories_select_visible on public.memories for select to authenticated using (creator_id=auth.uid() or (visibility='shared' and space_id in (select private.user_space_ids())));
drop policy if exists memories_insert_allowed on public.memories; create policy memories_insert_allowed on public.memories for insert to authenticated with check (creator_id=auth.uid() and space_id in (select private.user_space_ids()) and private.user_space_role(space_id) in ('patient','family_member'));
drop policy if exists memories_update_owner on public.memories; create policy memories_update_owner on public.memories for update to authenticated using (creator_id=auth.uid()) with check (creator_id=auth.uid());
drop policy if exists memories_delete_owner on public.memories; create policy memories_delete_owner on public.memories for delete to authenticated using (creator_id=auth.uid());
drop policy if exists checkins_select_visible on public.check_ins; create policy checkins_select_visible on public.check_ins for select to authenticated using (creator_id=auth.uid() or (visibility='shared' and space_id in (select private.user_space_ids())));
drop policy if exists checkins_insert_allowed on public.check_ins; create policy checkins_insert_allowed on public.check_ins for insert to authenticated with check (creator_id=auth.uid() and space_id in (select private.user_space_ids()) and private.user_space_role(space_id) in ('patient','family_member'));
drop policy if exists checkins_update_owner on public.check_ins; create policy checkins_update_owner on public.check_ins for update to authenticated using (creator_id=auth.uid()) with check (creator_id=auth.uid());
drop policy if exists comments_select_shared on public.comments; create policy comments_select_shared on public.comments for select to authenticated using ((memory_id is not null and exists(select 1 from public.memories m where m.id=memory_id and m.visibility='shared' and m.space_id in (select private.user_space_ids()))) or (check_in_id is not null and exists(select 1 from public.check_ins c where c.id=check_in_id and c.visibility='shared' and c.space_id in (select private.user_space_ids()))));
drop policy if exists comments_insert_shared on public.comments; create policy comments_insert_shared on public.comments for insert to authenticated with check (user_id=auth.uid() and ((memory_id is not null and exists(select 1 from public.memories m where m.id=memory_id and m.visibility='shared' and m.space_id in (select private.user_space_ids()))) or (check_in_id is not null and exists(select 1 from public.check_ins c where c.id=check_in_id and c.visibility='shared' and c.space_id in (select private.user_space_ids())))));
drop policy if exists comments_delete_own on public.comments; create policy comments_delete_own on public.comments for delete to authenticated using (user_id=auth.uid());
drop policy if exists reactions_select_shared on public.reactions; create policy reactions_select_shared on public.reactions for select to authenticated using ((memory_id is not null and exists(select 1 from public.memories m where m.id=memory_id and m.visibility='shared' and m.space_id in (select private.user_space_ids()))) or (check_in_id is not null and exists(select 1 from public.check_ins c where c.id=check_in_id and c.visibility='shared' and c.space_id in (select private.user_space_ids()))));
drop policy if exists reactions_insert_shared on public.reactions; create policy reactions_insert_shared on public.reactions for insert to authenticated with check (user_id=auth.uid() and ((memory_id is not null and exists(select 1 from public.memories m where m.id=memory_id and m.visibility='shared' and m.space_id in (select private.user_space_ids()))) or (check_in_id is not null and exists(select 1 from public.check_ins c where c.id=check_in_id and c.visibility='shared' and c.space_id in (select private.user_space_ids())))));
drop policy if exists reactions_update_own on public.reactions; create policy reactions_update_own on public.reactions for update to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid());
drop policy if exists reactions_delete_own on public.reactions; create policy reactions_delete_own on public.reactions for delete to authenticated using (user_id=auth.uid());
create or replace function public.create_lumora_space(space_name text) returns public.lumora_spaces language plpgsql security definer set search_path=public,private as $$ declare new_space public.lumora_spaces; begin if auth.uid() is null then raise exception 'Authentication required'; end if; if trim(coalesce(space_name,''))='' then raise exception 'Space name is required'; end if; insert into public.lumora_spaces(name,owner_id) values(trim(space_name),auth.uid()) returning * into new_space; insert into public.space_members(space_id,user_id,role) values(new_space.id,auth.uid(),'patient') on conflict do nothing; return new_space; end; $$;
revoke execute on function public.create_lumora_space(text) from public,anon; grant execute on function public.create_lumora_space(text) to authenticated;
create or replace function public.join_lumora_space(space_invite_code text, member_role text) returns public.space_members language plpgsql security definer set search_path=public,private as $$ declare target_space public.lumora_spaces; new_member public.space_members; allowed_role text; begin if auth.uid() is null then raise exception 'Authentication required'; end if; allowed_role:=case lower(trim(member_role)) when 'family member' then 'family_member' when 'family_member' then 'family_member' when 'caregiver' then 'caregiver' else null end; if allowed_role is null then raise exception 'Only family members and caregivers can join by invite'; end if; select * into target_space from public.lumora_spaces where invite_code=trim(space_invite_code); if not found then raise exception 'Invalid invite code'; end if; insert into public.space_members(space_id,user_id,role) values(target_space.id,auth.uid(),allowed_role) on conflict(space_id,user_id) do update set role=excluded.role returning * into new_member; return new_member; end; $$;
revoke execute on function public.join_lumora_space(text,text) from public,anon; grant execute on function public.join_lumora_space(text,text) to authenticated;


-- Private memory photo storage. The bucket stays private; access is enforced on storage.objects.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('memory-photos', 'memory-photos', false, 6291456, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
set public = false,
    file_size_limit = 6291456,
    allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists memory_photos_select on storage.objects;
create policy memory_photos_select
on storage.objects
for select to authenticated
using (
  bucket_id = 'memory-photos'
  and exists (
    select 1
    from public.memories m
    where m.id::text = storage.filename(name)
      and (
        m.creator_id = (select auth.uid())
        or (
          m.visibility = 'shared'
          and m.space_id in (select private.user_space_ids())
        )
      )
  )
);

drop policy if exists memory_photos_insert on storage.objects;
create policy memory_photos_insert
on storage.objects
for insert to authenticated
with check (
  bucket_id = 'memory-photos'
  and (storage.foldername(name))[1] in (select private.user_space_ids()::text)
  and (storage.foldername(name))[2] = (select auth.uid()::text)
  and private.user_space_role(((storage.foldername(name))[1])::uuid) in ('patient','family_member')
);

drop policy if exists memory_photos_update on storage.objects;
create policy memory_photos_update
on storage.objects
for update to authenticated
using (bucket_id = 'memory-photos' and owner_id = (select auth.uid()::text))
with check (bucket_id = 'memory-photos' and owner_id = (select auth.uid()::text));

drop policy if exists memory_photos_delete on storage.objects;
create policy memory_photos_delete
on storage.objects
for delete to authenticated
using (bucket_id = 'memory-photos' and owner_id = (select auth.uid()::text));


-- Allow a signed-in user to read their own membership during onboarding/session restore.
-- This makes native refresh deterministic without broadening access to other spaces.
drop policy if exists "Members can view space membership" on public.space_members;
create policy "Members can view space membership"
on public.space_members
for select
to authenticated
using (
  user_id = (select auth.uid())
  or space_id in (select private.user_space_ids())
);
