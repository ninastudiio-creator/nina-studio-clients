-- Invoices: uploaded invoices are read too, and Morning receipts mark website payments as paid.
alter table public.project_files drop constraint if exists project_files_kind_check;
alter table public.project_files add constraint project_files_kind_check
  check (kind in ('quote', 'invoice', 'contract', 'brief', 'design', 'other'));

drop function if exists public.agent_next_quote();
create function public.agent_next_quote()
returns table (id uuid, path text, mime text, name text, client_name text, kind text)
language sql
security definer
set search_path = public
as $$
  select f.id, f.path, f.mime, f.name, c.name, f.kind
  from project_files f left join clients c on c.id = f.client_id
  where f.parse_status = 'pending'
  order by f.created_at
  limit 1
$$;
revoke all on function public.agent_next_quote() from public, anon, authenticated;
grant execute on function public.agent_next_quote() to service_role;

-- Receipt matching: email/phone first, then name.
create or replace function public.morning_docs_arm()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  txt text := lower(coalesce(new.description, ''));
  nm text := lower(trim(coalesce(new.client_name, '')));
  em text := lower(trim(coalesce(new.client_email, '')));
  ph text := coalesce(new.client_phone_norm, '');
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

  -- A website client by email or phone: the surest link (the name on a receipt is often the person, not the business).
  if em <> '' or ph <> '' then
    select pr.id into p
      from projects pr join clients c on c.id = pr.client_id
     where pr.arm = 'websites'
       and ((em <> '' and lower(trim(c.email)) = em) or (ph <> '' and c.phone_norm = ph))
     order by pr.created_at desc limit 1;
    if found then
      new.arm := coalesce(new.arm, 'websites');
      if new.arm = 'websites' then new.project_id := coalesce(new.project_id, p.id); end if;
    end if;
  end if;

  -- A website client by name (either name contains the other).
  if nm <> '' and new.project_id is null then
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

-- Which Morning receipt paid a payment (so one receipt never pays twice).
alter table public.project_payments add column if not exists morning_doc_id text;

-- A receipt linked to a website project pays the first open payment with the same amount
-- (with or without 18% VAT, the quote is usually before VAT).
create or replace function public.morning_docs_mark_paid()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  pay_id uuid;
begin
  if new.project_id is null or new.type not in (320, 400) or new.amount <= 0 then
    return null;
  end if;
  if exists (select 1 from project_payments where morning_doc_id = new.id) then
    return null;
  end if;
  select id into pay_id
    from project_payments
   where project_id = new.project_id and paid_at is null
     and (abs(amount - new.amount) <= 2 or abs(amount * 1.18 - new.amount) <= 2)
   order by position, created_at
   limit 1;
  if pay_id is not null then
    update project_payments set paid_at = new.document_date, morning_doc_id = new.id where id = pay_id;
  end if;
  return null;
end;
$$;

drop trigger if exists morning_docs_mark_paid on public.morning_documents;
create trigger morning_docs_mark_paid
  after insert or update of project_id on public.morning_documents
  for each row execute function public.morning_docs_mark_paid();

-- Re-match website receipts that have no project yet, then let linked receipts pay.
update public.morning_documents set description = description where project_id is null and not arm_manual;
update public.morning_documents set project_id = project_id where project_id is not null;

-- VAT: a website price is usually quoted before VAT. Payments get a short name plus "when" in small print.
alter table public.projects add column if not exists price_vat text not null default 'excluded' check (price_vat in ('excluded', 'included', 'none'));
alter table public.project_payments add column if not exists when_text text;
