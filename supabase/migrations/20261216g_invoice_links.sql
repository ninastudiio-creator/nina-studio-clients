-- A read invoice whose number is in Morning links that Morning document to the project.
-- The Morning trigger then marks the matching payment as paid.
create or replace function public.agent_save_quote(p_id uuid, p_extracted jsonb, p_error text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  f record;
  num text;
begin
  update project_files
     set extracted = coalesce(p_extracted, extracted),
         parse_status = case when p_error is null then 'done' else 'error' end,
         parse_error = p_error
   where id = p_id
  returning * into f;

  if p_error is null and f.kind = 'invoice' and f.project_id is not null then
    num := nullif(regexp_replace(coalesce(p_extracted->>'number', ''), '\D', '', 'g'), '');
    if num is not null then
      update morning_documents
         set project_id = f.project_id, arm = 'websites', arm_manual = true
       where regexp_replace(number, '\D', '', 'g') = num and type in (305, 320, 400)
         and (project_id is null or project_id = f.project_id);
    end if;
  end if;
end;
$$;
revoke all on function public.agent_save_quote(uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.agent_save_quote(uuid, jsonb, text) to service_role;
