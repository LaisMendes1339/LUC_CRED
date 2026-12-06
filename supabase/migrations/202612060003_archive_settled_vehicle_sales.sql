begin;

alter table public.vehicle_sales add column archived_at timestamptz,
  add constraint vehicle_sales_archive_requires_settlement
  check (archived_at is null or status = 'settled');

-- Settled sales leave the operational list while cash receipts and vehicle history stay linked.
create or replace function public.delete_vehicle_sale(p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare stock_id uuid; current_status text;
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  select inventory_vehicle_id, status into stock_id, current_status from public.vehicle_sales where id=p_id for update;
  if not found then raise exception 'VEHICLE_SALE_NOT_FOUND'; end if;
  if current_status = 'settled' then
    update public.vehicle_sales set archived_at = coalesce(archived_at, now()) where id = p_id;
    return true;
  end if;
  if exists(select 1 from public.vehicle_payments where vehicle_sale_id=p_id) then raise exception 'VEHICLE_SALE_HAS_PAYMENTS'; end if;
  delete from public.vehicle_installments where vehicle_sale_id=p_id;
  delete from public.vehicle_sales where id=p_id;
  if stock_id is not null and current_status <> 'cancelled' then update public.vehicles set status='in_stock',updated_at=now() where id=stock_id; end if;
  return true;
end $$;

-- Reversing payment makes an archived sale collectible and visible again.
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
  update public.vehicle_sales set status='active', archived_at=null where id=parent_id and status <> 'cancelled';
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
