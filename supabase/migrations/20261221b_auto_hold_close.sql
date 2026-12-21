-- Album orders tidy themselves (Hagar, 2026-12-21):
--  * an order waiting on the client (owner = client) for over a month goes on hold; if she comes back, Hagar reopens it.
--  * an order in shipping for over two weeks is closed.
-- Moving an order to another stage takes it off hold. flag_since keeps a reopened order from being re-held the next day.

alter table orders add column if not exists flag_since timestamptz;

create or replace function public.orders_touch()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' and new.flag is distinct from old.flag then
    new.flag_since := now();
  end if;
  if tg_op = 'UPDATE' and new.stage is distinct from old.stage then
    new.stage_since := now();
    if old.flag = 'hold' and new.flag = 'hold' then
      new.flag := null;
      new.flag_since := now();
    end if;
    if new.needs_review and new.review_note !~ '(לאחד|החזר|בלי מוצר)' then
      new.needs_review := false;
    end if;
    insert into public.events (client_id, order_id, type, text, data, actor)
    values (new.client_id, new.id, 'stage_change',
            (select label from public.stages where key = new.stage),
            jsonb_build_object('from', old.stage, 'to', new.stage),
            coalesce(nullif(current_setting('app.actor', true), ''), 'hagar'));
  end if;
  return new;
end $$;

create or replace function public.auto_tidy_orders()
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_held jsonb; v_closed jsonb;
begin
  perform set_config('app.actor', 'agent', true);

  with h as (
    update orders o set flag = 'hold'
      from stages s
     where s.key = o.stage and s.owner = 'client' and o.flag is null
       and greatest(o.stage_since, coalesce(o.flag_since, o.stage_since)) < now() - interval '30 days'
    returning o.id, o.client_id
  ), ev as (
    insert into events (client_id, order_id, type, text, actor)
    select client_id, id, 'field_update', 'הועברה להולד אוטומטית: חודש בלי תזוזה אצל הלקוחה', 'agent' from h
  )
  select coalesce(jsonb_agg(c.name), '[]') into v_held from h join clients c on c.id = h.client_id;

  with x as (
    update orders o set stage = 'closed'
     where o.stage = 'shipping' and o.stage_since < now() - interval '14 days'
    returning o.client_id
  )
  select coalesce(jsonb_agg(c.name), '[]') into v_closed from x join clients c on c.id = x.client_id;

  return jsonb_build_object('held', v_held, 'closed', v_closed);
end $$;
revoke all on function public.auto_tidy_orders() from public, anon, authenticated;
grant execute on function public.auto_tidy_orders() to service_role;
