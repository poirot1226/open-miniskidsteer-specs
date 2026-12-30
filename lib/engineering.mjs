/**
 * Deterministic engineering calculation engine for Stand-On Mini Skid Steers (v1.1).
 * Covers:
 *  1. Quick-attach mount plate compatibility (Dingo CII vs Bobcat MT vs SAE J2513 SSQA)
 *  2. Auxiliary hydraulic flow (GPM), pressure (PSI), engine-capped effective HHP,
 *     structured risk_flags with strict severity priority, and continuous-duty thermal risk
 *  3. ISO 14397-1 / SAE J818 Rated Operating Capacity & true multi-CG static moment
 *     derating across 0"/12"/24"/30" load centers
 */

const HYDRAULIC_PUMP_EFFICIENCY = 0.85;
const OVERPRESSURE_SEVERE_RATIO = 1.1; // >10% above attachment motor/cylinder max PSI
const OVERFLOW_SEVERE_RATIO = 1.25; // >25% above attachment max GPM

/**
 * Compute nominal hydraulic horsepower envelope: HHP = (GPM * PSI) / 1714
 * @param {number} gpm
 * @param {number} psi
 * @returns {number}
 */
export function calculateHydraulicHP(gpm, psi) {
  if (!Number.isFinite(gpm) || !Number.isFinite(psi) || gpm < 0 || psi < 0) {
    throw new RangeError("GPM and PSI must be non-negative finite numbers.");
  }
  return Math.round(((gpm * psi) / 1714) * 100) / 100;
}

/**
 * Compute engine-power-capped effective hydraulic horsepower and sustainable flow at max PSI.
 * Real compact loaders cannot deliver max no-load GPM and max relief PSI simultaneously when
 * nominal_peak_hhp > engine_hp * efficiency (conservation of energy).
 */
export function calculateEffectiveHydraulicPower(gpm, psi, engineHp, efficiency = HYDRAULIC_PUMP_EFFICIENCY) {
  if (!Number.isFinite(engineHp) || engineHp <= 0) {
    throw new RangeError("engineHp must be a positive finite number.");
  }
  if (!Number.isFinite(efficiency) || efficiency <= 0 || efficiency > 1) {
    throw new RangeError("efficiency must be in (0, 1].");
  }
  const nominalPeakHhp = calculateHydraulicHP(gpm, psi);
  const maxEngineHydHhp = Math.floor(engineHp * efficiency * 100 + 1e-9) / 100;
  const powerLimited = nominalPeakHhp > maxEngineHydHhp;
  const effectiveUsableHhp = powerLimited ? maxEngineHydHhp : nominalPeakHhp;
  const flowAtMaxPsiGpm =
    psi > 0 && powerLimited
      ? Math.round(((maxEngineHydHhp * 1714) / psi) * 10) / 10
      : gpm;

  return {
    nominal_peak_hhp: nominalPeakHhp,
    max_engine_hyd_hhp: maxEngineHydHhp,
    effective_usable_hhp: effectiveUsableHhp,
    power_limited: powerLimited,
    flow_at_max_psi_gpm: flowAtMaxPsiGpm
  };
}

/**
 * Validate core numeric & structural fields on a machine object (fail-closed).
 */
function assertValidMachine(machine) {
  if (!machine || typeof machine !== "object") {
    throw new RangeError("machine must be a valid object.");
  }
  if (!Number.isFinite(machine.roc_lbs) || machine.roc_lbs <= 0) {
    throw new RangeError("machine.roc_lbs must be a positive finite number.");
  }
  if (!Number.isFinite(machine.operating_weight_lbs) || machine.operating_weight_lbs <= 0) {
    throw new RangeError("machine.operating_weight_lbs must be a positive finite number.");
  }
  if (machine.undercarriage !== "tracked" && machine.undercarriage !== "wheeled") {
    throw new RangeError("machine.undercarriage must be 'tracked' or 'wheeled'.");
  }
  const F = machine.fulcrum_to_plate_in ?? 14.0;
  const B = machine.baseline_load_center_in ?? 12.0;
  if (!Number.isFinite(F) || F <= 0) {
    throw new RangeError("machine.fulcrum_to_plate_in must be a positive finite number.");
  }
  if (!Number.isFinite(B) || B < 0) {
    throw new RangeError("machine.baseline_load_center_in must be a non-negative finite number.");
  }
}

