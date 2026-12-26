-- Saved filters were removed from the app. The table was never used; stop if that is not so.
do $$
begin
  if exists (select 1 from public.filters) then
    raise exception 'public.filters is not empty';
  end if;
end $$;
drop table public.filters;
