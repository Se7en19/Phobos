# Proyecto base y spike de rendimiento: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Crear el proyecto Tauri 2 + React/Vite de Phobos y medir en esta máquina los cinco presupuestos de rendimiento del diseño.

**Architecture:** Proyecto en la raíz de `/home/relka/Projects/Phobos` (`src/` React, `src-tauri/` Rust). El spike es una pantalla temporal que, con `PHOBOS_SPIKE=1`, corre los benchmarks dentro del webview, manda los resultados a Rust (`spike_report`) y cierra la app. Rust aporta el PTY, la hora de arranque y la memoria.

**Tech Stack:** Tauri 2, Rust 1.100 (`portable-pty`), React 19, Vite, TypeScript, `monaco-editor`, `@xterm/xterm` + `@xterm/addon-webgl`, pnpm.

**Spec:** `docs/superpowers/specs/2026-12-10-phobos-architecture-design.md`

## Global Constraints

- Presupuesto streaming: 2000 tokens sin caídas por debajo de 60 fps (p95 de frame ≤ 16.7 ms).
- Presupuesto Monaco: archivo de 20 000 líneas abierto en menos de 300 ms.
- Presupuesto terminal: 10 MB de salida continua sin congelar la interfaz (frame más largo ≤ 100 ms).
- Presupuesto arranque en frío (con animación de entrada): menor a 1.5 s.
- Presupuesto memoria en reposo: menor a 250 MB (Phobos + procesos hijos del webview).
- Medir siempre con build release, no con `tauri dev`.
- La pantalla del spike es desechable; no se reutiliza como shell.

## Review Focus

- `PHOBOS_SPIKE` sin ruta de salida: debe escribir en `./spike-results.json`, no fallar.
- Un benchmark que lanza excepción: se registra `error` en su entrada y los demás siguen.
- PTY que termina antes de los 10 MB: el benchmark registra los bytes reales recibidos.
- App abierta sin `PHOBOS_SPIKE`: no corre benchmarks ni se cierra sola.
- Ventana oculta o sin foco durante la medición: `requestAnimationFrame` se pausa; el spike lo detecta (0 frames) y marca la medición como inválida.

---

### Task 1: Proyecto base

**Files:**
- Create: `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `src/main.tsx`, `src/App.tsx`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `src-tauri/src/main.rs`, `src-tauri/src/lib.rs`, `src-tauri/build.rs`, `src-tauri/capabilities/default.json`, `.gitignore`

**Interfaces:**
- Produces: comando Tauri `ping() -> String` que devuelve `"phobos"`; ventana 1440×900 titulada `Phobos`.

- [ ] **Step 1:** Crear la estructura a mano con `@tauri-apps/cli` como devDependency (sin instalación global) y `pnpm tauri build --no-bundle` configurado en `package.json` como script `build:app`.
- [ ] **Step 2:** `App.tsx` llama a `ping` con `invoke` y muestra el resultado.
- [ ] **Step 3: Verificar** `pnpm build:app` termina sin errores y `src-tauri/target/release/phobos` existe.
- [ ] **Step 4:** `git init` y commit inicial (`feat: scaffold tauri 2 + react`).

### Task 2: Soporte Rust del spike

**Files:**
- Create: `src-tauri/src/spike.rs`
- Modify: `src-tauri/src/lib.rs`, `src-tauri/Cargo.toml`
- Test: tests dentro de `spike.rs` (`#[cfg(test)]`)

**Interfaces:**
- Produces (comandos Tauri):
  - `spike_enabled() -> bool` (true si `PHOBOS_SPIKE=1`)
  - `startup_epoch_ms() -> u64` (momento en que arrancó el proceso, ms desde epoch)
  - `memory_mb() -> f64` (suma de RSS del proceso y sus descendientes)
  - `pty_flood(app: AppHandle, bytes: u64) -> Result<u64, String>` emite el evento `pty-data` (String, en bloques) y devuelve los bytes emitidos
  - `spike_report(json: String) -> Result<(), String>` escribe en `$PHOBOS_SPIKE_OUT` o `./spike-results.json` y cierra la app
- Produces: `fn sum_rss_kb(status_texts: &[&str]) -> u64` (puro, testeable)

