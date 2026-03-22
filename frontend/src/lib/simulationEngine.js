// PLCDuino Simulation Engine
// Evaluates ladder logic rungs and manages I/O state.

import { buildRungExecutionModel, evaluateRungPower } from "@/lib/rungExecutionModel";
import { timerPresetMs } from "@/compiler/runtimeModel";
import { DEFAULT_SCAN_INTERVAL_MS } from "@/lib/runtimeConfig";
import { normalizeRuntimeSettings } from "@/lib/runtimeSettings";

const NUM_COLS = 7;

function edgeStateKey(rungId, cellKey, elementType, address) {
  return `${rungId}:${cellKey}:${elementType}:${address}`;
}

function readCoilState(target, prefix, address) {
  if (prefix === "Y") return !!target.outputs[address];
  if (prefix === "M") return !!target.memory[address];
  return false;
}

function writeCoilState(target, prefix, address, value) {
  if (prefix === "Y") target.outputs[address] = value;
  else if (prefix === "M") target.memory[address] = value;
}

function debounceMsForAddress(address, runtimeSettings) {
  const key = String(address || "").toUpperCase();
  const override = runtimeSettings?.inputFilter?.overrides?.[key];
  if (Number.isFinite(Number(override))) return Math.max(0, Number(override));
  return Math.max(0, Number(runtimeSettings?.inputFilter?.defaultDebounceMs || 0));
}

function applyInputDebounce(rawInputs, prevFilterState, runtimeSettings, scanMs) {
  const nextFilterState = {};
  const filteredInputs = {};
  const addresses = new Set([
    ...Object.keys(rawInputs || {}),
    ...Object.keys(prevFilterState || {}),
    ...Object.keys(runtimeSettings?.inputFilter?.overrides || {}),
  ]);

  for (const address of addresses) {
    const raw = !!rawInputs?.[address];
    const prev = prevFilterState?.[address];
    const debounceMs = debounceMsForAddress(address, runtimeSettings);

    let stableValue = prev ? !!prev.stableValue : (debounceMs > 0 ? false : raw);
    let lastRawValue = prev ? !!prev.lastRawValue : raw;
    let sameRawForMs = prev ? Number(prev.sameRawForMs) || 0 : 0;

    if (raw === lastRawValue) {
      sameRawForMs += scanMs;
    } else {
      lastRawValue = raw;
      sameRawForMs = 0;
    }

    if (debounceMs === 0) {
      stableValue = raw;
    } else if (raw !== stableValue && sameRawForMs >= debounceMs) {
      stableValue = raw;
    }

    nextFilterState[address] = {
      stableValue,
      lastRawValue,
      sameRawForMs,
      debounceMs,
    };
    filteredInputs[address] = stableValue;
  }

  return { filteredInputs, nextFilterState };
}

function forceOutputsSafe(outputs) {
  const safe = {};
  for (const key of Object.keys(outputs || {})) {
    safe[key] = false;
  }
  return safe;
}

export function evaluateRung(rung, simState) {
  const model = buildRungExecutionModel(rung, NUM_COLS);
  return evaluateRungPower(model, simState);
}

function findOutputElements(rung) {
  const outputs = [];
  const { cells } = rung;
  if (!cells) return outputs;
  for (const [key, el] of Object.entries(cells)) {
    if (["COIL", "SET", "RESET", "KEEP", "TIMER", "COUNTER"].includes(el.type)) {
      outputs.push({ key, element: el });
    }
  }
  return outputs;
}

