# Spike de rendimiento: resultados

Fecha: 2026-12-10 · Máquina: CachyOS (Wayland), AMD Lucienne, 12 hilos, 18 GB · Tauri 2.8, WebKitGTK 2.54.2 · build release, ventana 1440×900 visible.
Cada cifra es la mediana de 3 corridas (`PHOBOS_SPIKE=1`). Monaco y xterm se cargan de forma perezosa, como en la app real (solo al entrar al modo Editor).

| Presupuesto | Meta | Resultado | Veredicto |
|---|---|---|---|
| Streaming de 2000 tokens (~250 tok/s, más duro que un modelo real) | p95 de frame ≤ 16.7 ms | 60.1 fps, p95 17 ms, peor frame 27 ms | Cumple |
| Arranque en frío con animación de entrada (600 ms) | < 1.5 s | primer frame 419 ms; 1019 ms con la animación | Cumple |
| Monaco abre 20 000 líneas | < 300 ms | 318 ms (TypeScript), 308 ms (texto plano) | Al límite (6 % por encima) |
| Terminal con 10 MB de salida continua | peor frame ≤ 100 ms | 10 MB en 1.1 s; peor frame 147 ms (87–106 ms sin el servicio de TypeScript) | No cumple por poco |
| Memoria en reposo (suma de RSS del árbol de procesos) | < 250 MB | 444 MB RSS (295 MB PSS, que no cuenta memoria compartida dos veces) | No cumple |

Memoria en reposo, desglose (modo Chat, sin Monaco cargado): proceso `phobos` 163 MB RSS, `WebKitWebProcess` 216 MB, `WebKitNetworkProcess` 64 MB.
Memoria tras abrir Monaco con 20 000 líneas + terminal con 10 MB: **1.2 GB** con el servicio de TypeScript activo y **680 MB** con el mismo archivo en texto plano. El servicio de TypeScript explica unos 500 MB.

## Qué significa

- No hay nada que obligue a cambiar de enfoque. Streaming y arranque, que son lo que más se nota, cumplen con holgura.
- El presupuesto de memoria estaba mal planteado: WebKitGTK con una página vacía ya pasa de 250 MB. Propuesta: medir PSS y fijar ≤ 350 MB en modo Chat y ≤ 800 MB en modo Editor.
- Cargar Monaco y xterm al arrancar costó unos 440 ms de arranque (860 ms contra 419 ms). Se cargan solo en el modo Editor.

## Decisiones para la construcción

1. Cargar Monaco y xterm de forma perezosa, solo en modo Editor.
2. No activar el servicio de TypeScript de Monaco por defecto. Activarlo por archivo abierto y desactivarlo en archivos grandes (límite a definir, por ejemplo 5 000 líneas).
3. Terminal: limitar la escritura a xterm por frame (con contrapresión desde Rust). Una salida de 10 MB en 1 s es mucho más que lo que produce un agente, pero el límite evita los frames de 150 ms.
4. Monaco: precargar el worker del editor al entrar a modo Editor, antes de abrir el primer archivo.

## Limitaciones

- Solo se probó con la ventana visible a 1440×900; no se probaron 1920×1080 ni pantallas HiDPI.
- La señal de streaming usa texto plano; el render de Markdown y de bloques de código aún no está medido.
- Un frame de 17 ms es un tick de vsync a 60 Hz, no una caída.
- Command Code no se midió (no está instalado).