- [ ] **Step 1: Test** `sum_rss_kb_adds_vmrss_lines`: con dos textos de `/proc/<pid>/status` (`VmRSS:  1000 kB` y `VmRSS:  2500 kB`) devuelve 3500; con un texto sin `VmRSS` devuelve 0.
- [ ] **Step 2:** Ejecutar `cargo test --manifest-path src-tauri/Cargo.toml` y ver que falla.
- [ ] **Step 3:** Implementar `sum_rss_kb` y `memory_mb` (recorre `/proc` buscando descendientes por `PPid`).
- [ ] **Step 4:** Implementar `pty_flood` con `portable-pty` ejecutando `sh -c "head -c <bytes*3/4> /dev/urandom | base64 -w 120"`; emitir bloques agrupados de ~64 KB cada 8 ms como máximo.
- [ ] **Step 5:** Implementar `spike_enabled`, `startup_epoch_ms` (se guarda al inicio de `run()`) y `spike_report`.
- [ ] **Step 6: Verificar** `cargo test` pasa.
- [ ] **Step 7: Commit** `feat: rust support for perf spike`.

### Task 3: Benchmarks en el webview

**Files:**
- Create: `src/spike/Spike.tsx`, `src/spike/bench.ts`
- Modify: `src/App.tsx`, `vite.config.ts`, `package.json`
- Test: `src/spike/bench.test.ts` (Vitest)

**Interfaces:**
- Produces: `frameStats(deltas: number[]): { frames: number; p95Ms: number; maxMs: number; fps: number; valid: boolean }` (`valid` es false si hay menos de 10 frames)
- Produces: `type BenchResult = { name: string; ok: boolean; error?: string; [k: string]: number | string | boolean | undefined }`
- Produces: benchmarks `benchStartup`, `benchStreaming`, `benchMonaco`, `benchTerminal`, `benchMemory`, cada uno `() => Promise<BenchResult>`

- [ ] **Step 1: Test** `frameStats` con deltas `[16, 16, 16, 40, 16, 16, 16, 16, 16, 16, 16]`: `maxMs` 40, `p95Ms` 40, `valid` true; con 3 deltas `valid` false.
- [ ] **Step 2:** Correr `pnpm vitest run` y ver el fallo.
- [ ] **Step 3:** Implementar `frameStats` y el medidor de frames con `requestAnimationFrame`.
- [ ] **Step 4:** `benchStartup`: tiempo desde `startup_epoch_ms()` hasta el primer `requestAnimationFrame` tras montar la pantalla, más 600 ms de animación de entrada simulada (anillo CSS) que cuenta en la medición.
- [ ] **Step 5:** `benchStreaming`: 2000 tokens de texto sintético renderizados como un mensaje React que crece; actualizaciones agrupadas por frame; reporta `frameStats` durante la emisión.
- [ ] **Step 6:** `benchMonaco`: crear editor, `setValue` con 20 000 líneas de TypeScript sintético, medir hasta el primer frame con el contenido visible; configurar workers de Monaco con `?worker` de Vite.
- [ ] **Step 7:** `benchTerminal`: xterm.js con `WebglAddon`, escuchar `pty-data`, escribir en el terminal; reporta bytes recibidos, tiempo total y `frameStats`.
- [ ] **Step 8:** `benchMemory`: esperar 3 s en reposo y llamar a `memory_mb`.
- [ ] **Step 9:** `Spike.tsx`: si `spike_enabled()`, correr los benchmarks en orden con try/catch por benchmark, armar el JSON `{ results, budgets, webkit }` y llamar a `spike_report`. Si no, no hacer nada.
- [ ] **Step 10: Verificar** `pnpm vitest run` pasa y `pnpm build:app` compila.
- [ ] **Step 11: Commit** `feat: perf spike benchmarks`.

### Task 4: Ejecutar el spike y reportar

**Files:**
- Create: `docs/spike-results.md`

- [ ] **Step 1:** Ejecutar el binario release 3 veces con `PHOBOS_SPIKE=1 PHOBOS_SPIKE_OUT=<scratchpad>/run-N.json`, en la sesión gráfica, con la ventana visible.
- [ ] **Step 2:** Si alguna medición sale `valid: false`, repetir esa corrida.
- [ ] **Step 3:** Escribir `docs/spike-results.md` con una tabla presupuesto vs mediana de las 3 corridas, veredicto por presupuesto y la versión de WebKitGTK.
- [ ] **Step 4: Commit** `docs: perf spike results`.
