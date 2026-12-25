-- One person who signs in on two devices at the same instant. Each sign-in forgets the person's counted tries, and took
-- the rows in the order in which they happened to lie. Two at once could each hold what the other needed, and the
-- database ended one of them: "Couldn't sign in. Try again." Now everyone takes them in the order of sign_in_start: the
-- name that was typed first, the person last.
create or replace function app.forget_tries(login public.user_logins) returns void
language plpgsql volatile set search_path = '' as $$
declare
  counted constant text[] := array(
    select place || name from unnest(array['sign-in:', 'preview sign-in:']) place,
      unnest(array[login.user_id::text, app.scrambled(login.username), app.scrambled(login.email)]) name);
begin
  perform from app.limits where key = any (counted)
    order by key like '%:' || login.user_id::text, key for update;
  delete from app.limits where key = any (counted);
end $$;
