# Fase 2: shell — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ventana de Phobos con splash, modo Chat (sin proyecto / proyecto abierto vacío), Settings con Connections (detección real de CLIs) y Appearance (tema, acento, reducir movimiento), idéntica al diseño de Stitch.

**Architecture:** El CSS compartido de Stitch se copia literal a `src/styles/phobos.css` (solo cambia `height: 1024px` → `100vh`) y los componentes React reproducen el mismo marcado y clases. Rust aporta detección de proveedores, rama git, usuario local y el diálogo de carpeta. Preferencias en `localStorage`.

**Tech Stack:** Tauri 2 (+ `tauri-plugin-dialog`), React 19, Vite, `@fontsource/inter`, `@fontsource/jetbrains-mono`.

**Spec:** `docs/superpowers/specs/2026-12-10-phobos-architecture-design.md` · Diseño: `DESIGN_STICH/stitch_phobos_ai_agent_orchestrator/`

## Global Constraints

- Fidelidad: mismas clases, tokens, tamaños y textos que Stitch (copy en inglés como en el diseño).
- Ventana mínima 960×600; por debajo de 1180 px la barra lateral pasa a riel de 56 px.
- Sin CDN; fuentes locales; iconos SVG inline del `phobos_icon_sheet`.
- Sin datos inventados: listas vacías muestran su estado vacío.
- Detectar CLIs no debe instalar nada a propósito ni leer archivos de credenciales (solo comprobar que existen).

## Review Focus

- CLI presente pero `--version` cuelga (wrappers de mise que instalan): timeout de 20 s, estado "version unknown".
- `--version` con ruido antes de la versión (`pnpm ... Done` + `1.19.6`): tomar la última versión semver.
- Carpeta elegida que no es repo git: topbar sin rama, sin error.
- Preferencia de tema "System" con cambio de tema del sistema en caliente: la UI sigue al sistema.
- Ventana de 960 px: nada se sale del ancho.

---

### Task 1: Rust — proveedores, rama git, usuario, diálogo
**Files:** Create `src-tauri/src/providers.rs`; Modify `src-tauri/src/lib.rs`, `src-tauri/Cargo.toml`, `src-tauri/capabilities/default.json`; Delete `src-tauri/src/spike.rs`.
**Produces:** comandos `detect_providers() -> Vec<ProviderStatus>`, `git_branch(path: String) -> Option<String>`, `local_user() -> String`. `ProviderStatus { id, name, binary: Option<String>, version: Option<String>, signed_in: Option<bool>, check_ms: u64 }`. `fn parse_version(out: &str) -> Option<String>`.
- [ ] Test `parse_version`: `"codex-cli 0.177.0"`→`0.177.0`; `"Done in 22ms using pnpm v12.21.0\n1.19.6"`→`1.19.6`; `"2.1.345 (Claude Code)"`→`2.1.345`; `"error"`→None.
- [ ] Implementar; candidatos de binario: codex `codex`, claude `claude`, opencode `opencode`, command `command-code`/`commandcode`. Sesión: existencia de `~/.codex/auth.json`, `~/.claude/.credentials.json`, `~/.local/share/opencode/auth.json`; Command Code `None`.
- [ ] `cargo test` pasa. Commit.

### Task 2: Estilos, fuentes, iconos y marca
**Files:** Create `src/styles/phobos.css`, `src/ui/Icon.tsx`, `src/ui/Mark.tsx`; Modify `src/main.tsx`, `index.html`.
- [ ] CSS compartido literal + CSS propio de splash, composer, conn-card, menú, theme-card, swatch, riel, recent-row, settings.
- [ ] Verificar que `pnpm build` compila.

### Task 3: Preferencias y proyectos
**Files:** Create `src/state/prefs.ts`, `src/state/projects.ts`, tests `src/state/*.test.ts`.
**Produces:** `resolveTheme(pref: "system"|"light"|"dark", systemDark: boolean): "light"|"dark"`; `addRecent(list: Project[], p: Project, max = 8): Project[]` (sin duplicados por ruta, el más reciente primero).
- [ ] Tests de ambas funciones; implementar; pasan. Commit con Task 2.

### Task 4: Pantallas
**Files:** Create `src/app/Splash.tsx`, `src/app/Sidebar.tsx`, `src/app/Chat.tsx`, `src/app/Settings.tsx`, `src/app/Connections.tsx`, `src/app/Appearance.tsx`, `src/app/Placeholder.tsx`; Modify `src/App.tsx`; Delete `src/spike/`.
- [ ] Splash 1.5 s con Skip/Esc; omitido con "Reduce motion".
- [ ] Chat sin proyecto (estado vacío + proyectos recientes) y con proyecto (título, composer; enviar deshabilitado hasta la fase 3).
- [ ] Settings: navegación completa; Connections real con menú Manage (Test connection, Copy CLI path); Appearance funcional (tema, acento, reducir movimiento; densidad y posición deshabilitadas).
- [ ] Vistas aún no construidas muestran un estado vacío con su nombre.

### Task 5: Verificación visual
- [ ] Capturas en Chromium (IPC simulado) a 1440×1024, 1180×800 y 960×600, comparadas con las de Stitch.
- [ ] Arranque real de la app release sin errores.
- [ ] Commit.