/**
 * Check quick-attach mount plate compatibility between a loader and an attachment.
 * Fail-closed against unknown mount standards, missing attachment weight, and heavy/powered SSQA mismatches.
 */
export function checkMountPlateCompatibility(machine, attachment, mountPlateCatalog, options = {}) {
  const { selectedMountStandard = null, useOptionalFactoryCii = false } = options || {};

  if (!mountPlateCatalog || !Array.isArray(mountPlateCatalog.standards)) {
    throw new RangeError("mountPlateCatalog.standards must be a valid array.");
  }
  const knownStandards = new Set(mountPlateCatalog.standards.map((s) => s.id));

  let activeMachineMount = machine?.mount_plate_standard;
  const optionalList = Array.isArray(machine?.optional_mount_standards)
    ? machine.optional_mount_standards
    : [];

  if (selectedMountStandard) {
    const allowedMounts = new Set([activeMachineMount, ...optionalList]);
    if (!allowedMounts.has(selectedMountStandard)) {
      return {
        status: "unknown_mount_standard",
        machine_mount: selectedMountStandard,
        attachment_mount: attachment?.mount_plate_standard ?? null,
        adapter_required: false,
        adapter_available: false,
        adapter_weight_lbs: 0,
        forward_cg_shift_in: 0,
        message: `Selected mount standard '${selectedMountStandard}' is not supported by this loader.`
      };
    }
    activeMachineMount = selectedMountStandard;
  } else if (useOptionalFactoryCii && optionalList.includes("cii_dingo")) {
    activeMachineMount = "cii_dingo";
  }

  const attMount = attachment?.mount_plate_standard;

  // Fail-closed: validate both mount IDs exist in catalog BEFORE checking equality
  if (!knownStandards.has(activeMachineMount) || !knownStandards.has(attMount)) {
    return {
      status: "unknown_mount_standard",
      machine_mount: activeMachineMount ?? null,
      attachment_mount: attMount ?? null,
      adapter_required: false,
      adapter_available: false,
      adapter_weight_lbs: 0,
      forward_cg_shift_in: 0,
      message: `Unrecognized mount plate standard (machine: ${String(activeMachineMount)}, attachment: ${String(attMount)}).`
    };
  }

  if (activeMachineMount === attMount) {
    return {
      status: "direct_fit",
      machine_mount: activeMachineMount,
      attachment_mount: attMount,
      adapter_required: false,
      adapter_available: false,
      adapter_weight_lbs: 0,
      forward_cg_shift_in: 0,
      message: `Direct bolt-on fit: both loader and attachment use ${activeMachineMount}.`
    };
  }

  const plateStd = mountPlateCatalog.standards.find((s) => s.id === activeMachineMount);
  const adapter = plateStd?.adapter_options?.find((a) => a.target_attachment_standard === attMount);

  if (!adapter) {
    const reason = plateStd?.incompatible_notes?.[attMount];
    return {
      status: "incompatible",
      machine_mount: activeMachineMount,
      attachment_mount: attMount,
      adapter_required: false,
      adapter_available: false,
      adapter_weight_lbs: 0,
      forward_cg_shift_in: 0,
      message: reason || `No safe standard adapter exists from ${activeMachineMount} to ${attMount}.`
    };
  }

  // Reject missing weight, powered SSQA, heavy SSQA (>400 lb), or >60% machine ROC total dead weight on mini loaders
  if (attMount === "ssqa_full" && activeMachineMount !== "ssqa_full") {
    const attWeight = attachment?.weight_lbs;
    const machineRoc = machine?.roc_lbs;
    const invalidWeight = !Number.isFinite(attWeight) || attWeight <= 0;
    const exceedsRocShare =
      Number.isFinite(machineRoc) && machineRoc > 0
        ? attWeight + adapter.adapter_weight_lbs > machineRoc * 0.6
        : true;

    if (invalidWeight || attachment.hydraulic_required === true || attWeight > 400 || exceedsRocShare) {
      return {
        status: "unsafe_oversize",
        machine_mount: activeMachineMount,
        attachment_mount: attMount,
        adapter_required: true,
        adapter_available: true,
        adapter_weight_lbs: adapter.adapter_weight_lbs,
        forward_cg_shift_in: adapter.forward_cg_shift_in,
        adapter_notes: adapter.notes,
        message: `Unsafe oversize/hydraulic mismatch: full-size 45" SSQA attachment (${invalidWeight ? "unknown weight" : `${attWeight} lb`}${attachment.hydraulic_required ? ", hydraulic powered" : ""}) cannot safely mount on a mini ${activeMachineMount} loader even with a ${adapter.adapter_weight_lbs} lb adapter.`
      };
    }
  }

  const overdriveWarning =
    adapter.practical_rating === "caution_hydraulic_overdrive" && attachment.hydraulic_required
      ? " WARNING: Full-size skid steer flow/pressure can blow mini attachment hydraulic motor seals unless throttled."
      : "";

  return {
    status: "adapter_required",
    machine_mount: activeMachineMount,
    attachment_mount: attMount,
    adapter_required: true,
    adapter_available: true,
    adapter_name: adapter.adapter_name,
    adapter_weight_lbs: adapter.adapter_weight_lbs,
    forward_cg_shift_in: adapter.forward_cg_shift_in,
    practical_rating: adapter.practical_rating,
    adapter_notes: adapter.notes,
    message: `Adapter required (${adapter.adapter_name}): adds ${adapter.adapter_weight_lbs} lbs dead weight and shifts load center forward by ${adapter.forward_cg_shift_in}".${overdriveWarning}`
  };
}

