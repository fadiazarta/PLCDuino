// PLCDuino Persistence Adapter
// Isolates all localStorage operations behind a clean API.
// Future: swap with IndexedDB or remote backend without touching consumers.

import { migrateProject } from "@/lib/projectSchema";

const STORAGE_KEY  = "plcduino_projects";
const CURRENT_KEY  = "plcduino_current";
const RECENT_KEY   = "plcduino_recent";
const MAX_RECENT   = 8;

// ─── Projects ───────────────────────────────────────────

export function loadAllProjects() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Migrate each project on load
    return parsed.map((p) => migrateProject(p));
  } catch {
    console.warn("[persistence] Failed to load projects");
    return [];
  }
}

export function saveAllProjects(projects) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
  } catch (e) {
    console.error("[persistence] Failed to save projects:", e);
  }
}

// ─── Current project id ─────────────────────────────────

export function loadCurrentId() {
  return localStorage.getItem(CURRENT_KEY) || null;
}

export function saveCurrentId(id) {
  if (id) localStorage.setItem(CURRENT_KEY, id);
  else localStorage.removeItem(CURRENT_KEY);
}

// ─── Recent Projects ────────────────────────────────────

export function getRecentProjects() {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    return JSON.parse(raw).slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

export function addRecentProject(project) {
  if (!project || !project.id) return;
  try {
    let recent = getRecentProjects();
    // Remove existing entry for this project (re-insert at top)
    recent = recent.filter((r) => r.id !== project.id);
    recent.unshift({
      id: project.id,
      name: project.name,
      boardTarget: project.boardTarget || "nano",
      updatedAt: project.updatedAt || Date.now(),
    });
    localStorage.setItem(RECENT_KEY, JSON.stringify(recent.slice(0, MAX_RECENT)));
  } catch {
    // Ignore
  }
}

export function removeRecentProject(id) {
  try {
    let recent = getRecentProjects();
    recent = recent.filter((r) => r.id !== id);
    localStorage.setItem(RECENT_KEY, JSON.stringify(recent));
  } catch {
    // Ignore
  }
}

export function clearRecentProjects() {
  localStorage.removeItem(RECENT_KEY);
}

// ─── Storage Info ───────────────────────────────────────

export function getStorageInfo() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || "";
    const bytes = new Blob([raw]).size;
    return {
      usedBytes: bytes,
      usedKB: (bytes / 1024).toFixed(1),
      usedMB: (bytes / (1024 * 1024)).toFixed(2),
    };
  } catch {
    return { usedBytes: 0, usedKB: "0", usedMB: "0" };
  }
}
