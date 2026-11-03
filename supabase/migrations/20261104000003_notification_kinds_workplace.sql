-- Expand notification kinds for workplace events (domain NotificationKind).
alter table public.notifications
  drop constraint if exists notifications_kind_check;

alter table public.notifications
  add constraint notifications_kind_check check (kind in (
    'clarification_request',
    'clarification_answered',
    'status_change',
    'interview',
    'invitation',
    'system',
    'match_update',
    'message',
    'shift',
    'roster',
    'payroll',
    'employment'
  ));