/**
 * Evaluate hydraulic GPM, PSI, power-limited flow derating, and continuous-duty heat risk.
 * Returns structured risk_flags so concurrent hazards (e.g., overpressure + reduced flow) are never swallowed.
 */
export function evaluateHydraulicCompatibility(machine, attachment) {
  if (!machine || !Number.isFinite(machine.aux_gpm) || !Number.isFinite(machine.system_psi) || !Number.isFinite(machine.engine_hp)) {
    throw new RangeError("machine must include finite aux_gpm, system_psi, and engine_hp.");
  }
  if (!attachment || typeof attachment !== "object") {
    throw new RangeError("attachment must be a valid object.");
  }

  const power = calculateEffectiveHydraulicPower(machine.aux_gpm, machine.system_psi, machine.engine_hp);

  if (attachment.hydraulic_required === false) {
    return {
      status: "not_required",
      risk_flags: [],
      machine_aux_gpm: machine.aux_gpm,
      machine_psi: machine.system_psi,
      machine_engine_hp: machine.engine_hp,
      nominal_peak_hhp: power.nominal_peak_hhp,
      effective_usable_hhp: power.effective_usable_hhp,
      power_limited: power.power_limited,
      flow_at_max_psi_gpm: power.flow_at_max_psi_gpm,
      attachment_min_gpm: 0,
      attachment_max_gpm: 0,
      attachment_min_psi: 0,
      attachment_max_psi: 0,
      warnings: [],
      message: "Mechanical attachment — no auxiliary hydraulic flow required."
    };
  }

  if (attachment.hydraulic_required !== true) {
    throw new RangeError("attachment.hydraulic_required must be a boolean.");
  }

  // Fail-closed validation on required hydraulic attachment operating envelopes
  for (const field of ["min_gpm", "optimal_gpm", "max_gpm", "min_psi", "max_psi"]) {
    const val = attachment[field];
    if (!Number.isFinite(val) || val <= 0) {
      throw new RangeError(`attachment.${field} must be a positive finite number when hydraulic_required is true.`);
    }
  }
  if (attachment.min_gpm > attachment.optimal_gpm || attachment.optimal_gpm > attachment.max_gpm) {
    throw new RangeError("attachment GPM bounds must satisfy 0 < min_gpm <= optimal_gpm <= max_gpm.");
  }
  if (attachment.min_psi > attachment.max_psi) {
    throw new RangeError("attachment PSI bounds must satisfy 0 < min_psi <= max_psi.");
  }

  const riskFlags = [];
  const warnings = [];

  // 1. Flow lower-bound check
  if (machine.aux_gpm < attachment.min_gpm) {
    riskFlags.push("insufficient_flow");
    warnings.push(
      `Auxiliary flow ${machine.aux_gpm} GPM is below attachment minimum ${attachment.min_gpm} GPM; motor will stall or spin too slowly.`
    );
  } else if (machine.aux_gpm < attachment.optimal_gpm) {
    riskFlags.push("reduced_performance");
    warnings.push(
      `Auxiliary flow ${machine.aux_gpm} GPM meets minimum (${attachment.min_gpm} GPM) but is below optimal (${attachment.optimal_gpm} GPM); expect slower ground/cutting speed.`
    );
  }

  // 2. Flow upper-bound (over-drive) check
  if (attachment.max_gpm > 0 && machine.aux_gpm > attachment.max_gpm) {
    riskFlags.push("overflow_risk");
    if (machine.aux_gpm > attachment.max_gpm * OVERFLOW_SEVERE_RATIO) {
      riskFlags.push("overflow_severe");
    }
    warnings.push(
      `Machine auxiliary flow (${machine.aux_gpm} GPM) exceeds attachment maximum (${attachment.max_gpm} GPM); throttle flow or install a flow-control valve to prevent motor seal/bearing damage.`
    );
  }

  // 3. Pressure checks (under-pressure torque loss & over-pressure seal/hose danger)
  if (attachment.min_psi > 0 && machine.system_psi < attachment.min_psi) {
    riskFlags.push("underpressure_torque_loss");
    warnings.push(
      `System pressure ${machine.system_psi} PSI is below attachment rated minimum ${attachment.min_psi} PSI; breakout torque will be reduced.`
    );
  }
  if (attachment.max_psi > 0 && machine.system_psi > attachment.max_psi) {
    riskFlags.push("overpressure_risk");
    if (machine.system_psi > attachment.max_psi * OVERPRESSURE_SEVERE_RATIO) {
      riskFlags.push("overpressure_severe");
    }
    warnings.push(
      `Machine relief pressure (${machine.system_psi} PSI) exceeds attachment motor/cylinder ceiling (${attachment.max_psi} PSI); install inline pressure-relief protection before use.`
    );
  }

  // 4. Continuous-duty thermal / oil-cooler warning
  const hasCommercialCooler =
    machine.oil_cooler_tier === "commercial_standard" || machine.oil_cooler_tier === "commercial_heavy_duty";
  if (attachment.continuous_duty && attachment.requires_commercial_cooler && !hasCommercialCooler) {
    riskFlags.push("overheat_warning");
    warnings.push(
      `Continuous-duty thermal warning: ${machine.brand} ${machine.model} uses a ${machine.pump_type} with compact entry cooling; running continuous high-load attachments (${attachment.category}) risks rapid hydraulic oil overheating.`
    );
  }

  // 5. Power-limited flow note (conservation of energy: cannot sustain max GPM + max PSI simultaneously)
  if (power.power_limited) {
    riskFlags.push("power_limited_envelope");
    warnings.push(
      `Engine power limit note: nominal peak envelope (${power.nominal_peak_hhp} HHP) exceeds ${machine.engine_hp} HP engine hydraulic ceiling (${power.max_engine_hyd_hhp} HHP @ 85% efficiency); flow drops to ~${power.flow_at_max_psi_gpm} GPM at full ${machine.system_psi} PSI relief.`
    );
  }

  // 6. Combined-pump brochure warning for Chinese triple-gear-pump loaders
  if (machine.combined_pump_gpm && machine.combined_pump_gpm > machine.aux_gpm) {
    riskFlags.push("brochure_combined_flow_caveat");
    warnings.push(
      `Single-spool flow note: vendor brochure cites ${machine.combined_pump_gpm} GPM total across pumps, but single-circuit usable auxiliary flow is ~${machine.aux_gpm} GPM.`
    );
  }

  // Explicit severity hierarchy — hardware safety & stall hazards NEVER get swallowed by reduced_performance
  let status = "optimal";
  if (riskFlags.includes("overpressure_severe")) {
    status = "overpressure_risk";
  } else if (riskFlags.includes("insufficient_flow")) {
    status = "insufficient_flow";
  } else if (riskFlags.includes("overpressure_risk")) {
    status = "overpressure_risk";
  } else if (riskFlags.includes("overflow_risk")) {
    status = "overflow_risk";
  } else if (riskFlags.includes("overheat_warning")) {
    status = "overheat_warning";
  } else if (riskFlags.includes("reduced_performance") || riskFlags.includes("underpressure_torque_loss")) {
    status = "reduced_performance";
  }

  return {
    status,
    risk_flags: riskFlags,
    machine_aux_gpm: machine.aux_gpm,
    machine_psi: machine.system_psi,
    machine_engine_hp: machine.engine_hp,
    nominal_peak_hhp: power.nominal_peak_hhp,
    effective_usable_hhp: power.effective_usable_hhp,
    power_limited: power.power_limited,
    flow_at_max_psi_gpm: power.flow_at_max_psi_gpm,
    attachment_min_gpm: attachment.min_gpm,
    attachment_max_gpm: attachment.max_gpm,
    attachment_min_psi: attachment.min_psi,
    attachment_max_psi: attachment.max_psi,
    warnings
  };
}

