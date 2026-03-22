import React, { useState, useEffect, useRef } from "react";
import { useProject } from "@/store/ProjectContext";
import { BOARD_TARGETS } from "@/lib/projectSchema";
import {
  NANO_UPLOAD_VARIANTS,
  getBoardFqbn,
  isUploadFqbnCompatible,
} from "@/lib/boardProfiles";
import { getProjectRuntimeSettings } from "@/lib/runtimeSettings";
import { X, Check } from "lucide-react";
import { toast } from "sonner";

function formatRangeList(ranges = []) {
  if (!Array.isArray(ranges) || ranges.length === 0) return "";
  return ranges
    .map((range) => {
      const start = Number(range?.start);
      const end = Number(range?.end);
      if (!Number.isInteger(start) || !Number.isInteger(end)) return null;
      if (start === end) return String(start);
      return `${start}-${end}`;
    })
    .filter(Boolean)
    .join(", ");
}

function parseRangeList(text, label) {
  const raw = String(text || "").trim();
  if (!raw) return [];
  const out = [];
  const tokens = raw.split(",").map((t) => t.trim()).filter(Boolean);
  for (const token of tokens) {
    const single = token.match(/^(\d+)$/);
    if (single) {
      const n = Number(single[1]);
      out.push({ start: n, end: n });
      continue;
    }
    const span = token.match(/^(\d+)\s*-\s*(\d+)$/);
    if (!span) {
      throw new Error(`${label}: format tidak valid "${token}"`);
    }
    const start = Number(span[1]);
    const end = Number(span[2]);
    if (end < start) {
      throw new Error(`${label}: range ${start}-${end} tidak valid`);
    }
    out.push({ start, end });
  }
  return out;
}

function formatOverrideMap(overrides = {}) {
  if (!overrides || typeof overrides !== "object") return "";
  return Object.entries(overrides)
    .map(([addr, ms]) => {
      const key = String(addr || "").toUpperCase();
      return `${key}:${ms}`;
    })
    .join(", ");
}

