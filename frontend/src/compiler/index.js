// ═══════════════════════════════════════════════════════════
// PLCDuino Compiler — Pipeline Entry Point
//
// Usage:
//   import { compileProject } from "@/compiler";
//   const result = compileProject(project);
//   result.sketch    // string — main .ino
//   result.runtime   // string — plcduino_runtime.h
//   result.notes     // string — diagnostics text
//   result.program   // IR — for inspection/testing
// ═══════════════════════════════════════════════════════════

import { compile } from "@/compiler/ladderCompiler";
import { emitSketch, emitRuntimeHeader, emitDiagnostics } from "@/compiler/arduinoEmitter";

/**
 * Full compilation pipeline.
 *
 * @param {object} project — PLCDuino project data
 * @returns {{ sketch: string, runtime: string, notes: string, program: object }}
 */
export function compileProject(project) {
  // Step 1: Compile ladder model → IR
  const program = compile(project);

  // Step 2: Emit Arduino C++ from IR
  const sketch  = emitSketch(program);
  const runtime = emitRuntimeHeader(program);
  const notes   = emitDiagnostics(program);

  return { sketch, runtime, notes, program };
}

// Re-export for direct access
export { compile } from "@/compiler/ladderCompiler";
export { emitSketch, emitRuntimeHeader, emitDiagnostics } from "@/compiler/arduinoEmitter";
