# PLCDuino - Product Requirements Document

## Original Problem Statement
Build PLCDuino - a desktop-style PLC ladder diagram editor for Arduino. Target users: vocational/engineering students, teachers, PLC beginners, Arduino learners. The goal is to help learn PLC logic using affordable Arduino boards instead of expensive industrial PLC hardware.

## Architecture
- **Frontend-only** React application (no backend API usage)
- **State Management**: React Context + useReducer (ProjectContext.js)
- **Persistence**: localStorage auto-save + JSON import/export
- **Ladder Rendering**: SVG-based canvas with proper electrical symbols
- **Simulation Engine**: Pure JS ladder logic evaluator (simulationEngine.js)
- **Code Generation**: Template-based Arduino C++ code generator (codeGenerator.js)

## User Personas
1. **Vocational Student**: Learning PLC basics, needs visual feedback
2. **Engineering Student**: Understanding ladder logic theory with hands-on practice
3. **Teacher/Instructor**: Demonstrating PLC concepts in classroom
4. **PLC Beginner**: Transitioning from theory to practice
5. **Arduino Learner**: Extending Arduino knowledge with PLC concepts

## Core Requirements
- Desktop-style web app with industrial engineering feel
- Central SVG ladder editor with L+/L- power rails
- Click-to-place interaction model (select tool → click cell)
- Real ladder logic simulation (not mock)
- Direct address entry on elements (X0, Y0, M0, T0, C0)
- Support for NO, NC, COIL, SET, RESET, KEEP, TIMER, COUNTER
- Parallel branch support within rungs
- Arduino C++ code preview
- Project save/load via localStorage + JSON export/import

## What's Been Implemented (2026-03-19)
### Core Features
- [x] Welcome/Dashboard page with project list, create, import/export
- [x] Full editor workspace with Holy Grail layout
- [x] Top toolbar with file ops, rung ops, simulation controls
- [x] Left sidebar: Project Explorer + Instruction Toolbox
- [x] Central SVG Ladder Canvas with L+/L- rails
- [x] Right sidebar: Property Inspector (address, label, params)
- [x] Bottom panel: Console, Simulator, Code Preview, Errors tabs
- [x] All 8 instruction types (NO, NC, COIL, SET, RESET, KEEP, TIMER, COUNTER)
- [x] Real ladder logic simulation engine
- [x] Virtual input toggles (X0-X7) and output indicators (Y0-Y3)
- [x] M/T/C state monitoring in simulator
- [x] Green highlighting for energized elements during simulation
- [x] Arduino C++ code preview generation
- [x] Address validation
- [x] Rung validation (warnings for incomplete rungs)
- [x] Parallel branch support (vertical connectors)
- [x] Rung operations: add, delete, move up/down
- [x] Keyboard shortcuts (Delete to remove, Escape to deselect)
- [x] Zoom support (Ctrl+scroll)
- [x] localStorage persistence with auto-save
- [x] JSON project import/export

### Persistence Phase (2026-03-19)
- [x] Project schema v2 with schemaVersion, boardTarget, savedAt metadata
- [x] Schema validation for imported JSON files (errors + warnings)
- [x] Auto-migration from v1 (no schemaVersion) to v2 on load
- [x] Clean persistence adapter (persistence.js) isolating localStorage
- [x] isDirty tracking — explicit save model with auto-save safety net
- [x] Save button (Ctrl+S) — updates savedAt, clears dirty flag
- [x] Save As dialog (Ctrl+Shift+S) — creates independent copy
- [x] Project Settings dialog — name, description, board target (Uno/Mega/Nano/Leonardo)
- [x] Save status indicator (green SAVED / orange pulsing UNSAVED)
- [x] Unsaved changes guard (beforeunload warning on browser close)
- [x] Recent Projects strip on Welcome page with board badges
- [x] Storage usage indicator (KB used)
- [x] Export produces schema-clean .plcduino.json files
- [x] Import validates schema before accepting, shows error banner for invalid files
- [x] toExportJSON() strips internal IDs for clean export

