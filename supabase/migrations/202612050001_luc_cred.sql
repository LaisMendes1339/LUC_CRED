-- Luc Cred: aplique no projeto Supabase dedicado da empresa.
begin;
create table public.staff_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create or replace function public.is_luc_cred_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staff_users where user_id = (select auth.uid()) and active)
$$;
revoke all on function public.is_luc_cred_staff() from public, anon;
grant execute on function public.is_luc_cred_staff() to authenticated, service_role;

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (length(trim(full_name)) between 2 and 140),
  cpf text not null unique check (cpf ~ '^[0-9]{11}$'),
  address text not null default '',
  phone text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create or replace function public.create_customer(p_full_name text,p_cpf text,p_address text default '',p_phone text default '')
returns uuid language plpgsql security definer set search_path = '' as $$
declare new_id uuid; digits integer[]; total integer; check_digit integer; pos integer; idx integer;
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  if length(trim(p_full_name)) not between 2 and 140 or p_cpf !~ '^[0-9]{11}$' or length(p_address)>300 or length(p_phone)>30 then raise exception 'INVALID_CUSTOMER'; end if;
  if p_cpf ~ '^([0-9])\1{10}$' then raise exception 'INVALID_CPF'; end if;
  select array_agg(substring(p_cpf from g for 1)::integer order by g) into digits from generate_series(1,11) g;
  for pos in 10..11 loop
    total := 0;
    for idx in 1..pos-1 loop total := total + digits[idx] * (pos + 1 - idx); end loop;
    check_digit := (total * 10) % 11;
    if check_digit = 10 then check_digit := 0; end if;
    if digits[pos] <> check_digit then raise exception 'INVALID_CPF'; end if;
  end loop;
  insert into public.customers(full_name,cpf,address,phone) values(trim(p_full_name),p_cpf,left(coalesce(p_address,''),300),left(coalesce(p_phone,''),30)) returning id into new_id;
  return new_id;
end $$;
create table public.loans (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete restrict,
  principal_cents bigint not null check (principal_cents > 0),
  lent_on date not null,
  interest_rate numeric(8,4) not null default 0 check (interest_rate between 0 and 1000),
  interest_mode text not null check (interest_mode in ('fixed_monthly','custom_amount')),
  payment_frequency text not null check (payment_frequency in ('weekly','fortnightly','monthly','custom')),
  installment_count integer not null check (installment_count between 1 and 600),
  first_due_on date not null,
  agreed_total_cents bigint not null check (agreed_total_cents > 0),
  notes text not null default '',
  status text not null default 'active' check (status in ('active','settled','cancelled')),
  created_at timestamptz not null default now()
);
create table public.installments (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null references public.loans(id) on delete restrict,
  installment_number integer not null check (installment_number > 0),
  due_on date not null,
  amount_cents bigint not null check (amount_cents > 0),
  paid_cents bigint not null default 0 check (paid_cents >= 0 and paid_cents <= amount_cents),
  created_at timestamptz not null default now(),
  unique (loan_id, installment_number)
);
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null references public.loans(id) on delete restrict,
  received_on date not null,
  amount_cents bigint not null check (amount_cents > 0),
  note text not null default '',
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);
create table public.payment_allocations (
  payment_id uuid not null references public.payments(id) on delete restrict,
  installment_id uuid not null references public.installments(id) on delete restrict,
  amount_cents bigint not null check (amount_cents > 0),
  primary key (payment_id, installment_id)
);
create index loans_customer_idx on public.loans(customer_id);
create index installments_due_idx on public.installments(due_on) where paid_cents < amount_cents;
create index payments_loan_idx on public.payments(loan_id, received_on desc);

