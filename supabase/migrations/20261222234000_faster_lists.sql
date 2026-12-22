-- M1: the lists of what I may see, asked once instead of once for each row.
--
-- A helper inside `where x = any (app.helper())` runs again for every row the table holds, every customer's included.
-- With a thousand PCs that took longer than the database allows. The answers stay the same.

create or replace function app.my_area_ids() returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
declare
  customer constant uuid := app.my_entity_id();
  people constant uuid[] := app.my_person_ids();
begin
  return array(
    select unnest(app.my_scope_area_ids())
    union
    select area_id from public.users where entity_id = customer and id = any (people));
end $$;

create or replace function app.my_location_ids() returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
declare
  customer constant uuid := app.my_entity_id();
  shown constant uuid[] := app.my_area_ids();
begin
  return array(select distinct location_id from public.areas where entity_id = customer and id = any (shown));
end $$;

create or replace function app.my_pc_ids() returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
declare
  customer constant uuid := app.my_entity_id();
  people uuid[];
  places uuid[];
begin
  if app.sees_everyone() then
    return array(select id from public.pcs where entity_id = customer);
  end if;
  people := app.my_person_ids();
  places := app.my_scope_area_ids();
  return array(
    select id from public.pcs where entity_id = customer and person_id = any (people)
    union
    select id from public.pcs where entity_id = customer and person_id is null and area_id = any (places));
end $$;
