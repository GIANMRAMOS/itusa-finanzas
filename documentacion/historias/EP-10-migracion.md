# EP-10 · Migración del histórico — Historias de usuario

> Prioridad de la épica: **Must** · Ver [01-epicas.md](../01-epicas.md)
> Fuente: QuickBooks de enero 2025 a octubre 2026 (Excel v3). Contiene 1,189 facturas con 3,404 líneas y 6,694 egresos. Octubre 2026 viene incompleto.

---

## HU-10.1: Migrar el histórico de QuickBooks como solo lectura

Como **responsable de cierre**, quiero **que el histórico de QuickBooks quede cargado, clasificado y bloqueado**, para **tener una base comparable sin riesgo de modificarla**.
**Prioridad:** Must

**Notas de negocio (equivalencias observadas):**
- **R/P de QuickBooks a segmento:**
  - Recurring → Recurrente (anual).
  - Project → Proyecto.
  - IT Services → A demanda.
- Contratos derivados de la facturación recurrente, con el fee derivado de QuickBooks y sin fecha fin ni bolsa de horas.
- Meses cerrados hasta septiembre 2026, según el parámetro "Meses migrados cerrados hasta".
- **Decisión D9:** los 197 egresos marcados «NOT approved» en QuickBooks se migran como **Pendiente**.

**Criterios de aceptación:**
```gherkin
Escenario 1: Registros con origen Histórico
  Dado la migración ejecutada
  Cuando consulto una factura o un egreso migrado
  Entonces su origen es "Histórico"
  Y su detalle dice "Registro migrado de QuickBooks: solo lectura."

Escenario 2: Sin acciones de edición
  Dado un registro histórico
  Cuando abro su detalle
  Entonces no hay acciones para editar, anular, aprobar, rechazar ni vincular
  Y se indica que se corrige con un ajuste en un mes abierto

Escenario 3: Meses migrados cerrados
  Dado la migración ejecutada
  Cuando abro Cierre de periodo
  Entonces los meses de Ene 2025 a Sep 2026 están "Cerrado"
  Y Oct 2026 está "Abierto"

Escenario 4: No se puede volver a cargar
  Dado el archivo real de la migración
  Cuando lo intento importar con la carga masiva
  Entonces se obtienen 0 filas contabilizables (ver HU-04.2)
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-10.1.1 | Origen visible | — | 1. Abrir una factura de 2025 | Origen Histórico y alerta de solo lectura | Esc. 1 |
| CP-10.1.2 | Egreso histórico | — | 1. Abrir un egreso de 2025 | Sin acciones | Esc. 2 |
| CP-10.1.3 | Meses cerrados | — | 1. Abrir Cierre | Hasta Sep 2026 cerrados | Esc. 3 |
| CP-10.1.4 | Recarga bloqueada | — | 1. Carga masiva con el archivo real | 0 contabilizables | Esc. 4 |
| CP-10.1.5 | Contratos derivados | — | 1. Abrir Contratos | Los migrados aparecen "Sin fecha fin" con la nota del fee derivado | Esc. 1 |

---

## HU-10.2: Cuadrar la migración contra la fuente

Como **responsable de cierre**, quiero **un reporte que compare el Excel v3 con lo migrado y muestre los movimientos por origen**, para **demostrar que no se perdió ni se duplicó nada**.
**Prioridad:** Must

**Criterios de aceptación:**
```gherkin
Escenario 1: Cuadre por control
  Dado la migración ejecutada
  Cuando abro Reportes → "Cuadre de migración"
  Entonces veo cada control (conteo de facturas, de líneas, de egresos y montos) con los valores del Excel v3, del sistema y su estado

Escenario 2: Movimientos por origen
  Dado registros del histórico, del sistema y de los lotes L-###
  Cuando veo "Movimientos por origen"
  Entonces cada origen muestra la cantidad de facturas, lo facturado emitido y sus egresos

Escenario 3: Egresos "NOT approved" en QuickBooks
  Dado 197 egresos marcados «NOT approved» en el origen
  Cuando veo la observación
  Entonces se lista cada uno con su ID, fecha, proveedor y subcategoría, junto con el monto total
  Y todos figuran en estado "Pendiente" (D9) y no suman al resultado
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-10.2.1 | Cuadre en cero | Migración completa | 1. Abrir el Cuadre | Todos los controles con diferencia 0 | Esc. 1 |
| CP-10.2.2 | Origen L-### | Lote contabilizado | 1. Ver Movimientos por origen | El lote aparece con sus montos | Esc. 2 |
| CP-10.2.3 | NOT approved | — | 1. Ver la observación | 197 filas en estado Pendiente y su total; el resultado histórico no las incluye | Esc. 3 |

> ⚠️ **Pregunta abierta (OnePage, pregunta 1):** con D9, estos egresos quedan Pendiente en meses cerrados y de solo lectura, así que nadie podría aprobarlos ni rechazarlos. Falta elegir entre:
> - (a) Reabrir cada mes afectado.
> - (b) Una excepción para decidirlos aunque su mes esté cerrado.
> - (c) Decidirlos antes de migrar.
>
> Además, al estar pendientes no cuentan en el resultado histórico, así que el cuadre de montos aprobados debe excluirlos.
