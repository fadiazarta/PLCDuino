import { useEffect, useCallback, useRef, useMemo, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useProject } from "@/store/ProjectContext";
import { Toolbar } from "@/components/editor/Toolbar";
import { LeftSidebar } from "@/components/editor/LeftSidebar";
import { RightSidebar } from "@/components/editor/RightSidebar";
import { BottomPanel } from "@/components/editor/BottomPanel";
import { LadderCanvas } from "@/components/editor/LadderCanvas";
import { UnsavedChangesGuard } from "@/components/editor/UnsavedChangesGuard";
import { HardwareOperationModal } from "@/components/editor/HardwareOperationModal";
import { runScan } from "@/lib/simulationEngine";
import { validateProject } from "@/lib/validation";
import { generateMainSketch, generateRuntimeHeader } from "@/lib/codeGenerator";
import {
  getBoardFqbn,
  isUploadFqbnCompatible,
  normalizeToolchainBoards,
} from "@/lib/boardProfiles";
import { getProjectUploadFqbn } from "@/lib/runtimeSettings";
import {
  getToolchainStatus,
  listBoards,
  listPorts,
  buildSketch,
  uploadSketch,
} from "@/lib/toolchainApi";
import { DEFAULT_SCAN_INTERVAL_MS, MONITOR_SERIAL_BAUDRATE } from "@/lib/runtimeConfig";
import { computeMonitoringRungPower } from "@/lib/monitoringRungPower";

