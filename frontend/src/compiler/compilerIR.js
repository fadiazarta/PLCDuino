// ═══════════════════════════════════════════════════════════
// PLCDuino Compiler — Intermediate Representation (IR)
//
// Defines the structured execution model between the ladder
// diagram (domain model) and the code emitter (output).
//
// Key types:
//   AddressEntry   — one PLC address with type, pin, metadata
//   ConditionNode  — tree-structured boolean expression
//   OutputInstr    — a single output-side instruction
//   CompiledRung   — one rung's compiled form
//   ScanCycle      — ordered phases of the PLC scan
//   Program        — top-level compilation result
// ═══════════════════════════════════════════════════════════

// ── Address types ────────────────────────────────────────

export const AddrType = Object.freeze({
  DIGITAL_IN:  "DIGITAL_IN",
  DIGITAL_OUT: "DIGITAL_OUT",
  ANALOG_IN:   "ANALOG_IN",
  RELAY:       "RELAY",
  TIMER:       "TIMER",
  COUNTER:     "COUNTER",
  REGISTER:    "REGISTER",
});

export function AddressEntry(address, type, pin = null) {
  return {
    address,            // e.g. "X0", "Y3", "M12"
    type,               // AddrType enum
    pin,                // hardware pin number or null
    initialValue: type === AddrType.REGISTER ? 0 : false,
    usedInRungs: [],    // rung numbers
  };
}

// ── Condition node types ─────────────────────────────────
//
// These form a binary tree that represents the boolean
// condition driving a rung's outputs.

export const CondKind = Object.freeze({
  FALSE:   "FALSE",      // unconditional false (open circuit)
  TRUE:    "TRUE",       // unconditional (always true)
  CONTACT: "CONTACT",   // leaf: read an address
  AND:     "AND",       // binary: left && right
  OR:      "OR",        // binary: left || right
});

/** Always-false condition (open circuit / unreachable path). */
export function CondFalse() {
  return { kind: CondKind.FALSE };
}

/** Always-true condition (no contacts on rung). */
export function CondTrue() {
  return { kind: CondKind.TRUE };
}

/** Leaf: a single contact read. */
export function CondContact(address, inverted = false) {
  return { kind: CondKind.CONTACT, address, inverted };
}

/** Binary AND node. */
export function CondAnd(left, right) {
  return { kind: CondKind.AND, left, right };
}

/** Binary OR node. */
export function CondOr(left, right) {
  return { kind: CondKind.OR, left, right };
}

// ── Output instruction types ─────────────────────────────

export const OutputKind = Object.freeze({
  COIL:           "COIL",
  SET:            "SET",
  RESET:          "RESET",
  KEEP:           "KEEP",
  TIMER_UPDATE:   "TIMER_UPDATE",
  COUNTER_UPDATE: "COUNTER_UPDATE",
  UNSUPPORTED:    "UNSUPPORTED",
});

export function OutputInstr(kind, address, params = {}) {
  return { kind, address, params };
}

// ── Compiled rung ────────────────────────────────────────

export function CompiledRung(number, comment, condition, outputs) {
  return {
    number,           // rung index
    comment,          // user comment string
    condition,        // ConditionNode tree
    outputs,          // OutputInstr[]
    isEmpty: false,
  };
}

export function EmptyRung(number, comment = "") {
  return { number, comment, condition: CondTrue(), outputs: [], isEmpty: true };
}

// ── Scan cycle phases ────────────────────────────────────

export function ReadInputsPhase(reads) {
  return { phase: "READ_INPUTS", reads };
  // reads: [{ address, pin, fn: "digitalRead"|"analogRead" }]
}

export function ExecuteLogicPhase(rungs) {
  return { phase: "EXECUTE_LOGIC", rungs };
  // rungs: CompiledRung[]
}

export function WriteOutputsPhase(writes) {
  return { phase: "WRITE_OUTPUTS", writes };
  // writes: [{ address, pin, fn: "digitalWrite" }]
}

// ── Top-level program ────────────────────────────────────

export function Program(meta, addressTable, scanCycle, diagnostics) {
  return {
    meta,             // { name, description, board, boardLabel, schemaVersion, generatedAt }
    addressTable,     // Map<string, AddressEntry>
    scanCycle,        // { readInputs, executeLogic, writeOutputs }
    diagnostics,      // { warnings: string[], unsupported: string[] }
  };
}
