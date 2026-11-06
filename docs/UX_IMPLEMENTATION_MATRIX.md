# UX implementation matrix

Local engineering record, 6 November 2026. Nothing here is verified in staging. A row marked incomplete still needs its UI, server behaviour, persistence, and acceptance test. A row marked changed means the defect named in the 6 November review was addressed in the current tree and checked with the commands in `docs/PRODUCTION_READINESS.md`. It is not a claim that the whole requirement is finished.

| ID | Status | What is true now |
| --- | --- | --- |
| UX-001 | Incomplete | The shells still do not present four named workspaces with subtitles. |
| UX-002 | Incomplete | Company, workplace, and personal context are still separate controls. |
| UX-003 | Changed | Teams search submits to `/employer/search` and groups people, shifts, and requests. Pay amounts are not in the payload. Demo store only. |
| UX-004 | Incomplete | Employer navigation is still a long list. A labelled All tools menu is not built. |
| UX-005 | Changed | Time & attendance and Team overview use those names. Applicants replaces Candidates in the hiring nav. Other marketing titles remain. |
| UX-006 | Incomplete | Notification and message contexts are not yet separated. |
| UX-007 | Changed | Team overview says records are unavailable when the workforce adapter did not load. Other screens can still look empty. |
| UX-008 | Incomplete | Administration is still in the main nav. |
| UX-009 | Incomplete | Visual density and gradients are unchanged. |
| UX-010 | Incomplete | Hiring home still mixes KPIs and staffing alerts. |
| UX-011 | Incomplete | Jobs list title and filters are unchanged. |
| UX-012 | Incomplete | Job creation is still one long step. |
| UX-013 | Incomplete | Job tabs are unchanged. |
| UX-014 | Changed | The hiring nav label is Applicants. The page itself still uses the older filters. |
| UX-015 | Incomplete | Applicant review layout is unchanged. |
| UX-016 | Incomplete | Documents are not a single versioned section. |
| UX-017 | Incomplete | Comparison is unchanged. |
| UX-018 | Incomplete | Clarification wording is unchanged. |
| UX-019 | Incomplete | Talent subviews are unchanged. |
| UX-020 | Incomplete | Invitation wording is unchanged. |
| UX-021 | Incomplete | Interview agenda is unchanged. |
| UX-022 | Incomplete | Offer handoff is unchanged. |
| UX-023 | Changed | `/employer/simulator` renders the existing workbench for a visible job in demo mode. Other data modes say the store is unavailable instead of redirecting Home. |
| UX-024 | Incomplete | Import and hosted form stay on the job tabs. |
| UX-025 | Incomplete | Hiring messages are unchanged. |
| UX-026 | Incomplete | Teams does not have its own reports destination. |
| UX-027 | Changed | The page is titled Team overview and no longer repeats Schedule, People, Time, and Payroll as a button row. The full date, location, and schedule preview are not built. |
| UX-028 | Changed | Gaps on one shift are one task. Review cover includes that shift id, week, and workplace. |
| UX-029 | Incomplete | Schedule grid is unchanged. |
| UX-030 | Changed | Editing a shift replans breaks. Copying a week leaves the new draft unassigned and does not keep the previous plan. The worker-facing plan is not redesigned. |
| UX-031 | Incomplete | Bulk and template tools are not a completed flow. |
| UX-032 | Incomplete | Cover panel steps are unchanged. |
| UX-033 | Changed | The nav label is People. Add person is not a new flow. |
| UX-034 | Incomplete | The employee record still edits in place. |
| UX-035 | Changed | Pay writes require payroll data permission. The form shows one policy field at a time and does not receive pay history without payroll view. A future date does not replace today's wage. |
| UX-036 | Changed | Onboarding and pending employment can open My work. Live team chat stays active-only. |
| UX-037 | Changed | `/employer/time` is a Time & attendance page. It does not redirect into Payroll. |
| UX-038 | Incomplete | Timesheet review defaults are unchanged. |
| UX-039 | Incomplete | Requests inbox is unchanged. |
| UX-040 | Incomplete | Leave still has several homes. |
| UX-041 | Incomplete | Swaps and open shifts are unchanged. |
| UX-042 | Incomplete | Team announcements are not completed. |
| UX-043 | Incomplete | Payroll overview is unchanged. |
| UX-044 | Incomplete | Payroll employees are still a separate area. |
| UX-045 | Incomplete | Pay runs still use payment language. |
| UX-046 | Incomplete | Super and STP pages are unchanged. |
| UX-047 | Incomplete | Payroll settings discovery is unchanged. |
| UX-048 | Incomplete | Workforce reports are not built. |
| UX-049 | Changed | A former worker can open My work. Live chat stays closed. Guided offboarding is not a new flow. |
| UX-050 | Incomplete | Personal hiring home still mixes workplace activity. |
| UX-051 | Incomplete | Job filters are unchanged. |
| UX-052 | Incomplete | Apply flow is unchanged. |
| UX-053 | Incomplete | Application cards are unchanged. |
| UX-054 | Incomplete | Invitation and offer entry is unchanged. |
| UX-055 | Incomplete | Candidate messages still mix contexts. |
| UX-056 | Changed | Profile no longer offers Message to yourself and mounts the existing CV upload. |
| UX-057 | Incomplete | Availability editor is unchanged. |
| UX-058 | Incomplete | Job preferences are unchanged. |
| UX-059 | Incomplete | Privacy controls are unchanged. |
| UX-060 | Incomplete | Application assistant is unchanged. |
| UX-061 | Incomplete | Saved jobs and alerts are not built. |
| UX-062 | Changed | Account settings link Profile and Privacy. The shell is not redesigned. |
| UX-063 | Incomplete | Employee Today still leads with the employment headline. |
| UX-064 | Incomplete | My schedule still shows a text list. |
| UX-065 | Changed | A clocked-in person can start a paid rest or an unpaid meal. The server already stored `breakPaid`. |
| UX-066 | Incomplete | My hours is not a separate destination. |
| UX-067 | Incomplete | Leave is not a home shortcut. |
| UX-068 | Incomplete | Open-shift eligibility is unchanged. |
| UX-069 | Incomplete | Swap and cover are still one action. |
| UX-070 | Incomplete | Pay page states are unchanged. |
| UX-071 | Incomplete | Employment labels still include raw values. |
| UX-072 | Changed | Same access split as UX-036 and UX-049. |
| UX-073 | Incomplete | Availability still appears twice. |
| UX-074 | Incomplete | Team messages still include a hiring tab. |
| UX-075 | Incomplete | Request tracker language is unchanged. |
| UX-076 | Incomplete | More and account settings do not preserve a neutral return context. |
| UX-077 | Incomplete | There is no private combined calendar. Employment links are not all preserved. |

## External and unfinished

Fair Work API credentials, email delivery, calendar OAuth, Stripe price IDs, payroll payment, and a staging database are not available from this session. The instrument migration is written and has not been applied. Full Vitest, production build, and browser journeys for every row were not run.
