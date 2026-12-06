begin;

alter table public.loans add column archived_at timestamptz;
alter table public.vehicles add column archived_at timestamptz;
alter table public.vehicle_sales drop constraint vehicle_sales_archive_requires_settlement;

-- Exclusion keeps the original status, payment allocations and contract links.
create or replace function public.delete_loan(p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  update public.loans set archived_at = coalesce(archived_at, now()) where id = p_id;
  if not found then raise exception 'LOAN_NOT_FOUND'; end if;
  return true;
end $$;

create or replace function public.delete_vehicle_sale(p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  update public.vehicle_sales set archived_at = coalesce(archived_at, now()) where id = p_id;
  if not found then raise exception 'VEHICLE_SALE_NOT_FOUND'; end if;
  return true;
end $$;

create or replace function public.delete_vehicle_inventory(p_vehicle_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  update public.vehicles set archived_at = coalesce(archived_at, now()) where id = p_vehicle_id;
  if not found then raise exception 'VEHICLE_NOT_FOUND'; end if;

  update public.vehicle_sales set archived_at = now()
  where inventory_vehicle_id = p_vehicle_id and archived_at is null;
  return true;
end $$;

-- Take the same row lock as the receipt RPCs, including for a direct insert.
create function public.require_unarchived_receipt()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_table_name = 'payments' then
    perform 1 from public.loans where id = new.loan_id and archived_at is null for update;
  else
    perform 1 from public.vehicle_sales where id = new.vehicle_sale_id and archived_at is null for update;
  end if;
  if not found then raise exception 'RECEIVABLE_ARCHIVED'; end if;
  return new;
end $$;

revoke all on function public.require_unarchived_receipt() from public, anon, authenticated;
create trigger payments_require_unarchived_contract before insert on public.payments
for each row execute function public.require_unarchived_receipt();
create trigger vehicle_payments_require_unarchived_contract before insert on public.vehicle_payments
for each row execute function public.require_unarchived_receipt();

create or replace function public.create_vehicle_sale_from_inventory(
  p_vehicle_id uuid,p_sold_on date,p_sale_price_cents bigint,p_interest_rate numeric,
  p_interest_mode text,p_payment_frequency text,p_first_due_on date,p_notes text,p_installments jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v public.vehicles%rowtype; new_sale_id uuid; installment_count integer; total_cents bigint; item jsonb; idx integer := 0;
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  select * into v from public.vehicles where id=p_vehicle_id and status='in_stock' and archived_at is null for update;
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
  where id=p_vehicle_id and status='in_stock' and archived_at is null;
  if not found then raise exception 'VEHICLE_NOT_AVAILABLE'; end if;
  return true;
end $$;

create or replace function public.close_receivable(
  p_kind text, p_id uuid, p_action text, p_balance_cents bigint, p_received_on date default null
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  current_status text;
  balance bigint;
  stock_id uuid;
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  if p_kind is null or p_kind not in ('loan', 'vehicle')
    or p_action is null or p_action not in ('cancel', 'settle') then
    raise exception 'INVALID_RECEIVABLE_ACTION';
  end if;

  if p_kind = 'loan' then
    select status into current_status from public.loans where id = p_id and archived_at is null for update;
  else
    -- Lock inventory before its sale to match vehicle removal.
    perform 1 from public.vehicles v join public.vehicle_sales s on s.inventory_vehicle_id = v.id
    where s.id = p_id for update of v;
    select status, inventory_vehicle_id into current_status, stock_id
    from public.vehicle_sales where id = p_id and archived_at is null for update;
  end if;
  if current_status is distinct from 'active' then raise exception 'RECEIVABLE_NOT_ACTIVE'; end if;

  if p_kind = 'loan' then
    select coalesce(sum(amount_cents - paid_cents), 0) into balance
    from public.installments where loan_id = p_id;
  else
    select coalesce(sum(amount_cents - paid_cents), 0) into balance
    from public.vehicle_installments where vehicle_sale_id = p_id;
  end if;
  if balance is distinct from p_balance_cents then raise exception 'RECEIVABLE_BALANCE_CHANGED'; end if;

  if p_action = 'settle' then
    if balance <= 0 or p_received_on is null then raise exception 'INVALID_PAYMENT'; end if;
    if p_kind = 'loan' then
      perform public.register_payment(p_id, p_received_on, balance, 'Quitação antecipada');
    else
      perform public.register_vehicle_payment(p_id, p_received_on, balance, 'Quitação antecipada');
    end if;
  elsif p_kind = 'loan' then
    update public.loans set status = 'cancelled' where id = p_id;
  else
    update public.vehicle_sales set status = 'cancelled' where id = p_id;
    update public.vehicles set status = 'in_stock', updated_at = now() where id = stock_id;
  end if;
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
  if not exists(select 1 from public.vehicle_payments where id=p_id) then
    raise exception 'PAYMENT_NOT_FOUND';
  end if;
  for row_item in select installment_id,amount_cents from public.vehicle_payment_allocations where payment_id=p_id loop
    update public.vehicle_installments set paid_cents=paid_cents-row_item.amount_cents where id=row_item.installment_id;
  end loop;
  delete from public.vehicle_payment_allocations where payment_id=p_id;
  delete from public.vehicle_payments where id=p_id;
  update public.vehicle_sales set status='active' where id=parent_id and status <> 'cancelled';
  return true;
end $$;

create or replace function public.mark_installment_late(p_installment_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  perform 1 from public.loans
  where id=(select loan_id from public.installments where id=p_installment_id)
    and status='active' and archived_at is null for update;
  if not found then raise exception 'RECEIVABLE_NOT_ACTIVE'; end if;
  update public.installments set collection_status='late'
  where id=p_installment_id and paid_cents=0;
  if not found then raise exception 'INSTALLMENT_NOT_AVAILABLE'; end if;
  return true;
end $$;

create or replace function public.mark_vehicle_installment_late(p_installment_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  perform 1 from public.vehicle_sales
  where id=(select vehicle_sale_id from public.vehicle_installments where id=p_installment_id)
    and status='active' and archived_at is null for update;
  if not found then raise exception 'RECEIVABLE_NOT_ACTIVE'; end if;
  update public.vehicle_installments set collection_status='late'
  where id=p_installment_id and paid_cents=0;
  if not found then raise exception 'INSTALLMENT_NOT_AVAILABLE'; end if;
  return true;
end $$;

create or replace function public.luc_cred_dashboard()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'customers', (select coalesce(jsonb_agg(to_jsonb(row_data) order by sort_key), '[]'::jsonb)
      from (select row_number() over (order by full_name, id) as sort_key,
        (select row_data from (select id, full_name, cpf, address, phone, created_at) as row_data) as row_data
        from public.customers) as rows),
    'loans', (select coalesce(jsonb_agg(to_jsonb(row_data) order by sort_key), '[]'::jsonb)
      from (select row_number() over (order by created_at desc, id) as sort_key,
        (select row_data from (select id, customer_id, principal_cents, lent_on, interest_rate, interest_mode, payment_frequency, installment_count, first_due_on, agreed_total_cents, notes, status, archived_at) as row_data) as row_data
        from public.loans) as rows),
    'installments', (select coalesce(jsonb_agg(to_jsonb(row_data) order by sort_key), '[]'::jsonb)
      from (select row_number() over (order by due_on, installment_number, id) as sort_key,
        (select row_data from (select id, loan_id, installment_number, due_on, amount_cents, paid_cents, collection_status) as row_data) as row_data
        from public.installments) as rows),
    'payments', (select coalesce(jsonb_agg(to_jsonb(row_data) order by sort_key), '[]'::jsonb)
      from (select row_number() over (order by received_on desc, id) as sort_key,
        (select row_data from (select id, loan_id, received_on, amount_cents, note) as row_data) as row_data
        from public.payments) as rows),
    'vehicles', (select coalesce(jsonb_agg(to_jsonb(row_data) order by sort_key), '[]'::jsonb)
      from (select row_number() over (order by created_at desc, id) as sort_key,
        (select row_data from (select id, vehicle_type, model, model_year, purchased_on, purchase_price_cents, plate, notes, status, archived_at) as row_data) as row_data
        from public.vehicles) as rows),
    'vehicleSales', (select coalesce(jsonb_agg(to_jsonb(row_data) order by sort_key), '[]'::jsonb)
      from (select row_number() over (order by created_at desc, id) as sort_key,
        (select row_data from (select id, vehicle_type, model, model_year, purchased_on, purchase_price_cents, sold_on, sale_price_cents, interest_rate, interest_mode, payment_frequency, installment_count, first_due_on, agreed_total_cents, notes, status, archived_at) as row_data) as row_data
        from public.vehicle_sales) as rows),
    'vehicleInstallments', (select coalesce(jsonb_agg(to_jsonb(row_data) order by sort_key), '[]'::jsonb)
      from (select row_number() over (order by due_on, installment_number, id) as sort_key,
        (select row_data from (select id, vehicle_sale_id, installment_number, due_on, amount_cents, paid_cents, collection_status) as row_data) as row_data
        from public.vehicle_installments) as rows),
    'vehiclePayments', (select coalesce(jsonb_agg(to_jsonb(row_data) order by sort_key), '[]'::jsonb)
      from (select row_number() over (order by received_on desc, id) as sort_key,
        (select row_data from (select id, vehicle_sale_id, received_on, amount_cents, note) as row_data) as row_data
        from public.vehicle_payments) as rows)
  ) where public.is_luc_cred_staff();
$$;

commit;
