# Corridas de `scripts/bench-tokens.py`

Cada línea es una corrida: proveedor, tarea, brazo (`cli` es el CLI oficial, `phobos` la configuración de Phobos y `candidato` Phobos con flags en evaluación), tokens, Pass@1 y latencia. Para ver la tabla de un archivo: `python3 scripts/bench-tokens.py report bench/<archivo>.jsonl`.

| Archivo | Qué mide |
|---|---|
| `claude-2026-12-15-sonnet-poda.jsonl` | CLI, Phobos antes de la poda y Phobos con la poda de herramientas (`candidato`), que es la configuración actual |
| `claude-2026-12-15-sonnet-sin-poda.jsonl` | CLI frente a Phobos antes de la poda, con el mismo modelo en ambos brazos |
| `claude-2026-12-15-*-modelos-desiguales.jsonl` | Primeras corridas, cuando el CLI cambiaba el modelo pedido. Sirven para los tokens, no para el costo |
| `codex-2026-12-15.jsonl` | CLI de Codex frente a Phobos con la poda de funciones |
