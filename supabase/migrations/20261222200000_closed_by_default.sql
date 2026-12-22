-- Everything starts closed. A table or function is reachable from a browser
-- only when a later migration grants it by name.

create schema app;
comment on schema app is 'Security checks and helpers. Not reachable through the API.';
grant usage on schema app to authenticated, service_role;

alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on functions from anon, authenticated;

-- PostgreSQL lets everyone run a new function unless this is taken away for
-- every schema at once.
alter default privileges for role postgres
  revoke execute on functions from public;
