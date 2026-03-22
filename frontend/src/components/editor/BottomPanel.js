import { useState, useMemo, useEffect, useCallback } from "react";
import { useProject } from "@/store/ProjectContext";
import { generateMainSketch, generateRuntimeHeader, generateNotes } from "@/lib/codeGenerator";
import { validateProject } from "@/lib/validation";
import { SimulatorPanel } from "@/components/editor/SimulatorPanel";
import {
  Terminal, Activity, Code, AlertTriangle,
  Copy, Download, FileCode, BookOpen, FileText,
} from "lucide-react";
import { toast } from "sonner";

const MAIN_TABS = [
  { id: "console", label: "Console", icon: Terminal },
  { id: "simulator", label: "Simulator", icon: Activity },
  { id: "code", label: "Code Preview", icon: Code },
  { id: "errors", label: "Errors", icon: AlertTriangle },
];

const CODE_SUBTABS = [
  { id: "sketch", label: "Sketch", icon: FileCode },
  { id: "runtime", label: "Runtime", icon: FileText },
  { id: "notes", label: "Notes", icon: BookOpen },
];

export const BottomPanel = ({
  activeTab,
  onActiveTabChange,
  simulatorProps = {},
}) => {
  const [internalActiveTab, setInternalActiveTab] = useState("console");
  const [codeSubTab, setCodeSubTab] = useState("sketch");
  const { state } = useProject();
  const { currentProject, consoleMessages, simMode } = state;

  const resolvedActiveTab = activeTab || internalActiveTab;
  const setActiveTab = useCallback((nextTab) => {
    if (typeof onActiveTabChange === "function") {
      onActiveTabChange(nextTab);
      return;
    }
    setInternalActiveTab(nextTab);
  }, [onActiveTabChange]);

  const sketch = useMemo(() => generateMainSketch(currentProject), [currentProject]);
  const runtime = useMemo(() => generateRuntimeHeader(currentProject), [currentProject]);
  const notes = useMemo(() => generateNotes(currentProject), [currentProject]);

  const validation = useMemo(() => validateProject(currentProject), [currentProject]);

  const activeCode = codeSubTab === "sketch" ? sketch : codeSubTab === "runtime" ? runtime : notes;
  const activeFilename = codeSubTab === "sketch"
    ? `${(currentProject?.name || "project").replace(/\s+/g, "_")}.ino`
    : codeSubTab === "runtime"
    ? "plcduino_runtime.h"
    : "notes.txt";

  useEffect(() => {
    if (simMode === "running" || simMode === "paused" || simMode === "monitoring") {
      setActiveTab("simulator");
    }
  }, [simMode, setActiveTab]);

  const handleCopy = useCallback(() => {
    navigator.clipboard.writeText(activeCode);
    toast.success(`Copied ${activeFilename}`);
  }, [activeCode, activeFilename]);

  const handleDownload = useCallback(() => {
    const blob = new Blob([activeCode], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = activeFilename;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Downloaded ${activeFilename}`);
  }, [activeCode, activeFilename]);

  return (
    <div className="editor-bottom-panel" data-testid="bottom-panel">
      <div className="bottom-tabs">
        {MAIN_TABS.map((tab) => {
          const Icon = tab.icon;
          const errCount = tab.id === "errors" ? validation.errors.length : 0;
          return (
            <button
              key={tab.id}
              className={`bottom-tab ${resolvedActiveTab === tab.id ? "active" : ""}`}
              onClick={() => setActiveTab(tab.id)}
              data-testid={`tab-${tab.id}`}
            >
              <Icon size={13} />
              <span>{tab.label}</span>
              {errCount > 0 && (
                <span className="inline-flex items-center justify-center w-4 h-4 text-[9px] font-bold text-white bg-red-500 rounded-full">
                  {errCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="bottom-content">
        {resolvedActiveTab === "console" && (
          <div data-testid="console-content">
            {consoleMessages.length === 0 ? (
              <p className="text-xs text-gray-400">No messages.</p>
            ) : (
              <div className="space-y-0.5">
                {consoleMessages.map((msg, i) => (
                  <div key={i} className={`console-msg ${msg.type}`}>
                    <span className="text-gray-400 mr-2">
                      {new Date(msg.time).toLocaleTimeString()}
                    </span>
                    {msg.text}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {resolvedActiveTab === "simulator" && <SimulatorPanel {...simulatorProps} />}

        {resolvedActiveTab === "code" && (
          <div className="code-panel" data-testid="code-preview-content">
            <div className="code-subtab-bar">
              <div className="code-subtabs">
                {CODE_SUBTABS.map((tab) => {
                  const Icon = tab.icon;
                  return (
                    <button
                      key={tab.id}
                      className={`code-subtab ${codeSubTab === tab.id ? "active" : ""}`}
                      onClick={() => setCodeSubTab(tab.id)}
                      data-testid={`code-subtab-${tab.id}`}
                    >
                      <Icon size={12} />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>
              <div className="code-actions">
                <span className="code-filename" data-testid="code-filename">
                  {activeFilename}
                </span>
                <button
                  onClick={handleCopy}
                  className="code-action-btn"
                  title="Copy to clipboard"
                  data-testid="btn-copy-code"
                >
                  <Copy size={12} />
                  <span>Copy</span>
                </button>
                <button
                  onClick={handleDownload}
                  className="code-action-btn"
                  title={`Download ${activeFilename}`}
                  data-testid="btn-download-code"
                >
                  <Download size={12} />
                  <span>Save</span>
                </button>
              </div>
            </div>

            <pre className="code-preview" data-testid="code-preview-block">
              {activeCode}
            </pre>
          </div>
        )}

        {resolvedActiveTab === "errors" && (
          <div data-testid="errors-content">
            {validation.errors.length === 0 ? (
              <div className="flex items-center gap-2 text-xs text-green-600">
                <div className="w-2 h-2 rounded-full bg-green-500" />
                No errors or warnings
              </div>
            ) : (
              <div className="space-y-1">
                {validation.errors.map((err, i) => (
                  <div
                    key={i}
                    className={`flex items-start gap-2 text-xs py-1 border-b border-gray-100 ${
                      err.level === "error" ? "text-red-600" : "text-yellow-600"
                    }`}
                  >
                    <AlertTriangle size={12} className="mt-0.5 flex-shrink-0" />
                    <span>{err.message}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
