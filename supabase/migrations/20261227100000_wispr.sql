-- The connection to Wispr Flow, for reading the notes of meetings. Only the `wispr` edge function reads this table:
-- `private` is not part of the API, so the keys never reach a browser.
create table private.wispr (
  user_id uuid primary key references auth.users(id) on delete cascade,
  -- SmartDay as an app of its own, registered with Wispr Flow once.
  client_id text not null,
  access_token text, refresh_token text, expires_at timestamptz,
  -- A sign-in that was begun: what it is recognised by when it comes back, its secret, and the page to go back to.
  state text unique, verifier text, back text, asked_at timestamptz,
  -- Only one call at a time gets new keys: each refresh token works once.
  renewing_at timestamptz,
  created_at timestamptz not null default now()
);
revoke all on private.wispr from public, anon, authenticated;
