# How NAC prices a job

## The method: cost plus a job fee

NAC prices one way, `COST_PLUS_JOB_FEE` (`designer/engines/pricing-mode.mjs`):

```
job cost  =  equipment, at what NAC pays the supplier
          +  the zone kit and its per-zone accessories
          +  the installation allowances NAC has set
price     =  job cost + the job fee, then GST
```

**The job fee is the margin.** It covers labour, overhead and profit together.
It is not a cost.

- Shipped default: **$6,000 ex GST** per job (`jobFee` in
  `designer/engines/settings.mjs`). The live figure is whatever is on the
  Settings screen, and that one wins.
- `labourMode` is `flat`: one fee per job whatever its size. Hourly costing
  exists for jobs that need it, and it is not the default.
- The other method, `COMPONENT_SELL_PRICES`, sums a sell price on every line
  and adds no fee. The two are **never mixed**. The customer never sees which
  method was used.

## Supplier costs

- Equipment and zone controls are bought from **MMEM**, at their trade list.
  The quote tool carries the list (`designer/engines/catalogue.mjs`), and costs
  are **ex GST**.
- The **AirTouch 5** is bought as a kit (MMEM `MMAAT5DK`, Daikin systems only),
  and the controller is part of that kit's price. Its temperature sensors are a
  **separate line, one per zone**, not in the kit price.
- The full zone control price list, with what each costs NAC, is loaded from
  `MMEM_ZONE_CONTROLS` in `designer/engines/supplier-pricing.mjs`.
- **Siemens zone kits** (`MMASEM4ZTPKIT`, `MMASEM6ZTPKIT`, `MMASEM8ZTPKIT`) ship
  with a **Zonemaster** wall plate.
- The manufacturer's own boxed controller costs nothing extra, because it
  comes with the system.

## Markup and margin are different numbers

- **Markup** is profit over cost: what NAC adds on.
- **Margin** is profit over the sell price: what NAC keeps.
- A **50% markup is a 33% margin**. Mixing the two up underprices a job.
- If the supplier cost is not known, both are **Unknown**. Nobody estimates
  them.

## Installation allowances

These are named sums for parts of the job NAC prices as a block: ductwork,
return air, plenums, electrical, refrigeration, condensate, installation
labour, roof access and site difficulty, and a general installation allowance.

- **Every allowance ships empty**, on purpose. They are NAC's own commercial
  figures and only Nick can set them.
- **An empty allowance is NOT SET. It is not zero.** A price is not offered
  while one the job needs is unset. A `0` somebody actually typed is honoured,
  because that is a decision.
- Adding an allowance on the quote writes the line into the inclusions. **The
  amount still has to go into the system price.** The tool never moves money
  around on its own.

## Fixed price or provisional estimate

A quote becomes a **provisional estimate** if any of these is true:

- the estimator ticked it (not been in the roof, or something could move);
- an allowance is in the scope;
- a room nobody measured is in the quote;
- it is a replacement and nothing is said about the old system (recovering the
  refrigerant, removing the unit, taking it away).

The customer reads the estimator's own sentence about what still has to be
confirmed.

## Payment terms

From the T&C (clauses 2.1, 5.1 and 5.2), and the same figures are settings:

- Quotes hold for **30 days**.
- **50% deposit** on acceptance. Equipment is ordered and the date is held only
  once it clears.
- **Balance due on completion**, on the day.
- An acceptance is **not** a deposit. A deposit is confirmed against a Xero
  payment, never inferred.

## The price the estimator types always wins

The tool can suggest a price from NAC's own numbers. It fills the box; it does
not lock it. The estimator is at the house.
