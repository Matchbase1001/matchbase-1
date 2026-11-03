# Payroll validation fixtures (provisional expectations)

These numbers are **independently hand-derived from the provisional pack constants** shipped in code. They are **not** Fair Work determinations.

**Source notes:** pending Fair Work instrument verification for all retail/hospitality rates and multipliers. Do not treat passing tests as award compliance.

Timezone for dated examples: `Australia/Sydney`.

---

## Fixture R1 — Retail casual Saturday 5h (provisional)

**Pack:** `au_retail_provisional_v1`  
**Category:** `casual`  
**Inputs:** Saturday 2026-10-24 09:00–14:00 local, 0 unpaid break (5.0 payable hours).  
**Pack constants used:**

- `baseHourlyCents` = 2650 ($26.50)
- `casualLoadingBps` = 2500 (25%) → loaded hourly = `mulBps(2650, 12500)` = **3313**
- Saturday penalty = 12500 (1.25×)
- `withholdingBps` = 1500; `superBps` = 1200

**Hand calculation (integer cents / bps):**

1. Ordinary minutes = 300  
2. Pre-penalty amount = `round(300 × 3313 / 60)` = `round(16565)` = **16565**  
3. Gross = `mulBps(16565, 12500)` = `(16565 × 12500 + 5000) / 10000` = **20706**  
4. Tax = `mulBps(20706, 1500)` = **3106**  
5. Super = `mulBps(20706, 1200)` = **2485**  
6. Net = 20706 − 3106 = **17600**

**Provisional expected:** `grossCents=20706`, `taxCents=3106`, `superCents=2485`, `netCents=17600`, `payableMinutes=300`.

---

## Fixture H1 — Hospitality part-time weekday 8h (provisional)

**Pack:** `au_hospitality_provisional_v1`  
**Category:** `part_time` (no casual loading)  
**Inputs:** Monday 2026-10-26 09:00–17:00 local, 30 unpaid break minutes → 7.5 payable hours.  
**Pack constants:** `baseHourlyCents=2550`, Mon penalty 10000.

**Hand calculation:**

1. Minutes = 450  
2. Amount = `round(450 × 2550 / 60)` = **19125** (× 1.00)  
3. Tax = `mulBps(19125, 1500)` = **2869**  
4. Super = `mulBps(19125, 1200)` = **2295**  
5. Net = 19125 − 2869 = **16256**

**Provisional expected:** `grossCents=19125`, `taxCents=2869`, `superCents=2295`, `netCents=16256`, `payableMinutes=450`.

---

## Fixture S1 — Salaried weekly (no forced clocking)

**Pack:** `au_retail_provisional_v1`  
**Category:** `salaried_weekly`  
**Entries:** none required  
**Pack:** `salariedWeeklyCents=100700`  
**Period:** `payFrequency=weekly`, `periodStart`/`periodEnd` spanning one full supported week (e.g. 2026-11-02 → 2026-11-08)

**Provisional expected:** gross **100700**; tax `mulBps(100700, 1500)` = **15105**; super `mulBps(100700, 1200)` = **12084**; net **85595**.
