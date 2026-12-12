# Graph Report - Phobos  (2026-12-12)

## Corpus Check
- 113 files · ~78,179 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 9 file(s) not represented in the graph (top: .css 8, (none) 1)

## Summary
- 1138 nodes · 3048 edges · 77 communities (57 shown, 20 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 60 edges (avg confidence: 0.84)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `f49c5856`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- ModelPicker.tsx
- Icon
- agent.rs
- graph.rs
- publish.rs
- providers.rs
- ipc.ts
- terminal.rs
- App.tsx
- SettingsPages.tsx
- editor.rs
- kokonut-ai-reasoning.tsx
- Composer.tsx
- attachments.rs
- Sidebar.tsx
- prefs.ts
- mcp.rs
- package.json
- Chat.tsx
- tauri.conf.json
- read_config
- t
- streaming-message.tsx
- usage.rs
- usePrefs
- package.json
- Phobos: diseño de arquitectura (versión corta)
- start_turn
- compilerOptions
- plugins.rs
- keys.ts
- ProjectGraph
- command_acp.rs
- i18n.ts
- Phobos
- useAgent.ts
- Review Focus
- Review Focus
- locale
- usage.ts
- toast
- AgentEvent
- scripts
- import-claude-skills.py
- checkpoint.rs
- Spike de rendimiento: resultados
- default.json
- utils.ts
- projects.ts
- Appearance.tsx
- install-desktop.sh
- phobos
- 2. Plan de Acción: Cómo Aplicar la Filosofía a Phobos
- tasks.ts
- super
- vitest
- Mark.tsx
- editor.ts
- AgentAccess

## God Nodes (most connected - your core abstractions)
1. `t()` - 131 edges
2. `App()` - 55 edges
3. `Icon()` - 50 edges
4. `invoke()` - 46 edges
5. `react` - 40 edges
6. `Composer()` - 31 edges
7. `usePrefs()` - 25 edges
8. `start_turn()` - 25 edges
9. `toast()` - 24 edges
10. `SharedJsonSettings()` - 22 edges

## Surprising Connections (you probably didn't know these)
- `Task 2: Soporte Rust del spike` --references--> `run()`  [INFERRED]
  docs/superpowers/plans/2026-12-10-scaffold-and-perf-spike.md → src/app/ProjectSettings.tsx
- `App()` --indirect_call--> `isReady()`  [INFERRED]
  src/App.tsx → src/ipc.ts
- `App()` --indirect_call--> `openRules()`  [INFERRED]
  src/App.tsx → src/ipc.ts
- `App()` --indirect_call--> `loadRecent()`  [INFERRED]
  src/App.tsx → src/state/projects.ts
- `App()` --indirect_call--> `loadTrusted()`  [INFERRED]
  src/App.tsx → src/state/projects.ts

## Import Cycles
- None detected.

## Communities (77 total, 20 thin omitted)

### Community 0 - "ModelPicker.tsx"
Cohesion: 0.11
Nodes (25): ModeMenu(), modes(), nextMode(), Badge(), brands, effortLabel(), keyOf(), modelEffort() (+17 more)

### Community 1 - "Icon"
Cohesion: 0.18
Nodes (16): CodeEditor(), basename(), Directory(), Editor(), closeDocument(), save(), FileChat(), Folder() (+8 more)

### Community 2 - "agent.rs"
Cohesion: 0.14
Nodes (25): apply_personal_rules(), auto_mode_requires_current_trust_and_a_supported_provider(), board_providers_plan_with_the_project_mounted_read_only(), build_command(), build_provider_command(), build_provider_command_with_mcp(), CONFIG_FILES, CONFIG_MAX (+17 more)

### Community 3 - "graph.rs"
Cohesion: 0.17
Nodes (19): GRAPH_LIMIT, graph_refresh(), graph_status(), graph_summary_counts_connections_and_keeps_the_most_connected_first(), GraphFile, GraphStatus, GraphTasks, Hub (+11 more)

### Community 4 - "publish.rs"
Cohesion: 0.07
Nodes (24): aliases, components, hooks, lib, ui, utils, iconLibrary, rsc (+16 more)

### Community 5 - "providers.rs"
Cohesion: 0.10
Nodes (34): app_info(), AppInfo, Branches, check(), checkout_only_switches_to_existing_local_branches(), command_version(), detect_providers(), git() (+26 more)

### Community 6 - "ipc.ts"
Cohesion: 0.07
Nodes (65): Task 2: Soporte Rust del spike, openDocument(), allProviders, Code(), EmptyList(), ErrorBanner(), Hook, hookRows() (+57 more)

### Community 7 - "terminal.rs"
Cohesion: 0.12
Nodes (14): CHUNK, dimensions(), doctor_launches_the_interactive_slash_command(), installed_shells(), OUTPUT_WINDOW, Session, terminal_close(), terminal_read() (+6 more)

### Community 8 - "App.tsx"
Cohesion: 0.18
Nodes (19): App(), editShared(), Panels, parseSharedJson(), Editor, Terminal, UsageDialog(), detectProviders() (+11 more)

### Community 9 - "SettingsPages.tsx"
Cohesion: 0.14
Nodes (24): Section(), About(), Danger(), DataLocation(), FONTS, IDS, LEVELS, LOGIN (+16 more)

### Community 10 - "editor.rs"
Cohesion: 0.06
Nodes (64): child(), claude_plugin_ids(), claude_rules(), CONFLICT, create_dir(), DIRECTORY_LIMIT, Document, editor_claude_hooks() (+56 more)

### Community 11 - "kokonut-ai-reasoning.tsx"
Cohesion: 0.17
Nodes (21): AIReasoningDemo(), AIReasoning(), AIReasoningProps, DEMO_STEPS, domainOf(), EASE_OUT, Glyph(), Header() (+13 more)

### Community 12 - "Composer.tsx"
Cohesion: 0.24
Nodes (13): baseName(), chatProviders, Composer(), attach(), chooseOption(), onPaste(), submit(), rel() (+5 more)

### Community 13 - "attachments.rs"
Cohesion: 0.12
Nodes (15): checked(), COUNTER, dir(), image_bytes(), image_ext(), is_pdf(), KEEP_SECS, MAX_BYTES (+7 more)

### Community 14 - "Sidebar.tsx"
Cohesion: 0.14
Nodes (15): Avatar(), ellipsis, initials(), NAV, NavRow(), NavTarget, Props, Sidebar() (+7 more)

### Community 15 - "prefs.ts"
Cohesion: 0.13
Nodes (13): personalDefaults(), start(), applyPrefs(), cached, COMMANDS, DEFAULTS, Effort, EFFORTS (+5 more)

### Community 16 - "mcp.rs"
Cohesion: 0.18
Nodes (19): acp(), configure(), endpoint(), from_claude(), LIMIT, MAX_SERVERS, merge(), only_portable_https_definitions_are_imported() (+11 more)

### Community 17 - "package.json"
Cohesion: 0.07
Nodes (37): dependencies, @fontsource/inter@^5.3.1, @fontsource/jetbrains-mono@^5.3.1, katex@^0.19.1, lucide-react@^1.89.0, monaco-editor@^0.58.0, motion@^15.0.2, react@^19.3.1 (+29 more)

### Community 18 - "Chat.tsx"
Cohesion: 0.18
Nodes (15): Assistant(), Chat(), Conversation(), fmtSecs(), NoProject(), AccessModes, Agent, SAMPLE_STREAMING_MARKDOWN (+7 more)

### Community 19 - "tauri.conf.json"
Cohesion: 0.12
Nodes (16): app, security, windows, build, beforeBuildCommand, beforeDevCommand, devUrl, frontendDist (+8 more)

### Community 20 - "read_config"
Cohesion: 0.19
Nodes (13): apply_shared_rules(), apply_skill(), blocked(), ConfigFile, project_config(), project_config_lists_existing_files_only(), ProjectConfig, read_config() (+5 more)

### Community 21 - "t"
Cohesion: 0.13
Nodes (29): lucide-react, react, Attachment(), baseName(), PastedText(), useImage(), UserMessage(), BranchMenu() (+21 more)

### Community 22 - "streaming-message.tsx"
Cohesion: 0.14
Nodes (15): appendCaret(), BlockView, Element, Options, parseMarkdownBlocks(), partialInline(), SHELL, StreamingCodeProps (+7 more)

### Community 23 - "usage.rs"
Cohesion: 0.23
Nodes (5): claude_usage(), codex_usage(), provider_usage(), response_for(), usage_response()

### Community 24 - "usePrefs"
Cohesion: 0.33
Nodes (9): Toggle(), Developer(), Models(), Profile(), ProjectsFolder(), choose(), snapshot(), updatePrefs() (+1 more)

### Community 25 - "package.json"
Cohesion: 0.12
Nodes (16): @tailwindcss/vite@^4.3.5, devDependencies, @tauri-apps/cli@^2.13.0, @types/react@^19.3.3, @types/react-dom@^19.3.0, typescript@^7.0.2, vite@^8.4.2, @vitejs/plugin-react@^6.3.1 (+8 more)

### Community 26 - "Phobos: diseño de arquitectura (versión corta)"
Cohesion: 0.15
Nodes (12): Configuración única, Decisiones tomadas por mí (revisables), Enfoques considerados, Intención, No objetivos (v1), Objetivos, Phobos: diseño de arquitectura (versión corta), Plan de trabajo (+4 more)

### Community 27 - "start_turn"
Cohesion: 0.17
Nodes (9): ActiveTurn, Running, Starting, Stopped, emit(), start_turn(), StartingTurn, stop_turn() (+1 more)

### Community 28 - "compilerOptions"
Cohesion: 0.15
Nodes (12): compilerOptions, jsx, lib, module, moduleResolution, noEmit, paths, skipLibCheck (+4 more)

### Community 29 - "plugins.rs"
Cohesion: 0.20
Nodes (9): enabled_settings(), from_claude(), installed_ids(), LIMIT, parse(), PATH, plugin_id(), selects_only_installed_user_plugins_and_imports_only_enabled_ids() (+1 more)

### Community 30 - "keys.ts"
Cohesion: 0.36
Nodes (6): EditorTerminal(), caps(), comboFrom(), CommandId, isMac(), matches()

### Community 31 - "ProjectGraph"
Cohesion: 0.18
Nodes (14): NoProject(), ProjectGraph(), reload(), ProjectPage(), useGraph(), graphStatus(), refreshGraph(), clearLog() (+6 more)

### Community 32 - "command_acp.rs"
Cohesion: 0.22
Nodes (4): Connection, Connection<W, R>, enables_edits_before_prompting_and_rejects_operations_requiring_approval(), Turn

### Community 33 - "i18n.ts"
Cohesion: 0.13
Nodes (23): Agents(), IDS, muted, boardProviders, lanes, NewTaskDialog(), small, statusLabel (+15 more)

### Community 34 - "Phobos"
Cohesion: 0.18
Nodes (9): Configuración de un proyecto, Datos y permisos, Desarrollo, Ejecutar desde el código, Phobos, Qué puedes hacer, Requisitos, Kokonut UI AI Reasoning (+1 more)

### Community 35 - "useAgent.ts"
Cohesion: 0.18
Nodes (23): startTurn(), stopTurn(), AgentEvent, applyEvent(), emptyChat, expandPastedText(), FollowUp, fullText() (+15 more)

### Community 36 - "Review Focus"
Cohesion: 0.22
Nodes (8): Fase 2: shell — plan de implementación, Global Constraints, Review Focus, Task 1: Rust — proveedores, rama git, usuario, diálogo, Task 2: Estilos, fuentes, iconos y marca, Task 3: Preferencias y proyectos, Task 4: Pantallas, Task 5: Verificación visual

### Community 37 - "Review Focus"
Cohesion: 0.29
Nodes (6): Global Constraints, Proyecto base y spike de rendimiento: plan de implementación, Review Focus, Task 1: Proyecto base, Task 3: Benchmarks en el webview, Task 4: Ejecutar el spike y reportar

### Community 38 - "locale"
Cohesion: 0.35
Nodes (10): ago(), Language(), niceMax(), Usage(), clock(), hour12(), localeTag, weekday() (+2 more)

### Community 39 - "usage.ts"
Cohesion: 0.12
Nodes (18): ClaudeBreakdown, ClaudeUsage, ClaudeWindow, clearUsage(), codexQuotas(), commit(), lastWeek(), listeners (+10 more)

### Community 40 - "toast"
Cohesion: 0.27
Nodes (12): Card(), Connections(), test(), mono, Skeleton(), Status(), SignIn(), Microphone() (+4 more)

### Community 41 - "AgentEvent"
Cohesion: 0.22
Nodes (13): AgentEvent, Done, Session, Text, Thought, Tool, Envelope, normalize_claude() (+5 more)

### Community 42 - "scripts"
Cohesion: 0.33
Nodes (6): scripts, build, build:app, dev, tauri, test

### Community 43 - "import-claude-skills.py"
Cohesion: 0.27
Nodes (3): main(), manifest(), sources()

### Community 44 - "checkpoint.rs"
Cohesion: 0.31
Nodes (6): checked(), checkpoint_preserves_staged_and_unstaged_changes_without_touching_index(), git(), output(), save(), TempIndex

### Community 45 - "Spike de rendimiento: resultados"
Cohesion: 0.40
Nodes (4): Decisiones para la construcción, Limitaciones, Qué significa, Spike de rendimiento: resultados

### Community 46 - "default.json"
Cohesion: 0.40
Nodes (4): identifier, permissions, $schema, windows

### Community 47 - "utils.ts"
Cohesion: 0.40
Nodes (4): clsx@^2.1.1, tailwind-merge@^3.7.3, clsx, tailwind-merge

### Community 48 - "projects.ts"
Cohesion: 0.28
Nodes (10): addRecent(), graphAfterTurn(), loadCurrent(), loadRecent(), loadTrusted(), openProject(), Project, read() (+2 more)

### Community 51 - "Appearance.tsx"
Cohesion: 0.24
Nodes (8): ACCENTS, Appearance(), Label(), PREVIEWS, row(), Prefs, savePrefs(), ThemePref

### Community 61 - "2. Plan de Acción: Cómo Aplicar la Filosofía a Phobos"
Cohesion: 0.20
Nodes (9): 1. El Principio Rector: La Estructura es para el Humano, no para el Modelo, 2.1. Auditoría y Limpieza de Prompts (El Cambio Más Importante), 2.2. Rediseño del Tablero de Tareas, 2.3. Repensar las "Herramientas Estrechas", 2.4. Calibrar las Señales de Recursos en el Selector de Modos, 2. Plan de Acción: Cómo Aplicar la Filosofía a Phobos, 3. Resumen: Qué Mantener y Qué Cambiar, 4. Conclusión (+1 more)

### Community 62 - "tasks.ts"
Cohesion: 0.38
Nodes (8): BoardTask, loadTasks(), recoverTask(), restoreTasks(), settleTasks(), statuses, taskChatKey(), TaskStatus

### Community 63 - "super"
Cohesion: 0.31
Nodes (5): from_claude(), imports_only_hooks_and_rejects_unsupported_settings(), LIMIT, parse(), PATH

### Community 64 - "vitest"
Cohesion: 0.32
Nodes (4): react-dom@^19.3.1, react-dom, vitest, ReasoningStep

### Community 65 - "Mark.tsx"
Cohesion: 0.43
Nodes (5): Splash(), Mark(), orbit(), Scene(), SplashMark()

### Community 66 - "editor.ts"
Cohesion: 0.40
Nodes (4): DiskDocument, emptyWorkspace, markSaved(), OpenDocument

### Community 67 - "AgentAccess"
Cohesion: 0.40
Nodes (5): AgentAccess, Auto, Edit, Plan, Standard

## Knowledge Gaps
- **16 isolated node(s):** `Starting`, `Stopped`, `Auto`, `Edit`, `Plan` (+11 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 299 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **20 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `t()` connect `t` to `ModelPicker.tsx`, `Icon`, `ipc.ts`, `App.tsx`, `SettingsPages.tsx`, `kokonut-ai-reasoning.tsx`, `Composer.tsx`, `Sidebar.tsx`, `Chat.tsx`, `streaming-message.tsx`, `usePrefs`, `keys.ts`, `ProjectGraph`, `i18n.ts`, `useAgent.ts`, `locale`, `usage.ts`, `toast`, `projects.ts`, `Appearance.tsx`, `Mark.tsx`?**
  _High betweenness centrality (0.069) - this node is a cross-community bridge._
- **Are the 8 inferred relationships involving `App()` (e.g. with `isReady()` and `openHooks()`) actually correct?**
  _`App()` has 8 INFERRED edges - model-reasoned connections that need verification._
- **What connects `Starting`, `Stopped`, `Auto` to the rest of the system?**
  _16 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `ModelPicker.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.11428571428571428 - nodes in this community are weakly interconnected._
- **Why does `react` connect `t` to `ModelPicker.tsx`, `Icon`, `ipc.ts`, `App.tsx`, `SettingsPages.tsx`, `kokonut-ai-reasoning.tsx`, `Composer.tsx`, `Sidebar.tsx`, `prefs.ts`, `package.json`, `Chat.tsx`, `streaming-message.tsx`, `ProjectGraph`, `i18n.ts`, `useAgent.ts`, `usage.ts`, `toast`, `Appearance.tsx`, `Mark.tsx`?**
  _High betweenness centrality (0.035) - this node is a cross-community bridge._
- **Should `agent.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.1396011396011396 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `vitest` to `ModelPicker.tsx`, `Icon`, `editor.ts`, `useAgent.ts`, `i18n.ts`, `usage.ts`, `Sidebar.tsx`, `prefs.ts`, `projects.ts`, `package.json`, `Chat.tsx`, `streaming-message.tsx`, `tasks.ts`, `package.json`, `keys.ts`?**
  _High betweenness centrality (0.015) - this node is a cross-community bridge._