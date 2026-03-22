import {
  MONITOR_PROTOCOL,
  MONITOR_VERSION,
  parseMonitorLine,
  createMonitorProtocolState,
  consumeMonitorLine,
} from "@/lib/hardwareMonitorProtocol";

function helloFrame(overrides = {}) {
  return JSON.stringify({
    proto: MONITOR_PROTOCOL,
    version: MONITOR_VERSION,
    type: "hello",
    project: "Demo",
    board: "Arduino Uno",
    scan_interval_ms: 20,
    caps: { force_x: true },
    ...overrides,
  });
}

function snapshotFrame(overrides = {}) {
  return JSON.stringify({
    proto: MONITOR_PROTOCOL,
    version: MONITOR_VERSION,
    type: "snapshot",
    scan: 12,
    ts_ms: 12345,
    x: { X0: true },
    y: { Y0: false },
    m: { M0: true },
    t: { T0: { value: 10, preset: 100, done: false, running: true } },
    c: { C0: { value: 2, preset: 5, done: false } },
    forced: { x: { X0: true } },
    fault: { active: false, code: "" },
    ...overrides,
  });
}

function ackFrame(overrides = {}) {
  return JSON.stringify({
    proto: MONITOR_PROTOCOL,
    version: MONITOR_VERSION,
    type: "ack",
    req_id: "req-1",
    cmd: "force_set",
    target: "X0",
    ok: true,
    error: "",
    ...overrides,
  });
}

describe("hardwareMonitorProtocol parser", () => {
  test("accepts valid hello frame", () => {
    const parsed = parseMonitorLine(helloFrame());
    expect(parsed.ok).toBe(true);
    expect(parsed.frame.type).toBe("hello");
    expect(parsed.frame.project).toBe("Demo");
    expect(parsed.frame.caps.force_x).toBe(true);
  });

  test("accepts valid snapshot frame", () => {
    const parsed = parseMonitorLine(snapshotFrame());
    expect(parsed.ok).toBe(true);
    expect(parsed.frame.type).toBe("snapshot");
    expect(parsed.frame.scan).toBe(12);
    expect(parsed.frame.x.X0).toBe(true);
    expect(parsed.frame.forced.x.X0).toBe(true);
  });

  test("accepts valid ack frame", () => {
    const parsed = parseMonitorLine(ackFrame());
    expect(parsed.ok).toBe(true);
    expect(parsed.frame.type).toBe("ack");
    expect(parsed.frame.req_id).toBe("req-1");
    expect(parsed.frame.ok).toBe(true);
  });

  test("rejects malformed json", () => {
    const parsed = parseMonitorLine("{bad");
    expect(parsed.ok).toBe(false);
    expect(parsed.code).toBe("invalid_json");
  });

  test("rejects wrong protocol", () => {
    const parsed = parseMonitorLine(
      JSON.stringify({
        proto: "other",
        version: MONITOR_VERSION,
        type: "hello",
        project: "Demo",
        board: "Uno",
        scan_interval_ms: 20,
      })
    );
    expect(parsed.ok).toBe(false);
    expect(parsed.code).toBe("invalid_protocol");
  });

  test("rejects snapshot with invalid schema", () => {
    const parsed = parseMonitorLine(snapshotFrame({ x: { X0: 1 } }));
    expect(parsed.ok).toBe(false);
    expect(parsed.code).toBe("invalid_snapshot");
  });

  test("rejects ack with invalid schema", () => {
    const parsed = parseMonitorLine(ackFrame({ req_id: "" }));
    expect(parsed.ok).toBe(false);
    expect(parsed.code).toBe("invalid_ack");
  });
});

describe("hardwareMonitorProtocol state", () => {
  test("establishes protocol on hello and accepts snapshot after hello", () => {
    let state = createMonitorProtocolState();
    state = consumeMonitorLine(state, helloFrame());
    expect(state.established).toBe(true);
    expect(state.caps.force_x).toBe(true);
    state = consumeMonitorLine(state, snapshotFrame());
    expect(state.lastSnapshot?.type).toBe("snapshot");
    expect(state.lastError).toBeNull();
  });

  test("stores ack frames", () => {
    let state = createMonitorProtocolState();
    state = consumeMonitorLine(state, ackFrame());
    expect(state.lastAck?.req_id).toBe("req-1");
    expect(state.lastError).toBeNull();
  });

  test("flags snapshot before hello as error", () => {
    let state = createMonitorProtocolState();
    state = consumeMonitorLine(state, snapshotFrame());
    expect(state.lastSnapshot).toBeNull();
    expect(state.lastError).toContain("before HELLO");
  });
});