/**
 * Multi-CG static moment balance & ISO 14397-1 / SAE J818 ROC derating.
 *
 * Physics basis (about front fulcrum F inches behind quick-attach plate face):
 *   M_allow = ROC_eff * (F + B)
 *   M_dead  = W_adp * (F + A/2) + W_att * (F + A + c_att)
 *
 * For cargo-carrying attachments (pallet forks, grapples, buckets):
 *   W_cargo_tip = (M_allow - M_dead) / (F + A + L)
 *   W_cargo_hyd = ROC_eff - W_adp - W_att
 *   net_safe_payload_lbs = round(min(W_cargo_tip, W_cargo_hyd))
 *
 * For self-contained powered tools (trenchers, brush cutters, augers):
 *   W_margin_tip = (M_allow - M_dead) / (F + A + c_att)
 *   W_margin_hyd = ROC_eff - W_adp - W_att
 *   net_safe_payload_lbs (spare ROC margin) = round(min(W_margin_tip, W_margin_hyd))
 */
export function calculateLoadCenterDerating(machine, params = {}) {
  assertValidMachine(machine);
  if (!params || typeof params !== "object") {
    throw new RangeError("params must be an object.");
  }

  const {
    attachmentWeightLbs,
    attachmentCgFromPlateIn = 12,
    loadCenterIn = 24,
    adapterWeightLbs = 0,
    adapterOffsetIn = 0,
    counterweightLbs = 0,
    carriesPayload = true
  } = params;

  for (const [k, v] of Object.entries({
    attachmentWeightLbs,
    attachmentCgFromPlateIn,
    loadCenterIn,
    adapterWeightLbs,
    adapterOffsetIn,
    counterweightLbs
  })) {
    if (!Number.isFinite(v) || v < 0) {
      throw new RangeError(`${k} must be a non-negative finite number.`);
    }
  }

  // Reject physically absurd counterweight (>50% of machine operating weight)
  const maxReasonableCw = Math.round(machine.operating_weight_lbs * 0.5);
  if (counterweightLbs > maxReasonableCw) {
    throw new RangeError(
      `counterweightLbs (${counterweightLbs}) exceeds physical 50% chassis limit (${maxReasonableCw} lbs).`
    );
  }

  const isoFraction = machine.undercarriage === "wheeled" ? 0.5 : 0.35;
  const isoCertified = machine.roc_is_iso_certified === true;
  const isoComputedRoc =
    isoCertified && Number.isFinite(machine.tipping_load_lbs)
      ? Math.round(machine.tipping_load_lbs * isoFraction)
      : null;

  const baseRoc = machine.roc_lbs;
  const warnings = [];

  if (!isoCertified) {
    warnings.push(
      `Non-ISO rating notice: ${machine.brand} ${machine.model} does not publish an ISO 14397-1 static tipping load (OEM lists ${machine.oem_published_working_load_lbs ?? "N/A"} lb working / ${machine.oem_max_lift_lbs ?? "N/A"} lb max lift); calculations use conservative 35% estimate (${baseRoc} lb).`
    );
  }

  // Conservative counterweight bonus assuming 1:1 counterweight-to-load lever ratio, capped at +30% OEM hydraulic limit
  const rawCwBonus = Math.round(counterweightLbs * isoFraction);
  const maxCwBonus = Math.round(baseRoc * 0.3);
  const counterweightCapped = rawCwBonus > maxCwBonus;
  const appliedCwBonus = Math.min(rawCwBonus, maxCwBonus);
  if (counterweightCapped) {
    warnings.push(
      `Counterweight bonus capped at +${maxCwBonus} lbs (+30% of base ROC) to respect OEM hydraulic lift and axle/track limits.`
    );
  }

  const effectiveBaseRoc = baseRoc + appliedCwBonus;
  const F = machine.fulcrum_to_plate_in ?? 14.0;
  const B = machine.baseline_load_center_in ?? 12.0;

  const allowedMomentLbIn = effectiveBaseRoc * (F + B);
  const adapterMomentLbIn = adapterWeightLbs * (F + adapterOffsetIn / 2);
  const attachmentMomentLbIn = attachmentWeightLbs * (F + adapterOffsetIn + attachmentCgFromPlateIn);
  const deadMomentLbIn = adapterMomentLbIn + attachmentMomentLbIn;
  const totalDeadWeightLbs = Math.round(attachmentWeightLbs + adapterWeightLbs);

  const evalAtLoadCenter = (lc) => {
    const cargoArm = F + adapterOffsetIn + lc;
    const grossByMoment = allowedMomentLbIn / cargoArm;
    const grossSafeLift = Math.round(Math.min(effectiveBaseRoc, grossByMoment));
    const netByMoment = (allowedMomentLbIn - deadMomentLbIn) / cargoArm;
    const netByHyd = effectiveBaseRoc - totalDeadWeightLbs;
    const netSafePayload = Math.round(Math.min(netByMoment, netByHyd));
    return {
      load_center_in: lc,
      gross_safe_lift_lbs: grossSafeLift,
      net_safe_payload_lbs: netSafePayload,
      clamped_safe_payload_lbs: Math.max(0, netSafePayload)
    };
  };

  let grossSafeLiftLbs;
  let netSafePayloadLbs;
  let leverageFactor;

  if (carriesPayload) {
    const cargoArm = F + adapterOffsetIn + loadCenterIn;
    leverageFactor = Math.min(1.0, (F + B) / cargoArm);
    const point = evalAtLoadCenter(loadCenterIn);
    grossSafeLiftLbs = point.gross_safe_lift_lbs;
    netSafePayloadLbs = point.net_safe_payload_lbs;
  } else {
    const attArm = F + adapterOffsetIn + attachmentCgFromPlateIn;
    leverageFactor = Math.min(1.0, (F + B) / attArm);
    grossSafeLiftLbs = Math.round(Math.min(effectiveBaseRoc, allowedMomentLbIn / attArm));
    const marginByMoment = (allowedMomentLbIn - deadMomentLbIn) / attArm;
    const marginByHyd = effectiveBaseRoc - totalDeadWeightLbs;
    netSafePayloadLbs = Math.round(Math.min(marginByMoment, marginByHyd));
  }

  const momentUtilizationPct = Math.round((deadMomentLbIn / allowedMomentLbIn) * 1000) / 10;

  let safetyStatus = "safe";
  if (carriesPayload) {
    if (netSafePayloadLbs <= 0) {
      safetyStatus = "overloaded_zero_payload";
    } else if (netSafePayloadLbs < 150) {
      safetyStatus = "marginal_tipping_risk";
    } else if (momentUtilizationPct > 45 || totalDeadWeightLbs > grossSafeLiftLbs * 0.55) {
      safetyStatus = "heavy_attachment_caution";
    }
  } else {
    if (netSafePayloadLbs < 0) {
      safetyStatus = "exceeds_rated_roc";
    } else if (netSafePayloadLbs < 100) {
      safetyStatus = "near_roc_limit";
    } else if (momentUtilizationPct > 85) {
      safetyStatus = "heavy_attachment_caution";
    }
  }

  return {
    undercarriage: machine.undercarriage,
    iso_standard_fraction: isoFraction,
    roc_is_iso_certified: isoCertified,
    roc_basis: machine.roc_basis ?? "unspecified",
    geometry_basis: machine.geometry_basis ?? "assumed_standard_14in_fulcrum",
    oem_published_working_load_lbs: machine.oem_published_working_load_lbs ?? null,
    iso_computed_roc_lbs: isoComputedRoc,
    base_roc_lbs: baseRoc,
    counterweight_bonus_lbs: appliedCwBonus,
    counterweight_capped: counterweightCapped,
    effective_base_roc_lbs: effectiveBaseRoc,
    carries_payload: carriesPayload,
    attachment_cg_from_plate_in: attachmentCgFromPlateIn,
    load_center_in: carriesPayload ? loadCenterIn : attachmentCgFromPlateIn,
    adapter_offset_in: adapterOffsetIn,
    leverage_factor: Math.round(leverageFactor * 1000) / 1000,
    moment_utilization_pct: momentUtilizationPct,
    gross_safe_lift_lbs: grossSafeLiftLbs,
    total_dead_weight_lbs: totalDeadWeightLbs,
    net_safe_payload_lbs: netSafePayloadLbs,
    safety_status: safetyStatus,
    warnings,
    derating_curve_net_lbs: carriesPayload ? [0, 12, 24, 30].map(evalAtLoadCenter) : []
  };
}

