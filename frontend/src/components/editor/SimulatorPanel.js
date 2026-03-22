import { useMemo, useCallback, useEffect, useRef, useState } from "react";
import { useProject } from "@/store/ProjectContext";
import { collectAddresses } from "@/lib/simulationEngine";
import { MONITOR_SERIAL_BAUDRATE } from "@/lib/runtimeConfig";
import {
  watchSerial,
  startSerialSession,
  pollSerialSession,
  stopSerialSession,
  sendSerialSession,
} from "@/lib/toolchainApi";
import { parseMonitorLine } from "@/lib/hardwareMonitorProtocol";
import { Play, Pause, SkipForward, Square, RotateCcw } from "lucide-react";

const FORCE_ACK_TIMEOUT_MS = 1200;

function SectionHeader({ title, hint, count }) {
  return (
    <div className="sim-section-header">
      <span className="sim-section-title">{title}</span>
      {count !== undefined ? <span className="sim-section-count">{count}</span> : null}
      {hint ? <span className="sim-section-hint">{hint}</span> : null}
    </div>
  );
}

function LEDIndicator({ addr, isOn, color = "green", testId }) {
  return (
    <div className="sim-led-item" data-testid={testId || `sim-output-${addr}`}>
      <div className={`sim-led ${isOn ? `on ${color}` : ""}`} />
      <span className="sim-led-label">{addr}</span>
      <span className={`sim-led-state ${isOn ? "on" : ""}`}>{isOn ? "1" : "0"}</span>
    </div>
  );
}

function TimerPanel({ addr, timer }) {
  const pct = timer.preset > 0 ? Math.min((timer.value / timer.preset) * 100, 100) : 0;
  return (
    <div className="sim-tc-panel" data-testid={`sim-timer-${addr}`}>
      <div className="sim-tc-header">
        <span className="font-mono font-bold text-[11px]">{addr}</span>
        <span className="text-[9px] text-gray-400 font-heading">TON</span>
        <div className={`sim-tc-done-badge ${timer.done ? "done" : ""}`}>
          {timer.done ? "DN" : "--"}
        </div>
      </div>
      <div className="sim-tc-bar-track">
        <div className="sim-tc-bar-fill timer" style={{ width: `${pct}%` }} />
      </div>
      <div className="sim-tc-values">
        <div>
          <span className="sim-tc-label">CV</span>
          <span className="sim-tc-value">{timer.value}</span>
        </div>
        <div>
          <span className="sim-tc-label">PT</span>
          <span className="sim-tc-value">{timer.preset}</span>
        </div>
        <div>
          <span className="sim-tc-label">EN</span>
          <span className={`sim-tc-bit ${timer.running ? "on" : ""}`}>{timer.running ? "1" : "0"}</span>
        </div>
        <div>
          <span className="sim-tc-label">DN</span>
          <span className={`sim-tc-bit ${timer.done ? "on" : ""}`}>{timer.done ? "1" : "0"}</span>
        </div>
      </div>
    </div>
  );
}

function CounterPanel({ addr, counter }) {
  const pct = counter.preset > 0 ? Math.min((counter.value / counter.preset) * 100, 100) : 0;
  return (
    <div className="sim-tc-panel" data-testid={`sim-counter-${addr}`}>
      <div className="sim-tc-header">
        <span className="font-mono font-bold text-[11px]">{addr}</span>
        <span className="text-[9px] text-gray-400 font-heading">CNT</span>
        <div className={`sim-tc-done-badge ${counter.done ? "done" : ""}`}>
          {counter.done ? "DN" : "--"}
        </div>
      </div>
      <div className="sim-tc-bar-track">
        <div className="sim-tc-bar-fill counter" style={{ width: `${pct}%` }} />
      </div>
      <div className="sim-tc-values">
        <div>
          <span className="sim-tc-label">CV</span>
          <span className="sim-tc-value">{counter.value}</span>
        </div>
        <div>
          <span className="sim-tc-label">PV</span>
          <span className="sim-tc-value">{counter.preset}</span>
        </div>
        <div>
          <span className="sim-tc-label">DN</span>
          <span className={`sim-tc-bit ${counter.done ? "on" : ""}`}>{counter.done ? "1" : "0"}</span>
        </div>
      </div>
    </div>
  );
}

