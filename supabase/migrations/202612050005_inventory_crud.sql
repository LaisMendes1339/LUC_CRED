begin;

create table public.vehicles (
  id uuid primary key default gen_random_uuid(),
  vehicle_type text not null check (vehicle_type in ('car','motorcycle')),
  model text not null check (length(trim(model)) between 2 and 140),
  model_year integer not null check (model_year between 1886 and 2100),
  purchased_on date not null,
  purchase_price_cents bigint not null check (purchase_price_cents > 0),
  plate text not null default '' check (length(plate) <= 12),
  notes text not null default '' check (length(notes) <= 1000),
  status text not null default 'in_stock' check (status in ('in_stock','sold')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.vehicle_sales add column inventory_vehicle_id uuid references public.vehicles(id) on delete restrict;
create unique index vehicle_sales_inventory_vehicle_idx on public.vehicle_sales(inventory_vehicle_id) where inventory_vehicle_id is not null;
create index vehicles_status_created_idx on public.vehicles(status,created_at desc);

create or replace function public.create_vehicle_inventory(
  p_vehicle_type text,p_model text,p_model_year integer,p_purchased_on date,
  p_purchase_price_cents bigint,p_plate text default '',p_notes text default ''
) returns uuid language plpgsql security definer set search_path = '' as $$
declare new_id uuid;
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  if p_vehicle_type not in ('car','motorcycle') or length(trim(p_model)) not between 2 and 140
    or p_model_year not between 1886 and 2100 or p_purchased_on is null or p_purchase_price_cents <= 0
    or length(coalesce(p_plate,'')) > 12 then raise exception 'INVALID_VEHICLE'; end if;
  insert into public.vehicles(vehicle_type,model,model_year,purchased_on,purchase_price_cents,plate,notes)
  values(p_vehicle_type,trim(p_model),p_model_year,p_purchased_on,p_purchase_price_cents,upper(trim(coalesce(p_plate,''))),left(coalesce(p_notes,''),1000))
  returning id into new_id;
  return new_id;
end $$;

create or replace function public.update_vehicle_inventory(
  p_vehicle_id uuid,p_vehicle_type text,p_model text,p_model_year integer,p_purchased_on date,
  p_purchase_price_cents bigint,p_plate text default '',p_notes text default ''
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  if p_vehicle_type not in ('car','motorcycle') or length(trim(p_model)) not between 2 and 140
    or p_model_year not between 1886 and 2100 or p_purchased_on is null or p_purchase_price_cents <= 0
    or length(coalesce(p_plate,'')) > 12 then raise exception 'INVALID_VEHICLE'; end if;
  update public.vehicles set vehicle_type=p_vehicle_type,model=trim(p_model),model_year=p_model_year,
    purchased_on=p_purchased_on,purchase_price_cents=p_purchase_price_cents,
    plate=upper(trim(coalesce(p_plate,''))),notes=left(coalesce(p_notes,''),1000),updated_at=now()
  where id=p_vehicle_id and status='in_stock';
  if not found then raise exception 'VEHICLE_NOT_AVAILABLE'; end if;
  return true;
end $$;

create or replace function public.delete_vehicle_inventory(p_vehicle_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  delete from public.vehicles where id=p_vehicle_id and status='in_stock';
  if not found then raise exception 'VEHICLE_NOT_AVAILABLE'; end if;
  return true;
end $$;

create or replace function public.create_vehicle_sale_from_inventory(
  p_vehicle_id uuid,p_sold_on date,p_sale_price_cents bigint,p_interest_rate numeric,
  p_interest_mode text,p_payment_frequency text,p_first_due_on date,p_notes text,p_installments jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v public.vehicles%rowtype; new_sale_id uuid; installment_count integer; total_cents bigint; item jsonb; idx integer := 0;
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  select * into v from public.vehicles where id=p_vehicle_id and status='in_stock' for update;
  if not found then raise exception 'VEHICLE_NOT_AVAILABLE'; end if;
  if p_sold_on is null or p_sale_price_cents <= 0 or p_first_due_on is null or p_interest_rate < 0 or p_interest_rate > 1000
    or p_interest_mode not in ('fixed_monthly','custom_amount')
    or p_payment_frequency not in ('weekly','fortnightly','monthly','custom') then raise exception 'INVALID_VEHICLE_SALE'; end if;
  if jsonb_typeof(p_installments) <> 'array' or jsonb_array_length(p_installments) not between 1 and 600 then raise exception 'INVALID_INSTALLMENTS'; end if;
  installment_count := jsonb_array_length(p_installments);
  select sum((value->>'amount_cents')::bigint) into total_cents from jsonb_array_elements(p_installments);
  if total_cents <= 0 or exists(select 1 from jsonb_array_elements(p_installments) x where (x->>'amount_cents')::bigint <= 0) then raise exception 'INVALID_AMOUNT'; end if;
  insert into public.vehicle_sales(inventory_vehicle_id,vehicle_type,model,model_year,purchased_on,purchase_price_cents,sold_on,sale_price_cents,interest_rate,interest_mode,payment_frequency,installment_count,first_due_on,agreed_total_cents,notes)
  values(v.id,v.vehicle_type,v.model,v.model_year,v.purchased_on,v.purchase_price_cents,p_sold_on,p_sale_price_cents,p_interest_rate,p_interest_mode,p_payment_frequency,installment_count,p_first_due_on,total_cents,left(coalesce(p_notes,''),1000))
  returning id into new_sale_id;
  for item in select value from jsonb_array_elements(p_installments) loop
    idx := idx + 1;
    insert into public.vehicle_installments(vehicle_sale_id,installment_number,due_on,amount_cents)
    values(new_sale_id,idx,(item->>'due_on')::date,(item->>'amount_cents')::bigint);
  end loop;
  update public.vehicles set status='sold',updated_at=now() where id=v.id;
  return new_sale_id;
end $$;

create or replace function public.update_customer(p_id uuid,p_full_name text,p_cpf text,p_address text,p_phone text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  if length(trim(p_full_name)) not between 2 and 140 or p_cpf !~ '^[0-9]{11}$'
    or (p_phone <> '' and p_phone !~ '^\([0-9]{2}\) ([0-9]{5}-[0-9]{4}|[0-9]{4}-[0-9]{4})$')
    or length(coalesce(p_address,'')) > 300 then raise exception 'INVALID_CUSTOMER'; end if;
  update public.customers set full_name=trim(p_full_name),cpf=p_cpf,address=coalesce(p_address,''),phone=coalesce(p_phone,''),updated_at=now() where id=p_id;
  if not found then raise exception 'CUSTOMER_NOT_FOUND'; end if;
  return true;
end $$;

create or replace function public.delete_customer(p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  if exists(select 1 from public.loans where customer_id=p_id) then raise exception 'CUSTOMER_HAS_LOANS'; end if;
  delete from public.customers where id=p_id;
  if not found then raise exception 'CUSTOMER_NOT_FOUND'; end if;
  return true;
end $$;

create or replace function public.update_loan_notes(p_id uuid,p_notes text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  update public.loans set notes=left(coalesce(p_notes,''),1000) where id=p_id;
  if not found then raise exception 'LOAN_NOT_FOUND'; end if;
  return true;
end $$;

create or replace function public.delete_loan(p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  if exists(select 1 from public.payments where loan_id=p_id) then raise exception 'LOAN_HAS_PAYMENTS'; end if;
  delete from public.installments where loan_id=p_id;
  delete from public.loans where id=p_id;
  if not found then raise exception 'LOAN_NOT_FOUND'; end if;
  return true;
end $$;

create or replace function public.update_vehicle_sale_notes(p_id uuid,p_notes text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  update public.vehicle_sales set notes=left(coalesce(p_notes,''),1000) where id=p_id;
  if not found then raise exception 'VEHICLE_SALE_NOT_FOUND'; end if;
  return true;
end $$;

create or replace function public.delete_vehicle_sale(p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare stock_id uuid;
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  if exists(select 1 from public.vehicle_payments where vehicle_sale_id=p_id) then raise exception 'VEHICLE_SALE_HAS_PAYMENTS'; end if;
  select inventory_vehicle_id into stock_id from public.vehicle_sales where id=p_id for update;
  if not found then raise exception 'VEHICLE_SALE_NOT_FOUND'; end if;
  delete from public.vehicle_installments where vehicle_sale_id=p_id;
  delete from public.vehicle_sales where id=p_id;
  if stock_id is not null then update public.vehicles set status='in_stock',updated_at=now() where id=stock_id; end if;
  return true;
end $$;

create or replace function public.update_payment_details(p_id uuid,p_received_on date,p_note text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  if p_received_on is null then raise exception 'INVALID_PAYMENT'; end if;
  update public.payments set received_on=p_received_on,note=left(coalesce(p_note,''),500) where id=p_id;
  if not found then raise exception 'PAYMENT_NOT_FOUND'; end if;
  return true;
end $$;

create or replace function public.delete_payment(p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare parent_id uuid; row_item record;
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  select loan_id into parent_id from public.payments where id=p_id;
  if not found then raise exception 'PAYMENT_NOT_FOUND'; end if;
  perform 1 from public.loans where id=parent_id for update;
  for row_item in select installment_id,amount_cents from public.payment_allocations where payment_id=p_id loop
    update public.installments set paid_cents=paid_cents-row_item.amount_cents where id=row_item.installment_id;
  end loop;
  delete from public.payment_allocations where payment_id=p_id;
  delete from public.payments where id=p_id;
  update public.loans set status='active' where id=parent_id;
  return true;
end $$;

create or replace function public.update_vehicle_payment_details(p_id uuid,p_received_on date,p_note text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  if p_received_on is null then raise exception 'INVALID_PAYMENT'; end if;
  update public.vehicle_payments set received_on=p_received_on,note=left(coalesce(p_note,''),500) where id=p_id;
  if not found then raise exception 'VEHICLE_PAYMENT_NOT_FOUND'; end if;
  return true;
end $$;

create or replace function public.delete_vehicle_payment(p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare parent_id uuid; row_item record;
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  select vehicle_sale_id into parent_id from public.vehicle_payments where id=p_id;
  if not found then raise exception 'VEHICLE_PAYMENT_NOT_FOUND'; end if;
  perform 1 from public.vehicle_sales where id=parent_id for update;
  for row_item in select installment_id,amount_cents from public.vehicle_payment_allocations where payment_id=p_id loop
    update public.vehicle_installments set paid_cents=paid_cents-row_item.amount_cents where id=row_item.installment_id;
  end loop;
  delete from public.vehicle_payment_allocations where payment_id=p_id;
  delete from public.vehicle_payments where id=p_id;
  update public.vehicle_sales set status='active' where id=parent_id;
  return true;
end $$;

alter table public.vehicles enable row level security;
revoke all on public.vehicles from anon,authenticated;
grant select on public.vehicles to authenticated;
create policy staff_read_vehicles on public.vehicles for select to authenticated using (public.is_luc_cred_staff());

revoke all on function public.create_vehicle_sale(text,text,integer,date,bigint,date,bigint,numeric,text,text,date,text,jsonb) from public,anon,authenticated;
revoke all on function public.create_vehicle_inventory(text,text,integer,date,bigint,text,text),public.update_vehicle_inventory(uuid,text,text,integer,date,bigint,text,text),public.delete_vehicle_inventory(uuid),public.create_vehicle_sale_from_inventory(uuid,date,bigint,numeric,text,text,date,text,jsonb),public.update_customer(uuid,text,text,text,text),public.delete_customer(uuid),public.update_loan_notes(uuid,text),public.delete_loan(uuid),public.update_vehicle_sale_notes(uuid,text),public.delete_vehicle_sale(uuid),public.update_payment_details(uuid,date,text),public.delete_payment(uuid),public.update_vehicle_payment_details(uuid,date,text),public.delete_vehicle_payment(uuid) from public,anon;
grant execute on function public.create_vehicle_inventory(text,text,integer,date,bigint,text,text),public.update_vehicle_inventory(uuid,text,text,integer,date,bigint,text,text),public.delete_vehicle_inventory(uuid),public.create_vehicle_sale_from_inventory(uuid,date,bigint,numeric,text,text,date,text,jsonb),public.update_customer(uuid,text,text,text,text),public.delete_customer(uuid),public.update_loan_notes(uuid,text),public.delete_loan(uuid),public.update_vehicle_sale_notes(uuid,text),public.delete_vehicle_sale(uuid),public.update_payment_details(uuid,date,text),public.delete_payment(uuid),public.update_vehicle_payment_details(uuid,date,text),public.delete_vehicle_payment(uuid) to authenticated;

commit;
