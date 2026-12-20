-- Website leads are website projects at the lead / discovery stage. They get a source and, when lost, a reason.
alter table public.projects add column if not exists lead_source text;
alter table public.projects add column if not exists lost_reason text;

-- Product development board for the albums arm: ideas from first thought to live.
create table if not exists public.product_ideas (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  stage text not null default 'idea' check (stage in ('idea', 'research', 'building', 'live', 'parked')),
  next_step text not null default '',
  notes text not null default '',
  checklist jsonb not null default '[]',
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.product_ideas enable row level security;
drop policy if exists product_ideas_auth on public.product_ideas;
create policy product_ideas_auth on public.product_ideas for all to authenticated using (true) with check (true);

create or replace function public.touch_updated_at() returns trigger language plpgsql set search_path = public as $$
begin new.updated_at := now(); return new; end; $$;
drop trigger if exists product_ideas_touch on public.product_ideas;
create trigger product_ideas_touch before update on public.product_ideas for each row execute function public.touch_updated_at();

insert into public.product_ideas (name, stage, notes, position)
select * from (values
  ('מגזין', 'research', '', 0),
  ('מסגרות', 'idea', '', 1),
  ('אלבומים נוסטלגיים', 'idea', 'מארז עם תמונות', 2)
) v(name, stage, notes, position)
where not exists (select 1 from public.product_ideas);
