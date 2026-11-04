-- Private chat attachment storage for hiring + team messaging.
-- Prefer Supabase Storage bucket `chat-attachments` (server-only; no client policies).
-- Durable DB fallback table holds bytes when Storage is unavailable in an environment.
-- Live apply + Storage API credentials = Bucket B; this migration is engineering A.
-- Notification section / outbox columns live in 20261104000013_durable_notifications.sql.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'chat-attachments',
  'chat-attachments',
  false,
  8388608,
  array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'text/plain',
    'text/csv'
  ]
)
on conflict (id) do nothing;

-- No storage.objects policies for authenticated/anon: downloads go through the
-- access-checked /chat/files route after participant authz (same pattern as
-- application-documents).

create table if not exists public.chat_attachment_objects (
  storage_key text primary key,
  mime_type text not null,
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 8388608),
  -- Base64 body (not bytea) so the JS service client can upsert without binary codecs.
  content_base64 text not null,
  created_at timestamptz not null default now()
);

comment on table public.chat_attachment_objects is
  'Durable chat attachment blobs when Storage bucket is not yet configured in the live project. Keys match message attachment storageKey values.';

alter table public.chat_attachment_objects enable row level security;
revoke all on public.chat_attachment_objects from anon, authenticated;
-- Service-role only (bypasses RLS). No grants to authenticated.
