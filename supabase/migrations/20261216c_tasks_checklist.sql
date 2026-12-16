-- Sub-tasks inside a task: [{ "text": "...", "done": false }]
alter table public.tasks add column if not exists checklist jsonb not null default '[]'::jsonb;
