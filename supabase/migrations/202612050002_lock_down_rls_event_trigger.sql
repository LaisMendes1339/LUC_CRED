-- The project has an event-trigger helper that should only run through PostgreSQL's event-trigger mechanism.
-- It does not need to be callable through the public Data API.
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    execute 'revoke execute on function public.rls_auto_enable() from public, anon, authenticated';
  end if;
end;
$$;
