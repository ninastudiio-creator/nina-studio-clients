-- Website project payments (deposit, after design, on launch...).
create table if not exists public.project_payments (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  label text not null default '',
  amount numeric(10, 2),
  due_date date,
  paid_at date,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists project_payments_project_idx on public.project_payments (project_id);

alter table public.project_payments enable row level security;
drop policy if exists "authenticated full access project_payments" on public.project_payments;
create policy "authenticated full access project_payments" on public.project_payments for all to authenticated using (true) with check (true);
