// PLCDuino Address + Topology Validation (board-aware)
import { buildRungExecutionModel, extractConditionPaths } from "@/lib/rungExecutionModel";
import { getBoardAddressLimits, getBoardProfile, isUploadFqbnCompatible } from "@/lib/boardProfiles";
import { resolvePin } from "@/compiler/runtimeModel";
import { getProjectRuntimeSettings } from "@/lib/runtimeSettings";

const SOFTWARE_ADDRESS_RULES = {
  M: { pattern: /^M(\d+)$/, label: "Internal Relay", maxNum: 255, pin: "Memory" },
  T: { pattern: /^T(\d+)$/, label: "Timer", maxNum: 31, pin: "Software" },
  C: { pattern: /^C(\d+)$/, label: "Counter", maxNum: 31, pin: "Software" },
  D: { pattern: /^D(\d+)$/, label: "Data Register", maxNum: 255, pin: "Memory" },
};

function buildBoardAddressRules(boardTarget = "nano") {
  const limits = getBoardAddressLimits(boardTarget);
  return {
    X: {
      pattern: /^X(\d+)$/,
      label: "Digital Input",
      maxNum: limits.X,
      range: `X0-X${limits.X}`,
      pin: "Digital In",
    },
    Y: {
      pattern: /^Y(\d+)$/,
      label: "Digital Output",
      maxNum: limits.Y,
      range: `Y0-Y${limits.Y}`,
      pin: "Digital Out",
    },
    A: {
      pattern: /^A(\d+)$/,
      label: "Analog Input",
      maxNum: limits.A,
      range: `A0-A${limits.A}`,
      pin: "Analog In",
    },
    M: {
      ...SOFTWARE_ADDRESS_RULES.M,
      range: `M0-M${SOFTWARE_ADDRESS_RULES.M.maxNum}`,
    },
    T: {
      ...SOFTWARE_ADDRESS_RULES.T,
      range: `T0-T${SOFTWARE_ADDRESS_RULES.T.maxNum}`,
    },
    C: {
      ...SOFTWARE_ADDRESS_RULES.C,
      range: `C0-C${SOFTWARE_ADDRESS_RULES.C.maxNum}`,
    },
    D: {
      ...SOFTWARE_ADDRESS_RULES.D,
      range: `D0-D${SOFTWARE_ADDRESS_RULES.D.maxNum}`,
    },
  };
}

export function getAddressReference(boardTarget = "nano") {
  const rules = buildBoardAddressRules(boardTarget);
  return Object.entries(rules).map(([prefix, r]) => ({
    prefix,
    label: r.label,
    range: r.range,
    pin: r.pin,
  }));
}

// Backward-compatible default (Nano) for components that do not pass board target.
export const ADDRESS_REFERENCE = getAddressReference("nano");

export function validateAddress(address, boardTarget = "nano") {
  if (!address || typeof address !== "string") {
    return { valid: false, error: "Address is required" };
  }

  const addr = address.toUpperCase().trim();
  if (addr.length === 0) return { valid: false, error: "Address is empty" };

  const prefix = addr.charAt(0);
  const rules = buildBoardAddressRules(boardTarget);
  const rule = rules[prefix];

  if (!rule) {
    return { valid: false, error: `Invalid prefix '${prefix}'. Use X, Y, A, M, T, C, or D.` };
  }

  const match = addr.match(rule.pattern);
  if (!match) {
    return { valid: false, error: `Invalid ${rule.label} address format. Example: ${prefix}0` };
  }

  const num = parseInt(match[1], 10);
  if (num > rule.maxNum) {
    return {
      valid: false,
      error: `${rule.label} number ${num} exceeds max (${rule.maxNum}) for ${getBoardProfile(boardTarget).label}`,
    };
  }

  return { valid: true, type: prefix, number: num, label: rule.label };
}

