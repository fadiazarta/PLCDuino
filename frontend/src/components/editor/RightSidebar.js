import { useEffect, useRef } from "react";
import { useProject } from "@/store/ProjectContext";
import { validateAddress, getAddressReference } from "@/lib/validation";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Trash2, Check, X } from "lucide-react";

const PREFIXES = ["X", "Y", "A", "M", "T", "C", "D"];

export const RightSidebar = () => {
  const { state, dispatch, ELEMENT_TYPES } = useProject();
  const { currentProject, selectedElementId, selectedRungId, simMode } = state;
  const boardTarget = currentProject?.boardTarget || "nano";
  const isDiagramLocked = simMode === "running" || simMode === "monitoring";
  const addrInputRef = useRef(null);

  // Find selected element
  let selectedElement = null;
  let selectedRung = null;
  let selectedCellKey = null;

  if (currentProject && selectedElementId) {
    for (const rung of currentProject.rungs) {
      for (const [key, el] of Object.entries(rung.cells || {})) {
        if (el.id === selectedElementId) {
          selectedElement = el;
          selectedRung = rung;
          selectedCellKey = key;
          break;
        }
      }
      if (selectedElement) break;
    }
  }

  const rungForComment = currentProject?.rungs?.find((r) => r.id === selectedRungId);

  // Auto-focus address input only when sidebar is the primary editing target
  // (Do NOT auto-focus when inline canvas editor might be open)
  useEffect(() => {
    // Slight delay to avoid stealing focus from the inline canvas editor
    const t = setTimeout(() => {
      if (isDiagramLocked) return;
      const activeTag = String(document.activeElement?.tagName || "").toLowerCase();
      const isTypingTarget =
        document.activeElement?.isContentEditable ||
        activeTag === "input" ||
        activeTag === "textarea" ||
        activeTag === "select";
      if (selectedElement && addrInputRef.current && !isTypingTarget) {
        addrInputRef.current.focus();
      }
    }, 200);
    return () => clearTimeout(t);
  }, [selectedElementId, isDiagramLocked]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleAddressChange = (newAddress) => {
    if (isDiagramLocked) return;
    if (!selectedRung || !selectedCellKey) return;
    dispatch({
      type: "UPDATE_ELEMENT",
      payload: { rungId: selectedRung.id, cellKey: selectedCellKey, changes: { address: newAddress.toUpperCase() } },
    });
  };

  const handleLabelChange = (newLabel) => {
    if (isDiagramLocked) return;
    if (!selectedRung || !selectedCellKey) return;
    dispatch({
      type: "UPDATE_ELEMENT",
      payload: { rungId: selectedRung.id, cellKey: selectedCellKey, changes: { label: newLabel } },
    });
  };

  const handleParamChange = (key, value) => {
    if (isDiagramLocked) return;
    if (!selectedRung || !selectedCellKey || !selectedElement) return;
    const params = { ...selectedElement.params, [key]: parseInt(value, 10) || 0 };
    dispatch({
      type: "UPDATE_ELEMENT",
      payload: { rungId: selectedRung.id, cellKey: selectedCellKey, changes: { params } },
    });
  };

  const handleDelete = () => {
    if (isDiagramLocked) return;
    if (!selectedRung || !selectedCellKey) return;
    dispatch({ type: "REMOVE_ELEMENT", payload: { rungId: selectedRung.id, cellKey: selectedCellKey } });
  };

  const handlePrefixClick = (prefix) => {
    if (isDiagramLocked) return;
    if (!selectedElement || !selectedRung || !selectedCellKey) return;
    const currentNum = selectedElement.address?.replace(/^[A-Z]/i, "") || "0";
    handleAddressChange(prefix + currentNum);
    addrInputRef.current?.focus();
  };

  const handleRungCommentChange = (comment) => {
    if (isDiagramLocked) return;
    if (!rungForComment) return;
    dispatch({ type: "UPDATE_RUNG_COMMENT", payload: { rungId: rungForComment.id, comment } });
  };

  const addrValidation = selectedElement
    ? validateAddress(selectedElement.address, boardTarget)
    : null;
  const addressReference = getAddressReference(boardTarget);

  return (
    <div className="editor-right-sidebar" data-testid="right-sidebar">
      <ScrollArea className="h-full">
        {/* Header */}
        <div className="sidebar-section">
          <div className="sidebar-header">
            <span>Element Properties</span>
          </div>
        </div>

        {selectedElement ? (
          <div className="px-3 py-2">
            {/* Type + Delete â€” single compact row */}
            <div className="flex items-center justify-between mb-2">
              <span className="inline-flex items-center px-1.5 py-0.5 text-[10px] font-heading font-semibold bg-blue-50 text-blue-700 border border-blue-200 tracking-wide">
                {ELEMENT_TYPES[selectedElement.type]?.label || selectedElement.type}
              </span>
              <div className="flex items-center gap-1 text-[10px] text-gray-400 font-mono">
                <span>R{selectedElement.row}:C{selectedElement.col}</span>
                <button
                  onClick={handleDelete}
                  className="text-gray-400 hover:text-red-500 p-0.5 ml-1"
                  data-testid="btn-delete-element"
                  disabled={isDiagramLocked}
                  style={{ opacity: isDiagramLocked ? 0.45 : 1, cursor: isDiagramLocked ? "not-allowed" : "pointer" }}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            </div>

            {/* â”€â”€ Address Input â”€â”€ */}
            <div className="mb-1">
              <label className="text-[10px] font-heading font-semibold text-gray-500 uppercase tracking-wider">
                Address
              </label>
              <div className="flex items-center gap-1 mt-0.5">
                <div className="relative flex-1">
                  <input
                    ref={addrInputRef}
                    className="property-input w-full pr-6"
                    value={selectedElement.address}
                    onChange={(e) => handleAddressChange(e.target.value)}
                    placeholder="e.g. X0"
                    spellCheck={false}
                    autoComplete="off"
                    data-testid="input-element-address"
                    disabled={isDiagramLocked}
                    style={{
                      borderColor: addrValidation?.valid ? "#16A34A" : selectedElement.address?.length > 0 ? "#EF4444" : undefined,
                    }}
                  />
                  {/* Inline validation icon */}
                  <span className="absolute right-1.5 top-1/2 -translate-y-1/2">
                    {addrValidation?.valid ? (
                      <Check size={12} className="text-green-600" />
                    ) : selectedElement.address?.length > 0 ? (
                      <X size={12} className="text-red-500" />
                    ) : null}
                  </span>
                </div>
              </div>
              {/* Validation message */}
              {addrValidation && !addrValidation.valid && selectedElement.address?.length > 0 && (
                <p className="text-[10px] text-red-500 mt-0.5 leading-tight">{addrValidation.error}</p>
              )}
              {addrValidation?.valid && (
                <p className="text-[10px] text-green-700 mt-0.5">{addrValidation.label} #{addrValidation.number}</p>
              )}
            </div>

            {/* Quick prefix buttons */}
            <div className="flex gap-0.5 mt-1 mb-2">
              {PREFIXES.map((p) => (
                <button
                  key={p}
                  onClick={() => handlePrefixClick(p)}
                  className={`flex-1 h-5 text-[10px] font-mono font-bold border transition-colors ${
                    selectedElement.address?.charAt(0)?.toUpperCase() === p
                      ? "bg-blue-100 border-blue-400 text-blue-700"
                      : "bg-gray-50 border-gray-200 text-gray-500 hover:bg-gray-100 hover:border-gray-300"
                  }`}
                  data-testid={`prefix-btn-${p}`}
                  disabled={isDiagramLocked}
                  style={{ opacity: isDiagramLocked ? 0.45 : 1, cursor: isDiagramLocked ? "not-allowed" : "pointer" }}
                >
                  {p}
                </button>
              ))}
            </div>

            <Separator className="my-2" />

            {/* Label */}
            <div className="mb-2">
              <label className="text-[10px] font-heading font-semibold text-gray-500 uppercase tracking-wider">
                Comment / Label
              </label>
              <input
                className="property-input w-full mt-0.5"
              value={selectedElement.label || ""}
              onChange={(e) => handleLabelChange(e.target.value)}
              placeholder="Optional"
              data-testid="input-element-label"
              disabled={isDiagramLocked}
              style={{ fontFamily: "'Inter', sans-serif" }}
            />
            </div>

            {/* Timer params */}
            {selectedElement.type === "TIMER" && (
              <>
                <Separator className="my-2" />
                <label className="text-[10px] font-heading font-semibold text-gray-500 uppercase tracking-wider">
                  Timer (TON)
                </label>
                <div className="grid grid-cols-2 gap-1.5 mt-1">
                  <div>
                    <span className="text-[9px] text-gray-400 font-mono">PT</span>
                    <input
                      className="property-input w-full"
                      type="number"
                      min="1"
                      value={selectedElement.params?.preset || 10}
                      onChange={(e) => handleParamChange("preset", e.target.value)}
                      data-testid="input-timer-preset"
                      disabled={isDiagramLocked}
                    />
                  </div>
                  <div>
                    <span className="text-[9px] text-gray-400 font-mono">TB (ms)</span>
                    <input
                      className="property-input w-full"
                      type="number"
                      min="1"
                      value={selectedElement.params?.timeBase || 100}
                      onChange={(e) => handleParamChange("timeBase", e.target.value)}
                      data-testid="input-timer-timebase"
                      disabled={isDiagramLocked}
                    />
                  </div>
                </div>
                <p className="text-[9px] text-gray-400 mt-0.5 font-mono">
                  = {(selectedElement.params?.preset || 10) * (selectedElement.params?.timeBase || 100)} ms
                </p>
              </>
            )}

            {/* Counter params */}
            {selectedElement.type === "COUNTER" && (
              <>
                <Separator className="my-2" />
                <label className="text-[10px] font-heading font-semibold text-gray-500 uppercase tracking-wider">
                  Counter (CNT)
                </label>
                <div className="mt-1">
                  <span className="text-[9px] text-gray-400 font-mono">PV (Preset)</span>
                  <input
                    className="property-input w-full"
                    type="number"
                    min="1"
                    value={selectedElement.params?.preset || 10}
                    onChange={(e) => handleParamChange("preset", e.target.value)}
                    data-testid="input-counter-preset"
                    disabled={isDiagramLocked}
                  />
                </div>
              </>
            )}
            {isDiagramLocked && (
              <p className="text-[10px] text-amber-700 mt-2">
                RUN or Hardware Monitor active: ladder edit dikunci. Stop mode aktif untuk mengubah elemen.
              </p>
            )}
          </div>
        ) : (
          /* â”€â”€ No selection: show address reference table â”€â”€ */
          <div className="px-3 py-2">
            <p className="text-[10px] text-gray-400 mb-2">
              Navigate with arrow keys. Press Enter or double-click an element to edit its properties.
            </p>
            <Separator className="my-2" />
            <label className="text-[10px] font-heading font-semibold text-gray-500 uppercase tracking-wider">
              Address Reference
            </label>
            <table className="w-full mt-1.5 text-[10px]" data-testid="address-reference-table">
              <thead>
                <tr className="text-gray-400 font-heading uppercase tracking-wider">
                  <th className="text-left py-0.5 font-semibold">Prefix</th>
                  <th className="text-left py-0.5 font-semibold">Type</th>
                  <th className="text-left py-0.5 font-semibold">Range</th>
                </tr>
              </thead>
              <tbody>
                {addressReference.map((r) => (
                  <tr key={r.prefix} className="border-t border-gray-100">
                    <td className="py-1 font-mono font-bold text-blue-700">{r.prefix}</td>
                    <td className="py-1 text-gray-600">{r.label}</td>
                    <td className="py-1 font-mono text-gray-500">{r.range}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-2 p-1.5 bg-gray-50 border border-gray-200 text-[9px] text-gray-500 leading-relaxed">
              <p className="font-semibold text-gray-600 mb-0.5">Addressing</p>
              <p>Type addresses directly on elements: X0, Y0, M0, T0, C0, D0</p>
              <p className="mt-0.5">Double-click an element on the ladder to edit inline.</p>
            </div>
          </div>
        )}

        <Separator />

        {/* Rung comment */}
        <div className="sidebar-section">
          <div className="sidebar-header">
            <span>Rung</span>
          </div>
          <div className="px-3 py-2">
            {rungForComment ? (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] font-mono text-gray-500">
                    Rung {String(rungForComment.number).padStart(3, "0")}
                  </span>
                  <span className="text-[9px] text-gray-400">
                    {Object.keys(rungForComment.cells || {}).length} elements
                  </span>
                </div>
                <textarea
                  className="w-full h-12 px-1.5 py-1 text-[11px] border border-gray-300 resize-none focus:border-blue-500 focus:outline-none"
                  value={rungForComment.comment || ""}
                  onChange={(e) => handleRungCommentChange(e.target.value)}
                  placeholder="Rung comment..."
                  data-testid="input-rung-comment"
                  disabled={isDiagramLocked}
                  style={{ fontFamily: "'Inter', sans-serif" }}
                />
              </div>
            ) : (
              <p className="text-[10px] text-gray-400">Click a rung to edit.</p>
            )}
          </div>
        </div>
      </ScrollArea>
    </div>
  );
};

