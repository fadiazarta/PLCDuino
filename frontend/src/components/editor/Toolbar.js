import React, { useState } from "react";
import { useProject } from "@/store/ProjectContext";
import { toExportJSON } from "@/lib/projectSchema";
import { NANO_UPLOAD_VARIANTS } from "@/lib/boardProfiles";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  Play, Pause, Square, SkipForward, Save, FolderOpen,
  Plus, Trash2, ArrowUp, ArrowDown, Download, Cpu, RotateCcw,
  Copy, Settings, RefreshCw, Hammer, Upload,
} from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { SaveAsDialog } from "@/components/editor/SaveAsDialog";
import { ProjectSettingsDialog } from "@/components/editor/ProjectSettingsDialog";

function ToolBtn({ icon: Icon, label, onClick, className = "", testId, disabled = false }) {
  return (
    <TooltipProvider delayDuration={300}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            className={`toolbar-btn ${className}`}
            onClick={onClick}
            data-testid={testId}
            disabled={disabled}
            style={{ opacity: disabled ? 0.4 : 1 }}
          >
            <Icon size={15} />
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom" className="text-xs">{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function ToolBtnText({ icon: Icon, label, text, onClick, className = "", testId, disabled = false }) {
  return (
    <TooltipProvider delayDuration={300}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            className={`toolbar-btn ${className}`}
            onClick={onClick}
            data-testid={testId}
            disabled={disabled}
            style={{ opacity: disabled ? 0.4 : 1 }}
          >
            <Icon size={14} />
            <span>{text}</span>
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom" className="text-xs">{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

export const Toolbar = ({ onStep, hardware }) => {
  const navigate = useNavigate();
  const { state, dispatch, saveProject, startSimulation, stopSimulation, pauseSimulation } = useProject();
  const { currentProject, simMode, selectedRungId, isDirty } = state;

  const [showSaveAs, setShowSaveAs] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const isRunning = simMode === "running";
  const isPaused = simMode === "paused";
  const isMonitoring = simMode === "monitoring";
  const isStopped = simMode === "stopped";
  const isDiagramLocked = isRunning || isMonitoring;

  const handleSave = () => {
    if (!currentProject) return;
    saveProject();
    toast.success("Project saved");
    dispatch({ type: "ADD_CONSOLE_MSG", payload: { type: "info", text: "Project saved." } });
  };

  const handleExport = () => {
    if (!currentProject) return;
    const exportData = toExportJSON(currentProject);
    const json = JSON.stringify(exportData, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${currentProject.name.replace(/\s+/g, "_")}.plcduino.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Project exported");
    dispatch({ type: "ADD_CONSOLE_MSG", payload: { type: "info", text: "Project exported to JSON." } });
  };

  const handleAddRung = () => {
    if (isDiagramLocked) return;
    const idx = currentProject?.rungs?.findIndex((r) => r.id === selectedRungId);
    dispatch({ type: "ADD_RUNG", payload: { afterIndex: idx >= 0 ? idx : (currentProject?.rungs?.length || 1) - 1 } });
  };

  const handleDeleteRung = () => {
    if (isDiagramLocked) return;
    if (!selectedRungId) {
      toast.error("Select a rung first");
      return;
    }
    dispatch({ type: "DELETE_RUNG", payload: selectedRungId });
  };

  const handleMoveRung = (dir) => {
    if (isDiagramLocked) return;
    if (!selectedRungId) return;
    dispatch({ type: "MOVE_RUNG", payload: { rungId: selectedRungId, direction: dir } });
  };

  React.useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "s") {
        e.preventDefault();
        handleSave();
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === "S") {
        e.preventDefault();
        setShowSaveAs(true);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const boardOptions = hardware?.boardTarget === "nano"
    ? NANO_UPLOAD_VARIANTS.map((v) => ({ fqbn: v.fqbn, name: v.label }))
    : (hardware?.compatibleBoards || []);
  const hwReady = !!hardware?.toolchainStatus?.ok;
  const portCount = hardware?.ports?.length || 0;
  const isBusy = !!(hardware?.busy?.refresh || hardware?.busy?.build || hardware?.busy?.upload);
  const uploadDisabled = !!(hardware?.disabled || isBusy || !hardware?.selectedPort);
  const buildDisabled = !!(hardware?.disabled || isBusy);

  return (
    <>
      <div className="editor-toolbar" data-testid="editor-toolbar">
        <div className="flex items-center gap-2 mr-3 cursor-pointer" onClick={() => navigate("/")} data-testid="toolbar-home">
          <Cpu size={16} className="text-green-600" />
          <span className="font-heading font-bold text-xs tracking-tight">
            PLC<span className="text-green-600">Duino</span>
          </span>
        </div>

        <div className="toolbar-separator" />

        <div className="toolbar-group">
          <ToolBtn icon={FolderOpen} label="Open Project" onClick={() => navigate("/")} testId="btn-open-project" />
          <ToolBtn icon={Save} label="Save (Ctrl+S)" onClick={handleSave} testId="btn-save" />
          <ToolBtn icon={Copy} label="Save As (Ctrl+Shift+S)" onClick={() => setShowSaveAs(true)} testId="btn-save-as" />
          <ToolBtn icon={Download} label="Export JSON" onClick={handleExport} testId="btn-export" />
        </div>

        <div className="toolbar-separator" />

        <div className="toolbar-group">
          <ToolBtnText icon={Plus} label="Add Rung" text="Rung" onClick={handleAddRung} testId="btn-add-rung" disabled={isDiagramLocked} />
          <ToolBtn icon={Trash2} label="Delete Rung" onClick={handleDeleteRung} testId="btn-delete-rung" disabled={isDiagramLocked} />
          <ToolBtn icon={ArrowUp} label="Move Rung Up" onClick={() => handleMoveRung(-1)} testId="btn-move-rung-up" disabled={isDiagramLocked} />
          <ToolBtn icon={ArrowDown} label="Move Rung Down" onClick={() => handleMoveRung(1)} testId="btn-move-rung-down" disabled={isDiagramLocked} />
        </div>

        <div className="toolbar-separator" />

        <div className="toolbar-group">
          <ToolBtn icon={Play} label="Run Simulation" onClick={startSimulation} className="sim-run" testId="btn-run-sim" disabled={isRunning || isMonitoring} />
          <ToolBtn icon={Pause} label="Pause Simulation" onClick={pauseSimulation} testId="btn-pause-sim" disabled={!isRunning} />
          <ToolBtn icon={SkipForward} label="Step" onClick={onStep} testId="btn-step-sim" disabled={isRunning || isMonitoring} />
          <ToolBtn icon={Square} label="Stop Simulation" onClick={stopSimulation} className="sim-stop" testId="btn-stop-sim" disabled={isStopped || isMonitoring} />
          <ToolBtn icon={RotateCcw} label="Reset Simulation" onClick={stopSimulation} testId="btn-reset-sim" disabled={isMonitoring} />
        </div>

        <div className="toolbar-separator" />

        <div className="toolbar-group toolbar-hardware-group" data-testid="toolbar-hardware">
          <span className={`toolbar-hw-status ${hwReady ? "ok" : "warn"}`}>
            {hwReady ? "HW Ready" : "HW Offline"}
          </span>
          <select
            className="toolbar-select"
            value={hardware?.selectedPort || ""}
            onChange={(e) => hardware?.onSelectPort?.(e.target.value)}
            disabled={isBusy || !portCount}
            data-testid="toolbar-port-select"
          >
            <option value="">{portCount ? "Select Port" : "No Port"}</option>
            {(hardware?.ports || []).map((port) => (
              <option key={port.address} value={port.address}>
                {port.label || port.address}
              </option>
            ))}
          </select>
          <button
            className="toolbar-mini-btn"
            onClick={hardware?.onRefreshPorts}
            disabled={!!hardware?.busy?.refresh}
            title="Refresh Ports"
            data-testid="toolbar-refresh-ports"
          >
            <RefreshCw size={12} className={hardware?.busy?.refresh ? "spin" : ""} />
          </button>
          <select
            className="toolbar-select board"
            value={hardware?.selectedBoardFqbn || ""}
            onChange={(e) => hardware?.onSelectBoardFqbn?.(e.target.value)}
            disabled={isBusy}
            data-testid="toolbar-board-select"
          >
            {boardOptions.map((board) => (
              <option key={board.fqbn} value={board.fqbn}>
                {board.name || board.fqbn}
              </option>
            ))}
          </select>
          <button
            className="toolbar-mini-btn"
            onClick={hardware?.onBuild}
            disabled={buildDisabled}
            data-testid="toolbar-build-btn"
          >
            <Hammer size={12} />
            <span>{hardware?.busy?.build ? "Building..." : "Build"}</span>
          </button>
          <button
            className="toolbar-mini-btn primary"
            onClick={hardware?.onUpload}
            disabled={uploadDisabled}
            data-testid="toolbar-upload-btn"
          >
            <Upload size={12} />
            <span>{hardware?.busy?.upload ? "Uploading..." : "Upload"}</span>
          </button>
          <span className="toolbar-port-badge">{hardware?.selectedPort || `${portCount} Port`}</span>
        </div>

        <div className="toolbar-separator" />

        <div className="flex items-center gap-2 ml-2">
          <div className={`w-2 h-2 rounded-full ${isRunning ? "bg-green-500 animate-pulse" : isMonitoring ? "bg-blue-500" : isPaused ? "bg-yellow-500" : "bg-gray-300"}`} />
          <span className="text-xs text-gray-500 font-heading" data-testid="sim-status">
            {isRunning ? "RUN" : isMonitoring ? "MONITOR" : isPaused ? "PAUSE" : "STOP"}
          </span>
        </div>

        <div className="flex-1" />

        <div className="flex items-center gap-2">
          <div className="save-status-indicator" data-testid="save-status">
            <div className={`save-status-dot ${isDirty ? "unsaved" : "saved"}`} />
            <span className={`save-status-text ${isDirty ? "unsaved" : "saved"}`}>
              {isDirty ? "Unsaved" : "Saved"}
            </span>
          </div>

          <button
            className="toolbar-project-name"
            onClick={() => {
              if (isDiagramLocked) return;
              setShowSettings(true);
            }}
            data-testid="project-name-toolbar"
            title="Project Settings"
            disabled={isDiagramLocked}
            style={{ opacity: isDiagramLocked ? 0.55 : 1, cursor: isDiagramLocked ? "not-allowed" : "pointer" }}
          >
            <span className="truncate max-w-[180px]">{currentProject?.name || ""}</span>
            <Settings size={12} className="text-gray-400 flex-shrink-0" />
          </button>
        </div>
      </div>

      <SaveAsDialog open={showSaveAs} onClose={() => setShowSaveAs(false)} />
      <ProjectSettingsDialog open={showSettings} onClose={() => setShowSettings(false)} />
    </>
  );
};
