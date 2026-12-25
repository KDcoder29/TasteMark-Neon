-- "Dishes to try" on Want to try entries (optional: empty list = none). Safe to run more than once.
-- Run in: Neon Console -> SQL Editor. Then Data API -> Refresh schema cache (or the NOTIFY below).
--
-- A list of { "name": text, "price": number or null } (lib/placeRules.js tryDishesRow writes it).
-- "We went" turns them into the visit's dish rows, ready to rate. The check keeps it that shape
-- (the Data API lets a client write any JSON): at most 50 dishes and 8 KB, each with a name and a
-- price that is empty or 0..99999. Existing grants and row-level policies already cover the column.

alter table wishlist add column if not exists try_dishes jsonb not null default '[]'::jsonb;

alter table wishlist drop constraint if exists wishlist_try_dishes_check;
alter table wishlist add  constraint wishlist_try_dishes_check check (
  case when jsonb_typeof(try_dishes) = 'array' then
    jsonb_array_length(try_dishes) <= 50 and octet_length(try_dishes::text) <= 8000
    and not jsonb_path_exists(try_dishes, '$[*] ? (@.type() != "object" || !(exists(@.name)) || @.name.type() != "string" || @.name == "")')
    and not jsonb_path_exists(try_dishes, '$[*] ? (exists(@.price) && @.price.type() != "null" && (@.price.type() != "number" || @.price < 0 || @.price > 99999))')
  else false end);

notify pgrst, 'reload schema';
