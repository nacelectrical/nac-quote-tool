# Sizing and design

`designer/engines/nac-standard.mjs` is NAC's install practice: the decisions a
person made about how NAC builds a system. Physics lives in the other engines.
If two parts of the application could disagree about an NAC rule, the rule is
in the wrong place.

## Sizing: 145 W/m²

NAC's standard: **conditioned floor area × 145 W/m²** (`baseWattsPerM2` in
`designer/engines/settings.mjs`, `legacySizing()` in
`designer/engines/loads.mjs`).

- Example: 120 m² conditioned × 145 = 17,400 W, so about **17.4 kW**.
- The room-by-room load engine adds ceiling height, glazing and orientation.
  With every modifier neutral it gives the identical number, and both figures
  are shown side by side.
- Every load figure is arithmetic. **No language model produces a load.**
- Sizing is preliminary until the site measure. The quote's "Sizing"
  qualification says so to the customer.

## Which rooms NAC air conditions

**Not conditioned:** wet areas (bathroom, ensuite, WC, powder room, laundry),
garages, carports, alfresco, porches, patios, verandahs, decks, balconies and
other outdoor areas, pantries and walk-in pantries, robes and walk-in robes,
cupboards, linen, stores, plant rooms, voids and stairwells, sheds and pools.

**Conditioned:** bedrooms, kitchen, dining, living, family, rumpus, media,
study or office, and hallways.

- "BED 3 / ROBE" is a bedroom with a robe in it, so it **is** conditioned.
- "BED 1 / ENSUITE" is two spaces, so it has to be asked about.
- The exact patterns, with every Australian plan spelling, are in
  `EXCLUDED_ROOMS`.

## Measurements and scale

- A room only counts as **measured** when a dimension was printed on the plan,
  or a known distance was measured on site.
- **A car, a bed, a sofa or a kitchen bench is not a scale.** The tool never
  derives one from furniture.
- A room with nothing behind it reads **"Needs a dimension"**, and the quote
  goes out as a provisional estimate.

## Outlets

The usual count for each room type is **one outlet**. A room gets a second
when it is long or large enough:

| Room | Max auto | Split when longer than / larger than |
|---|---|---|
| Bedroom | 2 | 6.0 m / 20 m² |
| Living, family | 4 | 5.0 m / 20 m² |
| Dining | 3 | 5.5 m / 20 m² |
| Kitchen | 2 | 5.5 m / 20 m² |
| Media | 2 | 6.0 m / 22 m² |
| Study | 1 | (always one) |
| Hallway | 2 | 8.0 m / 25 m² |

- At most **4 outlets in one room**, whatever the airflow wants.
- Diffusers are ordered by neck: **200, 250 or 300 mm**. Face size comes from
  the diffuser model and is confirmed with the supplier, never guessed.
- Ductwork is **insulated flexible duct**.

## Zoning

- Kitchen, dining and living that open onto each other are **one open-plan
  area**. A hallway joins what it opens onto but never starts a zone.
- **One damper per zone**, on the run that feeds the whole zone.
- Zones are named the way the customer will read them on the proposal.

## Zone control: the house rule

**NAC fit a Siemens zone kit unless the job is on an AirTouch.** The kit is
sized to the zone count. The estimator can always name a different controller,
and the one they name wins.

- If there are more zones than any Siemens kit covers, the house rule cannot
  apply and somebody has to choose.
- Zonemaster plate photo on file has **six** buttons. It is exact for the
  6-zone kit only.

## Brands are matched exactly

Mitsubishi Electric and Mitsubishi Heavy Industries are **two different
companies**. A brand recorded as plain "Mitsubishi" matches neither. Every
option needs the brand, the **exact indoor and outdoor model pair**, capacity,
power supply (single or three phase) and price including GST.
