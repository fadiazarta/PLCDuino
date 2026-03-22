// ═══════════════════════════════════════════════════════════
// PLCDuino Compiler — Ladder → IR Transformation
//
// Walks the ladder project model and produces a structured
// Program IR suitable for code emission.
//
// Pipeline:  project  →  compile()  →  Program
// ═══════════════════════════════════════════════════════════

import {
  AddrType,
  AddressEntry,
  CondFalse,
  CondTrue,
  CondContact,
  CondAnd,
  CondOr,
  OutputInstr,
  OutputKind,
  CompiledRung,
  EmptyRung,
  ReadInputsPhase,
  ExecuteLogicPhase,
  WriteOutputsPhase,
  Program,
} from "@/compiler/compilerIR";
import {
  resolvePin,
  classifyAddress,
  getBoardMeta,
  timerPresetMs,
  counterPresetValue,
} from "@/compiler/runtimeModel";
import { buildRungExecutionModel, extractConditionPaths } from "@/lib/rungExecutionModel";
import { getProjectRuntimeSettings } from "@/lib/runtimeSettings";

// ═══════════════════════════════════════════════════════════
// PUBLIC: compile(project) → Program
// ═══════════════════════════════════════════════════════════

export function compile(project) {
  if (!project || !Array.isArray(project.rungs)) {
    return Program(
      {
        name: "(none)",
        board: "nano",
        boardLabel: "Arduino Nano",
        schemaVersion: 2,
        generatedAt: new Date().toISOString(),
        runtimeSettings: getProjectRuntimeSettings({ boardTarget: "nano" }),
      },
      new Map(),
      { readInputs: ReadInputsPhase([]), executeLogic: ExecuteLogicPhase([]), writeOutputs: WriteOutputsPhase([]) },
      { warnings: ["No project data."], unsupported: [] }
    );
  }

  const board = project.boardTarget || "nano";
  const runtimeSettings = getProjectRuntimeSettings(project);
  const boardMeta = getBoardMeta(board);
  const diagnostics = { warnings: [], unsupported: [] };

  // ── 1. Build address table ───────────────────────────
  const addressTable = buildAddressTable(project, board, diagnostics);

  // ── 2. Compile rungs ─────────────────────────────────
  const compiledRungs = (project.rungs || []).map((rung) =>
    compileRung(rung, addressTable, diagnostics)
  );

  // ── 3. Build scan cycle phases ───────────────────────
  const readInputs = buildReadInputsPhase(addressTable);
  const executeLogic = ExecuteLogicPhase(compiledRungs);
  const writeOutputs = buildWriteOutputsPhase(addressTable);

  const scanCycle = { readInputs, executeLogic, writeOutputs };

  const meta = {
    name: project.name || "Untitled",
    description: project.description || "",
    board,
    boardLabel: boardMeta.label,
    schemaVersion: project.schemaVersion || 2,
    generatedAt: new Date().toISOString(),
    runtimeSettings,
  };

  return Program(meta, addressTable, scanCycle, diagnostics);
}

// ═══════════════════════════════════════════════════════════
// Address Table Builder
// ═══════════════════════════════════════════════════════════

function buildAddressTable(project, board, diagnostics) {
  const table = new Map();

  for (const rung of project.rungs || []) {
    if (!rung.cells) continue;
    for (const el of Object.values(rung.cells)) {
      const addr = (el.address || "").toUpperCase();
      if (!addr || addr.length < 2) continue;

      if (!table.has(addr)) {
        const addrType = classifyAddress(addr);
        if (!addrType) {
          diagnostics.warnings.push(`Unknown address prefix: ${addr}`);
          continue;
        }
        const resolved = resolvePin(addr, board);
        const entry = AddressEntry(addr, addrType, resolved?.pin ?? null);

        // Attach timer/counter params on first encounter
        if (addrType === AddrType.TIMER) {
          entry.timerPresetMs = timerPresetMs(el.params);
          entry.timerParams = { preset: el.params?.preset ?? 10, timeBase: el.params?.timeBase ?? 100 };
        }
        if (addrType === AddrType.COUNTER) {
          entry.counterPreset = counterPresetValue(el.params);
        }

        table.set(addr, entry);
      }

      // Track usage
      const entry = table.get(addr);
      if (!entry.usedInRungs.includes(rung.number)) {
        entry.usedInRungs.push(rung.number);
      }
    }
  }

  // Check pin range warnings
  for (const [addr, entry] of table) {
    if (
      (entry.type === AddrType.DIGITAL_IN || entry.type === AddrType.DIGITAL_OUT || entry.type === AddrType.ANALOG_IN) &&
      entry.pin === null
    ) {
      diagnostics.warnings.push(`${addr}: address exceeds ${board} pin range.`);
    }
  }

  return table;
}