export const SimulatorPanel = ({
  selectedPort = "",
  onStep,
  externalMonitorStartRequestId = 0,
  onExternalMonitorStartResult,
}) => {
  const { state, dispatch, startSimulation, stopSimulation, pauseSimulation } = useProject();
  const { currentProject, simState, simMode, scanCount } = state;

  const [serialLog, setSerialLog] = useState("");
  const [serialBusy, setSerialBusy] = useState(false);
  const [monitorBusy, setMonitorBusy] = useState(false);
  const [monitorStatus, setMonitorStatus] = useState("disconnected");
  const [monitorDetail, setMonitorDetail] = useState("");
  const [monitorCaps, setMonitorCaps] = useState({ force_x: false });
  const [monitorSessionId, setMonitorSessionId] = useState("");
  const [pendingForceReq, setPendingForceReq] = useState({});

  const monitorTimerRef = useRef(null);
  const monitorInFlightRef = useRef(false);
  const monitorActiveRef = useRef(false);
  const monitorSessionIdRef = useRef("");
  const monitorProtocolEstablishedRef = useRef(false);
  const monitorCapsRef = useRef({ force_x: false });
  const pendingByReqIdRef = useRef({});
  const pendingForceTimeoutRef = useRef({});
  const forceReqSeqRef = useRef(0);
  const externalStartHandledRef = useRef(0);

  const addresses = useMemo(
    () =>
      currentProject
        ? collectAddresses(currentProject.rungs)
        : { inputs: [], outputs: [], analogs: [], memory: [], timers: [], counters: [], registers: [] },
    [currentProject]
  );

  const inputAddrs = useMemo(() => {
    const used = new Set(addresses.inputs);
    ["X0", "X1", "X2", "X3"].forEach((addr) => used.add(addr));
    return [...used].sort();
  }, [addresses.inputs]);
  const outputAddrs = useMemo(() => {
    const used = new Set(addresses.outputs);
    ["Y0", "Y1"].forEach((addr) => used.add(addr));
    return [...used].sort();
  }, [addresses.outputs]);
  const analogAddrs = useMemo(() => [...new Set(addresses.analogs)].sort(), [addresses.analogs]);
  const memoryAddrs = useMemo(() => [...new Set(addresses.memory)].sort(), [addresses.memory]);
  const timerAddrs = useMemo(() => [...new Set(addresses.timers)].sort(), [addresses.timers]);
  const counterAddrs = useMemo(() => [...new Set(addresses.counters)].sort(), [addresses.counters]);
  const registerAddrs = useMemo(() => [...new Set(addresses.registers)].sort(), [addresses.registers]);

  const isRunning = simMode === "running";
  const isMonitoring = simMode === "monitoring";
  const isStopped = simMode === "stopped";
  const isReadOnlyIo = isStopped || isMonitoring;
  const canForceX = isMonitoring && !!monitorCaps.force_x;

  const clearMonitorTimer = useCallback(() => {
    if (monitorTimerRef.current) {
      clearTimeout(monitorTimerRef.current);
      monitorTimerRef.current = null;
    }
  }, []);

  const clearPendingForceTimeout = useCallback((reqId) => {
    if (!reqId) return;
    const timeoutHandle = pendingForceTimeoutRef.current[reqId];
    if (timeoutHandle) {
      clearTimeout(timeoutHandle);
      delete pendingForceTimeoutRef.current[reqId];
    }
  }, []);

  const clearAllPendingForceTimeouts = useCallback(() => {
    for (const reqId of Object.keys(pendingForceTimeoutRef.current)) {
      clearTimeout(pendingForceTimeoutRef.current[reqId]);
    }
    pendingForceTimeoutRef.current = {};
  }, []);

  const stopHardwareMonitor = useCallback(async ({
    reason = "Hardware monitor stopped.",
    level = "info",
    setStoppedMode = true,
  } = {}) => {
    monitorActiveRef.current = false;
    monitorInFlightRef.current = false;
    monitorProtocolEstablishedRef.current = false;
    clearMonitorTimer();

    const sid = monitorSessionIdRef.current;
    monitorSessionIdRef.current = "";
    setMonitorSessionId("");

    if (sid) {
      if (monitorCapsRef.current.force_x) {
        try {
          await sendSerialSession({
            session_id: sid,
            line: JSON.stringify({
              proto: "plcduino-monitor",
              version: 1,
              type: "command",
              cmd: "force_release_all",
              req_id: `force-stop-${Date.now()}`,
            }),
          });
        } catch {
          // best effort
        }
      }
      try {
        await stopSerialSession({ session_id: sid });
      } catch (err) {
        setSerialLog((prev) => `[MONITOR STOP] ERROR ${String(err?.message || err)}\n${prev}`.trim());
      }
    }

    if (setStoppedMode && simMode === "monitoring") {
      dispatch({ type: "SET_SIM_MODE", payload: "stopped" });
    }

    clearAllPendingForceTimeouts();
    pendingByReqIdRef.current = {};
    setPendingForceReq({});
    setMonitorCaps({ force_x: false });
    monitorCapsRef.current = { force_x: false };
    setMonitorStatus("disconnected");
    setMonitorDetail(reason || "");
    if (reason) {
      dispatch({ type: "ADD_CONSOLE_MSG", payload: { type: level, text: reason } });
    }
  }, [clearAllPendingForceTimeouts, clearMonitorTimer, dispatch, simMode]);

  const pollHardwareMonitor = useCallback(async () => {
    if (!monitorActiveRef.current || monitorInFlightRef.current) return;
    const sid = monitorSessionIdRef.current;
    if (!sid) return;

    monitorInFlightRef.current = true;
    let fatalReason = "";
    let fatalLevel = "error";
    try {
      const res = await pollSerialSession({ session_id: sid, max_lines: 300 });
      const lines = Array.isArray(res?.lines) ? res.lines : [];
      let latestSnapshot = null;
      let sawProtocolFrame = false;

      for (const line of lines) {
        const parsed = parseMonitorLine(line);
        if (!parsed.ok) {
          if (parsed.code === "invalid_protocol" || parsed.code === "invalid_version") {
            setMonitorStatus("incompatible");
            setMonitorDetail(parsed.error || "Incompatible monitor protocol.");
          }
          continue;
        }
        sawProtocolFrame = true;

        if (parsed.frame.type === "hello") {
          monitorProtocolEstablishedRef.current = true;
          const caps = { force_x: !!parsed.frame?.caps?.force_x };
          monitorCapsRef.current = caps;
          setMonitorCaps(caps);
          setMonitorStatus("connected");
          setMonitorDetail(
            `${parsed.frame.project} / ${parsed.frame.board} @ ${parsed.frame.scan_interval_ms}ms | force_x:${caps.force_x ? "on" : "off"} | baud:${MONITOR_SERIAL_BAUDRATE}`
          );
          continue;
        }

        if (parsed.frame.type === "ack") {
          const reqId = parsed.frame.req_id;
          clearPendingForceTimeout(reqId);
          const pending = pendingByReqIdRef.current[reqId];
          if (pending?.target) {
            setPendingForceReq((prev) => {
              const next = { ...prev };
              delete next[pending.target];
              return next;
            });
            delete pendingByReqIdRef.current[reqId];
          }
          const ackText = parsed.frame.ok
            ? `[FORCE ACK] ${parsed.frame.cmd} ${parsed.frame.target || ""} (${reqId})`
            : `[FORCE NACK] ${parsed.frame.cmd} ${parsed.frame.target || ""} (${reqId}) ${parsed.frame.error || ""}`;
          setSerialLog((prev) => `${ackText}\n${prev}`.trim());
          if (!parsed.frame.ok) {
            dispatch({
              type: "ADD_CONSOLE_MSG",
              payload: { type: "warning", text: parsed.frame.error || "Force command rejected by firmware." },
            });
          }
          continue;
        }

        if (!monitorProtocolEstablishedRef.current) {
          setMonitorStatus("waiting_hello");
          setMonitorDetail("Snapshot received before HELLO. Ignored.");
          continue;
        }
        latestSnapshot = parsed.frame;
      }

      if (latestSnapshot) {
        dispatch({ type: "APPLY_HARDWARE_SNAPSHOT", payload: latestSnapshot });
        if (monitorStatus !== "connected") setMonitorStatus("connected");
      } else if (!monitorProtocolEstablishedRef.current) {
        if (monitorStatus !== "incompatible") {
          setMonitorStatus("waiting_hello");
          if (!sawProtocolFrame) setMonitorDetail(`Waiting HELLO frame... (${MONITOR_SERIAL_BAUDRATE} baud)`);
        }
      }

      if (res?.error) {
        fatalReason = `Hardware monitor disconnected: ${res.error}`;
      } else if (res?.connected === false && monitorProtocolEstablishedRef.current) {
        fatalReason = "Hardware monitor disconnected.";
      }
    } catch (err) {
      fatalReason = `Hardware monitor poll failed: ${String(err?.message || err)}`;
      fatalLevel = "error";
    } finally {
      monitorInFlightRef.current = false;
    }

    if (fatalReason) {
      await stopHardwareMonitor({ reason: fatalReason, level: fatalLevel, setStoppedMode: true });
      return;
    }

    if (monitorActiveRef.current) {
      monitorTimerRef.current = setTimeout(() => {
        pollHardwareMonitor();
      }, 100);
    }
  }, [clearPendingForceTimeout, dispatch, monitorStatus, stopHardwareMonitor]);

  const handleStartMonitor = useCallback(async () => {
    if (!selectedPort) return { ok: false, error: "Select serial port from top toolbar first." };
    if (monitorBusy) return { ok: false, error: "Monitor is busy." };
    if (isMonitoring) return { ok: true, already: true };

    setMonitorBusy(true);
    try {
      if (monitorSessionIdRef.current) {
        await stopHardwareMonitor({ reason: "", setStoppedMode: false });
      }
      const started = await startSerialSession({
        port: selectedPort,
        baudrate: MONITOR_SERIAL_BAUDRATE,
        max_buffer_lines: 3000,
      });
      const sid = String(started?.session_id || "");
      if (!sid) throw new Error("Missing session_id from backend.");

      monitorSessionIdRef.current = sid;
      monitorProtocolEstablishedRef.current = false;
      monitorActiveRef.current = true;
      clearAllPendingForceTimeouts();
      pendingByReqIdRef.current = {};
      setPendingForceReq({});
      setMonitorCaps({ force_x: false });
      monitorCapsRef.current = { force_x: false };
      setMonitorSessionId(sid);
      setMonitorStatus("waiting_hello");
      setMonitorDetail(`Waiting HELLO frame... (${MONITOR_SERIAL_BAUDRATE} baud)`);
      dispatch({ type: "SET_SIM_MODE", payload: "monitoring" });
      dispatch({
        type: "ADD_CONSOLE_MSG",
        payload: { type: "info", text: `Hardware monitor started on ${selectedPort}.` },
      });
      pollHardwareMonitor();
      return { ok: true, sessionId: sid };
    } catch (err) {
      const msg = String(err?.message || err);
      setMonitorStatus("disconnected");
      setMonitorDetail(msg);
      setSerialLog((prev) => `[MONITOR] ERROR ${msg}\n${prev}`.trim());
      dispatch({
        type: "ADD_CONSOLE_MSG",
        payload: { type: "error", text: `Failed to start hardware monitor: ${msg}` },
      });
      return { ok: false, error: msg };
    } finally {
      setMonitorBusy(false);
    }
  }, [clearAllPendingForceTimeouts, dispatch, isMonitoring, monitorBusy, pollHardwareMonitor, selectedPort, stopHardwareMonitor]);

  const sendForceCommand = useCallback(async ({ cmd, target, value }) => {
    const sid = monitorSessionIdRef.current;
    if (!sid) throw new Error("No active monitor session.");

    const reqId = `force-${Date.now()}-${forceReqSeqRef.current++}`;
    pendingByReqIdRef.current[reqId] = { target };
    setPendingForceReq((prev) => ({ ...prev, [target]: true }));

    const frame = {
      proto: "plcduino-monitor",
      version: 1,
      type: "command",
      cmd,
      target,
      req_id: reqId,
    };
    if (cmd === "force_set") frame.value = !!value;

    const res = await sendSerialSession({ session_id: sid, line: JSON.stringify(frame) });
    if (!res?.ok) throw new Error(String(res?.error || "Force command rejected by backend."));

    pendingForceTimeoutRef.current[reqId] = setTimeout(() => {
      const pending = pendingByReqIdRef.current[reqId];
      delete pendingForceTimeoutRef.current[reqId];
      if (!pending?.target) return;
      delete pendingByReqIdRef.current[reqId];
      setPendingForceReq((prev) => {
        const next = { ...prev };
        delete next[pending.target];
        return next;
      });
      setSerialLog((prev) => `[FORCE] WARN ACK timeout for ${pending.target} (${reqId})\n${prev}`.trim());
      dispatch({ type: "ADD_CONSOLE_MSG", payload: { type: "warning", text: `Force ACK timeout: ${pending.target}` } });
    }, FORCE_ACK_TIMEOUT_MS);
    return reqId;
  }, [dispatch]);

  const handleInputToggle = useCallback(async (addr) => {
    if (!isMonitoring) {
      dispatch({ type: "TOGGLE_INPUT", payload: addr });
      return;
    }
    if (!monitorCapsRef.current.force_x) {
      dispatch({ type: "ADD_CONSOLE_MSG", payload: { type: "warning", text: "Firmware belum support force_x." } });
      return;
    }
    if (pendingForceReq[addr]) return;
    const isForced = !!simState.forcedInputs?.[addr];
    const current = !!simState.inputs?.[addr];
    try {
      await sendForceCommand({
        cmd: isForced ? "force_release" : "force_set",
        target: addr,
        value: !current,
      });
    } catch (err) {
      const msg = String(err?.message || err);
      setSerialLog((prev) => `[FORCE] ERROR ${msg}\n${prev}`.trim());
      dispatch({ type: "ADD_CONSOLE_MSG", payload: { type: "error", text: `Force command gagal: ${msg}` } });
    }
  }, [dispatch, isMonitoring, pendingForceReq, sendForceCommand, simState.forcedInputs, simState.inputs]);

  const handleStopMonitor = useCallback(async () => {
    await stopHardwareMonitor({ reason: "Hardware monitor stopped.", level: "info", setStoppedMode: true });
  }, [stopHardwareMonitor]);

  const handleSerialWatch = useCallback(async () => {
    if (!selectedPort) {
      setSerialLog((prev) => `[SERIAL] ERROR Select port from top toolbar.\n${prev}`.trim());
      return;
    }
    setSerialBusy(true);
    try {
      const res = await watchSerial({
        port: selectedPort,
        baudrate: MONITOR_SERIAL_BAUDRATE,
        timeout_ms: 1200,
        max_lines: 40,
      });
      const lines = Array.isArray(res?.lines) ? res.lines : [];
      setSerialLog((prev) => [`[SERIAL ${selectedPort}] ${lines.length} line(s)`, ...lines, "", prev].join("\n").trim());
    } catch (err) {
      setSerialLog((prev) => `[SERIAL] ERROR ${String(err?.message || err)}\n${prev}`.trim());
    } finally {
      setSerialBusy(false);
    }
  }, [selectedPort]);

  const handleStep = useCallback(() => {
    if (typeof onStep === "function") {
      onStep();
      return;
    }
    dispatch({ type: "ADD_CONSOLE_MSG", payload: { type: "info", text: "Step executed." } });
  }, [dispatch, onStep]);

  useEffect(() => {
    return () => {
      monitorActiveRef.current = false;
      monitorInFlightRef.current = false;
      clearAllPendingForceTimeouts();
      if (monitorTimerRef.current) clearTimeout(monitorTimerRef.current);
      if (monitorSessionIdRef.current) stopSerialSession({ session_id: monitorSessionIdRef.current }).catch(() => {});
    };
  }, [clearAllPendingForceTimeouts]);

  useEffect(() => {
    if (simMode !== "monitoring" && monitorActiveRef.current) {
      stopHardwareMonitor({ reason: "Hardware monitor stopped.", level: "info", setStoppedMode: false });
    }
  }, [simMode, stopHardwareMonitor]);

  useEffect(() => {
    if (!externalMonitorStartRequestId) return;
    if (externalMonitorStartRequestId === externalStartHandledRef.current) return;
    externalStartHandledRef.current = externalMonitorStartRequestId;
    (async () => {
      const result = await handleStartMonitor();
      if (typeof onExternalMonitorStartResult === "function") {
        onExternalMonitorStartResult({ requestId: externalMonitorStartRequestId, ...result });
      }
    })();
  }, [externalMonitorStartRequestId, handleStartMonitor, onExternalMonitorStartResult]);

  const monitorStatusLabel = useMemo(() => {
    if (monitorStatus === "connected") return "Connected";
    if (monitorStatus === "waiting_hello") return "Waiting HELLO";
    if (monitorStatus === "incompatible") return "Incompatible Protocol";
    if (monitorStatus === "disconnected") return "Disconnected";
    return monitorStatus;
  }, [monitorStatus]);

  return (
    <div className="sim-panel" data-testid="simulator-panel">
      <div className="sim-control-bar" data-testid="sim-control-bar">
        <div className="flex items-center gap-1">
          <button className={`sim-ctrl-btn ${isRunning ? "active-run" : ""}`} onClick={startSimulation} disabled={isRunning || isMonitoring} data-testid="sim-btn-run"><Play size={12} /><span>Run</span></button>
          <button className="sim-ctrl-btn" onClick={pauseSimulation} disabled={!isRunning} data-testid="sim-btn-pause"><Pause size={12} /><span>Pause</span></button>
          <button className="sim-ctrl-btn" onClick={handleStep} disabled={isRunning || isMonitoring} data-testid="sim-btn-step"><SkipForward size={12} /><span>Step</span></button>
          <button className="sim-ctrl-btn stop" onClick={stopSimulation} disabled={isStopped || isMonitoring} data-testid="sim-btn-stop"><Square size={12} /><span>Stop</span></button>
          <button className="sim-ctrl-btn" onClick={stopSimulation} disabled={isMonitoring} data-testid="sim-btn-reset"><RotateCcw size={12} /></button>
        </div>
        <div className="sim-status-area">
          <div className={`sim-status-dot ${isRunning ? "running" : isMonitoring ? "monitoring" : isStopped ? "" : "paused"}`} />
          <span className="sim-status-text" data-testid="sim-mode-label">{isRunning ? "RUNNING" : isMonitoring ? "MONITORING" : isStopped ? "STOPPED" : "PAUSED"}</span>
          <span className="sim-scan-counter" data-testid="sim-scan-count">Scan: {scanCount}</span>
        </div>
      </div>

      <div className="sim-io-sections">
        <div className="sim-section">
          <SectionHeader title="DIGITAL INPUTS" hint={isMonitoring ? (canForceX ? "Force X (Hardware)" : "Monitor only") : "Toggle"} count={inputAddrs.length} />
          <div className="sim-io-row">
            {inputAddrs.map((addr) => (
              <div
                key={addr}
                className={`sim-digital-toggle ${simState.inputs?.[addr] ? "on" : ""} ${isMonitoring && !canForceX ? "disabled" : ""} ${simState.forcedInputs?.[addr] ? "forced" : ""} ${pendingForceReq[addr] ? "pending" : ""}`}
                onClick={() => !((isMonitoring && !canForceX) || (isMonitoring && pendingForceReq[addr]) || isStopped) && handleInputToggle(addr)}
                data-testid={`sim-input-${addr}`}
              >
                <div className="sim-toggle-track"><div className="sim-toggle-thumb" /></div>
                <span className="sim-toggle-label">{addr}</span>
                {simState.forcedInputs?.[addr] ? <span className="sim-toggle-flag">FORCED</span> : null}
                {pendingForceReq[addr] ? <span className="sim-toggle-flag pending">...</span> : null}
                <span className={`sim-toggle-state ${simState.inputs?.[addr] ? "on" : ""}`}>{simState.inputs?.[addr] ? "1" : "0"}</span>
              </div>
            ))}
          </div>
        </div>

        {analogAddrs.length > 0 ? (
          <div className="sim-section">
            <SectionHeader title="ANALOG INPUTS" hint="0-1023" count={analogAddrs.length} />
            <div className="sim-analog-row">
              {analogAddrs.map((addr) => (
                <div key={addr} className="sim-analog-slider" data-testid={`sim-analog-${addr}`}>
                  <div className="flex items-center justify-between mb-0.5">
                    <span className="sim-toggle-label">{addr}</span>
                    <span className="font-mono text-[10px] text-gray-500 w-10 text-right">{simState.analogs?.[addr] || 0}</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1023"
                    value={simState.analogs?.[addr] || 0}
                    onChange={(e) => dispatch({ type: "SET_ANALOG_INPUT", payload: { address: addr, value: Number.parseInt(e.target.value, 10) } })}
                    disabled={isReadOnlyIo}
                    className="sim-range-input"
                  />
                </div>
              ))}
            </div>
          </div>
        ) : null}

        <div className="sim-section">
          <SectionHeader title="DIGITAL OUTPUTS" count={outputAddrs.length} />
          <div className="sim-io-row">{outputAddrs.map((addr) => <LEDIndicator key={addr} addr={addr} isOn={!!simState.outputs?.[addr]} color="green" />)}</div>
        </div>
        {memoryAddrs.length > 0 ? <div className="sim-section"><SectionHeader title="RELAYS (M)" count={memoryAddrs.length} /><div className="sim-io-row">{memoryAddrs.map((addr) => <LEDIndicator key={addr} addr={addr} isOn={!!simState.memory?.[addr]} color="amber" testId={`sim-memory-${addr}`} />)}</div></div> : null}
        {timerAddrs.length > 0 ? (
          <div className="sim-section">
            <SectionHeader title="TIMERS (T)" count={timerAddrs.length} />
            <div className="sim-tc-row">
              {timerAddrs.map((addr) => (
                <TimerPanel
                  key={addr}
                  addr={addr}
                  timer={simState.timers?.[addr] || { value: 0, preset: 0, done: false, running: false }}
                />
              ))}
            </div>
          </div>
        ) : null}
        {counterAddrs.length > 0 ? (
          <div className="sim-section">
            <SectionHeader title="COUNTERS (C)" count={counterAddrs.length} />
            <div className="sim-tc-row">
              {counterAddrs.map((addr) => (
                <CounterPanel
                  key={addr}
                  addr={addr}
                  counter={simState.counters?.[addr] || { value: 0, preset: 0, done: false }}
                />
              ))}
            </div>
          </div>
        ) : null}
        {registerAddrs.length > 0 ? <div className="sim-section"><SectionHeader title="DATA REGISTERS (D)" count={registerAddrs.length} /><div className="sim-reg-row">{registerAddrs.map((addr) => <div key={addr} className="sim-reg-item"><span className="font-mono font-bold text-[10px] w-8">{addr}</span><input type="number" className="sim-reg-input" value={simState.registers?.[addr] || 0} onChange={(e) => dispatch({ type: "SET_REGISTER", payload: { address: addr, value: Number.parseInt(e.target.value, 10) || 0 } })} disabled={isReadOnlyIo} /></div>)}</div></div> : null}

        <div className="sim-section">
          <SectionHeader title="HARDWARE MONITOR (JSON LINE V1)" hint={`Watch + Force X (if supported) @ ${MONITOR_SERIAL_BAUDRATE} baud`} />
          <div className="sim-serial-row">
            <span className="sim-port-badge">Port: <strong>{selectedPort || "Select from top toolbar"}</strong></span>
            <button className="sim-ctrl-btn" onClick={() => { void handleStartMonitor(); }} disabled={!selectedPort || monitorBusy || isMonitoring}>{monitorBusy ? "Starting..." : "Start Monitor"}</button>
            <button className="sim-ctrl-btn stop" onClick={() => { void handleStopMonitor(); }} disabled={!isMonitoring && !monitorSessionId}>Stop Monitor</button>
          </div>
          <div className="sim-monitor-status">
            <span className={`sim-monitor-pill ${monitorStatus}`}>{monitorStatusLabel}</span>
            <span className="sim-monitor-text">{monitorDetail || (isMonitoring ? "Polling hardware state..." : `No active session. (${MONITOR_SERIAL_BAUDRATE} baud)`)}</span>
          </div>
        </div>

        <div className="sim-section">
          <SectionHeader title="RAW SERIAL LOG" hint="Diagnostics" />
          <div className="sim-serial-row">
            <button className="sim-ctrl-btn" onClick={() => { void handleSerialWatch(); }} disabled={!selectedPort || serialBusy}>{serialBusy ? "Reading..." : "Watch Once"}</button>
          </div>
          {serialLog ? <pre className="sim-serial-log">{serialLog}</pre> : null}
        </div>
      </div>
    </div>
  );
};
