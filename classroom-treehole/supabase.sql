-- Run in the Supabase SQL Editor.
-- Public visitors may create a submission and read only consented public entries.
-- Only an authenticated user whose app_metadata.role is "counselor" may read private
-- submissions or delete records. Set app_metadata via a trusted admin/server only.

create extension if not exists pgcrypto;

create table if not exists public.entries (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  author_label text not null check (char_length(author_label) between 1 and 40),
  display_name text check (display_name is null or char_length(display_name) <= 24),
  show_name boolean not null default false,
  tags text[] not null default '{}',
  message text not null check (char_length(message) between 1 and 800),
  visibility text not null check (visibility in ('public', 'private')),
  audio_data text,
  constraint entries_audio_size check (audio_data is null or char_length(audio_data) <= 2800000),
  constraint entries_tags_allowed check (tags <@ array['学习', '人际', '情绪', '感谢', '寄语']::text[]),
  constraint entries_name_consent check (show_name = false or display_name is not null)
);

alter table public.entries enable row level security;

create or replace view public.public_entries
as
select
  id,
  created_at,
  author_label,
  case when show_name then display_name else null end as display_name,
  show_name,
  tags,
  message,
  visibility,
  audio_data
from public.entries
where visibility = 'public';

-- This owner-rights view has a fixed public-only predicate and masks names absent consent.
-- Do not add user-controlled predicates or expose additional columns here.
grant select on public.public_entries to anon, authenticated;
revoke select on public.entries from anon;
grant select on public.entries to authenticated;

create policy "Counselor reads all submissions"
  on public.entries for select to authenticated
  using ((auth.jwt() -> 'app_metadata' ->> 'role') = 'counselor');

create policy "Anyone may submit a valid entry"
  on public.entries for insert to anon, authenticated
  with check (
    char_length(message) between 1 and 800
    and visibility in ('public', 'private')
    and tags <@ array['学习', '人际', '情绪', '感谢', '寄语']::text[]
    and (show_name = false or display_name is not null)
    and (audio_data is null or char_length(audio_data) <= 2800000)
  );

create policy "Counselor deletes submissions"
  on public.entries for delete to authenticated
  using ((auth.jwt() -> 'app_metadata' ->> 'role') = 'counselor');

grant insert on public.entries to anon, authenticated;
grant delete on public.entries to authenticated;

-- IMPORTANT:
-- 1) Configure counselor app_metadata.role = "counselor" only from a trusted server /
--    Supabase Dashboard. Never let a user edit their own app_metadata.
-- 2) This static demo stores small audio attachments as base64 in the row, which is
--    convenient for a class demo but not suitable for many/large recordings.
-- 3) Supabase anon key is public by design; RLS policies are the security boundary.
