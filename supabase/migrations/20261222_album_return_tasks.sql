-- An album that comes back from the client to Hagar gets a new task on the week board (Hagar, 2026-12-22).
-- Only returns: the first time an order reaches her it still waits in the open-tasks list, not on the board.

-- Day: today during a working day (Sun–Thu, before 17:00 Israel time), otherwise the next working day.
create or replace function public.order_return_task(p_order_id uuid)
returns void language plpgsql set search_path to 'public' as $$
declare
  o record;
  v_now timestamp := now() at time zone 'Asia/Jerusalem';
  v_day date := v_now::date;
  v_part text := case when v_now::time < '12:00' then 'am' else 'pm' end;
begin
  select ord.id, ord.client_id, ord.stage, s.label, c.name into o
    from orders ord join stages s on s.key = ord.stage left join clients c on c.id = ord.client_id
   where ord.id = p_order_id and s.owner = 'me';
  if not found or exists (select 1 from tasks where order_id = p_order_id and status = 'open') then return; end if;

  if v_now::time >= '17:00' or extract(dow from v_day) in (5, 6) then
    v_part := 'am';
    loop
      v_day := v_day + 1;
      exit when extract(dow from v_day) not in (5, 6);
    end loop;
  end if;

  insert into tasks (title, arm, type, priority, source, auto_key, order_id, client_id, stage, planned_for, day_part, position)
  values (coalesce(o.name, 'הזמנה') || ' — ' || o.label, 'albums', 'client',
          case when o.stage = 'awaiting_print' then 'urgent' else 'important' end,
          'auto', 'order_return', o.id, o.client_id, o.stage, v_day, v_part,
          coalesce((select max(position) + 1 from tasks where planned_for = v_day and coalesce(day_part, 'am') = v_part and status = 'open'), 0));
end $$;

create or replace function public.orders_close_stage_tasks()
returns trigger language plpgsql set search_path to 'public' as $$
declare
  v_from text;
  v_to text;
  v_undone int;
begin
  if new.stage is distinct from old.stage then
    -- A stage picked by mistake and changed again within minutes: its new task is withdrawn, not counted as done.
    update tasks set status = 'dropped'
     where order_id = new.id and status = 'open' and stage = old.stage
       and auto_key = 'order_return' and created_at > now() - interval '10 minutes';
    get diagnostics v_undone = row_count;

    update tasks set status = 'done'
     where order_id = new.id and status = 'open' and stage = old.stage;

    select owner into v_from from stages where key = old.stage;
    select owner into v_to from stages where key = new.stage;
    if v_to = 'me' and (
         v_undone > 0
         or (v_from = 'client' and (
               old.stage = 'sent_to_client'
               or exists (select 1 from events e join stages s on s.key = e.data->>'from'
                           where e.order_id = new.id and e.type = 'stage_change' and s.owner = 'me')))
       ) then
      perform order_return_task(new.id);
    end if;
  end if;
  return new;
end $$;
