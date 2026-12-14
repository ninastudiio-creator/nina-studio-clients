-- Morning / afternoon on the week board.
alter table public.tasks add column if not exists day_part text check (day_part in ('am','pm'));