// ═══════════════════════════════════════════════════════════
// Rung Compiler
// ═══════════════════════════════════════════════════════════

function compileRung(rung, addressTable, diagnostics) {
  const cells = rung.cells || {};
  const entries = Object.values(cells).filter((el) => el && el.type);

  if (entries.length === 0) {
    return EmptyRung(rung.number, rung.comment || "");
  }

  // Separate contacts from outputs
  const outputEls = [];

  for (const el of entries) {
    const entry = {
      type: el.type,
      address: (el.address || "").toUpperCase(),
      col: el.col,
      row: el.row,
      params: el.params || {},
    };
    if (el.type !== "NO" && el.type !== "NC") {
      outputEls.push(entry);
    }
  }

  outputEls.sort((a, b) => a.col - b.col);

  // Build condition tree from conductive ladder paths.
  const executionModel = buildRungExecutionModel(rung);
  const { paths, diagnostics: pathDiagnostics } = extractConditionPaths(executionModel);
  const condition = buildConditionTreeFromPaths(paths);
  for (const diag of [...(executionModel.diagnostics || []), ...(pathDiagnostics || [])]) {
    diagnostics.warnings.push(`Rung ${rung.number}: ${diag.message}`);
  }

  // ── Build output instructions ──
  const outputs = outputEls.map((el) => compileOutput(el, addressTable, diagnostics));

  return CompiledRung(rung.number, rung.comment || "", condition, outputs);
}

// ── Condition tree builder ────────────────────────────────

function buildConditionTreeFromPaths(paths) {
  if (!Array.isArray(paths) || paths.length === 0) return CondFalse();
  const pathNodes = paths.map((contactsInPath) => buildPathCondition(contactsInPath));
  return buildOrChain(pathNodes, CondFalse());
}

function buildPathCondition(contactsInPath) {
  if (!Array.isArray(contactsInPath) || contactsInPath.length === 0) return CondTrue();
  let node = contactPathToNode(contactsInPath[0]);
  for (let i = 1; i < contactsInPath.length; i++) {
    node = CondAnd(node, contactPathToNode(contactsInPath[i]));
  }
  return node;
}

function buildOrChain(nodes, whenEmpty = CondTrue()) {
  if (nodes.length === 0) return whenEmpty;
  if (nodes.length === 1) return nodes[0];
  let node = nodes[0];
  for (let i = 1; i < nodes.length; i++) {
    node = CondOr(node, nodes[i]);
  }
  return node;
}

function contactPathToNode(contact) {
  const address = (contact.address || "").toUpperCase();
  const inverted = Boolean(contact.inverted || contact.type === "NC");
  return CondContact(address, inverted);
}

// ── Output instruction compiler ───────────────────────────

function compileOutput(el, addressTable, diagnostics) {
  const addr = el.address;

  switch (el.type) {
    case "COIL":
      return OutputInstr(OutputKind.COIL, addr);
    case "SET":
      return OutputInstr(OutputKind.SET, addr);
    case "RESET":
      return OutputInstr(OutputKind.RESET, addr);
    case "KEEP":
      return OutputInstr(OutputKind.KEEP, addr);
    case "TIMER": {
      const ms = timerPresetMs(el.params);
      return OutputInstr(OutputKind.TIMER_UPDATE, addr, { presetMs: ms });
    }
    case "COUNTER": {
      const pv = counterPresetValue(el.params);
      return OutputInstr(OutputKind.COUNTER_UPDATE, addr, { preset: pv });
    }
    default:
      diagnostics.unsupported.push(`Rung: instruction '${el.type}' at ${addr}`);
      return OutputInstr(OutputKind.UNSUPPORTED, addr, { originalType: el.type });
  }
}

// ═══════════════════════════════════════════════════════════
// Scan Phase Builders
// ═══════════════════════════════════════════════════════════

function buildReadInputsPhase(addressTable) {
  const reads = [];
  for (const [addr, entry] of addressTable) {
    if (entry.type === AddrType.DIGITAL_IN && entry.pin !== null) {
      reads.push({ address: addr, pin: entry.pin, fn: "digitalRead" });
    }
  }
  // Analog inputs
  for (const [addr, entry] of addressTable) {
    if (entry.type === AddrType.ANALOG_IN && entry.pin !== null) {
      reads.push({ address: addr, pin: entry.pin, fn: "analogRead" });
    }
  }
  return ReadInputsPhase(reads);
}

function buildWriteOutputsPhase(addressTable) {
  const writes = [];
  for (const [addr, entry] of addressTable) {
    if (entry.type === AddrType.DIGITAL_OUT && entry.pin !== null) {
      writes.push({ address: addr, pin: entry.pin, fn: "digitalWrite" });
    }
  }
  return WriteOutputsPhase(writes);
}
