import { CondKind, OutputKind, AddrType } from "@/compiler/compilerIR";
import {
  DEFAULT_SCAN_INTERVAL_MS,
  MONITOR_HEARTBEAT_MS,
  MONITOR_MIN_CHANGE_EMIT_MS,
  MONITOR_SERIAL_BAUDRATE,
} from "@/lib/runtimeConfig";

const HR = (ch, n = 56) => ch.repeat(n);
const pad = (n) => (n > 0 ? " ".repeat(n) : " ");
const escC = (s) => (s || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"');

export function emitSketch(program) {
  const { meta, addressTable, scanCycle, diagnostics } = program;
  const date = meta.generatedAt.split("T")[0];
  const hasTimers = hasType(addressTable, AddrType.TIMER);
  const hasCounters = hasType(addressTable, AddrType.COUNTER);
  const hasRuntime = hasTimers || hasCounters;
  const runtimeFeatures = buildRuntimeFeatures(addressTable, meta.runtimeSettings);

  let s = "";
  s += `// ${HR("=")}\n`;
  s += `// PLCDuino Generated Arduino Sketch\n`;
  s += `// Project : ${meta.name}\n`;
  if (meta.description) s += `// Desc    : ${meta.description}\n`;
  s += `// Board   : ${meta.boardLabel}\n`;
  s += `// Date    : ${date}\n`;
  s += `// Schema  : v${meta.schemaVersion}\n`;
  s += `// ${HR("=")}\n`;
  s += `// NOTE: generated file. Verify pin mapping before upload.\n`;

  if (diagnostics.warnings.length > 0) {
    for (const w of diagnostics.warnings) {
      s += `// WARNING: ${w}\n`;
    }
  }
  s += `\n`;

  s += `#include <Arduino.h>\n`;
  s += `#include <string.h>\n`;
  if (runtimeFeatures.watchdog.enabled) {
    s += `#if defined(__AVR__)\n`;
    s += `#include <avr/wdt.h>\n`;
    s += `#endif\n`;
  }
  if (runtimeFeatures.hasRetentive) s += `#include <EEPROM.h>\n`;
  if (hasRuntime) s += `#include \"plcduino_runtime.h\"\n`;
  s += `\n`;

  s += emitPinConstants(addressTable);
  s += emitStateVariables(program, runtimeFeatures);

  s += `// ${HR("-")} Scan Bookkeeping\n`;
  s += `unsigned long _scanCount = 0;\n`;
  s += `unsigned long _now = 0;\n`;
  s += `unsigned long _lastScanAt = 0;\n`;
  s += `unsigned long _monLastEmitAt = 0;\n`;
  s += `unsigned long _monLastChangeEmitAt = 0;\n`;
  s += `uint32_t _monPrevHash = 0;\n`;
  s += `const unsigned long _monHeartbeatMs = ${MONITOR_HEARTBEAT_MS}UL;\n`;
  s += `const unsigned long _monMinChangeEmitMs = ${MONITOR_MIN_CHANGE_EMIT_MS}UL;\n`;
  s += `\n`;

  s += emitRuntimeHelpers(program, runtimeFeatures);

  s += emitSetup(program, runtimeFeatures);
  s += emitLoop(program, runtimeFeatures);

  return s;
}

function emitPinConstants(table) {
  let s = "";
  const digitals = getByType(table, AddrType.DIGITAL_IN);
  const outputs = getByType(table, AddrType.DIGITAL_OUT);
  const analogs = getByType(table, AddrType.ANALOG_IN);

  if (digitals.length + outputs.length + analogs.length === 0) return "";

  s += `// ${HR("-")} Pin Configuration\n`;
  if (digitals.length > 0) {
    s += `// Digital Inputs (X)\n`;
    for (const [addr, e] of digitals) {
      s += `const uint8_t PIN_${addr} = ${e.pin};${pad(20 - addr.length)}// Rungs ${e.usedInRungs.join(", ")}\n`;
    }
  }
  if (outputs.length > 0) {
    s += `// Digital Outputs (Y)\n`;
    for (const [addr, e] of outputs) {
      s += `const uint8_t PIN_${addr} = ${e.pin};${pad(20 - addr.length)}// Rungs ${e.usedInRungs.join(", ")}\n`;
    }
  }
  if (analogs.length > 0) {
    s += `// Analog Inputs (A)\n`;
    for (const [addr, e] of analogs) {
      s += `const uint8_t PIN_${addr} = ${e.pin};${pad(20 - addr.length)}// Rungs ${e.usedInRungs.join(", ")}\n`;
    }
  }
  s += `\n`;
  return s;
}

function emitStateVariables(program, runtimeFeatures) {
  const table = program.addressTable;
  const digitalInputs = getByType(table, AddrType.DIGITAL_IN);
  const digitalOutputs = getByType(table, AddrType.DIGITAL_OUT);
  const relays = getByType(table, AddrType.RELAY);
  const timers = getByType(table, AddrType.TIMER);
  const counters = getByType(table, AddrType.COUNTER);
  const analogs = getByType(table, AddrType.ANALOG_IN);
  const regs = getByType(table, AddrType.REGISTER);
  let s = `// ${HR("-")} State Variables\n`;

  for (const [addr] of digitalInputs) s += `bool ${v(addr)} = false;\n`;
  for (const [addr] of digitalOutputs) s += `bool ${v(addr)} = false;\n`;

  if (relays.length > 0) {
    s += `// Internal Relays (M)\n`;
    for (const [addr] of relays) s += `bool ${v(addr)} = false;\n`;
  }

  if (timers.length > 0) {
    s += `// Timers (TON)\n`;
    for (const [addr, e] of timers) {
      s += `PLCTimer ${v(addr)};  // ${e.timerPresetMs ?? "?"} ms\n`;
    }
  }

  if (counters.length > 0) {
    s += `// Counters (CNT)\n`;
    for (const [addr, e] of counters) {
      s += `PLCCounter ${v(addr)};  // PV=${e.counterPreset ?? "?"}\n`;
    }
  }

  if (analogs.length > 0) {
    s += `// Analog Inputs\n`;
    for (const [addr] of analogs) s += `int ${v(addr)} = 0;\n`;
  }

  if (regs.length > 0) {
    s += `// Data Registers\n`;
    for (const [addr] of regs) s += `int16_t ${v(addr)} = 0;\n`;
  }

  const keepOutputs = collectKeepOutputContexts(program.scanCycle);
  if (keepOutputs.length > 0) {
    s += `// KEEP edge memory\n`;
    for (const ctx of keepOutputs) {
      s += `bool ${keepEdgeVarName(ctx.output, ctx.rungNumber, ctx.outputIndex)} = false;\n`;
    }
  }

  s += `\n// Runtime safety state\n`;
  s += `bool plcReady = false;\n`;
  s += `bool plcFault = false;\n`;
  s += `uint16_t plcFaultCode = 0;\n`;
  s += `char _monRxLine[192] = {0};\n`;
  s += `uint8_t _monRxLen = 0;\n`;

  if (digitalInputs.length > 0) {
    s += `\n// Hardware monitor force state (X only)\n`;
    for (const [addr] of digitalInputs) {
      s += `bool ${forceEnabledVarName(addr)} = false;\n`;
      s += `bool ${forceValueVarName(addr)} = false;\n`;
    }
  }

  if (runtimeFeatures.hasDebounce) {
    s += `\nstruct PLCInputFilter {\n`;
    s += `  bool stable;\n`;
    s += `  bool lastRaw;\n`;
    s += `  unsigned long lastChangeAt;\n`;
    s += `  bool initialized;\n`;
    s += `  unsigned long debounceMs;\n`;
    s += `};\n`;
    for (const [address, debounceMs] of runtimeFeatures.digitalInputDebounceEntries) {
      s += `PLCInputFilter ${debounceVarName(address)} = { false, false, 0UL, false, ${Math.max(0, Math.floor(debounceMs))}UL };\n`;
    }
  }

  if (runtimeFeatures.hasRetentive) {
    s += `\n// Retentive mirror + EEPROM map\n`;
    s += `unsigned long _ret_last_write_at = 0;\n`;
    for (const entry of runtimeFeatures.retentiveEntries) {
      s += `const int ${entry.eepromConst} = ${entry.eepromAddress};\n`;
      s += `${entry.mirrorType} ${entry.mirrorVar} = ${entry.defaultLiteral};\n`;
    }
  }

  s += `\n`;
  return s;
}

function emitSetup(program, runtimeFeatures) {
  const { meta, addressTable } = program;
  const timers = getByType(addressTable, AddrType.TIMER);
  const counters = getByType(addressTable, AddrType.COUNTER);

  let s = `// ${HR("-")}\n`;
  s += `void setup() {\n`;
  s += `  Serial.begin(${MONITOR_SERIAL_BAUDRATE});\n`;
  s += `\n`;

  for (const [addr, e] of getByType(addressTable, AddrType.DIGITAL_IN)) {
    s += `  pinMode(PIN_${addr}, INPUT);${pad(16 - addr.length)}// ${addr} -> ${pinDisplay(e.pin)}\n`;
  }
  for (const [addr, e] of getByType(addressTable, AddrType.DIGITAL_OUT)) {
    s += `  pinMode(PIN_${addr}, OUTPUT);${pad(15 - addr.length)}// ${addr} -> ${pinDisplay(e.pin)}\n`;
    s += `  digitalWrite(PIN_${addr}, LOW);\n`;
  }

  if (timers.length > 0) {
    s += `\n  // Timer presets\n`;
    for (const [addr, e] of timers) {
      s += `  ${v(addr)}.preset = ${e.timerPresetMs ?? 1000};\n`;
    }
  }

  if (counters.length > 0) {
    s += `\n  // Counter presets\n`;
    for (const [addr, e] of counters) {
      s += `  ${v(addr)}.preset = ${e.counterPreset ?? 10};\n`;
    }
  }

  if (runtimeFeatures.hasRetentive) {
    s += `\n  plcLoadRetentive();\n`;
  }

  if (runtimeFeatures.watchdog.enabled) {
    s += `\n  plcInitWatchdog();\n`;
  }

  s += `\n  plcApplySafeOutputs();\n`;
  s += `  plcReady = true;\n`;
  s += `  _now = millis();\n`;
  s += `  plcMonitorHello();\n`;
  s += `  _monPrevHash = plcMonitorStateHash();\n`;
  s += `  plcMonitorSnapshot(_now);\n`;
  s += `  _monLastEmitAt = _now;\n`;
  s += `  _monLastChangeEmitAt = _now;\n`;
  s += `  _lastScanAt = _now;\n`;

  s += `}\n\n`;
  return s;
}

function emitLoop(program, runtimeFeatures) {
  const { addressTable, scanCycle } = program;

  let s = `// ${HR("-")}\n`;
  s += `void loop() {\n`;

  s += `  _now = millis();\n\n`;
  s += `  plcMonitorPollCommands();\n\n`;

  s += `  if (!plcReady || plcFault) {\n`;
  s += `    plcApplySafeOutputs();\n`;
  s += `    plcMonitorMaybeEmit(_now);\n`;
  s += `    return;\n`;
  s += `  }\n\n`;

  s += `  if ((_now - _lastScanAt) < ${DEFAULT_SCAN_INTERVAL_MS}UL) {\n`;
  s += `    plcMonitorMaybeEmit(_now);\n`;
  s += `    return;\n`;
  s += `  }\n\n`;
  s += `  _lastScanAt = _now;\n\n`;

  if (runtimeFeatures.watchdog.enabled) {
    s += `  plcKickWatchdog();\n\n`;
  }

  const reads = scanCycle.readInputs.reads;
  if (reads.length > 0) {
    s += `  // READ INPUTS\n`;
    for (const r of reads) {
      if (r.fn === "digitalRead" && runtimeFeatures.hasDebounce) {
        s += `  ${v(r.address)} = plcFilterInput(${debounceVarName(r.address)}, digitalRead(PIN_${r.address}), _now);\n`;
      } else {
        s += `  ${v(r.address)} = ${r.fn}(PIN_${r.address});\n`;
      }
    }
    for (const r of reads) {
      if (r.fn === "digitalRead") {
        s += `  if (${forceEnabledVarName(r.address)}) ${v(r.address)} = ${forceValueVarName(r.address)};\n`;
      }
    }
    s += `\n`;
  }

  s += `  // LADDER LOGIC\n\n`;
  for (const rung of scanCycle.executeLogic.rungs) {
    s += emitRung(rung);
  }

  const writes = scanCycle.writeOutputs.writes;
  if (writes.length > 0) {
    s += `  // WRITE OUTPUTS\n`;
    for (const w of writes) {
      s += `  ${w.fn}(PIN_${w.address}, ${v(w.address)});\n`;
    }
    s += `\n`;
  }

  if (runtimeFeatures.hasRetentive) {
    s += `  plcPersistRetentive(_now);\n\n`;
  }

  s += `  _scanCount++;\n`;
  s += `  plcMonitorMaybeEmit(_now);\n`;
  s += `}\n`;

  return s;
}

function emitRuntimeHelpers(program, runtimeFeatures) {
  const meta = program.meta;
  const inputs = getByType(program.addressTable, AddrType.DIGITAL_IN);
  const outputs = getByType(program.addressTable, AddrType.DIGITAL_OUT);
  const relays = getByType(program.addressTable, AddrType.RELAY);
  const timers = getByType(program.addressTable, AddrType.TIMER);
  const counters = getByType(program.addressTable, AddrType.COUNTER);
  let s = `// ${HR("-")} Runtime Helpers\n`;

  s += `void plcApplySafeOutputs() {\n`;
  if (outputs.length === 0) {
    s += `  // No hardware outputs in this project.\n`;
  } else {
    for (const [address] of outputs) {
      s += `  digitalWrite(PIN_${address}, LOW);\n`;
      s += `  ${v(address)} = false;\n`;
    }
  }
  s += `}\n\n`;

  if (runtimeFeatures.hasDebounce) {
    s += `bool plcFilterInput(PLCInputFilter &f, bool raw, unsigned long now) {\n`;
    s += `  if (!f.initialized) {\n`;
    s += `    f.stable = raw;\n`;
    s += `    f.lastRaw = raw;\n`;
    s += `    f.lastChangeAt = now;\n`;
    s += `    f.initialized = true;\n`;
    s += `    return f.stable;\n`;
    s += `  }\n`;
    s += `  if (raw != f.lastRaw) {\n`;
    s += `    f.lastRaw = raw;\n`;
    s += `    f.lastChangeAt = now;\n`;
    s += `  }\n`;
    s += `  if (f.debounceMs == 0UL) {\n`;
    s += `    f.stable = raw;\n`;
    s += `    return f.stable;\n`;
    s += `  }\n`;
    s += `  if (raw != f.stable && (now - f.lastChangeAt) >= f.debounceMs) {\n`;
    s += `    f.stable = raw;\n`;
    s += `  }\n`;
    s += `  return f.stable;\n`;
    s += `}\n\n`;
  }

  if (runtimeFeatures.watchdog.enabled) {
    s += `void plcInitWatchdog() {\n`;
    s += `#if defined(__AVR__)\n`;
    s += `  wdt_enable(${runtimeFeatures.watchdog.macro});\n`;
    s += `  wdt_reset();\n`;
    s += `#endif\n`;
    s += `}\n\n`;

    s += `void plcKickWatchdog() {\n`;
    s += `#if defined(__AVR__)\n`;
    s += `  wdt_reset();\n`;
    s += `#endif\n`;
    s += `}\n\n`;
  }

  if (runtimeFeatures.hasRetentive) {
    s += `void plcLoadRetentive() {\n`;
    for (const entry of runtimeFeatures.retentiveEntries) {
      if (entry.kind === "relay") {
        s += `  EEPROM.get(${entry.eepromConst}, ${v(entry.address)});\n`;
        s += `  ${entry.mirrorVar} = ${v(entry.address)};\n`;
      } else if (entry.kind === "counter") {
        s += `  int16_t _loaded_${v(entry.address)} = 0;\n`;
        s += `  EEPROM.get(${entry.eepromConst}, _loaded_${v(entry.address)});\n`;
        s += `  ${v(entry.address)}.value = _loaded_${v(entry.address)};\n`;
        s += `  ${v(entry.address)}.done = ${v(entry.address)}.value >= ${v(entry.address)}.preset;\n`;
        s += `  ${v(entry.address)}.prevInput = false;\n`;
        s += `  ${entry.mirrorVar} = _loaded_${v(entry.address)};\n`;
      }
    }
    s += `}\n\n`;

    s += `void plcPersistRetentive(unsigned long now) {\n`;
    s += `  if ((now - _ret_last_write_at) < ${runtimeFeatures.retentiveWriteThrottleMs}UL) return;\n`;
    s += `  bool changed = false;\n`;
    for (const entry of runtimeFeatures.retentiveEntries) {
      if (entry.kind === "relay") {
        s += `  if (${v(entry.address)} != ${entry.mirrorVar}) {\n`;
        s += `    EEPROM.put(${entry.eepromConst}, ${v(entry.address)});\n`;
        s += `    ${entry.mirrorVar} = ${v(entry.address)};\n`;
        s += `    changed = true;\n`;
        s += `  }\n`;
      } else if (entry.kind === "counter") {
        s += `  int16_t _curr_${v(entry.address)} = (int16_t)${v(entry.address)}.value;\n`;
        s += `  if (_curr_${v(entry.address)} != ${entry.mirrorVar}) {\n`;
        s += `    EEPROM.put(${entry.eepromConst}, _curr_${v(entry.address)});\n`;
        s += `    ${entry.mirrorVar} = _curr_${v(entry.address)};\n`;
        s += `    changed = true;\n`;
        s += `  }\n`;
      }
    }
    s += `  if (changed) _ret_last_write_at = now;\n`;
    s += `}\n\n`;
  }

  s += `bool plcJsonHasToken(const char* line, const char* token) {\n`;
  s += `  if (!line || !token) return false;\n`;
  s += `  return strstr(line, token) != nullptr;\n`;
  s += `}\n\n`;

  s += `bool plcJsonReadString(const char* line, const char* key, char* out, size_t outSize) {\n`;
  s += `  if (!line || !key || !out || outSize < 2) return false;\n`;
  s += `  char pattern[32];\n`;
  s += `  snprintf(pattern, sizeof(pattern), "\\\"%s\\\":\\\"", key);\n`;
  s += `  const char* start = strstr(line, pattern);\n`;
  s += `  if (!start) return false;\n`;
  s += `  start += strlen(pattern);\n`;
  s += `  const char* end = strchr(start, '\\\"');\n`;
  s += `  if (!end || end <= start) return false;\n`;
  s += `  size_t len = (size_t)(end - start);\n`;
  s += `  if (len >= outSize) len = outSize - 1;\n`;
  s += `  memcpy(out, start, len);\n`;
  s += `  out[len] = '\\0';\n`;
  s += `  return true;\n`;
  s += `}\n\n`;

  s += `bool plcJsonReadBool(const char* line, const char* key, bool &out) {\n`;
  s += `  if (!line || !key) return false;\n`;
  s += `  char pattern[32];\n`;
  s += `  snprintf(pattern, sizeof(pattern), "\\\"%s\\\":", key);\n`;
  s += `  const char* start = strstr(line, pattern);\n`;
  s += `  if (!start) return false;\n`;
  s += `  start += strlen(pattern);\n`;
  s += `  while (*start == ' ' || *start == '\\t') start++;\n`;
  s += `  if (strncmp(start, "true", 4) == 0) { out = true; return true; }\n`;
  s += `  if (strncmp(start, "false", 5) == 0) { out = false; return true; }\n`;
  s += `  return false;\n`;
  s += `}\n\n`;

  s += `void plcMonitorEmitAck(const char* reqId, const char* cmd, const char* target, bool ok, const char* errorCode) {\n`;
  s += `  Serial.print(F("{\\\"proto\\\":\\\"plcduino-monitor\\\",\\\"version\\\":1,\\\"type\\\":\\\"ack\\\",\\\"req_id\\\":\\\""));\n`;
  s += `  Serial.print(reqId && reqId[0] ? reqId : "na");\n`;
  s += `  Serial.print(F("\\\",\\\"cmd\\\":\\\""));\n`;
  s += `  Serial.print(cmd && cmd[0] ? cmd : "unknown");\n`;
  s += `  Serial.print(F("\\\",\\\"target\\\":\\\""));\n`;
  s += `  Serial.print(target && target[0] ? target : "");\n`;
  s += `  Serial.print(F("\\\",\\\"ok\\\":"));\n`;
  s += `  Serial.print(ok ? F("true") : F("false"));\n`;
  s += `  Serial.print(F(",\\\"error\\\":\\\""));\n`;
  s += `  Serial.print(errorCode && errorCode[0] ? errorCode : "");\n`;
  s += `  Serial.println(F("\\\"}"));\n`;
  s += `}\n\n`;

  s += `bool plcForceSetX(const char* target, bool value) {\n`;
  if (inputs.length > 0) {
    for (const [address] of inputs) {
      s += `  if (strcmp(target, "${address}") == 0) {\n`;
      s += `    ${forceEnabledVarName(address)} = true;\n`;
      s += `    ${forceValueVarName(address)} = value;\n`;
      s += `    return true;\n`;
      s += `  }\n`;
    }
  }
  s += `  return false;\n`;
  s += `}\n\n`;

  s += `bool plcForceReleaseX(const char* target) {\n`;
  if (inputs.length > 0) {
    for (const [address] of inputs) {
      s += `  if (strcmp(target, "${address}") == 0) {\n`;
      s += `    ${forceEnabledVarName(address)} = false;\n`;
      s += `    return true;\n`;
      s += `  }\n`;
    }
  }
  s += `  return false;\n`;
  s += `}\n\n`;

  s += `void plcForceReleaseAllX() {\n`;
  if (inputs.length > 0) {
    for (const [address] of inputs) {
      s += `  ${forceEnabledVarName(address)} = false;\n`;
    }
  } else {
    s += `  // No digital inputs available for force release.\n`;
  }
  s += `}\n\n`;

  s += `void plcMonitorHandleCommandLine(const char* line) {\n`;
  s += `  if (!line || !line[0]) return;\n`;
  s += `  if (!plcJsonHasToken(line, "\\\"proto\\\":\\\"plcduino-monitor\\\"")) return;\n`;
  s += `  if (!plcJsonHasToken(line, "\\\"version\\\":1")) return;\n`;
  s += `  if (!plcJsonHasToken(line, "\\\"type\\\":\\\"command\\\"")) return;\n`;
  s += `\n`;
  s += `  char reqId[48] = {0};\n`;
  s += `  char cmd[24] = {0};\n`;
  s += `  char target[16] = {0};\n`;
  s += `  bool value = false;\n`;
  s += `\n`;
  s += `  plcJsonReadString(line, "req_id", reqId, sizeof(reqId));\n`;
  s += `  if (!plcJsonReadString(line, "cmd", cmd, sizeof(cmd))) {\n`;
  s += `    plcMonitorEmitAck(reqId, "", "", false, "missing_cmd");\n`;
  s += `    return;\n`;
  s += `  }\n`;
  s += `\n`;
  s += `  if (strcmp(cmd, "force_set") == 0) {\n`;
  s += `    if (!plcJsonReadString(line, "target", target, sizeof(target))) {\n`;
  s += `      plcMonitorEmitAck(reqId, cmd, "", false, "missing_target");\n`;
  s += `      return;\n`;
  s += `    }\n`;
  s += `    if (!plcJsonReadBool(line, "value", value)) {\n`;
  s += `      plcMonitorEmitAck(reqId, cmd, target, false, "missing_value");\n`;
  s += `      return;\n`;
  s += `    }\n`;
  s += `    bool ok = plcForceSetX(target, value);\n`;
  s += `    plcMonitorEmitAck(reqId, cmd, target, ok, ok ? "" : "invalid_target");\n`;
  s += `    return;\n`;
  s += `  }\n`;
  s += `\n`;
  s += `  if (strcmp(cmd, "force_release") == 0) {\n`;
  s += `    if (!plcJsonReadString(line, "target", target, sizeof(target))) {\n`;
  s += `      plcMonitorEmitAck(reqId, cmd, "", false, "missing_target");\n`;
  s += `      return;\n`;
  s += `    }\n`;
  s += `    bool ok = plcForceReleaseX(target);\n`;
  s += `    plcMonitorEmitAck(reqId, cmd, target, ok, ok ? "" : "invalid_target");\n`;
  s += `    return;\n`;
  s += `  }\n`;
  s += `\n`;
  s += `  if (strcmp(cmd, "force_release_all") == 0) {\n`;
  s += `    plcForceReleaseAllX();\n`;
  s += `    plcMonitorEmitAck(reqId, cmd, "", true, "");\n`;
  s += `    return;\n`;
  s += `  }\n`;
  s += `\n`;
  s += `  plcMonitorEmitAck(reqId, cmd, target, false, "unsupported_cmd");\n`;
  s += `}\n\n`;

  s += `void plcMonitorPollCommands() {\n`;
  s += `  while (Serial.available() > 0) {\n`;
  s += `    char c = (char)Serial.read();\n`;
  s += `    if (c == '\\r') continue;\n`;
  s += `    if (c == '\\n') {\n`;
  s += `      _monRxLine[_monRxLen] = '\\0';\n`;
  s += `      if (_monRxLen > 0) {\n`;
  s += `        plcMonitorHandleCommandLine(_monRxLine);\n`;
  s += `      }\n`;
  s += `      _monRxLen = 0;\n`;
  s += `      continue;\n`;
  s += `    }\n`;
  s += `    if (_monRxLen < sizeof(_monRxLine) - 1) {\n`;
  s += `      _monRxLine[_monRxLen++] = c;\n`;
  s += `    } else {\n`;
  s += `      _monRxLen = 0;\n`;
  s += `    }\n`;
  s += `  }\n`;
  s += `}\n\n`;

  s += `uint32_t plcMonitorHashMix(uint32_t hash, uint32_t value) {\n`;
  s += `  return (hash ^ value) * 16777619UL;\n`;
  s += `}\n\n`;

  s += `uint32_t plcMonitorStateHash() {\n`;
  s += `  uint32_t h = 2166136261UL;\n`;
  for (const [address] of inputs) {
    s += `  h = plcMonitorHashMix(h, ${v(address)} ? 1UL : 0UL);\n`;
    s += `  h = plcMonitorHashMix(h, ${forceEnabledVarName(address)} ? 1UL : 0UL);\n`;
    s += `  h = plcMonitorHashMix(h, ${forceValueVarName(address)} ? 1UL : 0UL);\n`;
  }
  for (const [address] of outputs) {
    s += `  h = plcMonitorHashMix(h, ${v(address)} ? 1UL : 0UL);\n`;
  }
  for (const [address] of relays) {
    s += `  h = plcMonitorHashMix(h, ${v(address)} ? 1UL : 0UL);\n`;
  }
  for (const [address] of timers) {
    s += `  h = plcMonitorHashMix(h, (uint32_t)${v(address)}.elapsed);\n`;
    s += `  h = plcMonitorHashMix(h, (uint32_t)${v(address)}.preset);\n`;
    s += `  h = plcMonitorHashMix(h, ${v(address)}.done ? 1UL : 0UL);\n`;
    s += `  h = plcMonitorHashMix(h, ${v(address)}.running ? 1UL : 0UL);\n`;
  }
  for (const [address] of counters) {
    s += `  h = plcMonitorHashMix(h, (uint32_t)${v(address)}.value);\n`;
    s += `  h = plcMonitorHashMix(h, (uint32_t)${v(address)}.preset);\n`;
    s += `  h = plcMonitorHashMix(h, ${v(address)}.done ? 1UL : 0UL);\n`;
  }
  s += `  h = plcMonitorHashMix(h, plcFault ? 1UL : 0UL);\n`;
  s += `  h = plcMonitorHashMix(h, (uint32_t)plcFaultCode);\n`;
  s += `  return h;\n`;
  s += `}\n\n`;

  s += `void plcMonitorHello() {\n`;
  s += `  Serial.print(F("{\\\"proto\\\":\\\"plcduino-monitor\\\",\\\"version\\\":1,\\\"type\\\":\\\"hello\\\",\\\"project\\\":\\\"${escC(meta.name)}\\\",\\\"board\\\":\\\"${escC(meta.boardLabel)}\\\",\\\"scan_interval_ms\\\":"));\n`;
  s += `  Serial.print((unsigned long)${DEFAULT_SCAN_INTERVAL_MS});\n`;
  s += `  Serial.print(F(",\\\"caps\\\":{\\\"force_x\\\":"));\n`;
  s += `  Serial.print(${inputs.length > 0 ? 'F("true")' : 'F("false")'});\n`;
  s += `  Serial.println(F("}}"));\n`;
  s += `}\n\n`;

  s += `void plcMonitorSnapshot(unsigned long now) {\n`;
  s += `  Serial.print(F("{\\\"proto\\\":\\\"plcduino-monitor\\\",\\\"version\\\":1,\\\"type\\\":\\\"snapshot\\\",\\\"scan\\\":"));\n`;
  s += `  Serial.print(_scanCount);\n`;
  s += `  Serial.print(F(",\\\"ts_ms\\\":"));\n`;
  s += `  Serial.print(now);\n`;

  s += `  Serial.print(F(",\\\"x\\\":{"));\n`;
  inputs.forEach(([address], idx) => {
    const prefix = idx === 0 ? "" : ",";
    s += `  Serial.print(F("${prefix}\\\"${address}\\\":"));\n`;
    s += `  Serial.print(${v(address)} ? F("true") : F("false"));\n`;
  });
  s += `  Serial.print(F("}"));\n`;

  s += `  Serial.print(F(",\\\"y\\\":{"));\n`;
  outputs.forEach(([address], idx) => {
    const prefix = idx === 0 ? "" : ",";
    s += `  Serial.print(F("${prefix}\\\"${address}\\\":"));\n`;
    s += `  Serial.print(${v(address)} ? F("true") : F("false"));\n`;
  });
  s += `  Serial.print(F("}"));\n`;

  s += `  Serial.print(F(",\\\"m\\\":{"));\n`;
  relays.forEach(([address], idx) => {
    const prefix = idx === 0 ? "" : ",";
    s += `  Serial.print(F("${prefix}\\\"${address}\\\":"));\n`;
    s += `  Serial.print(${v(address)} ? F("true") : F("false"));\n`;
  });
  s += `  Serial.print(F("}"));\n`;

  s += `  Serial.print(F(",\\\"t\\\":{"));\n`;
  timers.forEach(([address], idx) => {
    const prefix = idx === 0 ? "" : ",";
    s += `  Serial.print(F("${prefix}\\\"${address}\\\":{\\\"value\\\":"));\n`;
    s += `  Serial.print((unsigned long)${v(address)}.elapsed);\n`;
    s += `  Serial.print(F(",\\\"preset\\\":"));\n`;
    s += `  Serial.print((unsigned long)${v(address)}.preset);\n`;
    s += `  Serial.print(F(",\\\"done\\\":"));\n`;
    s += `  Serial.print(${v(address)}.done ? F("true") : F("false"));\n`;
    s += `  Serial.print(F(",\\\"running\\\":"));\n`;
    s += `  Serial.print(${v(address)}.running ? F("true") : F("false"));\n`;
    s += `  Serial.print(F("}"));\n`;
  });
  s += `  Serial.print(F("}"));\n`;

  s += `  Serial.print(F(",\\\"c\\\":{"));\n`;
  counters.forEach(([address], idx) => {
    const prefix = idx === 0 ? "" : ",";
    s += `  Serial.print(F("${prefix}\\\"${address}\\\":{\\\"value\\\":"));\n`;
    s += `  Serial.print((long)${v(address)}.value);\n`;
    s += `  Serial.print(F(",\\\"preset\\\":"));\n`;
    s += `  Serial.print((long)${v(address)}.preset);\n`;
    s += `  Serial.print(F(",\\\"done\\\":"));\n`;
    s += `  Serial.print(${v(address)}.done ? F("true") : F("false"));\n`;
    s += `  Serial.print(F("}"));\n`;
  });
  s += `  Serial.print(F("}"));\n`;

  s += `  Serial.print(F(",\\\"forced\\\":{\\\"x\\\":{"));\n`;
  if (inputs.length > 0) {
    s += `  bool _forcedFirst = true;\n`;
    inputs.forEach(([address]) => {
      s += `  if (${forceEnabledVarName(address)}) {\n`;
      s += `    if (!_forcedFirst) Serial.print(F(","));\n`;
      s += `    Serial.print(F("\\\"${address}\\\":true"));\n`;
      s += `    _forcedFirst = false;\n`;
      s += `  }\n`;
    });
  }
  s += `  Serial.print(F("}}"));\n`;

  s += `  Serial.print(F(",\\\"fault\\\":{\\\"active\\\":"));\n`;
  s += `  Serial.print(plcFault ? F("true") : F("false"));\n`;
  s += `  Serial.print(F(",\\\"code\\\":"));\n`;
  s += `  Serial.print((unsigned long)plcFaultCode);\n`;
  s += `  Serial.println(F("}}"));\n`;
  s += `}\n\n`;

  s += `void plcMonitorMaybeEmit(unsigned long now) {\n`;
  s += `  uint32_t nextHash = plcMonitorStateHash();\n`;
  s += `  bool heartbeatDue = (now - _monLastEmitAt) >= _monHeartbeatMs;\n`;
  s += `  bool changed = nextHash != _monPrevHash;\n`;
  s += `  bool minChangeElapsed = (now - _monLastChangeEmitAt) >= _monMinChangeEmitMs;\n`;
  s += `  if (heartbeatDue || (changed && minChangeElapsed)) {\n`;
  s += `    plcMonitorSnapshot(now);\n`;
  s += `    _monPrevHash = nextHash;\n`;
  s += `    _monLastEmitAt = now;\n`;
  s += `    if (changed) _monLastChangeEmitAt = now;\n`;
  s += `  }\n`;
  s += `}\n\n`;

  return s;
}

function emitRung(rung) {
  let s = "";

  s += `  // Rung ${String(rung.number).padStart(3, "0")}`;
  if (rung.comment) s += `: ${rung.comment}`;
  s += `\n`;

  if (rung.isEmpty) {
    s += `  // (empty)\n\n`;
    return s;
  }

  s += emitAsciiDiagram(rung);

  const condExpr = emitCondition(rung.condition);
  for (let outputIndex = 0; outputIndex < rung.outputs.length; outputIndex++) {
    const out = rung.outputs[outputIndex];
    s += emitOutputInstruction(out, condExpr, rung.number, outputIndex);
  }

  s += `\n`;
  return s;
}

function emitCondition(node) {
  switch (node.kind) {
    case CondKind.FALSE:
      return "false";
    case CondKind.TRUE:
      return "true";
    case CondKind.CONTACT:
      return emitContactExpr(node);
    case CondKind.AND: {
      const l = emitCondition(node.left);
      const r = emitCondition(node.right);
      return `${wrapIfOr(node.left, l)} && ${wrapIfOr(node.right, r)}`;
    }
    case CondKind.OR: {
      const l = emitCondition(node.left);
      const r = emitCondition(node.right);
      return `${l} || ${r}`;
    }
    default:
      return "false";
  }
}

function wrapIfOr(node, expr) {
  return node.kind === CondKind.OR ? `(${expr})` : expr;
}

function emitContactExpr(node) {
  const addr = node.address;
  const prefix = addr.charAt(0);

  if (prefix === "T" || prefix === "C") {
    const base = v(addr);
    return node.inverted ? `!${base}.done` : `${base}.done`;
  }

  const varName = v(addr);
  return node.inverted ? `!${varName}` : varName;
}

function emitOutputInstruction(out, condExpr, rungNumber, outputIndex) {
  const addr = v(out.address);

  switch (out.kind) {
    case OutputKind.COIL:
      return `  ${addr} = ${condExpr};\n`;
    case OutputKind.SET:
      return `  if (${condExpr}) ${addr} = true;\n`;
    case OutputKind.RESET:
      return `  if (${condExpr}) ${addr} = false;\n`;
    case OutputKind.KEEP:
      return emitKeepInstruction(out, condExpr, addr, rungNumber, outputIndex);
    case OutputKind.TIMER_UPDATE:
      return `  ${addr}.update(${condExpr}, _now);\n`;
    case OutputKind.COUNTER_UPDATE:
      return `  ${addr}.update(${condExpr});\n`;
    case OutputKind.UNSUPPORTED:
      return `  // Unsupported instruction '${out.params.originalType}' at ${out.address}\n`;
    default:
      return `  // Unknown output kind: ${out.kind}\n`;
  }
}

function emitKeepInstruction(out, condExpr, addrVar, rungNumber, outputIndex) {
  const prevVar = keepEdgeVarName(out, rungNumber, outputIndex);
  return (
    `  if (${condExpr} && !${prevVar}) ${addrVar} = !${addrVar};\n` +
    `  ${prevVar} = ${condExpr};\n`
  );
}

function emitAsciiDiagram(rung) {
  const { condition, outputs } = rung;
  const contacts = [];
  collectContacts(condition, contacts);

  if (contacts.length === 0 && outputs.length === 0) return "";

  const outSyms = outputs
    .map((o) => {
      switch (o.kind) {
        case OutputKind.COIL:
          return `( ${o.address} )`;
        case OutputKind.SET:
          return `[S ${o.address}]`;
        case OutputKind.RESET:
          return `[R ${o.address}]`;
        case OutputKind.KEEP:
          return `[K ${o.address}]`;
        case OutputKind.TIMER_UPDATE:
          return `[TON ${o.address}]`;
        case OutputKind.COUNTER_UPDATE:
          return `[CNT ${o.address}]`;
        default:
          return `(${o.address})`;
      }
    })
    .join(" ");

  const condStr = contacts
    .map((c) => (c.inverted ? `|/${c.address}|` : `|${c.address}|`))
    .join("--");

  let s = `  //   ${condStr}--${outSyms}\n`;
  if (hasOrNode(condition)) {
    s += `  //   (parallel branch / OR path)\n`;
  }
  return s;
}

function collectContacts(node, out) {
  if (!node) return;
  if (node.kind === CondKind.CONTACT) {
    out.push(node);
    return;
  }
  if (node.left) collectContacts(node.left, out);
  if (node.right) collectContacts(node.right, out);
}

function hasOrNode(node) {
  if (!node) return false;
  if (node.kind === CondKind.OR) return true;
  return hasOrNode(node.left) || hasOrNode(node.right);
}

export function emitRuntimeHeader(program) {
  const { addressTable } = program;
  const hasTimers = hasType(addressTable, AddrType.TIMER);
  const hasCounters = hasType(addressTable, AddrType.COUNTER);

  let s = "";
  s += `// ${HR("=")}\n`;
  s += `// plcduino_runtime.h\n`;
  s += `// PLCDuino Runtime (Timer/Counter)\n`;
  s += `// ${HR("=")}\n\n`;
  s += `#ifndef PLCDUINO_RUNTIME_H\n`;
  s += `#define PLCDUINO_RUNTIME_H\n\n`;
  s += `#include <Arduino.h>\n\n`;

  if (hasTimers) {
    s += `struct PLCTimer {\n`;
    s += `  unsigned long preset;\n`;
    s += `  unsigned long elapsed;\n`;
    s += `  unsigned long startTime;\n`;
    s += `  bool running;\n`;
    s += `  bool done;\n\n`;
    s += `  PLCTimer() : preset(0), elapsed(0), startTime(0), running(false), done(false) {}\n\n`;
    s += `  void update(bool enable, unsigned long now) {\n`;
    s += `    if (enable) {\n`;
    s += `      if (!running) { startTime = now; running = true; }\n`;
    s += `      elapsed = now - startTime;\n`;
    s += `      if (elapsed >= preset) { done = true; elapsed = preset; }\n`;
    s += `    } else {\n`;
    s += `      running = false; elapsed = 0; done = false;\n`;
    s += `    }\n`;
    s += `  }\n\n`;
    s += `  void reset() { elapsed = 0; running = false; done = false; }\n`;
    s += `};\n\n`;
  }

  if (hasCounters) {
    s += `struct PLCCounter {\n`;
    s += `  int value;\n`;
    s += `  int preset;\n`;
    s += `  bool done;\n`;
    s += `  bool prevInput;\n\n`;
    s += `  PLCCounter() : value(0), preset(0), done(false), prevInput(false) {}\n\n`;
    s += `  void update(bool input) {\n`;
    s += `    if (input && !prevInput) {\n`;
    s += `      value++;\n`;
    s += `      if (value >= preset) done = true;\n`;
    s += `    }\n`;
    s += `    prevInput = input;\n`;
    s += `  }\n\n`;
    s += `  void reset() { value = 0; done = false; }\n`;
    s += `};\n\n`;
  }

  if (!hasTimers && !hasCounters) {
    s += `// No timers/counters in this project.\n\n`;
  }

  s += `#endif // PLCDUINO_RUNTIME_H\n`;
  return s;
}

export function emitDiagnostics(program) {
  const { meta, addressTable, scanCycle, diagnostics } = program;

  let s = "";
  s += `PLCDuino Compiler Output - Diagnostics\n`;
  s += `${HR("-", 50)}\n\n`;

  s += `BOARD: ${meta.boardLabel}\n`;
  s += `SCAN INTERVAL: ${DEFAULT_SCAN_INTERVAL_MS}ms\n\n`;

  const types = [
    [AddrType.DIGITAL_IN, "Digital Inputs (X)"],
    [AddrType.DIGITAL_OUT, "Digital Outputs (Y)"],
    [AddrType.ANALOG_IN, "Analog Inputs (A)"],
    [AddrType.RELAY, "Internal Relays (M)"],
    [AddrType.TIMER, "Timers (T)"],
    [AddrType.COUNTER, "Counters (C)"],
    [AddrType.REGISTER, "Data Registers (D)"],
  ];

  s += `ADDRESS TABLE\n`;
  for (const [type, label] of types) {
    const entries = getByType(addressTable, type);
    s += `  ${label}: ${entries.length} used`;
    if (entries.length > 0) {
      s += ` [${entries.map(([a]) => a).join(", ")}]`;
    }
    s += `\n`;
  }
  s += `\n`;

  const allReads = scanCycle.readInputs.reads;
  const allWrites = scanCycle.writeOutputs.writes;
  const allRungs = scanCycle.executeLogic.rungs;

  s += `SCAN CYCLE\n`;
  s += `  1. Read Inputs   (${allReads.length} reads)\n`;
  s += `  2. Execute Logic (${allRungs.length} rungs)\n`;
  s += `  3. Write Outputs (${allWrites.length} writes)\n`;
  s += `  4. Scan Scheduler (${DEFAULT_SCAN_INTERVAL_MS}ms)\n\n`;

  if (diagnostics.warnings.length > 0) {
    s += `WARNINGS\n`;
    for (const w of diagnostics.warnings) s += `  - ${w}\n`;
    s += `\n`;
  }
  if (diagnostics.unsupported.length > 0) {
    s += `UNSUPPORTED\n`;
    for (const u of diagnostics.unsupported) s += `  - ${u}\n`;
    s += `\n`;
  }

  return s;
}

function buildRuntimeFeatures(addressTable, runtimeSettings) {
  const settings = {
    watchdog: runtimeSettings?.watchdog || {},
    inputFilter: runtimeSettings?.inputFilter || {},
    retentive: runtimeSettings?.retentive || {},
  };
  const digitalInputs = getByType(addressTable, AddrType.DIGITAL_IN).map(([address]) => address);
  const debounceEntries = digitalInputs.map((address) => {
    const ms = debounceMsForAddress(address, settings.inputFilter);
    return [address, ms];
  });
  const hasDebounce = debounceEntries.some(([, ms]) => ms > 0);
  const retentiveEntries = buildRetentiveEntries(addressTable, settings.retentive);
  const watchdogTimeoutMs = normalizeMs(settings.watchdog.timeoutMs, 1000, 250);
  const watchdogEnabled = !!settings.watchdog.enabled;
  const retentiveWriteThrottleMs = normalizeMs(settings.retentive.writeThrottleMs, 2000, 200);

  return {
    hasDebounce,
    digitalInputDebounceEntries: debounceEntries,
    hasRetentive: retentiveEntries.length > 0,
    retentiveEntries,
    retentiveWriteThrottleMs,
    needsNow: hasDebounce || retentiveEntries.length > 0 || watchdogEnabled,
    watchdog: {
      enabled: watchdogEnabled,
      timeoutMs: watchdogTimeoutMs,
      macro: watchdogTimeoutMacro(watchdogTimeoutMs),
    },
  };
}

function normalizeMs(rawValue, fallback, minValue = 0) {
  const num = Number(rawValue);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(minValue, Math.floor(num));
}

function debounceMsForAddress(address, inputFilter) {
  const key = String(address || "").toUpperCase();
  const defaultMs = normalizeMs(inputFilter?.defaultDebounceMs, 0, 0);
  const overrideMs = inputFilter?.overrides?.[key];
  if (overrideMs === undefined || overrideMs === null) return defaultMs;
  return normalizeMs(overrideMs, defaultMs, 0);
}

function buildRetentiveEntries(addressTable, retentive) {
  if (!retentive?.enabled) return [];
  const entries = [];
  let eepromAddress = 0;

  const relayEntries = getByType(addressTable, AddrType.RELAY);
  for (const [address] of relayEntries) {
    if (!isAddressInRange(address, "M", retentive.mRanges || [])) continue;
    entries.push({
      kind: "relay",
      address,
      eepromConst: `EEPROM_RET_${address}`,
      eepromAddress,
      mirrorVar: `_ret_last_${v(address)}`,
      mirrorType: "bool",
      defaultLiteral: "false",
      sizeBytes: 1,
    });
    eepromAddress += 1;
  }

  const counterEntries = getByType(addressTable, AddrType.COUNTER);
  for (const [address] of counterEntries) {
    if (!isAddressInRange(address, "C", retentive.cRanges || [])) continue;
    entries.push({
      kind: "counter",
      address,
      eepromConst: `EEPROM_RET_${address}`,
      eepromAddress,
      mirrorVar: `_ret_last_${v(address)}`,
      mirrorType: "int16_t",
      defaultLiteral: "0",
      sizeBytes: 2,
    });
    eepromAddress += 2;
  }

  return entries;
}

function isAddressInRange(address, prefix, ranges) {
  const idx = parseAddressIndex(address, prefix);
  if (!Number.isInteger(idx)) return false;
  for (const range of ranges || []) {
    const start = Number(range?.start);
    const end = Number(range?.end);
    if (!Number.isInteger(start) || !Number.isInteger(end)) continue;
    if (idx >= start && idx <= end) return true;
  }
  return false;
}

function parseAddressIndex(address, prefix) {
  const match = String(address || "").toUpperCase().match(new RegExp(`^${prefix}(\\d+)$`));
  if (!match) return null;
  return Number.parseInt(match[1], 10);
}

function debounceVarName(address) {
  return `_flt_${v(address)}`;
}

function watchdogTimeoutMacro(timeoutMs) {
  if (timeoutMs <= 15) return "WDTO_15MS";
  if (timeoutMs <= 30) return "WDTO_30MS";
  if (timeoutMs <= 60) return "WDTO_60MS";
  if (timeoutMs <= 120) return "WDTO_120MS";
  if (timeoutMs <= 250) return "WDTO_250MS";
  if (timeoutMs <= 500) return "WDTO_500MS";
  if (timeoutMs <= 1000) return "WDTO_1S";
  if (timeoutMs <= 2000) return "WDTO_2S";
  if (timeoutMs <= 4000) return "WDTO_4S";
  return "WDTO_8S";
}

function collectKeepOutputContexts(scanCycle) {
  const out = [];
  const rungs = scanCycle?.executeLogic?.rungs || [];
  for (const rung of rungs) {
    (rung.outputs || []).forEach((output, outputIndex) => {
      if (output.kind !== OutputKind.KEEP) return;
      out.push({ output, outputIndex, rungNumber: rung.number });
    });
  }
  return out;
}

function keepEdgeVarName(output, rungNumber, outputIndex) {
  const safeAddr = String(output?.address || "k0").toLowerCase().replace(/[^a-z0-9_]/g, "_");
  return `_keep_prev_${safeAddr}_r${rungNumber}_o${outputIndex}`;
}

function forceEnabledVarName(address) {
  return `_force_${v(address)}_enabled`;
}

function forceValueVarName(address) {
  return `_force_${v(address)}_value`;
}

function v(addr) {
  return (addr || "x0").toLowerCase();
}

function pinDisplay(pin) {
  if (typeof pin === "number") return `D${pin}`;
  return String(pin);
}

function hasType(table, type) {
  for (const [, e] of table) {
    if (e.type === type) return true;
  }
  return false;
}

function getByType(table, type) {
  return [...table.entries()].filter(([, e]) => e.type === type);
}