/**
 * Full end-to-end compatibility evaluation combining Mount + Hydraulics + Multi-CG Lift/Weight.
 */
export function evaluateFullCompatibility(machine, attachment, mountPlateCatalog, options = {}) {
  const {
    loadCenterIn = 24,
    counterweightLbs = 0,
    selectedMountStandard = null,
    useOptionalFactoryCii = false
  } = options || {};

  const carriesPayload =
    typeof attachment.carries_payload === "boolean"
      ? attachment.carries_payload
      : attachment.category === "pallet_forks" || attachment.category === "grapple";

  const mount = checkMountPlateCompatibility(machine, attachment, mountPlateCatalog, {
    selectedMountStandard,
    useOptionalFactoryCii
  });
  const hydraulics = evaluateHydraulicCompatibility(machine, attachment);
  const lift = calculateLoadCenterDerating(machine, {
    attachmentWeightLbs: attachment.weight_lbs,
    attachmentCgFromPlateIn: attachment.cg_from_plate_in ?? 12,
    loadCenterIn,
    adapterWeightLbs: mount.adapter_required ? mount.adapter_weight_lbs : 0,
    adapterOffsetIn: mount.adapter_required ? mount.forward_cg_shift_in : 0,
    counterweightLbs,
    carriesPayload
  });

  // Determine overall verdict directly from risk_flags (never let overpressure_severe mask insufficient_flow)
  const flags = new Set(hydraulics.risk_flags || []);
  let overall = "compatible";
  if (
    mount.status === "unknown_mount_standard" ||
    mount.status === "incompatible" ||
    mount.status === "unsafe_oversize" ||
    flags.has("insufficient_flow") ||
    lift.safety_status === "overloaded_zero_payload" ||
    lift.safety_status === "exceeds_rated_roc"
  ) {
    overall = "not_compatible";
  } else if (flags.has("overpressure_severe") || flags.has("overflow_severe")) {
    overall = "requires_valve_protection";
  } else if (
    mount.status === "adapter_required" ||
    flags.has("overheat_warning") ||
    flags.has("overflow_risk") ||
    flags.has("overpressure_risk") ||
    flags.has("reduced_performance") ||
    flags.has("underpressure_torque_loss") ||
    lift.safety_status === "marginal_tipping_risk" ||
    lift.safety_status === "near_roc_limit" ||
    lift.safety_status === "heavy_attachment_caution"
  ) {
    overall = "compatible_with_warnings";
  }

  return {
    overall,
    mount,
    hydraulics,
    lift
  };
}