export function validateElementPlacement(type, col, NUM_COLS) {
  const outputCol = NUM_COLS - 1;
  const isOutput = ["COIL", "SET", "RESET", "KEEP", "TIMER", "COUNTER"].includes(type);
  const isInput = ["NO", "NC"].includes(type);

  if (isInput && col === outputCol) {
    return { valid: false, error: "Contacts must be placed in columns 0-5 (not the output column)" };
  }
  if (isOutput && col !== outputCol) {
    return { valid: false, error: "Output elements must be placed in the last column (output column)" };
  }
  return { valid: true };
}

export function validateRung(rung, options = {}) {
  const boardTarget = options.boardTarget || "nano";
  const errors = [];
  if (!rung.cells || Object.keys(rung.cells).length === 0) {
    return { valid: true, errors: [] };
  }

  const hasOutput = Object.values(rung.cells).some((el) =>
    ["COIL", "SET", "RESET", "KEEP", "TIMER", "COUNTER"].includes(el.type)
  );
  const hasInput = Object.values(rung.cells).some((el) => ["NO", "NC"].includes(el.type));

  if (hasInput && !hasOutput) {
    errors.push({ level: "warning", message: `Rung ${rung.number}: Has contacts but no output element` });
  }
  if (!hasInput && hasOutput) {
    errors.push({ level: "warning", message: `Rung ${rung.number}: Has output but no contacts (always energized)` });
  }

  for (const [key, el] of Object.entries(rung.cells)) {
    const addrResult = validateAddress(el.address, boardTarget);
    if (!addrResult.valid) {
      errors.push({ level: "error", message: `Rung ${rung.number}, ${key}: ${addrResult.error}` });
    }
  }

  const model = buildRungExecutionModel(rung);
  const { paths, diagnostics: pathDiagnostics } = extractConditionPaths(model);
  const topologyMessages = new Set();
  for (const d of [...(model.diagnostics || []), ...(pathDiagnostics || [])]) {
    if (!d?.message) continue;
    topologyMessages.add(d.message);
  }
  for (const message of topologyMessages) {
    errors.push({ level: "warning", message: `Rung ${rung.number}: ${message}` });
  }
  if (hasOutput && (!Array.isArray(paths) || paths.length === 0)) {
    errors.push({
      level: "warning",
      message: `Rung ${rung.number}: Output exists but no valid conductive path from left rail`,
    });
  }

  return { valid: errors.filter((e) => e.level === "error").length === 0, errors };
}

function collectHardwarePinDiagnostics(project) {
  const boardTarget = project?.boardTarget || "nano";
  const profile = getBoardProfile(boardTarget);
  const errors = [];

  const pinOwners = new Map();
  const usedHardwareAddresses = new Set();

  for (const rung of project?.rungs || []) {
    for (const el of Object.values(rung.cells || {})) {
      const addr = String(el?.address || "").toUpperCase();
      if (!addr) continue;
      const prefix = addr.charAt(0);
      if (prefix !== "X" && prefix !== "Y" && prefix !== "A") continue;
      usedHardwareAddresses.add(addr);
    }
  }

  for (const addr of usedHardwareAddresses) {
    const resolved = resolvePin(addr, boardTarget);
    if (!resolved) {
      errors.push({
        level: "error",
        message: `${addr}: address is outside ${profile.label} pin range`,
      });
      continue;
    }

    const pin = resolved.pin;
    if (typeof pin === "number" && (profile.reservedPins || []).includes(pin)) {
      errors.push({
        level: "warning",
        message: `${addr}: maps to reserved pin D${pin} on ${profile.label}`,
      });
    }

    const pinKey = `${resolved.fn}:${String(pin)}`;
    const existing = pinOwners.get(pinKey);
    if (existing && existing !== addr) {
      errors.push({
        level: "error",
        message: `Pin conflict: ${addr} and ${existing} both map to ${String(pin)}`,
      });
      continue;
    }
    pinOwners.set(pinKey, addr);
  }

  return errors;
}

