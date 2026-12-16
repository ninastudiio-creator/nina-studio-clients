-- Days a task was worked on. A task that goes on for several days keeps a trace on each of them.
alter table public.tasks add column if not exists worked_days date[] not null default '{}';

-- Moving a task on after working on it is "continuing", not "postponing".
create or replace function public.tasks_count_postponed()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if old.planned_for is not null
     and old.planned_for <= (now() at time zone 'Asia/Jerusalem')::date
     and new.planned_for is not null
     and new.planned_for > old.planned_for
     and new.status = 'open'
     and not (old.planned_for = any(coalesce(new.worked_days, '{}'))) then
    new.postponed := coalesce(old.postponed, 0) + 1;
  end if;
  return new;
end;
$$;
