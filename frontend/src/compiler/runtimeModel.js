// ============================================================================
// PLCDuino Compiler - Runtime Model
//
// Defines hardware-aware constants and runtime struct metadata used by both
// the compiler and the emitter.
// ============================================================================

import { getBoardProfile } from "@/lib/boardProfiles";

export function getPinLayout(boardKey) {
  return getBoardProfile(boardKey).layout;
}

/**
 * Resolve an address to a hardware pin for a given board.
 * Returns { pin: number|string, fn: string } or null.
 */
export function resolvePin(address, boardKey) {
  const layout = getPinLayout(boardKey);
  const prefix = address.charAt(0).toUpperCase();
  const num = parseInt(address.substring(1), 10);

  if (prefix === "X") {
    const pins = Array.isArray(layout.inputPins) ? layout.inputPins : null;
    if (pins) {
      if (num >= pins.length) return null;
      return { pin: pins[num], fn: "digitalRead" };
    }
    if (num >= layout.inputMax) return null;
    return { pin: layout.inputBase + num, fn: "digitalRead" };
  }
  if (prefix === "Y") {
    const pins = Array.isArray(layout.outputPins) ? layout.outputPins : null;
    if (pins) {
      if (num >= pins.length) return null;
      return { pin: pins[num], fn: "digitalWrite" };
    }
    if (num >= layout.outputMax) return null;
    return { pin: layout.outputBase + num, fn: "digitalWrite" };
  }
  if (prefix === "A") {
    if (num >= layout.analogMax) return null;
    return { pin: `A${layout.analogBase + num}`, fn: "analogRead" };
  }
  return null;
}

/**
 * Classify an address prefix into an AddrType string.
 */
export function classifyAddress(address) {
  if (!address || address.length < 2) return null;
  const prefix = address.charAt(0).toUpperCase();
  switch (prefix) {
    case "X": return "DIGITAL_IN";
    case "Y": return "DIGITAL_OUT";
    case "A": return "ANALOG_IN";
    case "M": return "RELAY";
    case "T": return "TIMER";
    case "C": return "COUNTER";
    case "D": return "REGISTER";
    default: return null;
  }
}

/**
 * Return board metadata for display/diagnostics.
 */
export function getBoardMeta(boardKey) {
  const profile = getBoardProfile(boardKey);
  return {
    key: boardKey,
    label: profile.label,
    digital: profile.digital,
    analog: profile.analog,
    pwm: profile.pwm,
    layout: profile.layout,
    fqbn: profile.fqbn,
    reservedPins: profile.reservedPins || [],
  };
}

/**
 * Convert timer element params to milliseconds.
 */
export function timerPresetMs(params) {
  const preset = params?.preset ?? 10;
  const timeBase = params?.timeBase ?? 100;
  return preset * timeBase;
}

/**
 * Get counter preset value.
 */
export function counterPresetValue(params) {
  return params?.preset ?? 10;
}
