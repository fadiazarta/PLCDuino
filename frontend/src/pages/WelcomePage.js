import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useProject, validateProjectSchema } from "@/store/ProjectContext";
import { BOARD_TARGETS, migrateProject } from "@/lib/projectSchema";
import { getRecentProjects, clearRecentProjects, getStorageInfo } from "@/lib/persistence";
import { useEffect, useRef } from "react";
import { Plus, Upload, Trash2, FolderOpen, Cpu, Clock, HardDrive, AlertTriangle, X } from "lucide-react";
import { toast } from "sonner";

export default function WelcomePage() {
  const navigate = useNavigate();
  const { state, dispatch } = useProject();
  const { projects, currentProject } = state;
  const pendingNavRef = useRef(false);
  const [importError, setImportError] = useState(null);

  const recentProjects = getRecentProjects();
  const storageInfo = getStorageInfo();

  // Navigate to editor when currentProject is set after creation
  useEffect(() => {
    if (pendingNavRef.current && currentProject) {
      pendingNavRef.current = false;
      navigate(`/editor/${currentProject.id}`);
    }
  }, [currentProject, navigate]);

  const handleNewProject = () => {
    pendingNavRef.current = true;
    dispatch({ type: "CREATE_PROJECT", payload: { name: "Untitled Project", boardTarget: "nano" } });
  };

  const handleOpenProject = (id) => {
    dispatch({ type: "OPEN_PROJECT", payload: id });
    navigate(`/editor/${id}`);
  };

  const handleDeleteProject = (e, id) => {
    e.stopPropagation();
    dispatch({ type: "DELETE_PROJECT", payload: id });
    toast.success("Project deleted");
  };

  // ── Enhanced Import with validation ──
  const handleImport = () => {
    setImportError(null);
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json";
    input.onchange = (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const raw = JSON.parse(ev.target.result);

          // Validate schema
          const validation = validateProjectSchema(raw);
          if (!validation.valid) {
            const msg = `Invalid project file:\n${validation.errors.join("\n")}`;
            setImportError(msg);
            toast.error("Import failed: invalid project file");
            return;
          }

          // Show warnings if any
          if (validation.warnings.length > 0) {
            validation.warnings.forEach((w) => toast.info(w));
          }

          // Migrate and import
          const migrated = migrateProject(raw);
          dispatch({ type: "IMPORT_PROJECT", payload: migrated });
          toast.success(`Imported: ${migrated.name}`);
          pendingNavRef.current = true;
        } catch (err) {
          setImportError(`Failed to parse JSON: ${err.message}`);
          toast.error("Invalid JSON file");
        }
      };
      reader.readAsText(file);
    };
    input.click();
  };

  const handleClearRecent = () => {
    clearRecentProjects();
    toast.success("Recent projects cleared");
    // Force re-render
    dispatch({ type: "SET_PROJECTS", payload: [...projects] });
  };

  // Find which recent entries still exist as full projects
  const recentWithStatus = recentProjects.map((r) => ({
    ...r,
    exists: projects.some((p) => p.id === r.id),
  }));
  const hasRecent = recentWithStatus.length > 0;

  return (
    <div className="welcome-container" data-testid="welcome-page">
      <div className="welcome-header">
        <div className="flex items-center gap-3">
          <Cpu size={32} className="text-green-600" strokeWidth={2} />
          <div>
            <h1 className="welcome-logo" data-testid="app-logo">
              PLC<span>Duino</span>
            </h1>
            <p className="text-xs text-gray-500 font-heading tracking-wide">
              PLC Ladder Editor for Arduino
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3 text-[10px] text-gray-400 font-mono">
          <div className="flex items-center gap-1">
            <HardDrive size={11} />
            <span>{storageInfo.usedKB} KB used</span>
          </div>
        </div>
      </div>

      {/* ── Import Error Banner ── */}
      {importError && (
        <div className="import-error-banner" data-testid="import-error-banner">
          <AlertTriangle size={14} className="text-red-500 flex-shrink-0 mt-0.5" />
          <pre className="text-[11px] text-red-700 whitespace-pre-wrap flex-1">{importError}</pre>
          <button onClick={() => setImportError(null)} className="text-gray-400 hover:text-gray-600 p-0.5">
            <X size={14} />
          </button>
        </div>
      )}

      {/* ── Recent Projects ── */}
      {hasRecent && (
        <div className="mb-6" data-testid="recent-projects-section">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-heading font-semibold text-sm text-gray-500 uppercase tracking-wider flex items-center gap-2">
              <Clock size={14} />
              Recent
            </h2>
            <button
              onClick={handleClearRecent}
              className="text-[10px] text-gray-400 hover:text-red-500 font-heading uppercase tracking-wider"
              data-testid="btn-clear-recent"
            >
              Clear
            </button>
          </div>
          <div className="flex gap-3 overflow-x-auto pb-2">
            {recentWithStatus.map((r) => (
              <button
                key={r.id}
                className={`recent-project-chip ${!r.exists ? "missing" : ""}`}
                onClick={() => r.exists && handleOpenProject(r.id)}
                disabled={!r.exists}
                data-testid={`recent-${r.id}`}
              >
                <FolderOpen size={12} className={r.exists ? "text-blue-500" : "text-gray-300"} />
                <span className="truncate max-w-[140px] text-[11px] font-medium">
                  {r.name}
                </span>
                <span className="text-[9px] text-gray-400 font-mono uppercase flex-shrink-0">
                              {r.boardTarget || "nano"}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ── All Projects ── */}
      <div className="mb-6">
        <h2 className="font-heading font-semibold text-sm text-gray-500 uppercase tracking-wider mb-4">
          Projects
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {/* New Project Card */}
          <div
            className="project-card project-card-new"
            onClick={handleNewProject}
            data-testid="new-project-card"
          >
            <Plus size={28} className="mb-2" />
            <span className="text-sm font-medium font-heading">New Project</span>
          </div>

          {/* Import Card */}
          <div
            className="project-card project-card-new"
            onClick={handleImport}
            data-testid="import-project-card"
          >
            <Upload size={28} className="mb-2" />
            <span className="text-sm font-medium font-heading">Import JSON</span>
          </div>

          {/* Existing Projects */}
          {projects.map((proj) => {
                    const board = BOARD_TARGETS[proj.boardTarget] || BOARD_TARGETS.nano;
            return (
              <div
                key={proj.id}
                className="project-card"
                onClick={() => handleOpenProject(proj.id)}
                data-testid={`project-card-${proj.id}`}
              >
                <div className="flex items-start justify-between mb-2">
                  <FolderOpen size={18} className="text-blue-500 mt-0.5" />
                  <div className="flex items-center gap-1.5">
                    <span className="text-[9px] font-mono bg-gray-100 border border-gray-200 px-1.5 py-0.5 text-gray-500 uppercase">
                        {proj.boardTarget || "nano"}
                    </span>
                    <button
                      onClick={(e) => handleDeleteProject(e, proj.id)}
                      className="text-gray-400 hover:text-red-500 p-1"
                      data-testid={`delete-project-${proj.id}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
                <h3 className="font-heading font-semibold text-sm text-gray-800 mb-1">
                  {proj.name}
                </h3>
                {proj.description && (
                  <p className="text-[10px] text-gray-400 mb-1 line-clamp-2">{proj.description}</p>
                )}
                <div className="flex items-center justify-between mt-auto">
                  <p className="text-xs text-gray-400">
                    {proj.rungs?.length || 0} rungs
                  </p>
                  <p className="text-[10px] text-gray-400">
                    {new Date(proj.updatedAt).toLocaleDateString()}
                  </p>
                </div>
                {/* Save status */}
                {proj.savedAt && (
                  <p className="text-[9px] text-gray-300 mt-1 font-mono">
                    saved {new Date(proj.savedAt).toLocaleString()}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* ── Quick Start Guide ── */}
      <div className="mt-10 p-4 border border-dashed border-gray-300 bg-white max-w-lg">
        <h3 className="font-heading font-semibold text-xs uppercase text-gray-400 mb-2">
          Quick Start Guide
        </h3>
        <ul className="text-xs text-gray-500 space-y-1.5">
          <li>1. Create a new project or import an existing one</li>
          <li>2. Select an instruction from the toolbox (NO, NC, Coil, etc.)</li>
          <li>3. Click on the ladder canvas to place elements on rungs</li>
          <li>4. Edit addresses directly (X0, Y0, M0, T0, C0)</li>
          <li>5. Run the simulator to test your logic</li>
          <li>6. Preview generated Arduino code</li>
          <li>7. Export your project as JSON for backup</li>
        </ul>
        <div className="mt-3 flex gap-2 flex-wrap">
          <span className="inline-block px-2 py-0.5 text-xs font-mono bg-gray-100 border text-gray-600">X0-X13</span>
          <span className="inline-block px-2 py-0.5 text-xs font-mono bg-gray-100 border text-gray-600">Y0-Y13</span>
          <span className="inline-block px-2 py-0.5 text-xs font-mono bg-gray-100 border text-gray-600">M0-M255</span>
          <span className="inline-block px-2 py-0.5 text-xs font-mono bg-gray-100 border text-gray-600">T0-T31</span>
          <span className="inline-block px-2 py-0.5 text-xs font-mono bg-gray-100 border text-gray-600">C0-C31</span>
        </div>
        <div className="mt-3 text-[10px] text-gray-400">
          <p><strong>Keyboard:</strong> Ctrl+S Save | Ctrl+Shift+S Save As | Del Remove | Esc Deselect</p>
        </div>
      </div>
    </div>
  );
}
