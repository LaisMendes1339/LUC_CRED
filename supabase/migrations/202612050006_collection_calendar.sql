begin;

alter table public.installments
  add column collection_status text not null default 'scheduled'
  check (collection_status in ('scheduled','late','partial','paid'));
alter table public.vehicle_installments
  add column collection_status text not null default 'scheduled'
  check (collection_status in ('scheduled','late','partial','paid'));

update public.installments
set collection_status = case
  when paid_cents >= amount_cents then 'paid'
  when paid_cents > 0 then 'partial'
  when due_on < current_date then 'late'
  else 'scheduled'
end;
update public.vehicle_installments
set collection_status = case
  when paid_cents >= amount_cents then 'paid'
  when paid_cents > 0 then 'partial'
  when due_on < current_date then 'late'
  else 'scheduled'
end;

create or replace function public.sync_collection_status()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.paid_cents >= new.amount_cents then
    new.collection_status := 'paid';
  elsif new.paid_cents > 0 then
    new.collection_status := 'partial';
  elsif new.due_on < current_date then
    new.collection_status := 'late';
  elsif tg_op = 'UPDATE' and old.collection_status = 'late' then
    new.collection_status := 'late';
  else
    new.collection_status := 'scheduled';
  end if;
  return new;
end $$;

create trigger installments_sync_collection_status
before insert or update of amount_cents, paid_cents, due_on on public.installments
for each row execute function public.sync_collection_status();
create trigger vehicle_installments_sync_collection_status
before insert or update of amount_cents, paid_cents, due_on on public.vehicle_installments
for each row execute function public.sync_collection_status();

create or replace function public.mark_installment_late(p_installment_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  update public.installments set collection_status='late'
  where id=p_installment_id and paid_cents=0;
  if not found then raise exception 'INSTALLMENT_NOT_AVAILABLE'; end if;
  return true;
end $$;

create or replace function public.mark_vehicle_installment_late(p_installment_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  update public.vehicle_installments set collection_status='late'
  where id=p_installment_id and paid_cents=0;
  if not found then raise exception 'INSTALLMENT_NOT_AVAILABLE'; end if;
  return true;
end $$;

create or replace function public.register_installment_payment(
  p_installment_id uuid,p_received_on date,p_amount_cents bigint,p_note text default ''
) returns uuid language plpgsql security definer set search_path = '' as $$
declare target record; new_payment_id uuid;
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  if p_received_on is null or p_amount_cents <= 0 then raise exception 'INVALID_AMOUNT'; end if;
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
  if p_received_on is null or p_amount_cents <= 0 then raise exception 'INVALID_AMOUNT'; end if;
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

revoke all on function public.sync_collection_status() from public,anon,authenticated;
revoke all on function public.mark_installment_late(uuid),public.mark_vehicle_installment_late(uuid),
  public.register_installment_payment(uuid,date,bigint,text),public.register_vehicle_installment_payment(uuid,date,bigint,text)
  from public,anon;
grant execute on function public.mark_installment_late(uuid),public.mark_vehicle_installment_late(uuid),
  public.register_installment_payment(uuid,date,bigint,text),public.register_vehicle_installment_payment(uuid,date,bigint,text)
  to authenticated;

commit;