function toSketchName(name) {
  const normalized = String(name || "plcduino_sketch")
    .replace(/[^a-zA-Z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return normalized || "plcduino_sketch";
}

function firstNonEmptyText(values = []) {
  for (const entry of values) {
    const text = String(entry || "").trim();
    if (text) return text;
  }
  return "";
}

export default function EditorPage() {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const { state, dispatch, simIntervalRef } = useProject();
  const { currentProject, simMode, simState, prevSimPower } = state;
  const rungPowerRef = useRef({});

  const [activeBottomTab, setActiveBottomTab] = useState("console");
  const [toolchainStatus, setToolchainStatus] = useState(null);
  const [toolchainBoards, setToolchainBoards] = useState([]);
  const [toolchainPorts, setToolchainPorts] = useState([]);
  const [selectedBoardFqbn, setSelectedBoardFqbn] = useState("");
  const [selectedPort, setSelectedPort] = useState("");
  const [hardwareBusy, setHardwareBusy] = useState({ refresh: false, build: false, upload: false });
  const [hardwareModal, setHardwareModal] = useState(null);
  const [monitorStartRequestId, setMonitorStartRequestId] = useState(0);
  const [monitorStartBusy, setMonitorStartBusy] = useState(false);

  const waitingMonitorStartRef = useRef(false);

  const monitoringRungPower = useMemo(
    () => computeMonitoringRungPower(currentProject?.rungs || [], simState),
    [currentProject?.rungs, simState]
  );

  const validation = useMemo(
    () => validateProject(currentProject),
    [currentProject]
  );

  const sketch = useMemo(() => generateMainSketch(currentProject), [currentProject]);
  const runtime = useMemo(() => generateRuntimeHeader(currentProject), [currentProject]);

  const boardTarget = currentProject?.boardTarget || "nano";
  const projectUploadFqbn = getProjectUploadFqbn(currentProject);
  const defaultBoardFqbn = getBoardFqbn(boardTarget, projectUploadFqbn);
  const compatibleBoards = useMemo(() => {
    const allBoards = toolchainBoards.length > 0
      ? toolchainBoards
      : [{ fqbn: defaultBoardFqbn, name: defaultBoardFqbn }];
    return allBoards.filter((board) => isUploadFqbnCompatible(boardTarget, board.fqbn));
  }, [boardTarget, defaultBoardFqbn, toolchainBoards]);

  useEffect(() => {
    if (projectId && (!currentProject || currentProject.id !== projectId)) {
      dispatch({ type: "OPEN_PROJECT", payload: projectId });
    }
  }, [projectId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const timer = setTimeout(() => {
      if (!currentProject) {
        const proj = state.projects.find((p) => p.id === projectId);
        if (!proj) navigate("/");
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [currentProject, projectId, state.projects, navigate]);

  useEffect(() => {
    setSelectedBoardFqbn(defaultBoardFqbn);
  }, [defaultBoardFqbn, currentProject?.id]);

  const refreshHardware = useCallback(async ({ silent = false } = {}) => {
    setHardwareBusy((prev) => ({ ...prev, refresh: true }));
    try {
      const [statusRes, boardsRes, portsRes] = await Promise.all([
        getToolchainStatus(),
        listBoards(),
        listPorts(),
      ]);

      const boards = normalizeToolchainBoards(boardsRes?.boards || []);
      const ports = portsRes?.ports || [];

      setToolchainStatus(statusRes || null);
      setToolchainBoards(boards);
      setToolchainPorts(ports);

      setSelectedBoardFqbn((prev) => {
        if (prev && isUploadFqbnCompatible(boardTarget, prev)) return prev;
        const boardCandidates = boards.filter((b) => isUploadFqbnCompatible(boardTarget, b.fqbn));
        return boardCandidates.find((b) => b.fqbn === defaultBoardFqbn)?.fqbn
          || boardCandidates[0]?.fqbn
          || defaultBoardFqbn;
      });

      setSelectedPort((prev) => {
        if (prev && ports.some((p) => p.address === prev)) return prev;
        return ports[0]?.address || "";
      });
    } catch (err) {
      const msg = String(err?.message || err);
      dispatch({
        type: "ADD_CONSOLE_MSG",
        payload: { type: "error", text: `Toolchain refresh failed: ${msg}` },
      });
      if (!silent) {
        setHardwareModal({
          phase: "result",
          result: {
            ok: false,
            title: "Toolchain Refresh Failed",
            message: msg,
            elapsed_ms: 0,
            error_summary: msg,
            ask_start_monitor: false,
          },
        });
      }
    } finally {
      setHardwareBusy((prev) => ({ ...prev, refresh: false }));
    }
  }, [boardTarget, defaultBoardFqbn, dispatch]);

  useEffect(() => {
    if (currentProject) {
      refreshHardware({ silent: true });
    }
  }, [currentProject?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const runSimStep = useCallback(() => {
    if (!currentProject) return;
    const { newState, rungPower, newPrevPower } = runScan(
      currentProject.rungs,
      simState,
      prevSimPower,
      {
        scanMs: DEFAULT_SCAN_INTERVAL_MS,
        boardTarget: currentProject.boardTarget || "nano",
        runtimeSettings: currentProject.runtimeSettings,
      }
    );
    dispatch({ type: "SET_SIM_STATE", payload: newState });
    dispatch({ type: "SET_PREV_SIM_POWER", payload: newPrevPower });
    rungPowerRef.current = rungPower;
  }, [currentProject, simState, prevSimPower, dispatch]);

  useEffect(() => {
    if (simMode === "running") {
      simIntervalRef.current = setInterval(runSimStep, DEFAULT_SCAN_INTERVAL_MS);
    } else if (simIntervalRef.current) {
      clearInterval(simIntervalRef.current);
      simIntervalRef.current = null;
    }
    return () => {
      if (simIntervalRef.current) {
        clearInterval(simIntervalRef.current);
        simIntervalRef.current = null;
      }
    };
  }, [simMode, runSimStep, simIntervalRef]);

  const handleStep = useCallback(() => {
    runSimStep();
    dispatch({ type: "ADD_CONSOLE_MSG", payload: { type: "info", text: "Step executed." } });
  }, [runSimStep, dispatch]);

  useEffect(() => {
    const handleKey = (e) => {
      if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
      const isDiagramLocked = state.simMode === "running" || state.simMode === "monitoring";
      if (e.key === "Delete" || e.key === "Backspace") {
        if (isDiagramLocked) return;
        if (state.selectedElementId && currentProject) {
          for (const rung of currentProject.rungs) {
            for (const [key, el] of Object.entries(rung.cells || {})) {
              if (el.id === state.selectedElementId) {
                dispatch({ type: "REMOVE_ELEMENT", payload: { rungId: rung.id, cellKey: key } });
                return;
              }
            }
          }
        }
      }
      if (e.key === "Escape") {
        dispatch({ type: "SELECT_TOOL", payload: null });
        dispatch({ type: "SELECT_ELEMENT", payload: null });
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [state.selectedElementId, state.simMode, currentProject, dispatch]);

  const openOperationLoading = useCallback((title, message) => {
    setHardwareModal({
      phase: "loading",
      title,
      message,
    });
  }, []);

  const handleBuild = useCallback(async () => {
    if (validation.errors.some((e) => e.level === "error")) {
      setActiveBottomTab("errors");
      dispatch({
        type: "ADD_CONSOLE_MSG",
        payload: { type: "warning", text: "Fix validation errors before build." },
      });
      return;
    }
    setHardwareBusy((prev) => ({ ...prev, build: true }));
    openOperationLoading("Building Sketch", "Compiling generated ladder sketch...");
    try {
      const result = await buildSketch({
        sketch,
        runtime_header: runtime,
        board_fqbn: selectedBoardFqbn || defaultBoardFqbn,
        sketch_name: toSketchName(currentProject?.name),
      });
      dispatch({
        type: "ADD_CONSOLE_MSG",
        payload: { type: result.ok ? "info" : "error", text: result.ok ? "Build completed." : "Build failed." },
      });
      setHardwareModal({
        phase: "result",
        result: {
          ok: !!result.ok,
          title: result.ok ? "Build Succeeded" : "Build Failed",
          message: result.ok ? "Sketch compiled successfully." : "Compiler returned an error.",
          elapsed_ms: Number(result.elapsed_ms || 0),
          command: result?.build?.command || "",
          memory_usage: result?.memory_usage || null,
          error_summary: result.ok ? "" : firstNonEmptyText([result?.build?.stderr, result?.build?.stdout]),
          ask_start_monitor: false,
        },
      });
    } catch (err) {
      const msg = String(err?.message || err);
      dispatch({ type: "ADD_CONSOLE_MSG", payload: { type: "error", text: `Build error: ${msg}` } });
      setHardwareModal({
        phase: "result",
        result: {
          ok: false,
          title: "Build Failed",
          message: msg,
          elapsed_ms: 0,
          error_summary: msg,
          ask_start_monitor: false,
        },
      });
    } finally {
      setHardwareBusy((prev) => ({ ...prev, build: false }));
    }
  }, [currentProject?.name, defaultBoardFqbn, dispatch, openOperationLoading, runtime, selectedBoardFqbn, sketch, validation.errors]);

  const handleUpload = useCallback(async () => {
    if (!selectedPort) {
      dispatch({ type: "ADD_CONSOLE_MSG", payload: { type: "warning", text: "Select serial port before upload." } });
      return;
    }
    if (validation.errors.some((e) => e.level === "error")) {
      setActiveBottomTab("errors");
      dispatch({
        type: "ADD_CONSOLE_MSG",
        payload: { type: "warning", text: "Fix validation errors before upload." },
      });
      return;
    }

    setHardwareBusy((prev) => ({ ...prev, upload: true }));
    openOperationLoading("Uploading Firmware", `Compiling and uploading to ${selectedPort}...`);
    try {
      const result = await uploadSketch({
        sketch,
        runtime_header: runtime,
        board_fqbn: selectedBoardFqbn || defaultBoardFqbn,
        sketch_name: toSketchName(currentProject?.name),
        port: selectedPort,
      });

      dispatch({
        type: "ADD_CONSOLE_MSG",
        payload: { type: result.ok ? "info" : "error", text: result.ok ? "Upload completed." : "Upload failed." },
      });

      setHardwareModal({
        phase: "result",
        result: {
          ok: !!result.ok,
          title: result.ok ? "Upload Succeeded" : "Upload Failed",
          message: result.ok ? "Firmware uploaded to board." : "Upload process returned an error.",
          elapsed_ms: Number(result.elapsed_ms || 0),
          command: result?.upload?.command || result?.compile?.command || "",
          memory_usage: result?.memory_usage || null,
          error_summary: result.ok
            ? ""
            : firstNonEmptyText([result?.upload?.stderr, result?.compile?.stderr, result?.upload?.stdout]),
          ask_start_monitor: !!result.ok,
        },
      });
    } catch (err) {
      const msg = String(err?.message || err);
      dispatch({ type: "ADD_CONSOLE_MSG", payload: { type: "error", text: `Upload error: ${msg}` } });
      setHardwareModal({
        phase: "result",
        result: {
          ok: false,
          title: "Upload Failed",
          message: msg,
          elapsed_ms: 0,
          error_summary: msg,
          ask_start_monitor: false,
        },
      });
    } finally {
      setHardwareBusy((prev) => ({ ...prev, upload: false }));
    }
  }, [currentProject?.name, dispatch, openOperationLoading, runtime, selectedBoardFqbn, selectedPort, sketch, validation.errors, defaultBoardFqbn]);

  const closeHardwareModal = useCallback(() => {
    waitingMonitorStartRef.current = false;
    setMonitorStartBusy(false);
    setHardwareModal(null);
  }, []);

  const handleStartMonitoringAfterUpload = useCallback(() => {
    if (!selectedPort) {
      setHardwareModal({
        phase: "result",
        result: {
          ok: false,
          title: "Cannot Start Monitoring",
          message: "No serial port selected.",
          elapsed_ms: 0,
          error_summary: "Select serial port on toolbar first.",
          ask_start_monitor: false,
        },
      });
      return;
    }
    waitingMonitorStartRef.current = true;
    setMonitorStartBusy(true);
    setActiveBottomTab("simulator");
    openOperationLoading(
      "Starting Hardware Monitor",
      `Connecting ${selectedPort} at ${MONITOR_SERIAL_BAUDRATE} baud...`
    );
    setMonitorStartRequestId((prev) => prev + 1);
  }, [openOperationLoading, selectedPort]);

  const handleExternalMonitorStartResult = useCallback((result) => {
    if (!waitingMonitorStartRef.current) return;
    waitingMonitorStartRef.current = false;
    setMonitorStartBusy(false);
    if (result?.ok) {
      setHardwareModal(null);
      dispatch({
        type: "ADD_CONSOLE_MSG",
        payload: { type: "info", text: "Hardware monitor connected." },
      });
      return;
    }
    const msg = String(result?.error || "Failed to start hardware monitor.");
    dispatch({
      type: "ADD_CONSOLE_MSG",
      payload: { type: "error", text: msg },
    });
    setHardwareModal({
      phase: "result",
      result: {
        ok: false,
        title: "Monitoring Failed",
        message: msg,
        elapsed_ms: 0,
        error_summary: msg,
        ask_start_monitor: false,
      },
    });
  }, [dispatch]);

  const handleSelectBoardFqbn = useCallback((fqbn) => {
    const next = String(fqbn || "").trim();
    if (!next) return;
    setSelectedBoardFqbn(next);
    dispatch({ type: "UPDATE_RUNTIME_SETTINGS", payload: { uploadFqbn: next } });
  }, [dispatch]);

  if (!currentProject) {
    return (
      <div className="flex items-center justify-center h-screen bg-gray-50">
        <p className="text-sm text-gray-400 font-heading">Loading project...</p>
      </div>
    );
  }

  const effectiveRungPower = simMode === "monitoring" ? monitoringRungPower : rungPowerRef.current;

  return (
    <div className="editor-layout" data-testid="editor-page">
      <UnsavedChangesGuard />
      <Toolbar
        onStep={handleStep}
        hardware={{
          boardTarget,
          toolchainStatus,
          compatibleBoards,
          selectedBoardFqbn,
          selectedPort,
          ports: toolchainPorts,
          busy: hardwareBusy,
          disabled: simMode === "monitoring",
          onSelectBoardFqbn: handleSelectBoardFqbn,
          onSelectPort: setSelectedPort,
          onRefreshPorts: () => refreshHardware(),
          onBuild: handleBuild,
          onUpload: handleUpload,
        }}
      />
      <LeftSidebar />
      <LadderCanvas rungPower={effectiveRungPower} />
      <RightSidebar />
      <BottomPanel
        activeTab={activeBottomTab}
        onActiveTabChange={setActiveBottomTab}
        simulatorProps={{
          onStep: handleStep,
          selectedPort,
          externalMonitorStartRequestId: monitorStartRequestId,
          onExternalMonitorStartResult: handleExternalMonitorStartResult,
        }}
      />
      <HardwareOperationModal
        modal={hardwareModal}
        onClose={closeHardwareModal}
        onStartMonitoring={handleStartMonitoringAfterUpload}
        monitorActionBusy={monitorStartBusy}
      />
    </div>
  );
}
