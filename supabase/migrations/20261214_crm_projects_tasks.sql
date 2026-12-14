-- CRM, phase 2: website projects, internal projects and one task list for everything.
-- Tags: arm (websites / albums / studio) x type (client / marketing / bizdev / learning / money).

-- Website project stages. Each stage can create its standard tasks when a project enters it.
-- task_template: [{"key": "...", "title": "...", "type": "client", "advance": true}]
-- A task with advance = true moves the project to the next in-flow stage when it is done.
create table if not exists public.project_stages (
  key text primary key,
  label text not null,
  owner text not null check (owner in ('me', 'client', 'done', 'paused')),
  position int not null,
  in_flow boolean not null default true,      -- false: side states (hold, maintenance)
  late_days int,                              -- a client-owned stage older than this gets a reminder
  task_template jsonb not null default '[]'
);

insert into public.project_stages (key, label, owner, position, in_flow, late_days, task_template) values
  ('lead',        'ליד',          'me',     10, true, 2,
   '[{"key":"lead_reply","title":"לחזור לליד ולתאם שיחת אפיון","type":"bizdev"}]'),
  ('discovery',   'שיחת אפיון',   'me',     20, true, 3,
   '[{"key":"discovery_call","title":"שיחת אפיון","type":"bizdev"},
     {"key":"quote","title":"לשלוח הצעת מחיר","type":"bizdev"},
     {"key":"request_materials","title":"לשלוח ללקוחה רשימת חומרים ושאלון","type":"client","advance":true}]'),
  ('materials',   'קבלת חומרים',  'client', 30, true, 5, '[]'),
  ('spec',        'אפיון',        'me',     40, true, 5,
   '[{"key":"spec_doc","title":"מסמך אפיון ומבנה עמודים","type":"client"},
     {"key":"spec_approval","title":"לשלוח אפיון לאישור","type":"client","advance":true}]'),
  ('design',      'עיצוב',        'me',     50, true, 10,
   '[{"key":"design_home","title":"עיצוב עמוד בית","type":"client"},
     {"key":"design_inner","title":"עיצוב עמודים פנימיים","type":"client"},
     {"key":"design_approval","title":"אישור עיצוב מהלקוחה","type":"client","advance":true}]'),
  ('development', 'פיתוח',        'me',     60, true, 10,
   '[{"key":"dev_build","title":"פיתוח האתר","type":"client"},
     {"key":"dev_mobile","title":"התאמה למובייל ובדיקות","type":"client"},
     {"key":"dev_send_review","title":"לשלוח ללקוחה לבדיקה","type":"client","advance":true}]'),
  ('review',      'בבדיקה',       'client', 70, true, 4, '[]'),
  ('revisions',   'סבב תיקונים',  'me',     80, true, 4,
   '[{"key":"revisions_fix","title":"סבב תיקונים","type":"client"},
     {"key":"go_live","title":"העלאה לאוויר","type":"client","advance":true}]'),
  ('live',        'באוויר',       'done',   90, true, null,
   '[{"key":"final_payment","title":"תשלום אחרון","type":"money"},
     {"key":"testimonial","title":"לבקש המלצה","type":"marketing"},
     {"key":"portfolio_post","title":"פוסט על הפרויקט","type":"marketing"}]'),
  ('hold',        'בהולד',        'paused', 900, false, null, '[]'),
  ('maintenance', 'תחזוקה',       'me',     910, false, null, '[]')
on conflict (key) do update set label = excluded.label, owner = excluded.owner, position = excluded.position,
  in_flow = excluded.in_flow, late_days = excluded.late_days, task_template = excluded.task_template;

-- Projects: client website projects, and internal ones (marketing, packaging, courses...).
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  client_id uuid references public.clients (id) on delete cascade,   -- null for internal projects
  arm text not null check (arm in ('websites', 'albums', 'studio')),
  name text not null,
  kind text not null default '',             -- אתר תדמית / מיתוג / עמוד נחיתה / ...
  stage text references public.project_stages (key),   -- only for client website projects
  stage_since timestamptz not null default now(),
  status text not null default 'active' check (status in ('active', 'done', 'dropped')),
  price numeric(10, 2),
  due_date date,
  links jsonb not null default '{}',         -- {"drive": "...", "figma": "...", "staging": "...", "live": "..."}
  notes text not null default '',
  legacy_ref text unique,                    -- e.g. Notion page id
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists projects_client_idx on public.projects (client_id);
create index if not exists projects_stage_idx on public.projects (stage) where status = 'active';

-- Tasks: one list for everything. Album order work is NOT copied here; the app derives it from order stages.
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  arm text not null check (arm in ('websites', 'albums', 'studio')),
  type text not null default 'client' check (type in ('client', 'marketing', 'bizdev', 'learning', 'money')),
  project_id uuid references public.projects (id) on delete cascade,
  client_id uuid references public.clients (id) on delete set null,
  order_id uuid references public.orders (id) on delete set null,
  priority text not null default 'important' check (priority in ('urgent', 'important', 'later')),
  due_date date,
  planned_for date,                          -- the day it is scheduled on the week board
  in_focus boolean not null default false,   -- in today's focus list
  status text not null default 'open' check (status in ('open', 'done', 'dropped')),
  done_at timestamptz,
  minutes_spent int not null default 0,      -- timer total, or the "how long did it take" answer
  timer_started_at timestamptz,
  stage text,                                -- the project stage that created it (auto tasks)
  auto_key text,                             -- template key, so a stage never creates the same task twice
  advance boolean not null default false,    -- done => move the project to the next stage
  source text not null default 'hagar' check (source in ('hagar', 'auto', 'bot', 'import')),
  notes text not null default '',
  position int not null default 0,
  legacy_ref text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists tasks_auto_once on public.tasks (project_id, auto_key) where auto_key is not null;
