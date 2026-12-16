-- Ticking off a task that belongs to an order's current stage moves the order on, like website projects.
-- Shipping: ticking "ממתין למשלוח" (or "במשלוח") means it went out, so the order is closed (Hagar's own tick).
create or replace function public.tasks_after()
returns trigger
language plpgsql
set search_path to 'public'
as $$
declare
  next_stage text;
  o record;
begin
  if new.status = 'done' and (tg_op = 'INSERT' or old.status <> 'done') then
    if new.advance and new.project_id is not null then
      select n.key into next_stage
      from public.projects p
      join public.project_stages cur on cur.key = p.stage and cur.in_flow
      join public.project_stages n on n.in_flow and n.position > cur.position
      where p.id = new.project_id and p.stage = new.stage
      order by n.position
      limit 1;
      if next_stage is not null then
        perform set_config('app.actor', 'system', true);
        update public.projects set stage = next_stage where id = new.project_id;
      end if;
    end if;

    if new.order_id is not null and new.stage is not null then
      select id, stage, product into o from public.orders where id = new.order_id;
      if found and o.stage = new.stage and o.stage <> 'closed' then
        if o.stage in ('awaiting_shipping', 'shipping') then
          next_stage := 'closed';
        else
          select n.key into next_stage
          from public.stages cur
          join public.stages n on n.position > cur.position
           and (n.products is null or o.product is null or o.product = any(n.products))
          where cur.key = o.stage
          order by n.position
          limit 1;
        end if;
        if next_stage is not null then
          perform set_config('app.actor', 'system', true);
          update public.orders set stage = next_stage where id = o.id;
        end if;
      end if;
    end if;
  end if;
  return null;
end $$;