### Code Generator Phase (2026-03-19)
- [x] Full codeGenerator.js rewrite with intermediate analysis (IR) layer
- [x] Board-aware pin mapping (Uno, Mega, Nano, Leonardo)
- [x] ASCII rung diagram comments in generated code
- [x] PLCTimer / PLCCounter struct-based runtime (millis()-based)
- [x] Proper setup() with Serial.begin, pinMode
- [x] Proper loop() with READ INPUTS, LADDER LOGIC, WRITE OUTPUTS sections
- [x] All 8 instruction types generate correct C++ (NO, NC, COIL, SET, RESET, KEEP, TIMER, COUNTER)
- [x] TODO markers for unsupported features (KEEP edge detection, analog ops)
- [x] Three-output architecture: main sketch (.ino), runtime header (.h), notes (.txt)
- [x] Multi-tab Code Preview: Sketch | Runtime | Notes sub-tabs
- [x] Per-tab filename display, Copy to clipboard, Download file
- [x] generateNotes() with address summary, pin assignments, rung summary, instruction coverage, limitations

### Compiler/Runtime Phase (2026-03-19)
- [x] Compiler IR module (compilerIR.js) — typed nodes: AddressEntry, ConditionNode tree (AND/OR/CONTACT/TRUE), OutputInstr, CompiledRung, ScanCycle phases, Program
- [x] Runtime Model (runtimeModel.js) — board pin layouts, address classification, pin resolution, timer/counter preset helpers
- [x] Ladder Compiler (ladderCompiler.js) — project → IR transformation: address table builder, condition tree builder (series=AND, parallel=OR), output instruction compiler, scan phase builders
- [x] Arduino Emitter (arduinoEmitter.js) — IR → C++ text: emitSketch, emitRuntimeHeader, emitDiagnostics (all purely functional)
- [x] Pipeline entry (compiler/index.js) — compileProject(project) → { sketch, runtime, notes, program }
- [x] codeGenerator.js rewired as thin wrapper over compiler pipeline with reference-equality cache
- [x] All 8 MVP instructions have explicit IR translation: NO→CondContact, NC→CondContact(inv), COIL/SET/RESET/KEEP→OutputInstr, TIMER→TIMER_UPDATE, COUNTER→COUNTER_UPDATE
- [x] Condition tree correctly models series (AND) and parallel branches (OR) with proper precedence
- [x] Timer done bit / counter done bit resolved as .done property access in emitter
- [x] Unsupported instructions produce OutputKind.UNSUPPORTED with TODO comments
- [x] Diagnostics shows instruction translation table, scan cycle structure, address table with used addresses

### Technical Stack
- React 19 + React Router
- Tailwind CSS + Shadcn UI components
- SVG for ladder diagram rendering
- Barlow (headings) + Inter (body) + JetBrains Mono (code/addresses)
- Light industrial desktop theme

## Prioritized Backlog

### P0 - Critical
- (none - all P0 features implemented)

### P1 - Important
- Undo/redo support
- Drag-and-drop element reordering within rungs
- Multiple branch support per rung (nested branches)
- Copy/paste rungs and elements

### P2 - Nice to Have
- Full compilable Arduino code generation
- Serial monitor simulation
- Analog input/output support (A0-A5)
- Data register (D) operations
- More timer types (TOF, TP)
- Print/PDF export of ladder diagrams
- Dark mode option
- Zoom to fit / reset zoom
- Element drag to move position
- Rung cross-reference view

### P3 - Future
- Arduino flashing pipeline (Web Serial API)
- Cloud sync / backend persistence
- Collaboration features
- Custom function blocks
- Advanced arithmetic instructions
- Multiple program pages/sections
- Online documentation/tutorials integration

## Next Tasks
1. Implement undo/redo for editor actions
2. Add copy/paste for elements and rungs
3. Improve code generator for full compilability
4. Add more timer types (TOF, TP)
5. Add data register operations
