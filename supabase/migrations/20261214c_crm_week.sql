-- Small key/value settings for the CRM (weekly marketing goal etc.)
create table if not exists public.crm_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.crm_settings enable row level security;
create policy "authenticated full access crm_settings" on public.crm_settings
  for all to authenticated using (true) with check (true);

insert into public.crm_settings (key, value)
values ('marketing_goal', '{"websites": 3, "albums": 2}')
on conflict (key) do nothing;

-- An album task made from an order closes itself when the order moves on.
create or replace function public.orders_close_stage_tasks()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.stage is distinct from old.stage then
    update public.tasks
       set status = 'done'
     where order_id = new.id
       and status = 'open'
       and stage = old.stage;
  end if;
  return new;
end;
$$;

drop trigger if exists orders_close_stage_tasks on public.orders;
create trigger orders_close_stage_tasks
  after update of stage on public.orders
  for each row execute function public.orders_close_stage_tasks();
