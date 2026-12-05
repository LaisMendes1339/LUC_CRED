begin;

update public.customers c
set phone='('||substring(p.digits from 1 for 2)||') '||substring(p.digits from 3 for 5)||'-'||substring(p.digits from 8 for 4)
from (select id,regexp_replace(phone,'[^0-9]','','g') as digits from public.customers) p
where p.id=c.id and length(p.digits)=11 and c.phone !~ '^\([0-9]{2}\) [0-9]{5}-[0-9]{4}$';
alter table public.customers add constraint customers_phone_format
  check (phone='' or phone ~ '^\([0-9]{2}\) ([0-9]{5}-[0-9]{4}|[0-9]{4}-[0-9]{4})$');

create table public.vehicle_sales (
  id uuid primary key default gen_random_uuid(),
  vehicle_type text not null check (vehicle_type in ('car', 'motorcycle')),
  model text not null check (length(trim(model)) between 2 and 140),
  model_year integer not null check (model_year between 1886 and 2100),
  purchased_on date not null,
  purchase_price_cents bigint not null check (purchase_price_cents > 0),
  sold_on date not null,
  sale_price_cents bigint not null check (sale_price_cents > 0),
  interest_rate numeric(8,4) not null default 0 check (interest_rate between 0 and 1000),
  interest_mode text not null check (interest_mode in ('fixed_monthly', 'custom_amount')),
  payment_frequency text not null check (payment_frequency in ('weekly', 'fortnightly', 'monthly', 'custom')),
  installment_count integer not null check (installment_count between 1 and 600),
  first_due_on date not null,
  agreed_total_cents bigint not null check (agreed_total_cents > 0),
  notes text not null default '',
  status text not null default 'active' check (status in ('active', 'settled', 'cancelled')),
  created_at timestamptz not null default now()
);

create table public.vehicle_installments (
  id uuid primary key default gen_random_uuid(),
  vehicle_sale_id uuid not null references public.vehicle_sales(id) on delete restrict,
  installment_number integer not null check (installment_number > 0),
  due_on date not null,
  amount_cents bigint not null check (amount_cents > 0),
  paid_cents bigint not null default 0 check (paid_cents >= 0 and paid_cents <= amount_cents),
  created_at timestamptz not null default now(),
  unique (vehicle_sale_id, installment_number)
);

create table public.vehicle_payments (
  id uuid primary key default gen_random_uuid(),
  vehicle_sale_id uuid not null references public.vehicle_sales(id) on delete restrict,
  received_on date not null,
  amount_cents bigint not null check (amount_cents > 0),
  note text not null default '',
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);

create table public.vehicle_payment_allocations (
  payment_id uuid not null references public.vehicle_payments(id) on delete restrict,
  installment_id uuid not null references public.vehicle_installments(id) on delete restrict,
  amount_cents bigint not null check (amount_cents > 0),
  primary key (payment_id, installment_id)
);

create index vehicle_installments_due_idx on public.vehicle_installments(due_on) where paid_cents < amount_cents;
create index vehicle_payments_sale_idx on public.vehicle_payments(vehicle_sale_id, received_on desc);

