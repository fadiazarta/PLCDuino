import React, { useState, useRef, useEffect } from "react";
import { useProject } from "@/store/ProjectContext";
import { X } from "lucide-react";
import { toast } from "sonner";

export const SaveAsDialog = ({ open, onClose }) => {
  const { state, saveProjectAs } = useProject();
  const { currentProject } = state;
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const inputRef = useRef(null);

  useEffect(() => {
    if (open && currentProject) {
      setName(currentProject.name + " (Copy)");
      setDescription(currentProject.description || "");
      setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 80);
    }
  }, [open, currentProject]);

  const handleSave = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      toast.error("Project name is required");
      return;
    }
    saveProjectAs(trimmed, description.trim());
    toast.success(`Saved as: ${trimmed}`);
    onClose();
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter") handleSave();
    if (e.key === "Escape") onClose();
  };

  if (!open) return null;

  return (
    <div className="plc-dialog-backdrop" onClick={onClose} data-testid="save-as-dialog">
      <div
        className="plc-dialog"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Save Project As"
      >
        <div className="plc-dialog-header">
          <span>Save As</span>
          <button className="plc-dialog-close" onClick={onClose}>
            <X size={14} />
          </button>
        </div>
        <div className="plc-dialog-body">
          <div className="mb-3">
            <label className="plc-field-label">Project Name</label>
            <input
              ref={inputRef}
              className="plc-field-input w-full"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="My Project"
              maxLength={120}
              spellCheck={false}
              autoComplete="off"
              data-testid="save-as-name-input"
            />
          </div>
          <div className="mb-3">
            <label className="plc-field-label">Description</label>
            <textarea
              className="plc-field-input w-full"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional description"
              style={{ resize: "none", height: "auto", minHeight: 48 }}
              data-testid="save-as-description-input"
            />
          </div>
        </div>
        <div className="plc-dialog-footer">
          <button className="plc-btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="plc-btn-primary" onClick={handleSave} data-testid="save-as-confirm">
            Save
          </button>
        </div>
      </div>
    </div>
  );
};
