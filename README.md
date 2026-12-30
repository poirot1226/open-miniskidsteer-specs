# Open Mini Skid Steer Specifications (`open-miniskidsteer-specs`)

Open engineering dataset and deterministic calculation formulas for **stand-on mini skid steers** (compact utility loaders), maintained by **[MiniSkidSteerDB](https://miniskidsteerdb.com/)**.

Interactive tools and full model-by-model comparisons built on this dataset are live at **[https://miniskidsteerdb.com/](https://miniskidsteerdb.com/)**.  
Data provenance rules, ISO 14397-1 assumptions, and hydraulic derating methodology are documented at **[https://miniskidsteerdb.com/how-we-test/](https://miniskidsteerdb.com/how-we-test/)**.

---

## What Is Included

| File | Description | License |
| :--- | :--- | :---: |
| `data/models.json` | 15 stand-on mini skid steers (North American OEM benchmarks & Chinese export models) with normalized ISO 14397-1 / SAE J818 rated operating capacity, auxiliary GPM/PSI, undercarriage width, and provenance flags | CC-BY-4.0 |
| `data/mount-plates.json` | Dimensional specifications & cross-adapter weight / forward-CG penalties for **Dingo CII (24")**, **Bobcat MT (36")**, and **Full-Size SSQA / SAE J2513 (45")** | CC-BY-4.0 |
| `data/attachments.json` | 7 representative attachments (pallet forks, brush cutter, root grapple, planetary auger, trencher, 4-in-1 bucket, stump grinder) with weight, load-center CG, and hydraulic thresholds | CC-BY-4.0 |
| `lib/engineering.mjs` | Zero-dependency ES module implementing mount-plate matching, 85% engine-capped effective hydraulic horsepower (`HHP = GPM × PSI / 1714`), thermal duty-cycle warnings, and multi-CG static tipping moment derating | MIT |
| `examples/verify_examples.mjs` | Runnable Node.js script reproducing real compatibility and payload derating scenarios | MIT |

---

## Quick Start (Node.js ≥ 18, Zero Dependencies)

```bash
git clone https://github.com/poirot1226/open-miniskidsteer-specs.git
cd open-miniskidsteer-specs
node examples/verify_examples.mjs
```

Example usage in JavaScript:

```js
import fs from "node:fs";
import {
  calculateLoadCenterDerating,
  evaluateFullCompatibility,
} from "./lib/engineering.mjs";

const { models } = JSON.parse(fs.readFileSync("./data/models.json", "utf8"));
const { attachments } = JSON.parse(fs.readFileSync("./data/attachments.json", "utf8"));
const mountPlates = JSON.parse(fs.readFileSync("./data/mount-plates.json", "utf8"));

const dingoTx1000 = models.find((m) => m.id === "toro-dingo-tx-1000-narrow");
const brushCutter = attachments.find((a) => a.category === "brush_cutter");

const match = evaluateFullCompatibility(dingoTx1000, brushCutter, mountPlates);
const derating = calculateLoadCenterDerating(dingoTx1000, {
  attachmentWeightLbs: 296,
  loadCenterIn: 24,
  adapterWeightLbs: 115,
  adapterOffsetIn: 8,
});

console.log({ overall: match.overall, netSafePayloadLbs: derating.net_safe_payload_lbs });
```

---

## Four-Tier Data Provenance Policy

Every numeric value in this repository follows MiniSkidSteerDB's four-tier provenance framework ([full methodology](https://miniskidsteerdb.com/how-we-test/#data-provenance)):

1. **OEM Verified** — Directly transcribed from published manufacturer specification sheets or operator manuals (`roc_is_iso_certified: true` when ISO 14397-1 / SAE J818 tipping load is published).
2. **Calculated** — Deterministically derived from OEM inputs (for example, `HHP = GPM × PSI / 1714`, 85% engine-to-hydraulic shaft cap, or multi-CG static moment balance).
3. **Estimated** — Conservative engineering normalization when an import brand publishes only "max lifting force" without a certified ISO 14397-1 tipping test (`roc_basis: "conservative_35pct_from_oem_max_lift"`, default 14" fulcrum-to-plate baseline).
4. **Dealer Listed** — North American retail, import distributor, and auction street pricing ranges (updated quarterly; clearly separated from engineering specs).

---

## Citation & Attribution

If you use these specifications or formulas in articles, research, open-source machinery wikis, or equipment tools, please attribute:

> Source: **MiniSkidSteerDB** (`https://miniskidsteerdb.com/`) — Open Mini Skid Steer Specifications (`https://github.com/poirot1226/open-miniskidsteer-specs`), licensed under CC-BY-4.0 (data) and MIT (code).

To submit an OEM datasheet correction or suggest a model addition, open a GitHub issue or email `contact@miniskidsteerdb.com` with the manufacturer spec sheet URL or manual page number.

---

## Licenses

- **Dataset (`data/*.json`)**: [Creative Commons Attribution 4.0 International (CC-BY-4.0)](./LICENSE-DATA)
- **Calculation Code (`lib/*.mjs`, `examples/*.mjs`)**: [MIT License](./LICENSE-CODE)