create index if not exists tasks_open_idx on public.tasks (status, planned_for);
create index if not exists tasks_project_idx on public.tasks (project_id);

-- Timeline links.
alter table public.events
  add column if not exists project_id uuid references public.projects (id) on delete cascade,
  add column if not exists task_id uuid references public.tasks (id) on delete set null;
create index if not exists events_project_idx on public.events (project_id, created_at desc);

-- Create a stage's standard tasks for a project (never twice: tasks_auto_once).
create or replace function public.project_stage_tasks(p_id uuid, p_stage text, p_arm text, p_client uuid) returns void
language plpgsql set search_path = public as $$
begin
  insert into public.tasks (title, arm, type, project_id, client_id, stage, auto_key, advance, source,
                            priority, position)
  select t.value->>'title', p_arm, coalesce(t.value->>'type', 'client'), p_id, p_client, p_stage, t.value->>'key',
         coalesce((t.value->>'advance')::boolean, false), 'auto',
         case when p_stage = 'lead' then 'urgent' else 'important' end,
         t.ordinality::int
  from public.project_stages s, jsonb_array_elements(s.task_template) with ordinality t
  where s.key = p_stage
  on conflict (project_id, auto_key) where auto_key is not null do nothing;
end $$;

-- Projects: keep updated_at / stage_since, log stage changes, create the new stage's tasks.
create or replace function public.projects_touch() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' and new.stage is distinct from old.stage then
    new.stage_since := now();
    insert into public.events (client_id, project_id, type, text, data, actor)
    values (new.client_id, new.id, 'stage_change',
            (select label from public.project_stages where key = new.stage),
            jsonb_build_object('from', old.stage, 'to', new.stage),
            coalesce(nullif(current_setting('app.actor', true), ''), 'hagar'));
  end if;
  if new.stage = 'live' and (tg_op = 'INSERT' or old.stage is distinct from 'live') then
    new.status := 'done';
  end if;
  return new;
end $$;
drop trigger if exists projects_touch on public.projects;
create trigger projects_touch before insert or update on public.projects
  for each row execute function public.projects_touch();

create or replace function public.projects_after() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.stage is not null and new.status <> 'dropped'
     and (tg_op = 'INSERT' or new.stage is distinct from old.stage) then
    perform public.project_stage_tasks(new.id, new.stage, new.arm, new.client_id);
  end if;
  return null;
end $$;
drop trigger if exists projects_after on public.projects;
create trigger projects_after after insert or update on public.projects
  for each row execute function public.projects_after();

-- Tasks: keep updated_at / done_at; a done "advance" task moves its project one stage on.
create or replace function public.tasks_touch() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  if new.status = 'done' and (tg_op = 'INSERT' or old.status <> 'done') then
    new.done_at := coalesce(new.done_at, now());
    new.in_focus := false;
    if new.timer_started_at is not null then
      new.minutes_spent := new.minutes_spent + greatest(1, extract(epoch from now() - new.timer_started_at)::int / 60);
      new.timer_started_at := null;
    end if;
  elsif new.status = 'open' then
    new.done_at := null;
  end if;
  return new;
end $$;
drop trigger if exists tasks_touch on public.tasks;
create trigger tasks_touch before insert or update on public.tasks
  for each row execute function public.tasks_touch();

create or replace function public.tasks_after() returns trigger
language plpgsql set search_path = public as $$
declare
  next_stage text;
begin
  if new.status = 'done' and (tg_op = 'INSERT' or old.status <> 'done')
     and new.advance and new.project_id is not null then
    select n.key into next_stage
    from public.projects p
    join public.project_stages cur on cur.key = p.stage and cur.in_flow
    join public.project_stages n on n.in_flow and n.position > cur.position
    where p.id = new.project_id and p.stage = new.stage   -- only if the project is still in that stage
    order by n.position
    limit 1;
    if next_stage is not null then
      perform set_config('app.actor', 'system', true);
      update public.projects set stage = next_stage where id = new.project_id;
    end if;
  end if;
  return null;
end $$;
drop trigger if exists tasks_after on public.tasks;
create trigger tasks_after after insert or update on public.tasks
  for each row execute function public.tasks_after();

-- RLS: the admin (authenticated) has full access, like the rest of the CRM.
alter table public.project_stages enable row level security;
alter table public.projects enable row level security;
alter table public.tasks enable row level security;
drop policy if exists "authenticated full access project_stages" on public.project_stages;
create policy "authenticated full access project_stages" on public.project_stages for all to authenticated using (true) with check (true);
drop policy if exists "authenticated full access projects" on public.projects;
create policy "authenticated full access projects" on public.projects for all to authenticated using (true) with check (true);
drop policy if exists "authenticated full access tasks" on public.tasks;
create policy "authenticated full access tasks" on public.tasks for all to authenticated using (true) with check (true);
