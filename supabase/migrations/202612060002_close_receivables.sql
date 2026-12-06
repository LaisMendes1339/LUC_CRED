begin;

-- Canceled sales remain linked to the vehicle while a later sale can reuse it.
create unique index vehicle_sales_current_inventory_idx
  on public.vehicle_sales (inventory_vehicle_id)
  where inventory_vehicle_id is not null and status <> 'cancelled';
drop index public.vehicle_sales_inventory_vehicle_idx;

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
    select status into current_status from public.loans where id = p_id for update;
  else
    select status, inventory_vehicle_id into current_status, stock_id
    from public.vehicle_sales where id = p_id for update;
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

revoke all on function public.close_receivable(text, uuid, text, bigint, date) from public, anon;
grant execute on function public.close_receivable(text, uuid, text, bigint, date) to authenticated;

-- Removing a receipt from a canceled contract preserves the cancellation.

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
  update public.loans set status='active' where id=parent_id and status <> 'cancelled';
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

-- Removing a canceled sale must not return a subsequently sold vehicle to inventory.

create or replace function public.delete_vehicle_sale(p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare stock_id uuid; current_status text;
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  select inventory_vehicle_id, status into stock_id, current_status from public.vehicle_sales where id=p_id for update;
  if not found then raise exception 'VEHICLE_SALE_NOT_FOUND'; end if;
  if exists(select 1 from public.vehicle_payments where vehicle_sale_id=p_id) then raise exception 'VEHICLE_SALE_HAS_PAYMENTS'; end if;
  delete from public.vehicle_installments where vehicle_sale_id=p_id;
  delete from public.vehicle_sales where id=p_id;
  if stock_id is not null and current_status <> 'cancelled' then update public.vehicles set status='in_stock',updated_at=now() where id=stock_id; end if;
  return true;
end $$;

create or replace function public.mark_installment_late(p_installment_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  perform 1 from public.loans
  where id=(select loan_id from public.installments where id=p_installment_id)
    and status='active' for update;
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
    and status='active' for update;
  if not found then raise exception 'RECEIVABLE_NOT_ACTIVE'; end if;
  update public.vehicle_installments set collection_status='late'
  where id=p_installment_id and paid_cents=0;
  if not found then raise exception 'INSTALLMENT_NOT_AVAILABLE'; end if;
  return true;
end $$;

commit;
