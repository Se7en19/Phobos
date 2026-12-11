# Phobos: diseño de arquitectura (versión corta)

Fecha: 2026-12-10
Estado: pendiente de aprobación

## Intención

Phobos es una app de escritorio personal para controlar, desde una sola ventana, los agentes de código de mis suscripciones (Codex, Claude Code, OpenCode, Command Code). Quiero chatear con cualquier agente, pasar un plan de un agente a otro dentro del mismo chat y repartir tareas entre agentes en paralelo, sin abrir cada terminal por separado. Todos los agentes deben seguir la misma configuración del proyecto (reglas, skills, hooks, MCP y plugins).

Uso: solo para mí, en mi máquina (CachyOS / Linux). Sin login, sin sincronización y sin equipos en esta versión.

## Objetivos

- Un chat por proyecto donde cambio de proveedor y modelo entre turnos.
- Modo Chat (por defecto) y modo Editor ligero con Monaco y terminal.
- Configuración única del proyecto que se traduce a cada CLI.
- Grafo del proyecto con graphify, actualizado al cerrar cada turno.
- La interfaz debe sentirse rápida; la lógica pesada vive en Rust.

## No objetivos (v1)

- Better Auth, correo/Google/Apple/GitHub y cualquier servidor propio.
- Sincronización entre equipos o compartir sesiones.
- Plantillas de flujo y agente director automático (quedan para después).
- Apps móviles o web.

## Restricciones

- Los planes de suscripción se usan a través de los CLIs oficiales instalados en la máquina. No hay API de pago de por medio.
- Cada CLI tiene su propio formato de configuración; la traducción es responsabilidad de Phobos.
- Algunos hooks solo existen en Claude Code; en los demás se emulan o se marcan como no disponibles.

## Enfoques considerados

1. **Tauri 2 + React (Vite) — elegido.** El núcleo en Rust maneja procesos, PTY, git, graphify y traducción de configuración. React solo pinta estado ya resumido. Pesa poco y usa el webview del sistema.
2. **Electron + proceso Rust aparte.** Renderizado idéntico entre sistemas, pero unos 150 MB más de memoria y dos procesos que sincronizar. No es más rápido para la interfaz.
3. **Todo en Rust (Leptos/Dioxus).** Descartado: Monaco y xterm.js son JavaScript, así que igual habría que envolverlos.

Next.js no aplica: en una app de escritorio no hay servidor que renderizar.

## Reparto de responsabilidades

**Rust (núcleo, src-tauri):**
- Detectar CLIs instalados y su versión; estado de sesión por proveedor.
- Lanzar cada CLI en modo no interactivo, leer su salida en streaming y normalizarla en eventos comunes.
- Gestionar terminales con `portable-pty`.
- Git: checkpoint antes de cada cambio de agente.
- Ejecutar `graphify update .` al cerrar turno (no usa modelo).
- Leer `.phobos/` y generar la configuración de cada CLI.
- Guardar el historial de chats localmente.

**React (interfaz, Vite):**
- Shell, chat, tablero de tareas, Settings.
- Monaco para código y xterm.js (renderer WebGL) para terminales.
- Estado de la UI; no procesa salida cruda de los agentes.

Comunicación: comandos de Tauri (UI → Rust) y eventos agrupados (Rust → UI). Los eventos de streaming llegan agrupados por frame.

## Configuración única

Fuente de verdad en `.phobos/` dentro de cada proyecto:
- Reglas compartidas → se escriben en `AGENTS.md` y `CLAUDE.md`.
- Skills → `SKILL.md`, traducidas por proveedor cuando es posible.
- MCP → formato de cada CLI.
- Hooks → exactos cuando el CLI lo soporta; emulados o marcados como no disponibles en el resto.

La configuración de `~/.claude` se importa como punto de partida.

## Presupuestos de rendimiento (se verifican en el spike)

- Streaming de 2000 tokens sin caídas por debajo de 60 fps.
- Monaco abre un archivo de 20 000 líneas en menos de 300 ms.
- Terminal con 10 MB de salida continua sin congelar la interfaz.
- Arranque en frío, incluida la animación de entrada, menor a 1.5 s.
- Memoria en reposo menor a 250 MB.

Si WebKitGTK no cumple algún presupuesto, se revisa antes de construir la interfaz completa.

## Plan de trabajo

1. **Spike de rendimiento** en esta máquina con los cuatro presupuestos (sin producto, solo medición).
2. **Shell:** ventana, splash, modo Chat, Settings → Connections con detección de CLIs.
3. **Un proveedor en chat:** Claude Code primero, con streaming.
4. **Cambio de proveedor en el mismo chat**, pasando resumen y ruta del plan.
5. **Modo Editor:** Monaco, árbol de archivos, terminal en Rust.
6. **Configuración compartida** y traducción por proveedor, más graphify.
7. **Sub-agentes en paralelo** y tablero de tareas.

## Decisiones tomadas por mí (revisables)

- Los planes viven en `docs/plans/` y graphify los indexa; no hay otra base de datos en v1.
- Trabajo en una sola carpeta, con checkpoint de git antes de cada cambio de agente.
- El historial de chats se guarda en un archivo local (SQLite), no en la nube.
- Interfaz en español por defecto, con textos preparados para i18n.

## Preguntas abiertas

- ¿Quieres que el spike mida también Command Code, o empezamos solo con Claude Code, Codex y OpenCode?
