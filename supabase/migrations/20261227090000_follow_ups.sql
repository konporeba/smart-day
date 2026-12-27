-- A task can wait for someone else: then it is theirs to do, and the owner only checks that it gets done.
alter table public.tasks add column if not exists waiting_for text;
-- What belongs in a list, in a few words. Claude reads it when it chooses a list.
alter table public.lists add column if not exists about text;
