-- Files on a client's website file: quotes, contracts, briefs.
-- A quote is read by the WhatsApp agent (it holds the Claude key): it fills `extracted`,
-- and Hagar approves what goes into the client's file.
insert into storage.buckets (id, name, public, file_size_limit)
values ('project-files', 'project-files', false, 26214400)
on conflict (id) do nothing;

create policy "authenticated read project files" on storage.objects
  for select to authenticated using (bucket_id = 'project-files');
create policy "authenticated upload project files" on storage.objects
  for insert to authenticated with check (bucket_id = 'project-files');
create policy "authenticated update project files" on storage.objects
  for update to authenticated using (bucket_id = 'project-files');
create policy "authenticated delete project files" on storage.objects
  for delete to authenticated using (bucket_id = 'project-files');

create table if not exists public.project_files (
  id uuid primary key default gen_random_uuid(),
  client_id uuid references public.clients(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  name text not null,
  path text not null,
  size bigint,
  mime text,
  kind text not null default 'other' check (kind in ('quote', 'contract', 'brief', 'design', 'other')),
  -- none: not to be read · pending: waiting for the agent · done / error
  parse_status text not null default 'none' check (parse_status in ('none', 'pending', 'done', 'error')),
  parse_error text,
  extracted jsonb,
  applied_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists project_files_client on public.project_files (client_id);
create index if not exists project_files_pending on public.project_files (parse_status) where parse_status = 'pending';

alter table public.project_files enable row level security;
create policy "authenticated full access project_files" on public.project_files
  for all to authenticated using (true) with check (true);
