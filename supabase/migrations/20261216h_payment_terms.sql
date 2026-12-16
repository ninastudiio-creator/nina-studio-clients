-- Payment terms: a project's price is split into parts by percent (50/50, 30/70, 40/30/30, full, custom).
-- A payment with a percent is part of the split; one without is an extra (domain, add-on).
alter table public.projects add column if not exists payment_terms text;
alter table public.project_payments add column if not exists percent numeric;

-- Existing payments: their share of the price.
update public.project_payments pp
   set percent = round(pp.amount / pr.price * 100, 2)
  from public.projects pr
 where pr.id = pp.project_id and pr.price > 0 and pp.amount > 0 and pp.percent is null;

update public.projects pr
   set payment_terms = coalesce(
     (select case s when '100' then 'full' when '50/50' then '50/50' when '30/70' then '30/70' when '40/30/30' then '40/30/30' else 'custom' end
        from (select string_agg(trim(to_char(percent, 'FM999.##')), '/' order by position) s
                from public.project_payments where project_id = pr.id and percent is not null) x
       where s is not null),
     pr.payment_terms)
 where pr.payment_terms is null;