create or replace function public.create_loan(
  p_customer_id uuid, p_principal_cents bigint, p_lent_on date, p_interest_rate numeric,
  p_interest_mode text, p_payment_frequency text, p_first_due_on date, p_notes text,
  p_installments jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare new_loan_id uuid; installment_count integer; total_cents bigint; item jsonb; idx integer := 0;
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  if p_principal_cents <= 0 or p_interest_rate < 0 or p_interest_rate > 1000 or p_lent_on is null or p_first_due_on is null then raise exception 'INVALID_LOAN'; end if;
  if p_interest_mode not in ('fixed_monthly','custom_amount') or p_payment_frequency not in ('weekly','fortnightly','monthly','custom') then raise exception 'INVALID_LOAN'; end if;
  if jsonb_typeof(p_installments) <> 'array' or jsonb_array_length(p_installments) not between 1 and 600 then raise exception 'INVALID_INSTALLMENTS'; end if;
  if not exists(select 1 from public.customers where id=p_customer_id) then raise exception 'CUSTOMER_NOT_FOUND'; end if;
  installment_count := jsonb_array_length(p_installments);
  select sum((value->>'amount_cents')::bigint) into total_cents from jsonb_array_elements(p_installments);
  if total_cents <= 0 or exists(select 1 from jsonb_array_elements(p_installments) v where (v->>'amount_cents')::bigint <= 0) then raise exception 'INVALID_AMOUNT'; end if;
  insert into public.loans(customer_id, principal_cents, lent_on, interest_rate, interest_mode, payment_frequency, installment_count, first_due_on, agreed_total_cents, notes)
  values(p_customer_id,p_principal_cents,p_lent_on,p_interest_rate,p_interest_mode,p_payment_frequency,installment_count,p_first_due_on,total_cents,left(coalesce(p_notes,''),1000)) returning id into new_loan_id;
  for item in select value from jsonb_array_elements(p_installments) loop
    idx := idx + 1;
    insert into public.installments(loan_id,installment_number,due_on,amount_cents)
    values(new_loan_id,idx,(item->>'due_on')::date,(item->>'amount_cents')::bigint);
  end loop;
  return new_loan_id;
end $$;

create or replace function public.register_payment(p_loan_id uuid,p_received_on date,p_amount_cents bigint,p_note text default '')
returns uuid language plpgsql security definer set search_path = '' as $$
declare new_payment_id uuid; remaining bigint := p_amount_cents; part bigint; row_item record; outstanding bigint;
begin
  if not public.is_luc_cred_staff() then raise exception 'NOT_AUTHORIZED'; end if;
  if p_amount_cents <= 0 then raise exception 'INVALID_AMOUNT'; end if;
  perform 1 from public.loans where id=p_loan_id and status='active' for update;
  if not found then raise exception 'LOAN_NOT_FOUND'; end if;
  select coalesce(sum(amount_cents-paid_cents),0) into outstanding from public.installments where loan_id=p_loan_id;
  if p_amount_cents > outstanding then raise exception 'PAYMENT_EXCEEDS_BALANCE'; end if;
  insert into public.payments(loan_id,received_on,amount_cents,note) values(p_loan_id,p_received_on,p_amount_cents,left(coalesce(p_note,''),500)) returning id into new_payment_id;
  for row_item in select id,amount_cents,paid_cents from public.installments where loan_id=p_loan_id and paid_cents<amount_cents order by due_on,installment_number for update loop
    exit when remaining=0;
    part := least(remaining,row_item.amount_cents-row_item.paid_cents);
    update public.installments set paid_cents=paid_cents+part where id=row_item.id;
    insert into public.payment_allocations(payment_id,installment_id,amount_cents) values(new_payment_id,row_item.id,part);
    remaining := remaining-part;
  end loop;
  if remaining <> 0 then raise exception 'PAYMENT_ALLOCATION_FAILED'; end if;
  update public.loans set status='settled' where id=p_loan_id and not exists(select 1 from public.installments where loan_id=p_loan_id and paid_cents<amount_cents);
  return new_payment_id;
end $$;
revoke all on function public.create_customer(text,text,text,text), public.create_loan(uuid,bigint,date,numeric,text,text,date,text,jsonb), public.register_payment(uuid,date,bigint,text) from public, anon;
grant execute on function public.create_customer(text,text,text,text), public.create_loan(uuid,bigint,date,numeric,text,text,date,text,jsonb), public.register_payment(uuid,date,bigint,text) to authenticated;

alter table public.staff_users enable row level security;
alter table public.customers enable row level security;
alter table public.loans enable row level security;
alter table public.installments enable row level security;
alter table public.payments enable row level security;
alter table public.payment_allocations enable row level security;
revoke all on public.staff_users,public.customers,public.loans,public.installments,public.payments,public.payment_allocations from anon,authenticated;
grant select on public.staff_users,public.customers,public.loans,public.installments,public.payments,public.payment_allocations to authenticated;
revoke insert,update,delete on public.customers,public.loans,public.installments,public.payments,public.payment_allocations from authenticated;
create policy staff_self_read on public.staff_users for select to authenticated using (user_id=(select auth.uid()));
create policy staff_read_customers on public.customers for select to authenticated using (public.is_luc_cred_staff());
create policy staff_read_loans on public.loans for select to authenticated using (public.is_luc_cred_staff());
create policy staff_read_installments on public.installments for select to authenticated using (public.is_luc_cred_staff());
create policy staff_read_payments on public.payments for select to authenticated using (public.is_luc_cred_staff());
create policy staff_read_allocations on public.payment_allocations for select to authenticated using (public.is_luc_cred_staff());
commit;
