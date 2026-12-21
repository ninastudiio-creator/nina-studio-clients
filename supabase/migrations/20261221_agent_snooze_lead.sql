-- The agent can snooze a lead (album lead or website lead) until a date, or bring it back.
create or replace function public.agent_snooze_lead(p_kind text, p_id uuid, p_until date, p_note text default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_name text;
begin
  if p_until is not null and p_until <= current_date then raise exception 'date must be in the future'; end if;
  if p_kind = 'album' then
    update leads set snooze_until = p_until, snooze_note = case when p_until is null then null else nullif(p_note, '') end
     where id = p_id and stage in ('new', 'talking', 'offer_sent')
     returning coalesce(name, phone) into v_name;
    if v_name is null then raise exception 'open album lead not found'; end if;
    insert into events (lead_id, type, text, actor)
    values (p_id, 'note', case when p_until is null then 'הוחזר מהמתנה' else 'בהמתנה עד ' || to_char(p_until, 'DD.MM.YY') || coalesce(' · ' || nullif(p_note, ''), '') end, 'agent');
  elsif p_kind = 'website' then
    update projects set snooze_until = p_until, snooze_note = case when p_until is null then null else nullif(p_note, '') end
     where id = p_id and arm = 'websites' and status = 'active' and stage in ('lead', 'discovery')
     returning name into v_name;
    if v_name is null then raise exception 'open website lead not found'; end if;
  else
    raise exception 'unknown kind %', p_kind;
  end if;
  return jsonb_build_object('name', v_name, 'until', p_until);
end $$;
revoke all on function public.agent_snooze_lead(text, uuid, date, text) from public, anon, authenticated;
grant execute on function public.agent_snooze_lead(text, uuid, date, text) to service_role;

-- A stage change by the agent ends an old snooze, like in the CRM.
create or replace function public.agent_set_lead_stage(p_lead_id uuid, p_stage text, p_note text default null, p_lost_reason text default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare l leads;
begin
  if p_stage not in ('new', 'talking', 'offer_sent', 'won', 'lost') then raise exception 'unknown lead stage %', p_stage; end if;
  select * into l from leads where id = p_lead_id;
  if not found then raise exception 'lead not found'; end if;
  if l.stage = p_stage then return jsonb_build_object('changed', false); end if;
  update leads set stage = p_stage, stage_since = now(), snooze_until = null, snooze_note = null,
         lost_reason = case when p_stage = 'lost' then coalesce(nullif(p_lost_reason, ''), lost_reason) else lost_reason end
   where id = p_lead_id;
  insert into events (lead_id, type, text, data, actor)
  values (p_lead_id, 'stage_change', coalesce(p_note, ''), jsonb_build_object('from', l.stage, 'to', p_stage), 'agent');
  return jsonb_build_object('changed', true, 'from', l.stage, 'to', p_stage);
end $$;
