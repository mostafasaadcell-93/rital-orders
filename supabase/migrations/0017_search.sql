-- =====================================================================
-- 0017: search everything in an order (for the worker, and anyone who reads orders)
--   order no, client, title, notes, branch, products (name, code, color, size, special notes),
--   factories, and the client's PHONE: the phone is matched here, inside the database,
--   and never sent to the worker. He only gets "this order matches".
--   Also finds old orders (older than the 3 months the worker's History shows).
-- Run once after 0016 (Dashboard -> SQL Editor). Safe to re-run.
-- =====================================================================
-- forgiving text: lower case, no harakat / tatweel, أإآ->ا, ى->ي, ة->ه, ٠١٢->012 (same as the app)
create or replace function public.search_norm(p text) returns text
language sql immutable as $$
  select trim(regexp_replace(regexp_replace(
           translate(lower(coalesce(p, '')), 'أإآىة٠١٢٣٤٥٦٧٨٩ـ', 'ااايه0123456789'),
           '[ً-ْ]', '', 'g'), '\s+', ' ', 'g'));
$$;

-- a word's "sound" (its consonants, same in Arabic and English letters): "Mona" = "منى" = mn,
-- "Haddad" = "حداد" = hd, "Georges" = jrjs / "جورج" = jrj  (same as sound() in the app)
create or replace function public.name_skel(p text) returns text
language plpgsql immutable as $$
declare
  w text := search_norm(p);
  src text := 'SKGTDFbcdfghjklmnpqrstvxz75بتثجحخدذرزسشصضطظغفقكلمنه';
  dst text := 'skgtdfbkdfjhjklmnbkrstfkzhkbttjhkdzrzsssdtzgfkklmnh';
  out text := '';
  c text; m text; i int;
begin
  w := replace(replace(replace(replace(replace(replace(replace(w, 'sh', 'S'), 'kh', 'K'), 'gh', 'G'), 'th', 'T'), 'dh', 'D'), 'ch', 'S'), 'ph', 'F');
  for i in 1 .. length(w) loop
    c := substr(w, i, 1);
    if position(c in src) > 0 then
      m := substr(dst, position(c in src), 1);
      if right(out, 1) is distinct from m then out := out || m; end if;
    end if;
  end loop;
  return out;
end $$;

-- one typed word sounds like one of the name's words
create or replace function public.sounds_like(p_word text, p_name text) returns boolean
language sql immutable as $$
  select case
    when length(name_skel(p_word)) = 0 then false
    else exists (
      select 1 from unnest(string_to_array(search_norm(p_name), ' ')) n
       where case when length(name_skel(p_word)) = 1 then name_skel(n) = name_skel(p_word)
                  else length(name_skel(n)) >= 2
                       and (name_skel(n) like name_skel(p_word) || '%'
                            or (name_skel(p_word) like name_skel(n) || '%' and length(name_skel(n)) >= 3)) end)
  end;
$$;

-- "+961 3 123 456", "03 123456", "٠٣ ١٢٣٤٥٦", "3123456" -> "3123456" (no country code, no leading 0)
create or replace function public.phone_core(p text) returns text
language sql immutable as $$
  select regexp_replace(regexp_replace(regexp_replace(translate(coalesce(p, ''), '٠١٢٣٤٥٦٧٨٩', '0123456789'),
           '\D', '', 'g'), '^(00)?961', ''), '^0+', '');
$$;

-- every typed word must be found somewhere in the order (or sound like the client's name);
-- 6+ digits also look at the client's phone, which never leaves the database
create or replace function public.search_orders(p_q text) returns setof uuid
language plpgsql stable security definer set search_path = public as $$
declare
  q      text := search_norm(p_q);
  words  text[] := array_remove(string_to_array(search_norm(p_q), ' '), '');
  digits text := public.phone_core(p_q);
begin
  if length(q) < 2 then return; end if;
  return query
  select o.id
    from orders o
    join branches b on b.id = o.branch_id
    left join order_private p on p.order_id = o.id
   where can_read_branch(o.branch_id)
     and (
          (length(digits) >= 6 and public.phone_core(p.client_phone) like '%' || digits || '%')
       or not exists (
            select 1 from unnest(words) w
             where not (
                  search_norm(concat_ws(' ', o.order_no, o.client_name, o.title, o.notes, b.name, b.brand)) like '%' || w || '%'
               or exists (select 1 from order_items i left join factories f on f.id = i.factory_id
                           where i.order_id = o.id
                             and search_norm(concat_ws(' ', i.name, i.code, i.color, i.dimensions, i.custom_notes, f.name, f.name_ar)) like '%' || w || '%')
               or sounds_like(w, o.client_name)))
     )
   order by o.created_at desc
   limit 200;
end $$;
revoke execute on function public.search_orders(text) from public, anon;
grant execute on function public.search_orders(text) to authenticated;
