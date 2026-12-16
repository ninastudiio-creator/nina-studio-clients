-- The agent's two doors for reading quotes: take the next waiting file, and save what it found.
create or replace function public.agent_next_quote()
returns table (id uuid, path text, mime text, name text, client_name text)
language sql
security definer
set search_path = public
as $$
  select f.id, f.path, f.mime, f.name, c.name
  from project_files f left join clients c on c.id = f.client_id
  where f.parse_status = 'pending'
  order by f.created_at
  limit 1
$$;

create or replace function public.agent_save_quote(p_id uuid, p_extracted jsonb, p_error text)
returns void
language sql
security definer
set search_path = public
as $$
  update project_files
     set extracted = coalesce(p_extracted, extracted),
         parse_status = case when p_error is null then 'done' else 'error' end,
         parse_error = p_error
   where id = p_id
$$;

revoke all on function public.agent_next_quote() from public, anon, authenticated;
revoke all on function public.agent_save_quote(uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.agent_next_quote() to service_role;
grant execute on function public.agent_save_quote(uuid, jsonb, text) to service_role;