export function runScan(rungs, simState, prevPower = {}, options = {}) {
  const scanMs = Number(options.scanMs) > 0 ? Number(options.scanMs) : DEFAULT_SCAN_INTERVAL_MS;
  const runtimeSettings = normalizeRuntimeSettings(
    options.runtimeSettings,
    options.boardTarget || "nano"
  );

  const rawInputs = { ...(simState.inputs || {}) };
  const { filteredInputs, nextFilterState } = applyInputDebounce(
    rawInputs,
    simState.inputFilters || {},
    runtimeSettings,
    scanMs
  );

  const newState = {
    inputs: rawInputs,
    outputs: { ...simState.outputs },
    memory: { ...simState.memory },
    timers: { ...simState.timers },
    counters: { ...simState.counters },
    registers: { ...simState.registers },
    analogs: { ...simState.analogs },
    filteredInputs,
    inputFilters: nextFilterState,
    fault: {
      active: !!simState?.fault?.active,
      code: simState?.fault?.code || "",
    },
  };

  const rungPower = {};
  const newPrevPower = {};

  if (newState.fault.active) {
    newState.outputs = forceOutputsSafe(newState.outputs);
    return {
      newState,
      rungPower,
      newPrevPower: { ...prevPower },
    };
  }

  for (const rung of rungs) {
    const rungEval = evaluateRung(rung, { ...simState, ...newState, inputs: filteredInputs });
    const power = rungEval.rungPowered;
    rungPower[rung.id] = power;
    const outputs = findOutputElements(rung);

    for (const { key, element } of outputs) {
      const outputPower = Object.prototype.hasOwnProperty.call(rungEval.outputPowerByCellKey, key)
        ? rungEval.outputPowerByCellKey[key]
        : power;
      const addr = element.address;
      if (!addr) continue;
      const prefix = addr.charAt(0).toUpperCase();
      const edgeKey = edgeStateKey(rung.id, key, element.type, addr);

      switch (element.type) {
        case "COIL": {
          writeCoilState(newState, prefix, addr, outputPower);
          break;
        }
        case "SET": {
          if (outputPower) {
            writeCoilState(newState, prefix, addr, true);
          }
          break;
        }
        case "RESET": {
          if (outputPower) {
            writeCoilState(newState, prefix, addr, false);
          }
          break;
        }
        case "KEEP": {
          const prevCond = !!prevPower[edgeKey];
          const risingEdge = outputPower && !prevCond;
          if (risingEdge) {
            const currentValue = readCoilState(newState, prefix, addr);
            writeCoilState(newState, prefix, addr, !currentValue);
          }
          newPrevPower[edgeKey] = outputPower;
          break;
        }
        case "TIMER": {
          const timerKey = addr;
          const preset = timerPresetMs(element.params);
          let timer = newState.timers[timerKey] || {
            value: 0,
            preset,
            done: false,
            running: false,
          };
          timer = { ...timer, preset };

          if (outputPower) {
            timer.running = true;
            timer.value = Math.min(timer.value + scanMs, preset);
            timer.done = timer.value >= preset;
          } else {
            timer.running = false;
            timer.value = 0;
            timer.done = false;
          }
          newState.timers[timerKey] = timer;
          break;
        }
        case "COUNTER": {
          const ctrKey = addr;
          const preset = element.params?.preset || 10;
          let ctr = newState.counters[ctrKey] || { value: 0, preset, done: false };
          ctr = { ...ctr, preset };

          const prevCond = !!prevPower[edgeKey];
          const risingEdge = outputPower && !prevCond;

          if (risingEdge) {
            ctr.value = ctr.value + 1;
            ctr.done = ctr.value >= preset;
          }
          newPrevPower[edgeKey] = outputPower;
          newState.counters[ctrKey] = ctr;
          break;
        }
        default:
          break;
      }
    }
  }

  return {
    newState,
    rungPower,
    newPrevPower: { ...prevPower, ...newPrevPower },
  };
}

export function collectAddresses(rungs) {
  const addresses = {
    inputs: new Set(),
    outputs: new Set(),
    memory: new Set(),
    timers: new Set(),
    counters: new Set(),
    analogs: new Set(),
    registers: new Set(),
  };

  for (const rung of rungs) {
    if (!rung.cells) continue;
    for (const el of Object.values(rung.cells)) {
      const addr = el.address;
      if (!addr) continue;
      const prefix = addr.charAt(0).toUpperCase();
      if (prefix === "X") addresses.inputs.add(addr);
      else if (prefix === "Y") addresses.outputs.add(addr);
      else if (prefix === "A") addresses.analogs.add(addr);
      else if (prefix === "M") addresses.memory.add(addr);
      else if (prefix === "T") addresses.timers.add(addr);
      else if (prefix === "C") addresses.counters.add(addr);
      else if (prefix === "D") addresses.registers.add(addr);
    }
  }

  return {
    inputs: [...addresses.inputs].sort(),
    outputs: [...addresses.outputs].sort(),
    analogs: [...addresses.analogs].sort(),
    memory: [...addresses.memory].sort(),
    timers: [...addresses.timers].sort(),
    counters: [...addresses.counters].sort(),
    registers: [...addresses.registers].sort(),
  };
}
