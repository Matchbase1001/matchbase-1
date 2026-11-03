# Payroll validation — supported scope (launch)

**Status:** Demo / review scaffolding only. No combination below is approved for live pay, live ABA, live STP, or live super lodging.

Jurisdiction: **Australia only**.

## Supported (engine accepts)

| Area | Detail |
|---|---|
| Instruments | `synthetic_au_demo_v1` (status `synthetic`); `au_retail_provisional_v1` and `au_hospitality_provisional_v1` (status `pending_review`) |
| Categories | `casual`, `part_time`, `full_time` hourly; `salaried_weekly` (no forced clocking — weekly amount from pack) |
| Ordinary / penalty | Weekday multipliers from pack; weekly ordinary-minutes threshold; overtime multiplier when ordinary exhausted |
| Casual loading | Applied when category is `casual` and pack defines `casualLoadingBps` (on base before weekday penalties) |
| Money math | Integer cents + basis-point multiplication only |
| Sandbox payment | Submit / status / webhook verify; idempotent; never real money |
| Sandbox STP | Submit, simulated reject, correction resubmit, accept — never invents live ATO acceptance |
| Sandbox super | Separate submission workflow with demo labels |

## Explicitly unsupported (fail closed)

| Case | Reason |
|---|---|
| Termination final pay beyond unused-leave estimate stub | Full termination complexities rejected |
| Backpay spanning multiple pack versions without input snapshot | Rejected |
| Cross-border (non-AU) work | Outside launch jurisdiction |
| Live payment / STP / super channel | Refused until pack `status === "reviewed"` **and** live provider credentials + register sign-off |
| Award-correct costing claims | Provisional packs are **not** Fair Work–verified |
| Live ABA download | Still blocked (see compliance register) |

## Live gate

Pay runs prepared with non-`reviewed` packs are marked `synthetic: true`. Live channel actions refuse unless the pack is reviewed (none shipped).
