# Phobos

![Phobos: tus agentes, tu espacio](assets/phobos-banner.svg)

Phobos es una aplicación de escritorio para trabajar con agentes de código desde un proyecto local. Reúne el chat, el editor, la terminal y un tablero de tareas en una misma ventana.

La aplicación ejecuta los programas de línea de comandos que tengas instalados. Actualmente detecta Codex, Claude Code, OpenCode y Command Code. La disponibilidad de modelos, funciones y permisos depende de cada proveedor y de tu configuración.

## Qué puedes hacer

- Conversar con un agente, elegir modelo y consultar su actividad.
- Abrir un proyecto, editar archivos y usar una terminal integrada.
- Pegar imágenes y textos largos en el chat.
- Crear tareas de planificación o revisión en un tablero.
- Compartir reglas y seleccionar instrucciones de proyecto para un turno.
- Compartir servidores MCP y skills. Los hooks y plugins nativos de Claude Code siguen funcionando en Claude.

## Requisitos

Phobos está dirigido actualmente a Linux. Necesitas Node.js, pnpm, Rust y las dependencias de sistema de Tauri 2, además de Git y al menos uno de los CLI compatibles, instalado y autenticado por separado.

Para usar las tareas del tablero con Claude Code, OpenCode o Command Code se necesita Bubblewrap (`bwrap`). El grafo del proyecto requiere Graphify y Bubblewrap.

## Ejecutar desde el código

```bash
pnpm install --frozen-lockfile
pnpm tauri dev
```

Para generar el ejecutable de escritorio:

```bash
pnpm build:app
```

En Linux, el siguiente script instala el ejecutable, el icono y la entrada del menú bajo `~/.local`:

```bash
sh scripts/install-desktop.sh
```

## Configuración de un proyecto

Abre una carpeta y entra en **Settings → Agent configuration** para editar reglas, skills, servidores MCP, hooks y plugins. La configuración compartida se guarda en `.phobos/` dentro del proyecto. Revisa y aprueba sus contenidos mediante **Trust project** antes de usarlos; los cambios posteriores requieren una nueva revisión.

Las reglas aprobadas se envían con cada turno. Una skill compartida se selecciona desde el chat y sus instrucciones se incluyen en ese turno. Los servidores MCP compartidos aceptan endpoints HTTPS sin credenciales ni encabezados en el archivo de configuración.

En **Settings → Rules** también puedes importar tu `~/.claude/CLAUDE.md` como borrador y guardar una copia editable como reglas personales de Phobos. Se envían en cada turno a todos los proveedores, independientemente del proyecto; las reglas de proyecto aprobadas se añaden por separado. La copia se guarda en las preferencias locales de la aplicación y no se sincroniza automáticamente con Claude.

En **Settings → MCP servers** puedes guardar servidores personales. Los servidores de un proyecto aprobado sustituyen a los personales del mismo nombre sin heredar su autenticación. Phobos admite HTTPS sin parámetros, fragmentos ni credenciales en la URL. Solo los servidores personales pueden indicar `env_headers`, por ejemplo `{"x-api-key":"MY_API_KEY"}`. Revisa el destino antes de guardar. Las claves literales no se importan. Las variables deben estar disponibles en el entorno de Phobos.

Claude Code y Codex reciben los servidores al iniciar el turno. OpenCode recibe la configuración por `OPENCODE_CONFIG_CONTENT`, sin garantía de conexión. Command Code los recibe en modo edición por ACP si anuncia soporte HTTP. El resto de modos de Command Code no los recibe.

En **Settings → Skills** puedes importar un `SKILL.md` personal, activar o desactivar las copias y seleccionarlas en el chat con cualquier proveedor. Phobos copia la carpeta y sus archivos auxiliares a los datos de la aplicación. Revisa los scripts antes de usarlos. Se admiten instrucciones personales de hasta 64 KiB y carpetas de hasta 64 MiB con 4096 entradas. Se rechazan enlaces internos y se conservan las copias existentes. Los permisos del agente pueden limitar la lectura de archivos externos al proyecto.

Para importar en lote, ejecuta `python3 scripts/import-claude-skills.py` con Python 3.11 o posterior para revisar los totales. Añade `--apply` para copiar skills de Claude y de sus plugins personales habilitados. El script verifica cada archivo por SHA-256, respeta las desactivaciones iniciales de Claude y distingue las skills de plugins con el formato `plugin--skill`. Reinicia Phobos para actualizar el catálogo. Las funciones de un plugin que dependan de su entorno original pueden requerir Claude.

Si existe una copia local `claude-import.json` en los datos de Phobos, al iniciar se usan sus campos `rules` y `servers` una sola vez para completar preferencias ausentes. No se cambia la configuración original de Claude.

Escribe **`/doctor`** sin adjuntos para abrir el diagnóstico interactivo de Claude Code en una terminal independiente. Se inicia desde tu carpeta personal y usa la instalación y la sesión de Claude, independientemente del modelo seleccionado. Revisa allí cualquier reparación propuesta. No diagnostica los demás proveedores.

## Datos y permisos

Phobos utiliza las sesiones y la autenticación de los CLI instalados. Las solicitudes y los archivos que el agente lea pueden enviarse al proveedor elegido o a las herramientas que configures. El historial del chat, las preferencias y los proyectos recientes se guardan localmente en el almacenamiento de la aplicación; las imágenes pegadas se guardan en su caché.

El selector del chat muestra el modo activo de cada proveedor. Pulsa **Shift + Tab** al escribir para recorrer los modos disponibles. La selección también se aplica al Editor.

- **Manual** conserva las reglas predeterminadas de Claude Code. Codex trabaja en solo lectura y los otros proveedores usan su modo de planificación.
- **Aceptar ediciones** permite modificar archivos del proyecto. Claude Code requiere **Trust project**.
- **Plan** protege el proyecto contra escritura mediante el modo de solo lectura de Codex o Bubblewrap para los demás proveedores. Las tareas del tablero mantienen sus propias sesiones de planificación.
- **Auto** requiere un proyecto de confianza. Claude Code usa su modo automático y Codex usa `--approve-for-me`. El proveedor evalúa las solicitudes de permisos adicionales, incluidas las de Git y red, y puede rechazarlas.

Desde Chat o Editor puedes usar Git con cualquier proveedor. Phobos muestra una vista previa y pide confirmación antes de ejecutar la operación con tu Git local.

- **/commit Mensaje del commit** o **haz commit** crea un commit local, incluso sin remoto.
- **/commit-push Mensaje del commit** o **haz commit y push** guarda y publica los cambios.
- **/push** o **sube los commits** publica los commits existentes.

Si ya preparaste archivos con `git add`, el commit incluye esa selección. Si el push falla después del commit, **/push** vuelve a intentar la publicación de los commits locales.

## Desarrollo

```bash
pnpm test
pnpm build
cargo test --manifest-path src-tauri/Cargo.toml
```

El frontend usa React, TypeScript y Vite. La aplicación de escritorio utiliza Tauri y Rust. El componente de actividad incorpora código de Kokonut UI; su aviso de licencia está en [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
