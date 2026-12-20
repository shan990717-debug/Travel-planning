-- tripaa migration 007: 购物清单 + 想做的事 (shop_items, wishes) + bookings.status.
-- Run once in Supabase → SQL Editor. Safe to re-run.

create table if not exists public.shop_items (
  id          uuid primary key default gen_random_uuid(),
  trip_id     uuid not null references public.trips on delete cascade,
  title       text not null default '',
  note        text not null default '',
  link        text not null default '',
  photos      jsonb not null default '[]',   -- [{ id, type: 'image', path | url, title }] (files in the trip-files bucket)
  place       text not null default '',      -- where to buy, e.g. 明洞 Olive Young
  save_id     uuid,                          -- the 攻略库 place, if picked from there
  qty         int not null default 1,
  price       text not null default '',      -- budget / price as typed, e.g. ₩15,000
  for_whom    text not null default '',
  for_all     boolean not null default true,
  bought      boolean not null default false,
  bought_by   uuid,
  owner_id    uuid default auth.uid() references auth.users on delete set null,
  added_by    uuid default auth.uid() references auth.users on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists shop_items_trip_idx on public.shop_items (trip_id);

alter table public.shop_items enable row level security;
drop policy if exists shop_items_all on public.shop_items;
create policy shop_items_all on public.shop_items for all using (is_member(trip_id)) with check (is_member(trip_id));

drop trigger if exists shop_items_touch on public.shop_items;
create trigger shop_items_touch before update on public.shop_items for each row execute function public.touch_updated_at();

do $$ begin
  begin alter publication supabase_realtime add table public.shop_items; exception when duplicate_object then null; when undefined_object then null; end;
end $$;

-- 订单 can be noted before it's bought: 'planned' (还没订，先记着) or 'booked' (已订好).
alter table public.bookings add column if not exists status text not null default 'booked';

-- 💆 想做的事 / 预约: things to do (美容、理发、汗蒸…) with candidate shops; the chosen one goes into the plan.
create table if not exists public.wishes (
  id          uuid primary key default gen_random_uuid(),
  trip_id     uuid not null references public.trips on delete cascade,
  title       text not null default '',
  type        text not null default 'other',   -- beauty | hair | spa | massage | class | other
  note        text not null default '',
  days        jsonb not null default '[]',     -- wanted days, ['2026-12-30', …]
  region      text not null default '',
  for_whom    text not null default '',
  candidates  jsonb not null default '[]',     -- [{ id, name, address, lat, lng, link, price, note, photos, saveId }]
  chosen_id   text,
  save_id     uuid,                            -- the 攻略库 place put into the plan
  day         text not null default '',
  time        text not null default '',
  stay        int,
  booked      boolean not null default false,
  ref         text not null default '',
  for_all     boolean not null default true,
  owner_id    uuid default auth.uid() references auth.users on delete set null,
  added_by    uuid default auth.uid() references auth.users on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists wishes_trip_idx on public.wishes (trip_id);

alter table public.wishes enable row level security;
drop policy if exists wishes_all on public.wishes;
create policy wishes_all on public.wishes for all using (is_member(trip_id)) with check (is_member(trip_id));

drop trigger if exists wishes_touch on public.wishes;
create trigger wishes_touch before update on public.wishes for each row execute function public.touch_updated_at();

do $$ begin
  begin alter publication supabase_realtime add table public.wishes; exception when duplicate_object then null; when undefined_object then null; end;
end $$;
