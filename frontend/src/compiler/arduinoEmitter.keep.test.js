import { compile } from "@/compiler/ladderCompiler";
import { emitSketch } from "@/compiler/arduinoEmitter";

describe("arduinoEmitter KEEP parity", () => {
  test("KEEP emits rising-edge guarded toggle", () => {
    const project = {
      schemaVersion: 2,
      id: "p-keep",
      name: "Keep Edge",
      description: "",
      boardTarget: "uno",
      createdAt: Date.now(),
      updatedAt: Date.now(),
      savedAt: Date.now(),
      rungs: [
        {
          id: "r1",
          number: 0,
          comment: "",
          numBranches: 0,
          branchConnections: [],
          wireSegments: [],
          cells: {
            "0-0": { id: "c1", type: "NO", address: "X0", row: 0, col: 0, params: {} },
            "0-6": { id: "k1", type: "KEEP", address: "M0", row: 0, col: 6, params: {} },
          },
        },
      ],
    };

    const program = compile(project);
    const sketch = emitSketch(program);

    expect(sketch).toContain("_keep_prev_m0_r0_o0");
    expect(sketch).toContain("&& !_keep_prev_m0_r0_o0");
    expect(sketch).not.toContain("TODO: replace with rising-edge guarded toggle");
  });

  test("runtime hardening emits watchdog/debounce/retentive helpers when enabled", () => {
    const project = {
      schemaVersion: 2,
      id: "p-hardening",
      name: "Runtime hardening",
      description: "",
      boardTarget: "nano",
      runtimeSettings: {
        uploadFqbn: "arduino:avr:nano:cpu=atmega328old",
        watchdog: { enabled: true, timeoutMs: 1000 },
        inputFilter: { defaultDebounceMs: 25, overrides: { X0: 30 } },
        retentive: { enabled: true, mRanges: [{ start: 0, end: 0 }], cRanges: [], writeThrottleMs: 2000 },
      },
      createdAt: Date.now(),
      updatedAt: Date.now(),
      savedAt: Date.now(),
      rungs: [
        {
          id: "r1",
          number: 0,
          comment: "",
          numBranches: 0,
          branchConnections: [],
          wireSegments: [],
          cells: {
            "0-0": { id: "c1", type: "NO", address: "X0", row: 0, col: 0, params: {} },
            "0-6": { id: "k1", type: "KEEP", address: "M0", row: 0, col: 6, params: {} },
          },
        },
      ],
    };

    const program = compile(project);
    const sketch = emitSketch(program);

    expect(sketch).toContain("#include <avr/wdt.h>");
    expect(sketch).toContain("#include <EEPROM.h>");
    expect(sketch).toContain("plcInitWatchdog");
    expect(sketch).toContain("plcFilterInput");
    expect(sketch).toContain("plcPersistRetentive");
  });

  test("monitor telemetry emits strict hello/snapshot JSON helpers", () => {
    const project = {
      schemaVersion: 2,
      id: "p-monitor",
      name: "Monitor",
      description: "",
      boardTarget: "uno",
      createdAt: Date.now(),
      updatedAt: Date.now(),
      savedAt: Date.now(),
      rungs: [
        {
          id: "r1",
          number: 0,
          comment: "",
          numBranches: 0,
          branchConnections: [],
          wireSegments: [],
          cells: {
            "0-0": { id: "c1", type: "NO", address: "X0", row: 0, col: 0, params: {} },
            "0-6": { id: "o1", type: "COIL", address: "Y0", row: 0, col: 6, params: {} },
          },
        },
      ],
    };

    const program = compile(project);
    const sketch = emitSketch(program);

    expect(sketch).toContain("plcMonitorHello");
    expect(sketch).toContain("plcMonitorSnapshot");
    expect(sketch).toContain("\\\"proto\\\":\\\"plcduino-monitor\\\"");
    expect(sketch).toContain("_monHeartbeatMs = 200UL");
    expect(sketch).toContain("_monMinChangeEmitMs = 50UL");
    expect(sketch).toContain("if ((_now - _lastScanAt) < 10UL)");
    expect(sketch).not.toContain("delay(10)");

    // Monitor helpers must not reference bookkeeping globals before declaration.
    expect(sketch.indexOf("unsigned long _scanCount = 0;")).toBeLessThan(
      sketch.indexOf("void plcMonitorSnapshot(unsigned long now)")
    );
    expect(sketch.indexOf("uint32_t _monPrevHash = 0;")).toBeLessThan(
      sketch.indexOf("void plcMonitorMaybeEmit(unsigned long now)")
    );
  });

  test("monitor force v1 emits command handlers, ack, and forced snapshot map", () => {
    const project = {
      schemaVersion: 2,
      id: "p-force",
      name: "Force X",
      description: "",
      boardTarget: "nano",
      createdAt: Date.now(),
      updatedAt: Date.now(),
      savedAt: Date.now(),
      rungs: [
        {
          id: "r1",
          number: 0,
          comment: "",
          numBranches: 0,
          branchConnections: [],
          wireSegments: [],
          cells: {
            "0-0": { id: "c1", type: "NO", address: "X0", row: 0, col: 0, params: {} },
            "0-6": { id: "o1", type: "COIL", address: "Y0", row: 0, col: 6, params: {} },
          },
        },
      ],
    };

    const program = compile(project);
    const sketch = emitSketch(program);

    expect(sketch).toContain("\\\"caps\\\":{\\\"force_x\\\":");
    expect(sketch).toContain("void plcMonitorEmitAck(");
    expect(sketch).toContain("void plcMonitorHandleCommandLine(");
    expect(sketch).toContain("void plcMonitorPollCommands()");
    expect(sketch).toContain("if (strcmp(cmd, \"force_set\") == 0)");
    expect(sketch).toContain("if (strcmp(cmd, \"force_release\") == 0)");
    expect(sketch).toContain("if (strcmp(cmd, \"force_release_all\") == 0)");
    expect(sketch).toContain("void plcForceReleaseAllX()");
    expect(sketch).toContain("\\\"forced\\\":{\\\"x\\\":{");
    expect(sketch).toContain("if (_force_x0_enabled) x0 = _force_x0_value;");
  });
});
