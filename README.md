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

## Consumo de tokens

Phobos funciona con las suscripciones de cada proveedor, no con claves de API, así que cada token que se ahorra es cuota que te queda. Lo medimos con [`scripts/bench-tokens.py`](scripts/bench-tokens.py), que lanza las mismas tareas con el CLI oficial de cada agente y con la configuración que usa Phobos, y compara:

- tokens de entrada por tarea (incluida la caché leída y escrita) y tokens de salida;
- costo equivalente a precio de API con caché, solo en Claude. No es lo que pagas con una suscripción, pero sirve para aproximar cuánta cuota consume cada tarea, porque pondera la caché leída, la escrita y la salida igual que la facturación. Codex no informa precio, así que ahí se compara por tokens;
- Pass@1, es decir, si la primera respuesta resuelve la tarea. En lectura se comprueba por texto y en edición se ejecuta una prueba sobre el archivo corregido, sin un modelo que juzgue;
- turnos y latencia.

Resultados del 2026-12-15 y 2026-12-16 con Claude Code 2.1.348 y Sonnet en los dos extremos, mediana por tarea. Las tres pruebas dan Pass@1 completo en todos los brazos:

| Prueba | Corridas | Tokens de entrada | Costo equivalente |
|---|---|---|---|
| Lectura: 4 preguntas sobre este repo | 3 por tarea (1 en la cuarta) | −67 % | −68 % |
| Edición: 3 arreglos que comprueba una prueba automática | 3 por tarea | −72 % | −71 % |
| Conversación de 6 turnos en una sesión | 2 | −67 % | −65 % |

Cada fila compara el CLI oficial, con la configuración personal del autor, contra Phobos. En Codex 0.178.0, con el modelo por defecto, la misma comparación en la prueba de lectura da −38 % de tokens; Codex no informa precio.

Esa comparación favorece a Phobos porque el CLI del autor carga sus plugins, skills, hooks y servidores MCP. La comparación más justa es contra el CLI recién instalado, sin personalizar. En la prueba de lectura (3 corridas por tarea, Pass@1 de 3/3 en todos los brazos):

| Brazo | Tokens de entrada | Costo equivalente |
|---|---|---|
| CLI con la configuración del autor | 622.249 | 0,549 USD |
| CLI recién instalado | 265.089 (−57 %) | 0,322 USD (−41 %) |
| Phobos | 181.347 (−71 %) | 0,154 USD (−72 %) |

Frente al CLI recién instalado, Phobos ahorra un 32 % de entrada y un 52 % de costo equivalente. El costo baja más que los tokens porque Phobos escribe mucha menos caché, que es la parte cara. Es la cifra más comparable, porque no depende de tu configuración. El resto del ahorro depende de cuánto cargue tu propia configuración, y con un `~/.claude` grande puede acercarse a la primera fila.

También probamos un brazo intermedio, la carpeta propia de Phobos sin la poda de herramientas: el aislamiento solo ahorra entre −50 % y −58 % de entrada, y la poda quita otro 32 % a 34 % encima.

Phobos también aprende del proyecto sin llamar a ningún modelo. Si un comando falla porque no existe aquí y una variante funciona en el mismo turno (`pytest`, luego `python3 -m pytest`), lo anota. Cuando tres turnos coinciden, se lo dice al agente al inicio de cada chat nuevo, y lo olvida si el comando simple vuelve a funcionar. Solo aprende en proyectos de confianza y nunca guarda rutas, así que un script del propio proyecto no puede volverse un consejo. Lo aprendido se ve y se borra desde la página del proyecto. Para medirlo, la suite `facts` quita `pytest` del PATH y compara Phobos con y sin ese aviso (3 corridas por tarea, Pass@1 de 3/3 en ambos): con el aviso la entrada baja un 58 % y el costo equivalente un 32 %, y los turnos pasan de 7 y 6 a 2 y 4. Es el mejor caso, porque el hecho es justo el que hacía falta. Cuando un proyecto no tiene ese tipo de tropiezo, no ahorra nada. Aparte, si un turno repite tres veces la misma llamada fallida, Phobos añade un aviso una sola vez. Solo avisa y no lo hemos medido.

