-- Every Morning receipt belongs to an arm, so income can be shown for the whole business and per arm.
alter table public.morning_documents add column if not exists arm text check (arm in ('albums', 'websites', 'studio'));
alter table public.morning_documents add column if not exists arm_manual boolean not null default false;
alter table public.morning_documents add column if not exists project_id uuid references public.projects(id) on delete set null;

-- Guess the arm: linked album order → albums; else the receipt text; else a known client name.
create or replace function public.morning_docs_arm()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  txt text := lower(coalesce(new.description, ''));
  nm text := lower(trim(coalesce(new.client_name, '')));
  p record;
begin
  if new.arm_manual then
    return new;
  end if;
  if new.order_id is not null or txt ~ '(אלבו[םמ]|album|טמפלט)' then
    new.arm := 'albums';
  elsif txt ~ '(אתר|נחיתה|website|web|דומיין|אחסון|מיתוג|לוגו|מצגת|גרפי|graphic|branding|wordpress|וורדפרס|עיצוב|מדבק|דפוס|design)' then
    new.arm := 'websites';
  else
    new.arm := null;
  end if;

  -- A website client by name (either name contains the other).
  if nm <> '' then
    select pr.id, pr.client_id into p
      from projects pr join clients c on c.id = pr.client_id
     where pr.arm = 'websites' and length(c.name) >= 3
       and (nm like '%' || lower(c.name) || '%' or lower(c.name) like '%' || nm || '%')
     order by pr.created_at desc limit 1;
    if found then
      new.arm := coalesce(new.arm, 'websites');
      if new.arm = 'websites' then new.project_id := coalesce(new.project_id, p.id); end if;
    elsif new.arm is null and exists (
      select 1 from clients c join orders o on o.client_id = c.id where lower(trim(c.name)) = nm
    ) then
      new.arm := 'albums';
    end if;
    -- Still unknown (e.g. a credit note): same arm as this client's other receipts.
    if new.arm is null then
      select d.arm into new.arm from morning_documents d
       where lower(trim(d.client_name)) = nm and d.arm is not null and d.id <> new.id
       order by d.document_date desc limit 1;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists morning_docs_arm on public.morning_documents;
create trigger morning_docs_arm
  before insert or update of order_id, client_name, description, arm_manual on public.morning_documents
  for each row execute function public.morning_docs_arm();

-- Classify what is already there.
update public.morning_documents set description = description;
