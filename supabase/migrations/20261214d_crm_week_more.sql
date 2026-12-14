-- Tasks can come from a lead or a payment, and remember how often they were pushed off.
alter table public.tasks add column if not exists lead_id uuid references public.leads(id) on delete set null;
alter table public.tasks add column if not exists payment_id uuid references public.project_payments(id) on delete set null;
alter table public.tasks add column if not exists postponed int not null default 0;
create index if not exists tasks_lead_idx on public.tasks(lead_id) where lead_id is not null;
create index if not exists tasks_payment_idx on public.tasks(payment_id) where payment_id is not null;

-- A task planned for today (or earlier) and moved to a later day counts as postponed.
create or replace function public.tasks_count_postponed()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.planned_for is not null
     and old.planned_for <= (now() at time zone 'Asia/Jerusalem')::date
     and new.planned_for is not null
     and new.planned_for > old.planned_for
     and new.status = 'open' then
    new.postponed := coalesce(old.postponed, 0) + 1;
  end if;
  return new;
end;
$$;
drop trigger if exists tasks_count_postponed on public.tasks;
create trigger tasks_count_postponed
  before update of planned_for on public.tasks
  for each row execute function public.tasks_count_postponed();

-- Contacting a lead (or moving its stage) closes the follow-up task.
create or replace function public.leads_close_tasks()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.last_contact_at is distinct from old.last_contact_at or new.stage is distinct from old.stage then
    update public.tasks set status = 'done' where lead_id = new.id and status = 'open';
  end if;
  return new;
end;
$$;
drop trigger if exists leads_close_tasks on public.leads;
create trigger leads_close_tasks
  after update on public.leads
  for each row execute function public.leads_close_tasks();

-- Marking a payment as paid closes the "ask for payment" task.
create or replace function public.payments_close_tasks()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.paid_at is not null and old.paid_at is null then
    update public.tasks set status = 'done' where payment_id = new.id and status = 'open';
  end if;
  return new;
end;
$$;
drop trigger if exists payments_close_tasks on public.project_payments;
create trigger payments_close_tasks
  after update of paid_at on public.project_payments
  for each row execute function public.payments_close_tasks();