function parseOverrideMap(text) {
  const raw = String(text || "").trim();
  if (!raw) return {};
  const out = {};
  const tokens = raw
    .split(/[\n,;]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  for (const token of tokens) {
    const match = token.match(/^([xX]\d+)\s*[:=]\s*(\d+)$/);
    if (!match) {
      throw new Error(`Input override format tidak valid "${token}". Gunakan X0:30`);
    }
    const addr = match[1].toUpperCase();
    const ms = Number(match[2]);
    out[addr] = ms;
  }
  return out;
}

export const ProjectSettingsDialog = ({ open, onClose }) => {
  const { state, dispatch } = useProject();
  const { currentProject } = state;
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [boardTarget, setBoardTarget] = useState("nano");
  const [uploadFqbn, setUploadFqbn] = useState(getBoardFqbn("nano"));
  const [watchdogEnabled, setWatchdogEnabled] = useState(false);
  const [watchdogTimeoutMs, setWatchdogTimeoutMs] = useState(1000);
  const [defaultDebounceMs, setDefaultDebounceMs] = useState(0);
  const [inputOverrideText, setInputOverrideText] = useState("");
  const [retentiveEnabled, setRetentiveEnabled] = useState(false);
  const [mRangesText, setMRangesText] = useState("");
  const [cRangesText, setCRangesText] = useState("");
  const [retentiveWriteThrottleMs, setRetentiveWriteThrottleMs] = useState(2000);
  const inputRef = useRef(null);

  useEffect(() => {
    if (open && currentProject) {
      setName(currentProject.name || "");
      setDescription(currentProject.description || "");
      const nextBoardTarget = currentProject.boardTarget || "nano";
      const runtimeSettings = getProjectRuntimeSettings(currentProject);
      setBoardTarget(nextBoardTarget);
      setUploadFqbn(runtimeSettings.uploadFqbn || getBoardFqbn(nextBoardTarget));
      setWatchdogEnabled(!!runtimeSettings.watchdog?.enabled);
      setWatchdogTimeoutMs(Number(runtimeSettings.watchdog?.timeoutMs) || 1000);
      setDefaultDebounceMs(Number(runtimeSettings.inputFilter?.defaultDebounceMs) || 0);
      setInputOverrideText(formatOverrideMap(runtimeSettings.inputFilter?.overrides || {}));
      setRetentiveEnabled(!!runtimeSettings.retentive?.enabled);
      setMRangesText(formatRangeList(runtimeSettings.retentive?.mRanges || []));
      setCRangesText(formatRangeList(runtimeSettings.retentive?.cRanges || []));
      setRetentiveWriteThrottleMs(Number(runtimeSettings.retentive?.writeThrottleMs) || 2000);
      setTimeout(() => inputRef.current?.focus(), 80);
    }
  }, [open, currentProject]);

  const handleApply = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      toast.error("Project name is required");
      return;
    }
    let parsedOverrides = {};
    let parsedMRanges = [];
    let parsedCRanges = [];
    try {
      parsedOverrides = parseOverrideMap(inputOverrideText);
      parsedMRanges = parseRangeList(mRangesText, "M ranges");
      parsedCRanges = parseRangeList(cRangesText, "C ranges");
    } catch (err) {
      toast.error(String(err?.message || err));
      return;
    }

    const watchdogMs = Number(watchdogTimeoutMs);
    const debounceMs = Number(defaultDebounceMs);
    const writeThrottleMs = Number(retentiveWriteThrottleMs);
    if (!Number.isFinite(watchdogMs) || watchdogMs < 250) {
      toast.error("Watchdog timeout minimal 250 ms");
      return;
    }
    if (!Number.isFinite(debounceMs) || debounceMs < 0) {
      toast.error("Default debounce harus >= 0 ms");
      return;
    }
    if (!Number.isFinite(writeThrottleMs) || writeThrottleMs < 200) {
      toast.error("Retentive write throttle minimal 200 ms");
      return;
    }

    const resolvedUploadFqbn = isUploadFqbnCompatible(boardTarget, uploadFqbn)
      ? uploadFqbn
      : getBoardFqbn(boardTarget);
    dispatch({
      type: "UPDATE_PROJECT_META",
      payload: {
        name: trimmed,
        description: description.trim(),
        boardTarget,
        runtimeSettings: {
          uploadFqbn: resolvedUploadFqbn,
          watchdog: {
            enabled: watchdogEnabled,
            timeoutMs: watchdogMs,
          },
          inputFilter: {
            defaultDebounceMs: debounceMs,
            overrides: parsedOverrides,
          },
          retentive: {
            enabled: retentiveEnabled,
            mRanges: parsedMRanges,
            cRanges: parsedCRanges,
            writeThrottleMs,
          },
        },
      },
    });
    toast.success("Project settings updated");
    onClose();
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && e.target.tagName !== "TEXTAREA") handleApply();
    if (e.key === "Escape") onClose();
  };

  if (!open) return null;

  const boards = Object.entries(BOARD_TARGETS);

  return (
    <div className="plc-dialog-backdrop" onClick={onClose} data-testid="project-settings-dialog">
      <div
        className="plc-dialog"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 620 }}
        role="dialog"
        aria-modal="true"
        aria-label="Project Settings"
      >
        <div className="plc-dialog-header">
          <span>Project Settings</span>
          <button className="plc-dialog-close" onClick={onClose}>
            <X size={14} />
          </button>
        </div>
        <div className="plc-dialog-body">
          {/* Name */}
          <div className="mb-3">
            <label className="plc-field-label">Name</label>
            <input
              ref={inputRef}
              className="plc-field-input w-full"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={handleKeyDown}
              maxLength={120}
              spellCheck={false}
              data-testid="settings-name-input"
            />
          </div>

          {/* Description */}
          <div className="mb-3">
            <label className="plc-field-label">Description</label>
            <textarea
              className="plc-field-input w-full"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Optional"
              style={{ resize: "none", height: "auto", minHeight: 48 }}
              data-testid="settings-description-input"
            />
          </div>

          {/* Board Target */}
          <div className="mb-2">
            <label className="plc-field-label">Board Target</label>
            <div className="grid grid-cols-2 gap-1.5 mt-1">
              {boards.map(([key, board]) => (
                <button
                  key={key}
                  className={`plc-board-option ${boardTarget === key ? "selected" : ""}`}
                  onClick={() => {
                    setBoardTarget(key);
                    if (!isUploadFqbnCompatible(key, uploadFqbn)) {
                      setUploadFqbn(getBoardFqbn(key));
                    }
                  }}
                  data-testid={`board-option-${key}`}
                >
                  <span className="font-heading font-semibold text-[11px]">{board.label}</span>
                  <span className="text-[9px] text-gray-400 font-mono">
                    D:{board.digital} A:{board.analog}
                  </span>
                  {boardTarget === key && <Check size={12} className="plc-board-check" />}
                </button>
              ))}
            </div>
          </div>

          <div className="mb-3 mt-2 pt-2 border-t border-gray-100">
            <label className="plc-field-label">Runtime Settings</label>

            <div className="mt-2 grid grid-cols-2 gap-2">
              <div>
                <label className="plc-field-label">Upload Profile (FQBN)</label>
                {boardTarget === "nano" ? (
                  <select
                    className="plc-field-input w-full"
                    value={uploadFqbn}
                    onChange={(e) => setUploadFqbn(e.target.value)}
                  >
                    {NANO_UPLOAD_VARIANTS.map((variant) => (
                      <option key={variant.fqbn} value={variant.fqbn}>
                        {variant.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    className="plc-field-input w-full"
                    value={getBoardFqbn(boardTarget, uploadFqbn)}
                    readOnly
                  />
                )}
              </div>

              <div>
                <label className="plc-field-label">Watchdog Timeout (ms)</label>
                <input
                  type="number"
                  min={250}
                  className="plc-field-input w-full"
                  value={watchdogTimeoutMs}
                  onChange={(e) => setWatchdogTimeoutMs(e.target.value)}
                />
              </div>
            </div>

            <div className="mt-2 flex items-center gap-2">
              <input
                id="watchdog-enabled"
                type="checkbox"
                checked={watchdogEnabled}
                onChange={(e) => setWatchdogEnabled(e.target.checked)}
              />
              <label htmlFor="watchdog-enabled" className="text-[11px] text-gray-600 font-heading">
                Enable Watchdog
              </label>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2">
              <div>
                <label className="plc-field-label">Default Debounce X (ms)</label>
                <input
                  type="number"
                  min={0}
                  className="plc-field-input w-full"
                  value={defaultDebounceMs}
                  onChange={(e) => setDefaultDebounceMs(e.target.value)}
                />
              </div>
              <div>
                <label className="plc-field-label">Retentive Write Throttle (ms)</label>
                <input
                  type="number"
                  min={200}
                  className="plc-field-input w-full"
                  value={retentiveWriteThrottleMs}
                  onChange={(e) => setRetentiveWriteThrottleMs(e.target.value)}
                />
              </div>
            </div>

            <div className="mt-2">
              <label className="plc-field-label">Input Debounce Overrides (contoh: X0:30, X1:50)</label>
              <textarea
                className="plc-field-input w-full"
                rows={2}
                value={inputOverrideText}
                onChange={(e) => setInputOverrideText(e.target.value)}
                placeholder="X0:30, X1:50"
                style={{ resize: "none", height: "auto", minHeight: 44 }}
              />
            </div>

            <div className="mt-2 flex items-center gap-2">
              <input
                id="retentive-enabled"
                type="checkbox"
                checked={retentiveEnabled}
                onChange={(e) => setRetentiveEnabled(e.target.checked)}
              />
              <label htmlFor="retentive-enabled" className="text-[11px] text-gray-600 font-heading">
                Enable Retentive M/C
              </label>
            </div>

            <div className="mt-2 grid grid-cols-2 gap-2">
              <div>
                <label className="plc-field-label">M Retentive Ranges (0-3,10)</label>
                <input
                  className="plc-field-input w-full"
                  value={mRangesText}
                  onChange={(e) => setMRangesText(e.target.value)}
                  placeholder="0-3, 10"
                />
              </div>
              <div>
                <label className="plc-field-label">C Retentive Ranges (0-1)</label>
                <input
                  className="plc-field-input w-full"
                  value={cRangesText}
                  onChange={(e) => setCRangesText(e.target.value)}
                  placeholder="0-1"
                />
              </div>
            </div>
          </div>

          {/* Metadata */}
          {currentProject && (
            <div className="mt-3 pt-2 border-t border-gray-100">
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[10px] text-gray-400">
                <div>Schema</div>
                <div className="font-mono">v{currentProject.schemaVersion || 1}</div>
                <div>Created</div>
                <div className="font-mono">{new Date(currentProject.createdAt).toLocaleDateString()}</div>
                <div>Updated</div>
                <div className="font-mono">{new Date(currentProject.updatedAt).toLocaleDateString()}</div>
                {currentProject.savedAt && (
                  <>
                    <div>Last Saved</div>
                    <div className="font-mono">{new Date(currentProject.savedAt).toLocaleString()}</div>
                  </>
                )}
                <div>Rungs</div>
                <div className="font-mono">{currentProject.rungs?.length || 0}</div>
              </div>
            </div>
          )}
        </div>
        <div className="plc-dialog-footer">
          <button className="plc-btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="plc-btn-primary" onClick={handleApply} data-testid="settings-apply">
            Apply
          </button>
        </div>
      </div>
    </div>
  );
};
