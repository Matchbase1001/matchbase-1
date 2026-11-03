-- Extend access_review_items for owner resolution workflow parity with the
-- domain model (reassign/dismiss + audit fields + stale fingerprint).
-- Does not apply decisions; application code writes resolutions via RLS.

alter table public.access_review_items
  drop constraint if exists access_review_items_status_check;

alter table public.access_review_items
  add constraint access_review_items_status_check
  check (status in (
    'pending_owner_review',
    'accepted_proposed',
    'kept_custom',
    'reassigned',
    'dismissed'
  ));

alter table public.access_review_items
  add column if not exists resolved_by uuid references public.profiles (id) on delete set null,
  add column if not exists resolution_note text,
  add column if not exists alternative_set_id text references public.permission_sets (id) on delete set null,
  add column if not exists expected_fingerprint text;

comment on column public.access_review_items.expected_fingerprint is
  'Fingerprint of set permissions when the review was created; resolve must recheck against live set.';
comment on column public.access_review_items.resolution_note is
  'Required free-text when keeping custom, reassigning, or dismissing.';
