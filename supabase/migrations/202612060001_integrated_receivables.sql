begin;

-- All dashboard areas read one database snapshot without the REST per-table row limit.
create or replace function public.luc_cred_dashboard()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'customers', (select coalesce(jsonb_agg(to_jsonb(row_data) order by sort_key), '[]'::jsonb)
      from (select row_number() over (order by full_name, id) as sort_key,
        (select row_data from (select id, full_name, cpf, address, phone, created_at) as row_data) as row_data
        from public.customers) as rows),
    'loans', (select coalesce(jsonb_agg(to_jsonb(row_data) order by sort_key), '[]'::jsonb)
      from (select row_number() over (order by created_at desc, id) as sort_key,
        (select row_data from (select id, customer_id, principal_cents, lent_on, interest_rate, interest_mode, payment_frequency, installment_count, first_due_on, agreed_total_cents, notes, status) as row_data) as row_data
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
        (select row_data from (select id, vehicle_type, model, model_year, purchased_on, purchase_price_cents, plate, notes, status) as row_data) as row_data
        from public.vehicles) as rows),
    'vehicleSales', (select coalesce(jsonb_agg(to_jsonb(row_data) order by sort_key), '[]'::jsonb)
      from (select row_number() over (order by created_at desc, id) as sort_key,
        (select row_data from (select id, vehicle_type, model, model_year, purchased_on, purchase_price_cents, sold_on, sale_price_cents, interest_rate, interest_mode, payment_frequency, installment_count, first_due_on, agreed_total_cents, notes, status) as row_data) as row_data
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
revoke all on function public.luc_cred_dashboard() from public, anon;
grant execute on function public.luc_cred_dashboard() to authenticated;

-- Acquire the contract lock before touching installments, matching general payments.
create or replace function public.register_installment_payment(
  p_installment_id uuid,p_received_on date,p_amount_cents bigint,p_note text default ''
) returns uuid language plpgsql security definer set search_path = '' as $$
declare target record; new_payment_id uuid;
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  if p_received_on is null or p_amount_cents is null or p_amount_cents <= 0 then raise exception 'INVALID_AMOUNT'; end if;
  perform 1 from public.loans where id=(select loan_id from public.installments where id=p_installment_id) and status='active' for update;
  if not found then raise exception 'INSTALLMENT_NOT_AVAILABLE'; end if;
  select i.id,i.loan_id,i.amount_cents,i.paid_cents into target
  from public.installments i where i.id=p_installment_id for update;
  if not found then raise exception 'INSTALLMENT_NOT_FOUND'; end if;
  if p_amount_cents > target.amount_cents-target.paid_cents then raise exception 'PAYMENT_EXCEEDS_INSTALLMENT'; end if;
  insert into public.payments(loan_id,received_on,amount_cents,note)
  values(target.loan_id,p_received_on,p_amount_cents,left(coalesce(p_note,''),500)) returning id into new_payment_id;
  update public.installments set paid_cents=paid_cents+p_amount_cents where id=target.id;
  insert into public.payment_allocations(payment_id,installment_id,amount_cents)
  values(new_payment_id,target.id,p_amount_cents);
  update public.loans set status='settled' where id=target.loan_id
    and not exists(select 1 from public.installments where loan_id=target.loan_id and paid_cents<amount_cents);
  return new_payment_id;
end $$;

create or replace function public.register_vehicle_installment_payment(
  p_installment_id uuid,p_received_on date,p_amount_cents bigint,p_note text default ''
) returns uuid language plpgsql security definer set search_path = '' as $$
declare target record; new_payment_id uuid;
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  if p_received_on is null or p_amount_cents is null or p_amount_cents <= 0 then raise exception 'INVALID_AMOUNT'; end if;
  perform 1 from public.vehicle_sales where id=(select vehicle_sale_id from public.vehicle_installments where id=p_installment_id) and status='active' for update;
  if not found then raise exception 'INSTALLMENT_NOT_AVAILABLE'; end if;
  select i.id,i.vehicle_sale_id,i.amount_cents,i.paid_cents into target
  from public.vehicle_installments i where i.id=p_installment_id for update;
  if not found then raise exception 'INSTALLMENT_NOT_FOUND'; end if;
  if p_amount_cents > target.amount_cents-target.paid_cents then raise exception 'PAYMENT_EXCEEDS_INSTALLMENT'; end if;
  insert into public.vehicle_payments(vehicle_sale_id,received_on,amount_cents,note)
  values(target.vehicle_sale_id,p_received_on,p_amount_cents,left(coalesce(p_note,''),500)) returning id into new_payment_id;
  update public.vehicle_installments set paid_cents=paid_cents+p_amount_cents where id=target.id;
  insert into public.vehicle_payment_allocations(payment_id,installment_id,amount_cents)
  values(new_payment_id,target.id,p_amount_cents);
  update public.vehicle_sales set status='settled' where id=target.vehicle_sale_id
    and not exists(select 1 from public.vehicle_installments where vehicle_sale_id=target.vehicle_sale_id and paid_cents<amount_cents);
  return new_payment_id;
end $$;

create or replace function public.delete_payment(p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare parent_id uuid; row_item record;
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  select loan_id into parent_id from public.payments where id=p_id;
  if not found then raise exception 'PAYMENT_NOT_FOUND'; end if;
  perform 1 from public.loans where id=parent_id for update;
  if not exists(select 1 from public.payments where id=p_id) then
    raise exception 'PAYMENT_NOT_FOUND';
  end if;
  for row_item in select installment_id,amount_cents from public.payment_allocations where payment_id=p_id loop
    update public.installments set paid_cents=paid_cents-row_item.amount_cents where id=row_item.installment_id;
  end loop;
  delete from public.payment_allocations where payment_id=p_id;
  delete from public.payments where id=p_id;
  update public.loans set status='active' where id=parent_id;
  return true;
end $$;

create or replace function public.delete_loan(p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  perform 1 from public.loans where id=p_id for update;
  if not found then raise exception 'LOAN_NOT_FOUND'; end if;
  if exists(select 1 from public.payments where loan_id=p_id) then raise exception 'LOAN_HAS_PAYMENTS'; end if;
  delete from public.installments where loan_id=p_id;
  delete from public.loans where id=p_id;
  if not found then raise exception 'LOAN_NOT_FOUND'; end if;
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
  update public.vehicle_sales set status='active' where id=parent_id;
  return true;
end $$;

create or replace function public.delete_vehicle_sale(p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare stock_id uuid;
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  select inventory_vehicle_id into stock_id from public.vehicle_sales where id=p_id for update;
  if not found then raise exception 'VEHICLE_SALE_NOT_FOUND'; end if;
  if exists(select 1 from public.vehicle_payments where vehicle_sale_id=p_id) then raise exception 'VEHICLE_SALE_HAS_PAYMENTS'; end if;
  delete from public.vehicle_installments where vehicle_sale_id=p_id;
  delete from public.vehicle_sales where id=p_id;
  if stock_id is not null then update public.vehicles set status='in_stock',updated_at=now() where id=stock_id; end if;
  return true;
end $$;

commit;
