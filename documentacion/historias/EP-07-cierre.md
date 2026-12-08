# EP-07 · Cierre de periodo — Historias de usuario

> Prioridad de la épica: **Must** · Ver [01-epicas.md](../01-epicas.md)

**Bloqueos (impiden cerrar):**
- Facturas en borrador del mes.
- Egresos pendientes de aprobación del mes.
- Un mes anterior todavía abierto.

**Observaciones (exigen una justificación de al menos 10 caracteres):**
- Costos directos sin vínculo.
- Horas a demanda sin facturar.
- Contratos con horas excedentes sin facturar.

---

## HU-07.1: Revisar el estado de cierre de cada mes

Como **responsable de cierre**, quiero **ver cada mes con su estado, bloqueos, observaciones, ingresos y utilidad operativa**, para **saber qué falta antes de cerrar**.
**Prioridad:** Must

**Criterios de aceptación:**
```gherkin
Escenario 1: Listado de meses
  Dado meses abiertos y cerrados
  Cuando abro Cierre de periodo
  Entonces veo cada mes con su estado, bloqueos, observaciones, ingresos y utilidad operativa
  Y los meses abiertos aparecen destacados
  Y los cerrados muestran "—" en bloqueos y observaciones

Escenario 2: Lista de cierre del mes
  Dado un mes abierto
  Cuando lo abro
  Entonces veo los KPI de ingresos, utilidad operativa, bloqueos y observaciones
  Y la lista de ítems con su tipo (Bloqueo, Observación o Al día), conteo, monto y un link "ir a resolver"

Escenario 3: Ir a resolver
  Dado el ítem "Egresos pendientes de aprobación" con conteo 3
  Cuando pulso "ir a resolver"
  Entonces llego a Egresos con el filtro "Por aprobar" aplicado
```

> **Nota de ajuste (eliminar y anular, 2026-12-07):** los egresos **anulados** no cuentan en los bloqueos ni en las observaciones del cierre (ni «Egresos pendientes», ni «Costos directos sin vínculo»). Eliminar un egreso pendiente de un mes abierto quita un bloqueo (HU-02.6, D40). Cerrar un mes con egresos anulados no bloquea y se congelan igual.

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-07.1.1 | Listado | Datos de ejemplo | 1. Abrir Cierre | Oct, Nov y Dic 2026 abiertos y destacados | Esc. 1 |
| CP-07.1.2 | Conteos de la lista de cierre | Mes con borradores y pendientes | 1. Abrir el mes | Los conteos coinciden con Facturación y Egresos | Esc. 2 |
| CP-07.1.3 | Navegación | Ídem | 1. "ir a resolver" en cada ítem | Llega al listado ya filtrado | Esc. 3 |

---

## HU-07.2: Cerrar un mes

Como **responsable de cierre**, quiero **cerrar un mes sin bloqueos, justificando sus observaciones**, para **que sus resultados queden fijos**.
**Prioridad:** Must