function validateRetentiveRanges(label, ranges) {
  const errors = [];
  if (!Array.isArray(ranges)) {
    errors.push(`${label} must be an array.`);
    return errors;
  }

  const normalized = [];
  for (let i = 0; i < ranges.length; i++) {
    const range = ranges[i];
    const start = Number(range?.start);
    const end = Number(range?.end);
    if (!Number.isInteger(start) || !Number.isInteger(end)) {
      errors.push(`${label}[${i}] must use integer start/end.`);
      continue;
    }
    if (start < 0 || end < start) {
      errors.push(`${label}[${i}] has invalid bounds (${start}-${end}).`);
      continue;
    }
    normalized.push({ start, end });
  }

  normalized.sort((a, b) => a.start - b.start);
  for (let i = 1; i < normalized.length; i++) {
    const prev = normalized[i - 1];
    const current = normalized[i];
    if (current.start <= prev.end) {
      errors.push(`${label} contains overlapping ranges (${prev.start}-${prev.end}) and (${current.start}-${current.end}).`);
    }
  }
  return errors;
}

function validateRuntimeSettings(project) {
  const boardTarget = project?.boardTarget || "nano";
  const raw = project?.runtimeSettings || {};
  const merged = getProjectRuntimeSettings(project);
  const errors = [];

  if (raw.inputFilter !== undefined) {
    const defaultDebounceMs = Number(raw.inputFilter?.defaultDebounceMs ?? 0);
    if (!Number.isFinite(defaultDebounceMs) || defaultDebounceMs < 0) {
      errors.push({
        level: "error",
        message: "runtimeSettings.inputFilter.defaultDebounceMs must be >= 0",
      });
    }
    const overrides = raw.inputFilter?.overrides;
    if (overrides !== undefined && (overrides === null || typeof overrides !== "object" || Array.isArray(overrides))) {
      errors.push({
        level: "error",
        message: "runtimeSettings.inputFilter.overrides must be an object",
      });
    } else if (overrides) {
      for (const [addr, ms] of Object.entries(overrides)) {
        const value = Number(ms);
        if (!Number.isFinite(value) || value < 0) {
          errors.push({
            level: "error",
            message: `runtimeSettings.inputFilter.overrides.${addr} must be >= 0`,
          });
        }
      }
    }
  }

  if (raw.watchdog !== undefined) {
    const timeoutMs = Number(raw.watchdog?.timeoutMs ?? merged.watchdog.timeoutMs);
    if (!Number.isFinite(timeoutMs) || timeoutMs < 250) {
      errors.push({
        level: "error",
        message: "runtimeSettings.watchdog.timeoutMs must be >= 250",
      });
    }
  }

  if (raw.retentive !== undefined) {
    const mRangeErrors = validateRetentiveRanges("runtimeSettings.retentive.mRanges", raw.retentive?.mRanges || []);
    const cRangeErrors = validateRetentiveRanges("runtimeSettings.retentive.cRanges", raw.retentive?.cRanges || []);
    for (const msg of [...mRangeErrors, ...cRangeErrors]) {
      errors.push({ level: "error", message: msg });
    }
  }

  const uploadFqbn = String(raw.uploadFqbn || merged.uploadFqbn || "").trim();
  if (uploadFqbn && !isUploadFqbnCompatible(boardTarget, uploadFqbn)) {
    errors.push({
      level: "error",
      message: `uploadFqbn '${uploadFqbn}' is not compatible with board target '${boardTarget}'`,
    });
  }

  return errors;
}

export function validateProject(project) {
  if (!project) return { valid: false, errors: [{ level: "error", message: "No project loaded" }] };

  const allErrors = [];
  const boardTarget = project.boardTarget || "nano";

  for (const rung of project.rungs || []) {
    const { errors } = validateRung(rung, { boardTarget });
    allErrors.push(...errors);
  }

  allErrors.push(...collectHardwarePinDiagnostics(project));
  allErrors.push(...validateRuntimeSettings(project));

  return {
    valid: allErrors.filter((e) => e.level === "error").length === 0,
    errors: allErrors,
  };
}
