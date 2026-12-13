create or replace function public.create_lumora_space(space_name text)
returns public.lumora_spaces
language plpgsql
security definer
set search_path=public,private
as $$
declare
  existing_space public.lumora_spaces;
  new_space public.lumora_spaces;
  requested_name text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  requested_name := trim(coalesce(space_name, ''));
  if requested_name = '' then
    raise exception 'Space name is required';
  end if;

  select s.*
    into existing_space
    from public.lumora_spaces s
   where s.owner_id = auth.uid()
   order by s.created_at
   limit 1;

  if existing_space.id is not null then
    return existing_space;
  end if;

  insert into public.lumora_spaces(name, owner_id)
  values (requested_name, auth.uid())
  returning * into new_space;

  insert into public.space_members(space_id, user_id, role)
  values (new_space.id, auth.uid(), 'patient')
  on conflict (space_id, user_id) do nothing;

  return new_space;
end;
$$;

revoke execute on function public.create_lumora_space(text) from public, anon;
grant execute on function public.create_lumora_space(text) to authenticated;