Todavía no medimos VS Code en vivo. Usa el mismo motor y el mismo `~/.claude` que el CLI, pero no hay una comparación directa.

Phobos no carga tu configuración personal y, en cada turno, quita las herramientas que una conversación suya no usa. Sus definiciones se reenvían en cada petición. En Claude son las tareas programadas, los worktrees, las notificaciones, la mensajería entre agentes y el catálogo de skills integradas cuando no hay plugins activos: unos 10.000 tokens por petición. En Codex son las apps conectadas, la generación de imágenes, `sleep` y los objetivos: unos 1.200. OpenCode ya corre sin skills ni navegador, y el modo sin interfaz de Command Code retiene sus herramientas interactivas por sí mismo; a esos dos todavía no los hemos medido.

Las cifras valen para estas tareas cortas y para una conversación de 6 turnos. La cuota real de cada plan no es pública, y en una conversación larga la entrada de cada turno crece con el historial, así que el ahorro absoluto sube pero el porcentaje se estrecha. Las corridas están en [`bench/`](bench/). Para repetir la medición:

```bash
python3 scripts/bench-tokens.py history                     # cold start de tus sesiones de Claude, sin gastar cuota
python3 scripts/bench-tokens.py run -n 3                    # A/B en vivo con Claude; gasta cuota de tu suscripción
python3 scripts/bench-tokens.py run -n 3 --suite edit       # arreglos verificados con pruebas (también: --suite chat, --suite facts)
python3 scripts/bench-tokens.py run -n 3 --provider codex   # lo mismo con Codex
python3 scripts/bench-tokens.py report bench/<archivo>.jsonl  # rehace la tabla de una corrida guardada
```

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

Phobos incluye tres skills pensadas para gastar menos tokens: **Ponytail** (código más corto y sin sobreconstruir), **Caveman** (respuestas comprimidas) y **Graphify** (consultar el mapa del código en vez de releer archivos). Se copian al catálogo la primera vez que abres la app y puedes apagarlas o borrarlas en **Settings → Skills**: no se vuelven a instalar. Viajan con su licencia, ver [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md). También incluye **Goldfish** (`/goldfish ruta.md`), una revisión de planes y especificaciones con subagentes que no vieron tu conversación, adaptada del [Elephant-Goldfish Model](https://github.com/google/elephant-goldfish-model). Es una skill central: Phobos la restaura si la borras o la apagas, y en modo plan el agente ofrece una revisión antes de construir. Lanza tres revisores, así que solo corre cuando tú la aceptas o la invocas con `/goldfish`. Tus skills personales no forman parte de la app; solo existen en tu catálogo.

En Claude y Codex el agente también elige skills por su cuenta. Al empezar cada chat, Phobos le pasa un índice corto: el nombre, la descripción recortada a 200 caracteres y la ruta de cada skill activa, unos 50 tokens por skill. El agente lee el `SKILL.md` completo solo cuando una skill encaja con la petición. Las skills marcadas con `disable-model-invocation: true` (como Goldfish) no entran en el índice y solo corren con `/nombre`. Si eliges una con `/nombre`, el índice no se envía.

Para importar en lote tus propias skills de Claude, ejecuta `python3 scripts/import-claude-skills.py` con Python 3.11 o posterior para revisar los totales. Añade `--apply` para copiar skills de Claude y de sus plugins personales habilitados. El script verifica cada archivo por SHA-256, respeta las desactivaciones iniciales de Claude y distingue las skills de plugins con el formato `plugin--skill`. Reinicia Phobos para actualizar el catálogo. Las funciones de un plugin que dependan de su entorno original pueden requerir Claude.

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

El frontend usa React, TypeScript y Vite. La aplicación de escritorio utiliza Tauri y Rust.
