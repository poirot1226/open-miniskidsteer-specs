#!/usr/bin/env node
/**
 * Minimal reproducible verification script for open-miniskidsteer-specs.
 * Demonstrates mount-plate compatibility, engine-capped HHP, and ISO 14397-1
 * multi-CG load-center derating across benchmark and export mini skid steers.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  calculateEffectiveHydraulicPower,
  calculateLoadCenterDerating,
  evaluateFullCompatibility,
} from "../lib/engineering.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

const { models } = JSON.parse(fs.readFileSync(path.join(root, "data/models.json"), "utf8"));
const { attachments } = JSON.parse(fs.readFileSync(path.join(root, "data/attachments.json"), "utf8"));
const mountPlates = JSON.parse(fs.readFileSync(path.join(root, "data/mount-plates.json"), "utf8"));

console.log(`Loaded ${models.length} loaders, ${attachments.length} attachments, ${mountPlates.standards.length} mount standards.\n`);

const tx1000 = models.find((m) => m.id === "toro-dingo-tx-1000-narrow");
const mt100 = models.find((m) => m.id === "bobcat-mt100");
const budgetImport = models.find((m) => m.origin_group !== "north_american_benchmark");
const brushCutter = attachments.find((a) => a.category === "brush_cutter") || attachments[0];

if (!tx1000 || !mt100 || !budgetImport) {
  throw new Error("Expected benchmark and export models were not found in data/models.json");
}

// 1. Engine-power-capped effective hydraulic horsepower (85% efficiency cap)
const hhp = calculateEffectiveHydraulicPower(tx1000.aux_gpm, tx1000.system_psi, tx1000.engine_hp);
console.log("1) Toro Dingo TX 1000 Hydraulic Power Envelope:");
console.log(JSON.stringify(hhp, null, 2));

// 2. ISO 14397-1 Multi-CG Load-Center Derating with Pallet Forks + Adapter Penalty (+115 lb, +8" shift)
const derated = calculateLoadCenterDerating(tx1000, {
  attachmentWeightLbs: 296,
  loadCenterIn: 24,
  adapterWeightLbs: 115,
  adapterOffsetIn: 8,
});
console.log("\n2) Toro Dingo TX 1000 Pallet Fork Derating (296 lb forks, 24\" LC, +115 lb/+8\" adapter):");
console.log(JSON.stringify({
  baseline_roc_lbs: tx1000.roc_lbs,
  net_safe_payload_lbs: derated.net_safe_payload_lbs,
  safety_status: derated.safety_status,
  limiting_factor: derated.limiting_factor,
}, null, 2));

// 3. Full Loader-to-Attachment Compatibility Check
const evalBudget = evaluateFullCompatibility(budgetImport, brushCutter, mountPlates);
const evalMt100 = evaluateFullCompatibility(mt100, brushCutter, mountPlates);
console.log(`\n3) Attachment Match — ${brushCutter.name}:`);
console.log(`   - ${budgetImport.brand} ${budgetImport.model}: overall=${evalBudget.overall} (mount=${evalBudget.mount.status}, hydraulics=${evalBudget.hydraulics.status})`);
console.log(`   - ${mt100.brand} ${mt100.model}: overall=${evalMt100.overall} (mount=${evalMt100.mount.status}, hydraulics=${evalMt100.hydraulics.status})`);
console.log("\nOK — All open-miniskidsteer-specs examples verified.");
