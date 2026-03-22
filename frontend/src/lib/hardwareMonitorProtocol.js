export const MONITOR_PROTOCOL = "plcduino-monitor";
export const MONITOR_VERSION = 1;

function isPlainObject(value) {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function isBooleanMap(value) {
  if (!isPlainObject(value)) return false;
  return Object.values(value).every((entry) => typeof entry === "boolean");
}

function isTimerMap(value) {
  if (!isPlainObject(value)) return false;
  return Object.values(value).every((entry) => {
    if (!isPlainObject(entry)) return false;
    return (
      isFiniteNumber(entry.value) &&
      isFiniteNumber(entry.preset) &&
      typeof entry.done === "boolean" &&
      typeof entry.running === "boolean"
    );
  });
}

function isCounterMap(value) {
  if (!isPlainObject(value)) return false;
  return Object.values(value).every((entry) => {
    if (!isPlainObject(entry)) return false;
    return (
      isFiniteNumber(entry.value) &&
      isFiniteNumber(entry.preset) &&
      typeof entry.done === "boolean"
    );
  });
}

function isFaultShape(value) {
  if (!isPlainObject(value)) return false;
  if (typeof value.active !== "boolean") return false;
  return typeof value.code === "string" || isFiniteNumber(value.code);
}

function isCapsShape(value) {
  if (value == null) return true;
  if (!isPlainObject(value)) return false;
  if (value.force_x !== undefined && typeof value.force_x !== "boolean") return false;
  return true;
}

function isForcedShape(value) {
  if (value == null) return true;
  if (!isPlainObject(value)) return false;
  if (value.x !== undefined && !isBooleanMap(value.x)) return false;
  return true;
}

function protocolError(code, message) {
  return { ok: false, code, error: message };
}

function parseHelloFrame(frame) {
  if (!isPlainObject(frame)) return protocolError("invalid_hello", "HELLO frame must be an object.");
  if (typeof frame.project !== "string" || frame.project.trim() === "") {
    return protocolError("invalid_hello", "HELLO frame requires project.");
  }
  if (typeof frame.board !== "string" || frame.board.trim() === "") {
    return protocolError("invalid_hello", "HELLO frame requires board.");
  }
  if (!isFiniteNumber(frame.scan_interval_ms) || frame.scan_interval_ms < 0) {
    return protocolError("invalid_hello", "HELLO frame requires non-negative scan_interval_ms.");
  }
  if (!isCapsShape(frame.caps)) {
    return protocolError("invalid_hello", "HELLO frame caps is invalid.");
  }
  return {
    ok: true,
    frame: {
      type: "hello",
      project: frame.project,
      board: frame.board,
      scan_interval_ms: frame.scan_interval_ms,
      caps: {
        force_x: !!frame?.caps?.force_x,
      },
    },
  };
}

function parseSnapshotFrame(frame) {
  if (!isPlainObject(frame)) {
    return protocolError("invalid_snapshot", "Snapshot frame must be an object.");
  }
  if (!isFiniteNumber(frame.scan) || frame.scan < 0) {
    return protocolError("invalid_snapshot", "Snapshot frame requires non-negative scan.");
  }
  if (!isFiniteNumber(frame.ts_ms) || frame.ts_ms < 0) {
    return protocolError("invalid_snapshot", "Snapshot frame requires non-negative ts_ms.");
  }
  if (!isBooleanMap(frame.x) || !isBooleanMap(frame.y) || !isBooleanMap(frame.m)) {
    return protocolError("invalid_snapshot", "Snapshot frame requires boolean maps x/y/m.");
  }
  if (!isTimerMap(frame.t)) {
    return protocolError("invalid_snapshot", "Snapshot frame requires timer map t.");
  }
  if (!isCounterMap(frame.c)) {
    return protocolError("invalid_snapshot", "Snapshot frame requires counter map c.");
  }
  if (!isFaultShape(frame.fault)) {
    return protocolError("invalid_snapshot", "Snapshot frame requires fault object.");
  }
  if (!isForcedShape(frame.forced)) {
    return protocolError("invalid_snapshot", "Snapshot frame forced object is invalid.");
  }

  return {
    ok: true,
    frame: {
      type: "snapshot",
      scan: frame.scan,
      ts_ms: frame.ts_ms,
      x: frame.x,
      y: frame.y,
      m: frame.m,
      t: frame.t,
      c: frame.c,
      fault: frame.fault,
      forced: {
        x: frame?.forced?.x || {},
      },
    },
  };
}

function parseAckFrame(frame) {
  if (!isPlainObject(frame)) return protocolError("invalid_ack", "ACK frame must be an object.");
  if (typeof frame.ok !== "boolean") {
    return protocolError("invalid_ack", "ACK frame requires boolean ok.");
  }
  if (typeof frame.req_id !== "string" || frame.req_id.trim() === "") {
    return protocolError("invalid_ack", "ACK frame requires req_id.");
  }
  if (typeof frame.cmd !== "string" || frame.cmd.trim() === "") {
    return protocolError("invalid_ack", "ACK frame requires cmd.");
  }
  if (frame.target !== undefined && typeof frame.target !== "string") {
    return protocolError("invalid_ack", "ACK frame target must be string when provided.");
  }
  if (frame.error !== undefined && typeof frame.error !== "string") {
    return protocolError("invalid_ack", "ACK frame error must be string when provided.");
  }
  return {
    ok: true,
    frame: {
      type: "ack",
      ok: frame.ok,
      req_id: frame.req_id,
      cmd: frame.cmd,
      target: frame.target || "",
      error: frame.error || "",
    },
  };
}

export function parseMonitorLine(rawLine) {
  if (typeof rawLine !== "string" || rawLine.trim() === "") {
    return protocolError("empty_line", "Empty line.");
  }

  let frame;
  try {
    frame = JSON.parse(rawLine);
  } catch (err) {
    return protocolError("invalid_json", `Malformed JSON: ${String(err?.message || err)}`);
  }

  if (!isPlainObject(frame)) {
    return protocolError("invalid_frame", "Protocol frame must be a JSON object.");
  }
  if (frame.proto !== MONITOR_PROTOCOL) {
    return protocolError("invalid_protocol", "Unexpected protocol marker.");
  }
  if (frame.version !== MONITOR_VERSION) {
    return protocolError("invalid_version", "Unexpected protocol version.");
  }

  if (frame.type === "hello") {
    return parseHelloFrame(frame);
  }
  if (frame.type === "snapshot") {
    return parseSnapshotFrame(frame);
  }
  if (frame.type === "ack") {
    return parseAckFrame(frame);
  }
  return protocolError("invalid_type", "Unknown frame type.");
}

export function createMonitorProtocolState() {
  return {
    established: false,
    caps: { force_x: false },
    hello: null,
    lastSnapshot: null,
    lastAck: null,
    lastError: null,
  };
}

export function consumeMonitorLine(state, rawLine) {
  const parsed = parseMonitorLine(rawLine);
  if (!parsed.ok) {
    return {
      ...state,
      lastError: parsed.error,
    };
  }

  if (parsed.frame.type === "hello") {
    return {
      ...state,
      established: true,
      caps: { force_x: !!parsed.frame?.caps?.force_x },
      hello: parsed.frame,
      lastError: null,
    };
  }

  if (parsed.frame.type === "ack") {
    return {
      ...state,
      lastAck: parsed.frame,
      lastError: null,
    };
  }

  if (!state.established) {
    return {
      ...state,
      lastError: "Snapshot received before HELLO frame.",
    };
  }

  return {
    ...state,
    lastSnapshot: parsed.frame,
    lastError: null,
  };
}
