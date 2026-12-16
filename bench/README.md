# Corridas de `scripts/bench-tokens.py`

Cada línea es una corrida: proveedor, tarea, brazo (`cli` es el CLI oficial con la configuración del autor, `aislado` la carpeta de Phobos sin la poda de herramientas, `phobos` la configuración actual, `candidato` Phobos con flags en evaluación y `limpio` el CLI con una carpeta de configuración vacía), tokens, Pass@1 y latencia. Para ver la tabla de un archivo: `python3 scripts/bench-tokens.py report bench/<archivo>.jsonl`.

| Archivo | Qué mide |
|---|---|
| `claude-2026-12-15-sonnet-poda.jsonl` | CLI, Phobos antes de la poda y Phobos con la poda de herramientas (`candidato`), que es la configuración actual |
| `claude-2026-12-15-sonnet-sin-poda.jsonl` | CLI frente a Phobos antes de la poda, con el mismo modelo en ambos brazos |
| `claude-2026-12-15-*-modelos-desiguales.jsonl` | Primeras corridas, cuando el CLI cambiaba el modelo pedido. Sirven para los tokens, no para el costo |
| `codex-2026-12-15.jsonl` | CLI de Codex frente a Phobos con la poda de funciones |
| `claude-2026-12-15-read.jsonl` | Lectura, 4 tareas: CLI, aislado y Phobos. Las corridas 2 y 3 de `limite_mcp` se descartaron porque la suscripción llegó a su límite de 5 horas y devolvieron 0 tokens |
| `claude-2026-12-15-edit.jsonl` | Edición, 3 arreglos verificados con una prueba: CLI, aislado y Phobos |
| `claude-2026-12-15-chat.jsonl` | Conversación de 6 turnos en una sesión: CLI, aislado y Phobos |
| `claude-2026-12-16-read-limpio.jsonl` | Lectura, 4 tareas, 3 corridas: CLI con la configuración del autor, CLI recién instalado (`limpio`) y Phobos |
| `claude-2026-12-16-facts.jsonl` | Hechos aprendidos: `pytest` fuera del PATH, Phobos con y sin el aviso (`hechos`) |
