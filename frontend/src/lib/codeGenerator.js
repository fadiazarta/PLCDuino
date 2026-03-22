// ═══════════════════════════════════════════════════════════
// PLCDuino — Code Generator (API layer)
//
// Thin wrapper over the compiler pipeline.
// The BottomPanel and any other consumer calls these functions;
// they delegate to the real compiler under the hood.
//
// Pipeline:
//   project → compile() → IR (Program) → emit*() → string
// ═══════════════════════════════════════════════════════════

import { compileProject } from "@/compiler";

// Cache: avoid recompiling on every render when project hasn't changed.
let _cache = { projectRef: null, result: null };

function getCompiled(project) {
  // Simple reference-equality cache
  if (project && project === _cache.projectRef && _cache.result) {
    return _cache.result;
  }
  const result = compileProject(project);
  _cache = { projectRef: project, result };
  return result;
}

/**
 * Generate the main Arduino .ino sketch.
 */
export function generateMainSketch(project) {
  if (!project || !project.rungs) return "// No project loaded\n";
  return getCompiled(project).sketch;
}

/**
 * Generate the runtime support header (plcduino_runtime.h).
 */
export function generateRuntimeHeader(project) {
  if (!project || !project.rungs) return "// No project loaded\n";
  return getCompiled(project).runtime;
}

/**
 * Generate diagnostics / notes text.
 */
export function generateNotes(project) {
  if (!project || !project.rungs) return "No project loaded.\n";
  return getCompiled(project).notes;
}

/**
 * Legacy alias — returns main sketch string.
 */
export function generateCode(project) {
  return generateMainSketch(project);
}

/**
 * Access the raw compiled IR (Program) for inspection or testing.
 */
export function getCompiledProgram(project) {
  if (!project || !project.rungs) return null;
  return getCompiled(project).program;
}
