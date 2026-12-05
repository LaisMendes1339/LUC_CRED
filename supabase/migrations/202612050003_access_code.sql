begin;

create table if not exists public.access_code_control (
  id boolean primary key default true check (id),
  code_hash text not null,
  failed_attempts integer not null default 0 check (failed_attempts >= 0),
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.access_code_control enable row level security;
revoke all on table public.access_code_control from public, anon, authenticated;

insert into public.access_code_control (id, code_hash)
values (true, extensions.crypt('1234', extensions.gen_salt('bf', 12)))
on conflict (id) do nothing;

create or replace function public.verify_access_code(p_code text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare control public.access_code_control%rowtype;
begin
  if auth.uid() is null or coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'true' then
    return false;
  end if;

  select * into control from public.access_code_control where id = true for update;
  if not found then return false; end if;
  if control.locked_until is not null and control.locked_until > now() then return false; end if;

  if p_code ~ '^[0-9]{4,12}$' and extensions.crypt(p_code, control.code_hash) = control.code_hash then
    update public.access_code_control set failed_attempts = 0, locked_until = null, updated_at = now() where id = true;
    insert into public.staff_users (user_id, active)
      values (auth.uid(), true)
      on conflict (user_id) do update set active = true;
    return true;
  end if;

  update public.access_code_control
    set failed_attempts = case when locked_until is not null then 1 else failed_attempts + 1 end,
        locked_until = case when (case when locked_until is not null then 1 else failed_attempts + 1 end) >= 5 then now() + interval '15 minutes' else null end,
        updated_at = now()
    where id = true;
  return false;
end;
$$;

create or replace function public.change_access_code(p_current_code text, p_new_code text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare control public.access_code_control%rowtype;
begin
  if not public.is_luc_cred_staff()
     or not coalesce(p_new_code ~ '^[0-9]{4,12}$', false)
     or not coalesce(p_current_code ~ '^[0-9]{4,12}$', false) then
    return false;
  end if;

  select * into control from public.access_code_control where id = true for update;
  if not found or extensions.crypt(p_current_code, control.code_hash) <> control.code_hash then
    return false;
  end if;

  update public.access_code_control
    set code_hash = extensions.crypt(p_new_code, extensions.gen_salt('bf', 12)),
        failed_attempts = 0, locked_until = null, updated_at = now()
    where id = true;
  update public.staff_users set active = false where user_id <> auth.uid();
  update public.staff_users set active = true where user_id = auth.uid();
  return true;
end;
$$;

revoke all on function public.verify_access_code(text) from public, anon, authenticated;
revoke all on function public.change_access_code(text, text) from public, anon, authenticated;
grant execute on function public.verify_access_code(text) to authenticated;
grant execute on function public.change_access_code(text, text) to authenticated;

commit;
