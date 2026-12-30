# Visit check

Checks US home care claims against visit records before they are billed, and says which ones are likely to be refused and why. It uses the reasons Missouri has published.

> **Tested only on made-up visits.** No billing expert or state office has checked it. Every ID and visit in this project is invented.

Status: second version, 24 December 2026. Missouri only.

## Use it

Open [the live page](https://rajak73.github.io/visit-check/), or `dist/visit-check.html` from a clone, in a browser. Add the claims you plan to send, then your visit export. Each can be a file or a paste. It needs no server and no account. What you paste stays in that browser and is gone when you close the page.

## Files it reads

- The standard US claim file, 837P (005010X222). It keeps the IDs, codes, dates, units and charges, and leaves out names, birth dates, addresses and diagnoses.
- Excel (.xlsx) and CSV lists. Columns it does not need, such as client names, are left out.

The page compares the NPI or the Medicaid provider number, whichever your visit records use.

Client records are protected by law. Use this only on a computer your agency allows for client records.

## What it finds

- Claims with no visit, or with a visit that isn't verified yet.
- A participant ID, provider ID, service code or date that differs between the claim and the visit.
- More units than the visits hold, and two claims on the same visits.
- Verified visits that nobody billed, and what they are worth at the charge per unit in your own claims.
- A caregiver in two places at once.
- Which caregivers' visits hold up claims, so that training goes to the right place.
- The share of visits with no manual edit, against the federal goal of 95%.

It also drafts a text to the caregiver with no client details in it.

## Rules it uses

- A claim must match a verified visit on participant, provider, service and modifier, date and units.
- Only full 15 minutes in each visit count. Leftover minutes can go on one accrued minutes visit in the same month.

## What it does not do

- The claim file reader was written from the published standard and tested on made-up files. It has not been tried on a file from a billing program.
- It does not connect to the state's system. A visit can be fine in your export and still be missing there.
- It covers services counted in 15 minute units only.
- State pages differ on whether billing fewer units than recorded is accepted, so it flags those for a check.

## How well it finds mistakes

`npm run simulate` plants six kinds of mistake in claims for 300 made-up agencies: no visit, a visit that isn't verified, too many units, a different service, a different provider ID, and too few units. All were found, and no good claim was held back. It does not plant a wrong participant ID or date, two claims on the same visits, unbilled visits or a caregiver in two places. Only small hand-made cases in `npm test` check those. Real exports will be messier, so expect worse.

## Work on it

`npm test` runs the checks. `npm run build` makes the single page again. There are no dependencies.

Sources: [Missouri's claim matching page](https://mmac.mo.gov/evv-phase-ii-claims-validation), [its list of refusal reasons](https://dss.mo.gov/mhd/hot-tips/electronic-visit-verification-claims-validation-hard-launch-begins-april-1-2026) and [the accrued minutes rules](https://knowledge.sandata.com/sandata/Content/Documentation-SD/PayerPrograms/Missouri/SD-PayerProg-MO-Accrued-Minutes-Visits.htm).
