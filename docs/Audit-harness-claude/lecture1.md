# Filosofía de Phobos: Un Harness que no "Hobblea" al Agente

Este documento recoge las conclusiones de una revisión de la filosofía presentada en el artículo [*Unhobbling agent harnesses*](https://claude.dev/blog/unhobbling-agent-harnesses/) (claude.dev) y su aplicación práctica al diseño y desarrollo de **Phobos**.

El objetivo es **alinear Phobos con las mejores prácticas actuales para agentes de código**, eliminando la estructura que limita innecesariamente al modelo, sin renunciar a la interfaz de centro de control que hace valiosa a la aplicación para el usuario humano.

## 1. El Principio Rector: La Estructura es para el Humano, no para el Modelo

La tesis central del artículo es que, a medida que los modelos de lenguaje se vuelven más capaces, el *harness* (la capa de software que los envuelve) debe ser más "delgado" para no limitarlos. Las instrucciones prescriptivas, los rituales de verificación y las guías de proceso fijo se han convertido en **anti-patrones** que añaden coste sin mejorar el rendimiento.

Para Phobos, esto se traduce en una distinción clave:

- **Estructura de la interfaz (UI):** Es para el **usuario humano**. El editor, la terminal, el tablero y el selector de modos son herramientas de control y supervisión. **Se mantienen.**
- **Estructura del *harness* (prompts, reglas, lógica del agente):** Es lo que se le dice al **modelo**. Aquí es donde se aplica la filosofía del artículo: **simplificar, generalizar y eliminar lo obsoleto.**

> **Objetivo:** Que Phobos sea un centro de control potente para el humano, pero que lo que se le envía al agente sea lo mínimo y más general posible.

## 2. Plan de Acción: Cómo Aplicar la Filosofía a Phobos

A continuación, se detalla cómo cada elemento de Phobos se alinea (o debe alinearse) con los principios del artículo.

### 2.1. Auditoría y Limpieza de Prompts (El Cambio Más Importante)

Las **reglas de proyecto** y las **skills compartidas** de Phobos son el equivalente a los `CLAUDE.md` y prompts que el artículo audita. Son el punto de partida para eliminar los anti-patrones.

**Acciones concretas:**

| Anti-patrón (según el artículo) | Acción en Phobos |
| :--- | :--- |
| **Rituales de verificación** ("double-check your work") | Eliminar de las reglas y skills. El modelo ya verifica su trabajo. |
| **Boosters** (IMPORTANT, MUST, CRITICAL) | Eliminar. Usar el parámetro de "esfuerzo" (effort) del proveedor si está disponible. |
| **Guía de proceso fija** (decirle *cómo* hacerlo) | Reemplazar reglas específicas por reglas generales. Ejemplo: en lugar de "evita comentarios", usar "sigue la densidad de comentarios y el estilo del código circundante". |
| **Scaffolds de razonamiento** ("piensa paso a paso") | Eliminar. Los modelos modernos ya razonan de forma nativa. |

**Herramienta de apoyo:** El artículo menciona los comandos `/doctor prompt-audit` y `/claude-api harness-audit` de Claude Code. Úsalos como guía para revisar las reglas que Phobos envía.

**Resultado esperado:** Reglas de proyecto más cortas, generales y efectivas. Menos coste, misma o mejor calidad.

### 2.2. Rediseño del Tablero de Tareas

El tablero es la función que más se acerca a los anti-patrones de "guía de proceso fija" y "sub-agentes mal calibrados". Actualmente, podría estar imponiendo un flujo rígido al agente.

**Acción:** Rediseñar el tablero para que defina **objetivos y criterios de finalización**, no pasos.

- **Mal (anti-patrón):** Una tarea llamada "Revisar código" que obliga al agente a hacer una revisión intermedia.
- **Bien (filosofía del artículo):** Una tarea llamada "Implementar login con OAuth" con un criterio de finalización claro ("los tests pasan y el flujo funciona"). El agente decide cómo llegar ahí.

**Resultado esperado:** El tablero sigue siendo útil para organizar el trabajo, pero no impone un flujo rígido al agente. Se convierte en una herramienta de definición de objetivos, no de prescripción de procesos.

### 2.3. Repensar las "Herramientas Estrechas"

El artículo recomienda **herramientas generales** (shell, SQL) sobre las de un solo propósito, pero permite herramientas estrechas si "aplican un límite" o si las pruebas demuestran que son útiles.

| Herramienta en Phobos | Clasificación | Acción |
| :--- | :--- | :--- |
| **Terminal integrada** | Herramienta general | **Mantener.** Es el epítome de la herramienta general. |
| **Editor integrado** | Herramienta general (para el humano) | **Mantener.** No es parte del harness del agente. |
| **Comandos de Git (`/commit`, `/push`)** | Herramienta estrecha que aplica un límite de seguridad | **Mantener.** El artículo permite este tipo de herramientas. |
| **Botones/atajos muy específicos** | Herramienta estrecha innecesaria | **Evitar añadir nuevos.** El agente ya puede hacerlo con la terminal. |

**Resultado esperado:** Se mantienen las herramientas que aportan valor o seguridad, pero no se añaden "atajos" que limiten la generalidad del agente.

### 2.4. Calibrar las Señales de Recursos en el Selector de Modos

El selector de modos (Manual, Plan, Auto) es una señal de recursos implícita. El artículo advierte sobre límites mal calibrados que pueden hacer que el agente se detenga antes de tiempo o no aproveche su capacidad.

**Acción:** Revisar la lógica interna de cada modo, pero **mantener la interfaz** como herramienta de control para el usuario.

| Modo | Función actual | Revisión según la filosofía |
| :--- | :--- | :--- |
| **Manual** | Conserva las reglas por defecto de Claude Code. | **Auditar.** Puede estar enviando instrucciones obsoletas. |
| **Plan** | Protege el proyecto contra escritura. | **Mantener.** Es un límite de seguridad para el humano, no una limitación del modelo. |
| **Auto** | Requiere un proyecto de confianza. | **Mantener.** Es un control de seguridad. |

**Resultado esperado:** Los modos se mantienen como una **herramienta de control para el usuario**, no como una muleta para el modelo. Su función es la seguridad y la previsibilidad.

## 3. Resumen: Qué Mantener y Qué Cambiar

| Elemento de Phobos | Acción según la filosofía del artículo | Razón |
| :--- | :--- | :--- |
| **Reglas de proyecto / Skills** | **Auditar y simplificar.** Eliminar rituales, boosters y reglas fijas. | Es el cambio más directo y beneficioso. Reduce coste y mejora la calidad. |
| **Tablero de tareas** | **Rediseñar** para que defina objetivos y criterios de finalización, no pasos. | Evita el anti-patrón de "guía de proceso fija" y "sub-agentes mal calibrados". |
| **Terminal integrada** | **Mantener.** Es una herramienta general. | Alineado con la recomendación de herramientas generales. |
| **Comandos de Git (`/commit`, `/push`)** | **Mantener.** Son herramientas estrechas que aplican un límite de seguridad. | El artículo permite herramientas estrechas que "aplican un límite". |
| **Selector de modos (Manual/Plan/Auto)** | **Revisar la lógica interna**, pero mantener la interfaz. | Los modos son un control de seguridad para el humano, no una limitación del modelo. |
| **Editor integrado** | **Mantener.** Es una herramienta general para el humano. | No es parte del harness del agente, es parte de la interfaz. |

## 4. Conclusión

La filosofía del artículo *Unhobbling agent harnesses* no es una amenaza para Phobos, sino una **guía para refinarlo**. Al aplicar sus principios, Phobos puede volverse más eficiente y efectivo, eliminando la estructura que limita al modelo mientras conserva la interfaz que lo hace valioso para el usuario.

La clave está en **distinguir entre la estructura de la UI y la estructura del harness**. La primera es para el humano y se mantiene. La segunda es para el modelo y se simplifica.