**Criterios de aceptación:**
```gherkin
Escenario 1: Cierre sin observaciones
  Dado octubre 2026 sin bloqueos ni observaciones
  Cuando pulso "Cerrar Oct 2026"
  Entonces queda "Cerrado" con la fecha de cierre y la nota "Sin observaciones"
  Y la bitácora registra "Cerrar mes"

Escenario 2: Cierre con observaciones justificadas
  Dado un mes sin bloqueos y con 4 observaciones
  Cuando escribo una justificación de al menos 10 caracteres y cierro
  Entonces queda cerrado con la justificación como nota
  Y la bitácora la registra

Escenario 3: Justificación corta
  Dado un mes con observaciones
  Cuando la justificación tiene menos de 10 caracteres
  Entonces el botón de cierre está deshabilitado y se muestra "Faltan N caracteres"

Escenario 4: Bloqueos
  Dado un mes con borradores o egresos por aprobar
  Cuando lo abro
  Entonces se muestra "No se puede cerrar: hay N bloqueos." y el botón está deshabilitado

Escenario 5: Orden cronológico
  Dado noviembre abierto y octubre abierto
  Cuando intento cerrar noviembre
  Entonces aparece el bloqueo "Hay un mes anterior abierto: ciérralo primero"

Escenario 6: Inmutabilidad
  Dado un mes cerrado
  Cuando intento registrar, editar, aprobar, rechazar, vincular, anular o revertir algo con fecha de ese mes
  Entonces el sistema lo impide con el mensaje "<Mes> está cerrado…"
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-07.2.1 | Cierre limpio | Mes sin pendientes | 1. Abrir el mes. 2. Cerrar | Cerrado; bitácora | Esc. 1 |
| CP-07.2.2 | Cierre con justificación | Mes con observaciones | 1. Justificación "Costos de Pax8 sin factura aún, se vinculan en Dic". 2. Cerrar | Cerrado con la nota | Esc. 2 |
| CP-07.2.3 | Justificación corta | Ídem | 1. Justificación "ok" | Botón deshabilitado; "Faltan 8 caracteres" | Esc. 3 |
| CP-07.2.4 | Con bloqueos | Mes con un borrador | 1. Abrir el mes | Alerta; botón deshabilitado | Esc. 4 |
| CP-07.2.5 | Mes anterior abierto | Oct y Nov abiertos | 1. Abrir Nov | Bloqueo del mes anterior | Esc. 5 |
| CP-07.2.6 | Registro en mes cerrado | Mes cerrado | 1. Nueva factura con fecha de ese mes | Error de mes cerrado | Esc. 6 |
| CP-07.2.7 | Inmutabilidad transversal | Mes cerrado | 1. Intentar cada acción (factura, egreso, horas, aprobar, anular, revertir lote) | Todas bloqueadas | Esc. 6 |

---

## HU-07.3: Reabrir un mes cerrado

Como **responsable de cierre**, quiero **reabrir un mes cerrado indicando el motivo**, para **corregir un error imprescindible dejando rastro**.
**Prioridad:** Must

> **Decisión D2:** solo el rol **Responsable de cierre** puede reabrir un mes. Necesita un motivo, pero no la aprobación de otra persona.

**Criterios de aceptación:**
```gherkin
Escenario 1: Reapertura válida
  Dado el mes cerrado más reciente
  Cuando escribo un motivo de al menos 10 caracteres y pulso "Reabrir mes"
  Entonces queda "Abierto" con la nota "Reabierto: <motivo>"
  Y la bitácora registra "Reabrir mes" con el motivo

Escenario 2: Hay meses posteriores cerrados
  Dado agosto cerrado y septiembre cerrado
  Cuando intento reabrir agosto
  Entonces se muestra "Hay meses posteriores cerrados: reabre primero el más reciente." y el botón está deshabilitado

Escenario 3: Motivo corto
  Dado un motivo de menos de 10 caracteres
  Cuando reviso la acción
  Entonces "Reabrir mes" está deshabilitado

Escenario 4: Usuario sin el rol
  Dado un usuario que no es Responsable de cierre
  Cuando abre un mes cerrado
  Entonces ve el resumen del mes, pero no la sección "Reabrir mes"
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-07.3.1 | Reabrir el último | Sep 2026 cerrado y Oct abierto | 1. Abrir Sep. 2. Motivo de 10 o más caracteres. 3. Reabrir | Abierto; bitácora | Esc. 1 |
| CP-07.3.2 | Reabrir uno intermedio | Ago y Sep cerrados | 1. Abrir Ago | Error; botón deshabilitado | Esc. 2 |
| CP-07.3.3 | Motivo corto | — | 1. Motivo "error" | Botón deshabilitado | Esc. 3 |
| CP-07.3.4 | Sin el rol | Usuario analista | 1. Abrir un mes cerrado | No aparece "Reabrir mes" | Esc. 4 |
