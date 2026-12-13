# Esfuerzo por modelo y continuidad

- Usar el catálogo local de Codex en los selectores y validar la elección en Rust. Mantener las preferencias existentes compatibles y delegar al proveedor si no hay elección. Probar catálogos incompletos y niveles no admitidos.
- Separar el historial de la petición que activa herramientas. Conservar el objetivo inicial al recortar, el plan y el final reciente, dentro del mismo límite. Comprobar cambio de proveedor, reintento, mensajes largos y aislamiento entre chats.
- Probar las preferencias con datos ficticios, ejecutar las suites locales y verificar el binario.
