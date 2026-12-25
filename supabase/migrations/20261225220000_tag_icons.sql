-- A tag can carry a picked interface icon, as a list already can. Null means one guessed from its name.
alter table public.tags add column if not exists icon text;
