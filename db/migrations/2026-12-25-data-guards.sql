-- Data guards (full review, 2026-12-25). Safe to run more than once; it changes no data.
-- Run in: Neon Console -> SQL Editor.
--
-- The Data API lets any logged-in browser write rows directly, so the database itself keeps the
-- limits the app's forms keep. Checked against the live data on 2026-12-25: every row fits
-- (longest place name 32, comment 187, display name 15; prices 10..1500; no odd Order again values).
--
-- 1. Sizes and values: generous caps against junk (a 1 MB "name" would slow every group member's
--    journal), not UX limits. The forms set the same maxLength.
alter table places drop constraint if exists places_text_check;
alter table places add  constraint places_text_check check (
  char_length(trim(name)) between 1 and 120 and char_length(coalesce(city, '')) <= 120
  and char_length(coalesce(area, '')) <= 300 and char_length(coalesce(directions, '')) <= 2000);

alter table dishes drop constraint if exists dishes_values_check;
alter table dishes add  constraint dishes_values_check check (
  char_length(trim(name)) between 1 and 200 and char_length(coalesce(note, '')) <= 2000
  and (price is null or price between 0 and 99999)
  and (order_again is null or order_again in ('yes', 'maybe', 'no')));

alter table wishlist drop constraint if exists wishlist_text_check;
alter table wishlist add  constraint wishlist_text_check check (
  char_length(coalesce(city, '')) <= 120 and char_length(coalesce(area, '')) <= 300
  and char_length(coalesce(note, '')) <= 1000);

alter table dish_ratings drop constraint if exists dish_ratings_note_check;
alter table dish_ratings add  constraint dish_ratings_note_check check (char_length(coalesce(note, '')) <= 2000);

-- (80: ensure_profile may use an email's first part, up to 64 characters)
alter table profiles drop constraint if exists profiles_display_name_check;
alter table profiles add  constraint profiles_display_name_check check (char_length(coalesce(display_name, '')) <= 80);

-- 2. A row keeps who added it, and its space (places, wishes) or its place (dishes). The update rules
--    say WHO may edit a row; without this, an edit could also move it: a group place (with the other
--    members' dishes and ratings) into someone's Personal journal, or a dish under a place its author
--    can't see. The app never changes these columns; deletes and cascades are not affected.
create or replace function keep_row_owner() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.user_id is distinct from old.user_id then
    raise exception 'Who added this can’t be changed' using errcode = '42501';
  end if;
  if tg_argv[0] = 'space' then          -- (nested: dishes have no group_id)
    if new.group_id is distinct from old.group_id then
      raise exception 'This can’t be moved to another space' using errcode = '42501';
    end if;
  elsif tg_argv[0] = 'place' then
    if new.place_id is distinct from old.place_id then
      raise exception 'A dish can’t be moved to another place' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trg_keep_owner on places;
create trigger trg_keep_owner before update on places for each row execute function keep_row_owner('space');
drop trigger if exists trg_keep_owner on wishlist;
create trigger trg_keep_owner before update on wishlist for each row execute function keep_row_owner('space');
drop trigger if exists trg_keep_owner on dishes;
create trigger trg_keep_owner before update on dishes for each row execute function keep_row_owner('place');
