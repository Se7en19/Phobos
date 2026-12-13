# Qué recibe cada agente de Phobos

Revisión local del commit `962828f`, 12 de diciembre de 2026. Aplica la [filosofía del proyecto](lecture1.md) y las [recomendaciones de Anthropic](https://claude.dev/blog/unhobbling-agent-harnesses/). Se inspeccionó el código de Phobos y se midieron entradas reconstruidas sin llamar a los proveedores. Las preferencias guardadas en el navegador y el contexto interno de cada CLI quedan fuera de la medición.

## Prioridad 1. Separar las reglas comunes de las específicas

Las reglas de este proyecto, las de Claude y la copia de importación coinciden byte por byte. En un proyecto de confianza, Phobos omite la copia personal si coincide con la del proyecto tras quitar espacios en los extremos. Si cambia una sola línea, vuelve a incluir ambas completas. La importación inicial respeta preferencias existentes y no sincroniza cambios posteriores.

| Escenario de chat sin skill ni adjuntos | Bytes añadidos | Tokens de referencia |
|---|---:|---:|
| Sesión nueva, proyecto de confianza y reglas idénticas | 4,967 | 1,261 |
| Continuación de la misma sesión | 4,832 | 1,238 |
| Continuación con solo las reglas personales importadas | 4,801 | 1,229 |
| Continuación con una mayúscula distinta entre las dos copias | 9,633 | 2,467 |

Se contaron los prefijos UTF-8 con `tiktoken` y `o200k_base`, sin solicitud, historial, herramientas ni mensajes nativos. Para reproducir el último caso, cambiar en memoria la primera aparición de `graphify` a `Graphify` en la copia del proyecto. Estos recuentos permiten comparar textos. La caché y el tokenizador de cada proveedor determinan la facturación real.

En diez turnos con una sesión nueva y nueve continuaciones, las instrucciones suman 12,403 tokens de referencia. Quitar la frase genérica de eficiencia ahorraría solo 23 en toda la sesión. Las secciones de skills y navegador ocupan 930 por turno medidas por separado. Como experimento, al excluir ambas del único bloque compartido, el prefijo de continuación baja de 1,238 a 308. Ese experimento omite condiciones obligatorias y solo sirve para dimensionar el problema.

**Recomendación.** Mantener las preferencias generales en una fuente personal y reservar el archivo del proyecto para excepciones reales. Comparar primero con las preferencias efectivas de Phobos. Acortar únicamente el archivo del proyecto puede aumentar el contexto. Conservar las condiciones de activación y cargar el detalle cuando corresponda. No descartar reglas parecidas que puedan contener excepciones. Un cambio de reglas debe volver a pasar por la revisión de confianza.

Fuentes en el repositorio · [importación inicial](../../src/main.tsx#L22), [composición del turno](../../src-tauri/src/agent.rs#L422), [reglas](../../src-tauri/src/agent.rs#L568).

## Prioridad 2. Mantener el catálogo bajo demanda

De 169 skills locales, 89 están activas y 80 desactivadas. No hay dos archivos de instrucciones activos idénticos. `seo` y `claude-seo--seo` comparten nombre corto pero su contenido difiere. Phobos muestra el catálogo y permite seleccionar una skill por turno. Al enviarla incluye todo su archivo de instrucciones. El cliente de cada proveedor puede descubrir recursos adicionales por su cuenta.

| Instrucciones del catálogo personal | Tokens de referencia sin envoltura |
|---|---:|
| graphify | 12,779 |
| humanizer | 7,335 |
| superpowers--brainstorming | 3,494 |
| ponytail--ponytail | 1,626 |
| skill-router | 701 |

Primero comprobar si las instrucciones extensas se pueden consultar por secciones sin perder requisitos. Las reglas que mencionan rutas de Claude o alias de plugins requieren comprobar que cada proveedor puede resolverlos. Importar una skill de un plugin no instala su entorno de ejecución.

Fuentes · [selector](../../src/app/Composer.tsx#L164), [lectura de la skill](../../src-tauri/src/personal_skills.rs#L162), [validación de skills del proyecto](../../src-tauri/src/agent.rs#L584).

## Prioridad 3. Evitar promesas de compatibilidad que el adaptador no cumple

La importación personal contiene dos servidores MCP con URL distintas. El proyecto aprobado prevalece por nombre. Phobos configura el conjunto combinado al iniciar el proceso correspondiente. No se midió cuánto contexto añade cada cliente al describir sus herramientas.

| Proveedor | Protección del proyecto en Plan | MCP de Phobos | Esfuerzo explícito | Auto con confianza |
|---|---|---|---|---|
| Claude Code | Plan y Bubblewrap | Sí | low a max, incluidos high y xhigh | Sí |
| Codex | Sandbox read-only | Sí | low a xhigh | Sí |
| OpenCode | Plan y Bubblewrap | Sí | Sin parámetro | No |
| Command Code | Plan y Bubblewrap | Solo en edición mediante ACP | Sin parámetro | No |

Los hooks y plugins compartidos se aplican a Claude Code con configuración aprobada. En Command Code, Plan y tablero usan la ruta de impresión sin los MCP compartidos. Conviene avisar de esta diferencia antes de iniciar una tarea que dependa de ellos. Bubblewrap monta el proyecto en solo lectura, sin garantizar el aislamiento de todo el equipo. Conservar controles de confianza, permisos y confirmaciones de Git.

Fuentes · [adaptadores](../../src-tauri/src/agent.rs#L224), [aislamiento](../../src-tauri/src/agent.rs#L313), [ACP](../../src-tauri/src/agent.rs#L434), [MCP](../../src-tauri/src/mcp.rs#L22).

## Tablero y continuidad

El [tablero](../../src/App.tsx#L293) envía el texto de la tarea en una sesión nueva de Plan. No añade la instrucción genérica de planificación del chat ni impone un equipo de revisores. La persona marca el resultado como terminado. Conservar ese flujo. Para tareas de análisis basta indicar el resultado esperado y cómo evaluarlo. No prometer que el tablero puede implementar cambios en archivos.

En chat, al perder la sesión o cambiar de proveedor, [turnInput](../../src/state/chat.ts#L111) toma hasta 12 mensajes, 4,000 unidades UTF-16 por mensaje y 16,000 en total. El recorte puede omitir un requisito anterior. Probar una conversación larga con una restricción al principio antes de cambiar estos límites.

## Cómo evaluar el siguiente cambio

Comparar la versión actual y la candidata por proveedor, manteniendo modelo, esfuerzo, permisos, tarea y estado inicial. Usar proyectos de prueba y sesiones independientes. Probar una consulta sencilla, una tarea que exija una skill, una que requiera MCP, un cambio de proveedor y una tarea del tablero. Añadir controles con reglas modificadas, skill desactivada y proyecto sin confianza.

Registrar cumplimiento de criterios, llamadas repetidas, tiempo, tokens y costo cuando el proveedor los reporte. Marcar los datos ausentes como desconocidos. El [registro actual](../../src/state/usage.ts#L69) guarda proveedor, estado, duración y costo opcional, sin desglose por modelo ni tokens. Rechazar cualquier variante que pierda restricciones o permita acciones fuera de los permisos. Comparar eficiencia solo entre resultados de calidad equivalente.

La ejecución local pasó 44 pruebas del cliente y 41 de Rust. Dos pruebas con proveedores reales quedaron excluidas. Queda pendiente medir calidad, latencia y cobro con agentes reales. Las cifras de contexto no demuestran mejoras en esas métricas.

## Primera implementación posterior a la auditoría

La versión posterior a `962828f` elimina la frase genérica de eficiencia del primer turno. Si el proyecto de confianza incluye todas las reglas personales al principio y luego añade un encabezado de primer nivel, Phobos envía la base personal una vez y conserva la sección adicional del proyecto. Si las dos fuentes discrepan en una instrucción, mantiene ambas. Los archivos originales y sus permisos permanecen intactos.

| Prefijo reconstruido con las reglas auditadas | Antes | Después |
|---|---:|---:|
| Primer turno con las dos copias iguales | 1,261 | 1,238 |
| Continuación con las dos copias iguales | 1,238 | 1,238 |
| Continuación con una copia completa y una sección adicional | 2,478 | 1,255 |

La última fila simula añadir un salto de línea, el encabezado `# Pruebas` y en la siguiente línea `Usa pnpm test.` a la copia del proyecto. Recuentos locales con el mismo tokenizador de referencia. En el escenario original de diez turnos el prefijo suma ahora 12,380 tokens.

### Cómo cargar detalles bajo demanda

Los bloques opcionales funcionan en las reglas personales, en las reglas compartidas aprobadas y en el archivo `SKILL.md` de la skill seleccionada. Las líneas de apertura y cierre deben quedar al inicio de la línea. Por ejemplo, en un proyecto que usa pnpm se puede escribir lo siguiente.

```md
Conserva las validaciones existentes.

<!-- phobos:when pruebas|tests|vitest -->
La suite del cliente se ejecuta con pnpm test.
<!-- /phobos:when -->

<!-- phobos:when provider:codex -->
Las preferencias de este adaptador están en el apartado de Codex.
<!-- /phobos:when -->

<!-- phobos:when mode:plan -->
Indica qué riesgos quedarían pendientes antes de editar.
<!-- /phobos:when -->
```

- Basta que coincida una alternativa separada por `|`. Las palabras se buscan como fragmentos sin distinguir mayúsculas en la solicitud preparada y el nombre de la skill. La solicitud puede incluir adjuntos de texto o historial al cambiar de proveedor.
- Los filtros `provider:` aceptan `claude`, `codex`, `opencode` y `command`. Los filtros `mode:` usan `standard`, `plan`, `edit` y `auto`. Se comparan con el adaptador y el modo efectivos.
- Si falta el cierre o se anidan bloques, se conserva el texto completo. Las condiciones sirven para detalles opcionales. Mantén permisos, seguridad y requisitos obligatorios fuera de estos bloques. Evita poner ejemplos literales de marcadores al inicio de línea dentro de las propias instrucciones.
- Los bloques se evalúan en cada envío. No borran mensajes anteriores de una sesión nativa. Las reglas y skills sin marcas siguen completas. Phobos no modifica automáticamente las 169 skills importadas.

### Qué muestra Uso

El historial local agrupa los últimos siete días por proveedor y modelo solicitado. Una fila sin modelo puede contener turnos automáticos o registros antiguos. La fracción al lado de los tokens indica cuántos turnos de la fila aportaron ese dato. El coste corresponde a lo que informó el proveedor. Los turnos fallidos reflejan errores de ejecución. Para evaluar la calidad de una respuesta hay que contrastarla con los criterios de la tarea.

Claude incluye lecturas y escrituras de caché en el recuento. Codex ya incluye la parte en caché en la entrada. OpenCode suma los totales de pasos que los exponen. Para Command Code se lee el total del resultado JSON si está disponible. La ruta ACP de edición no informa tokens a Phobos. Estos datos no sustituyen la factura del proveedor.

## Segunda etapa en la instalación local

Se midieron las 169 entradas con `o200k_base` y se conservaron las 89 activas y las 80 desactivadas. Las reglas personales se migran al arrancar si aún coinciden exactamente con las importadas. Las personalizadas o vacías se respetan. Los cambios de reglas compartidas requieren revisar otra vez la confianza del proyecto.

| Texto enviado inicialmente | Antes | Después |
|---|---:|---:|
| Reglas con envoltura de proyecto, consulta general | 1,238 | 497 |
| Graphify, consulta del grafo | 12,779 | 271 |
| Humanizer, edición general | 7,335 | 256 |
| UI UX Pro Max, solicitud de diseño | 10,602 | 249 |

Medición local del selector de Rust con Codex y Plan. Cada fila de skill cuenta solo su archivo de instrucciones filtrado. Las referencias se leen aparte según la tarea y su costo puede reducir el ahorro. El manual original de cada una está en `PHOBOS-REFERENCE.md` dentro de su carpeta. Las otras 166 entradas no se reescribieron. Quedan dos activas de más de 7,000 tokens, `design-taste-frontend` y `unslop`, con procedimientos específicos que conviene evaluar por separado.

El respaldo privado `backup-rules-_0cgk3xk` en la carpeta local de datos de la app incluye las reglas iniciales, la importación de Claude, las tres entradas originales y el inventario. Para revertir una migración ya aplicada, restaura también las reglas personales desde Configuración con el texto original respaldado en `rules.md`. No compartas el archivo de importación completo.

## Tercera etapa. MCP y plugins por tarea

Phobos resuelve los servidores del turno antes de añadir instrucciones. Un servidor del proyecto aprobado sustituye al personal del mismo nombre, incluso cuando su filtro no coincide. Así se evita recuperar por accidente las credenciales personales. Command Code en edición prepara los servidores una sola vez mediante ACP. En Plan y tablero no recibe los MCP de Phobos.

El campo opcional `when` admite alternativas. Basta que una coincida. Las palabras se buscan como fragmentos sin distinguir mayúsculas en la solicitud y el nombre de la skill. A partir de la cuarta etapa se excluye el historial del traspaso entre proveedores. Los selectores `mode:plan` y `provider:codex` se comparan con el modo y el proveedor reales. Un filtro organiza la carga de trabajo y no sustituye a los controles de permisos.

Ejemplo para MCP personales o `.phobos/mcp.json` de un proyecto aprobado:

```json
[
  {"name":"docs","url":"https://docs.example.com/mcp","when":["docs","api"]}
]
```

Ejemplo para `.phobos/plugins.json` con un plugin previamente instalado y autorizado:

```json
{
  "claude": ["docs@team"],
  "when": {"docs@team": ["docs", "mode:plan"]}
}
```

Los elementos sin filtro conservan su comportamiento. El filtro de plugins controla qué plugins solicita Phobos a Claude Code. Las extensiones ya activadas por el cliente nativo pueden seguir disponibles. La revisión encontró 21st con la misma dirección y referencia de cabecera en el plugin nativo y en Phobos. Context7 usa distintas opciones de URL. No se cambiaron los plugins nativos ni se copiaron parámetros de consulta a las direcciones de Phobos.

En esta instalación Context7 sigue disponible en los turnos compatibles. 21st se selecciona por palabras relacionadas con diseño en cinco idiomas o por su nombre. En seguimientos breves conviene mencionar `21st` si hace falta. En la configuración personal se puede editar o quitar únicamente su campo `when` para ajustar el filtro o dejarlo siempre disponible. Las preferencias editadas o vacías no se sobrescriben durante la migración.

Los casos simulados comprueban qué configuración prepara Phobos, sin conexiones de pago ni llamadas a proveedores. Pasar de dos servidores a uno en un turno general no equivale a reducir a la mitad el costo o la latencia.

## Cuarta etapa. Esfuerzo y continuidad

**Elección de esfuerzo.** El selector del chat da prioridad al ajuste específico del modelo. Después consulta el ajuste guardado para ese modelo en Configuración. Si la preferencia del proveedor se guardó sin indicar modelo, puede aplicarse a cualquier modelo compatible de ese proveedor. Sin una elección válida, Phobos omite el parámetro para que el cliente nativo decida. El modo de selección automática sigue delegando tanto el modelo como el esfuerzo. Esto no modifica el modo de acceso a archivos.

- Codex usa los niveles de razonamiento anunciados en su catálogo local. El adaptador vuelve a comprobarlos al ejecutar el turno. Los niveles max, ultra y persistent solo están disponibles si el modelo seleccionado los anuncia. Si faltan los metadatos se conserva el conjunto anterior de low a xhigh. Una lista explícitamente vacía desactiva el selector.
- Claude Code conserva los niveles conocidos del adaptador. OpenCode y Command Code usan sus valores nativos. La interfaz no estima capacidades a partir del nombre del modelo.
- Para cambiar el valor predeterminado, abre Configuración → Modelos predeterminados, elige primero el modelo y después el esfuerzo. Cambiar el nombre del modelo limpia el esfuerzo de ese formulario. Si hay un ajuste específico en el selector del chat, usa la opción predeterminada de ese selector para quitarlo.

**Continuidad.** Una sesión vigente del mismo proveedor se reanuda por identificador. Al cambiar de proveedor o faltar la sesión, Phobos transfiere únicamente contexto del chat actual. Conserva el primer mensaje del usuario y hasta once mensajes recientes, con un límite de 16,000 unidades UTF-16 para la transcripción y de 4,000 por mensaje. El recorte conserva ambos extremos y añade puntos suspensivos. Si el primer mensaje quedó fuera de los últimos doce, se mantienen los marcadores del texto pegado sin volver a expandirlo.

El objetivo inicial también puede incluir texto escrito directamente en el chat. Al cambiar de proveedor ese texto puede llegar al nuevo proveedor aunque sea antiguo. Para trabajar sin ese historial, inicia otro chat. El plan adjunto y la petición actual viajan aparte del límite de la transcripción. Las menciones del historial no activan los filtros de reglas, skills, MCP ni plugins. La conversación previa sigue disponible como referencia para el modelo.

**Comprobación local.** Se probaron las opciones del formulario, el guardado y los cambios de modelo en Obscura con un catálogo ficticio. Las pruebas cubren sesiones, reintentos, filtros y recorte de mensajes con caracteres Unicode. No se evaluaron respuestas ni costos de proveedores comerciales.
