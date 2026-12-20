-- tripaa migration 006: 订单附件 (QR codes, screenshots, confirmation emails, links).
-- Run once in Supabase → SQL Editor. Safe to re-run.

-- [{ id, type: 'image'|'link'|'email', path, url, title, text, addedAt }]
alter table public.bookings add column if not exists attachments jsonb not null default '[]';

-- Private file storage: files live under <trip id>/…, only that trip's members can see or change them.
insert into storage.buckets (id, name, public) values ('trip-files', 'trip-files', false) on conflict (id) do nothing;

drop policy if exists trip_files_select on storage.objects;
create policy trip_files_select on storage.objects for select to authenticated
  using (bucket_id = 'trip-files' and public.is_member(((storage.foldername(name))[1])::uuid));
drop policy if exists trip_files_insert on storage.objects;
create policy trip_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'trip-files' and public.is_member(((storage.foldername(name))[1])::uuid));
drop policy if exists trip_files_update on storage.objects;
create policy trip_files_update on storage.objects for update to authenticated
  using (bucket_id = 'trip-files' and public.is_member(((storage.foldername(name))[1])::uuid));
drop policy if exists trip_files_delete on storage.objects;
create policy trip_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'trip-files' and public.is_member(((storage.foldername(name))[1])::uuid));
