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
- Configurar servidores MCP compatibles para Codex y Claude Code. Los hooks y plugins compartidos de esta versión son para Claude Code.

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

## Datos y permisos

Phobos utiliza las sesiones y la autenticación de los CLI instalados. Las solicitudes y los archivos que el agente lea pueden enviarse al proveedor elegido o a las herramientas que configures. El historial del chat, las preferencias y los proyectos recientes se guardan localmente en el almacenamiento de la aplicación; las imágenes pegadas se guardan en su caché.

Desde Chat puedes elegir el modo y los permisos de cada proveedor para Chat y Editor. **Agente** empieza con edición asistida. Claude Code usa sus reglas predeterminadas hasta que revises el proyecto con **Trust project**. **Planificar** protege el proyecto contra escritura mediante el modo de solo lectura de Codex o Bubblewrap para los demás proveedores. Al volver a **Agente** se seleccionan los permisos más restrictivos del proveedor. Las tareas del tablero mantienen sus propias sesiones de planificación.

**Acceso total** permite a Claude Code y Codex ejecutar comandos y cambiar archivos fuera del proyecto sin pedir permiso. Solo está disponible en proyectos de confianza y debes confirmarlo al enviar el mensaje. No se aplica al Editor, a los reintentos ni a los mensajes en cola.

Para publicar el trabajo desde Chat, envía **haz commit y push** o **/commit-push Mensaje del commit**. Phobos muestra los archivos y la rama remota antes de publicar con tus credenciales locales de Git. Si ya preparaste archivos con `git add`, el commit incluye esa selección. Si el push falla después del commit, **/push** vuelve a intentar la publicación de los commits locales.

## Desarrollo

```bash
pnpm test
pnpm build
cargo test --manifest-path src-tauri/Cargo.toml
```

El frontend usa React, TypeScript y Vite. La aplicación de escritorio utiliza Tauri y Rust. El componente de actividad incorpora código de Kokonut UI; su aviso de licencia está en [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
