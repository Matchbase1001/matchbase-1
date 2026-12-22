-- Indexes for large hiring rounds (10,000+ applicants, 300+ staff).
--
-- The applicant list reads every application's documents by application_id and
-- the organisation's pending follow-up questions by org_id. Neither column was
-- indexed, so each read scanned the whole table.

create index if not exists application_documents_app_idx
  on public.application_documents (application_id);

create index if not exists clarification_requests_org_status_idx
  on public.clarification_requests (org_id, status);

-- Org-wide lists that are now read page by page in id order.
create index if not exists shift_assignments_org_idx
  on public.shift_assignments (org_id, id);

create index if not exists shift_demands_org_start_idx
  on public.shift_demands (org_id, starts_at);