create or replace function public.create_vehicle_sale(
  p_vehicle_type text,
  p_model text,
  p_model_year integer,
  p_purchased_on date,
  p_purchase_price_cents bigint,
  p_sold_on date,
  p_sale_price_cents bigint,
  p_interest_rate numeric,
  p_interest_mode text,
  p_payment_frequency text,
  p_first_due_on date,
  p_notes text,
  p_installments jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare new_sale_id uuid; installment_count integer; total_cents bigint; item jsonb; idx integer := 0;
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  if p_vehicle_type not in ('car','motorcycle') or length(trim(p_model)) not between 2 and 140
     or p_model_year not between 1886 and 2100 or p_purchased_on is null or p_sold_on is null or p_first_due_on is null
     or p_purchase_price_cents <= 0 or p_sale_price_cents <= 0 or p_interest_rate < 0 or p_interest_rate > 1000
     or p_interest_mode not in ('fixed_monthly','custom_amount')
     or p_payment_frequency not in ('weekly','fortnightly','monthly','custom') then
    raise exception 'INVALID_VEHICLE_SALE';
  end if;
  if jsonb_typeof(p_installments) <> 'array' or jsonb_array_length(p_installments) not between 1 and 600 then
    raise exception 'INVALID_INSTALLMENTS';
  end if;
  installment_count := jsonb_array_length(p_installments);
  select sum((value->>'amount_cents')::bigint) into total_cents from jsonb_array_elements(p_installments);
  if total_cents <= 0 or exists(select 1 from jsonb_array_elements(p_installments) v where (v->>'amount_cents')::bigint <= 0) then
    raise exception 'INVALID_AMOUNT';
  end if;
  insert into public.vehicle_sales(vehicle_type,model,model_year,purchased_on,purchase_price_cents,sold_on,sale_price_cents,interest_rate,interest_mode,payment_frequency,installment_count,first_due_on,agreed_total_cents,notes)
  values(p_vehicle_type,trim(p_model),p_model_year,p_purchased_on,p_purchase_price_cents,p_sold_on,p_sale_price_cents,p_interest_rate,p_interest_mode,p_payment_frequency,installment_count,p_first_due_on,total_cents,left(coalesce(p_notes,''),1000))
  returning id into new_sale_id;
  for item in select value from jsonb_array_elements(p_installments) loop
    idx := idx + 1;
    insert into public.vehicle_installments(vehicle_sale_id,installment_number,due_on,amount_cents)
    values(new_sale_id,idx,(item->>'due_on')::date,(item->>'amount_cents')::bigint);
  end loop;
  return new_sale_id;
end $$;

create or replace function public.register_vehicle_payment(p_vehicle_sale_id uuid,p_received_on date,p_amount_cents bigint,p_note text default '')
returns uuid language plpgsql security definer set search_path = '' as $$
declare new_payment_id uuid; remaining bigint := p_amount_cents; part bigint; row_item record; outstanding bigint;
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  if p_amount_cents <= 0 then raise exception 'INVALID_AMOUNT'; end if;
  perform 1 from public.vehicle_sales where id=p_vehicle_sale_id and status='active' for update;
  if not found then raise exception 'VEHICLE_SALE_NOT_FOUND'; end if;
  select coalesce(sum(amount_cents-paid_cents),0) into outstanding from public.vehicle_installments where vehicle_sale_id=p_vehicle_sale_id;
  if p_amount_cents > outstanding then raise exception 'PAYMENT_EXCEEDS_BALANCE'; end if;
  insert into public.vehicle_payments(vehicle_sale_id,received_on,amount_cents,note) values(p_vehicle_sale_id,p_received_on,p_amount_cents,left(coalesce(p_note,''),500)) returning id into new_payment_id;
  for row_item in select id,amount_cents,paid_cents from public.vehicle_installments where vehicle_sale_id=p_vehicle_sale_id and paid_cents<amount_cents order by due_on,installment_number for update loop
    exit when remaining=0;
    part := least(remaining,row_item.amount_cents-row_item.paid_cents);
    update public.vehicle_installments set paid_cents=paid_cents+part where id=row_item.id;
    insert into public.vehicle_payment_allocations(payment_id,installment_id,amount_cents) values(new_payment_id,row_item.id,part);
    remaining := remaining-part;
  end loop;
  if remaining <> 0 then raise exception 'PAYMENT_ALLOCATION_FAILED'; end if;
  update public.vehicle_sales set status='settled' where id=p_vehicle_sale_id and not exists(select 1 from public.vehicle_installments where vehicle_sale_id=p_vehicle_sale_id and paid_cents<amount_cents);
  return new_payment_id;
end $$;

alter table public.vehicle_sales enable row level security;
alter table public.vehicle_installments enable row level security;
alter table public.vehicle_payments enable row level security;
alter table public.vehicle_payment_allocations enable row level security;
revoke all on public.vehicle_sales,public.vehicle_installments,public.vehicle_payments,public.vehicle_payment_allocations from anon,authenticated;
grant select on public.vehicle_sales,public.vehicle_installments,public.vehicle_payments,public.vehicle_payment_allocations to authenticated;
create policy staff_read_vehicle_sales on public.vehicle_sales for select to authenticated using (public.is_luc_cred_staff());
create policy staff_read_vehicle_installments on public.vehicle_installments for select to authenticated using (public.is_luc_cred_staff());
create policy staff_read_vehicle_payments on public.vehicle_payments for select to authenticated using (public.is_luc_cred_staff());
create policy staff_read_vehicle_allocations on public.vehicle_payment_allocations for select to authenticated using (public.is_luc_cred_staff());
revoke all on function public.create_vehicle_sale(text,text,integer,date,bigint,date,bigint,numeric,text,text,date,text,jsonb), public.register_vehicle_payment(uuid,date,bigint,text) from public,anon;
grant execute on function public.create_vehicle_sale(text,text,integer,date,bigint,date,bigint,numeric,text,text,date,text,jsonb), public.register_vehicle_payment(uuid,date,bigint,text) to authenticated;

commit;
