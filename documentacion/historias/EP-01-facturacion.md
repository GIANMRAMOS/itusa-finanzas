# EP-01 · Facturación — Historias de usuario

> Prioridad de la épica: **Must** · Ver [01-epicas.md](../01-epicas.md)
> Datos de ejemplo tomados del prototipo. Fecha de referencia ("hoy"): 2026-12-05. Meses abiertos: Oct, Nov y Dic 2026.

---

## HU-01.1: Emitir una factura nueva

Como **analista de finanzas**, quiero **registrar y emitir una factura con sus líneas de servicio**, para **que cuente como ingreso del mes y su margen quede trazable**.
**Prioridad:** Must

**Notas de negocio:**
- El número sugerido es el máximo existente + 1.
- Al elegir un código de servicio, el precio y la descripción se completan con los del maestro.
- El segmento se deduce de la referencia (ver OnePage, regla 4).
- Los errores deshabilitan "Emitir". Las advertencias exigen marcar "Revisé las advertencias".

**Criterios de aceptación:**
```gherkin
Escenario 1: Emisión válida
  Dado que el cliente "Brickell Dental Group" está activo y tiene el contrato vigente CTR-007
  Y la fecha 2026-12-05 cae en un mes abierto
  Cuando registro la factura 3891 con la línea MI:MS:LA, cantidad 1 y precio 1850, y pulso "Emitir factura"
  Entonces la factura queda en estado "Emitida" con segmento "Recurrente" y total $1,850.00
  Y aparece el aviso "Factura 3891 emitida."
  Y la bitácora registra "Emitir factura" con el cliente y el total

Escenario 2: Errores que bloquean la emisión
  Dado una factura con fecha en un mes cerrado, un cliente inactivo, una línea sin código y otra con precio negativo
  Cuando reviso la validación
  Entonces se muestra un error por cada problema
  Y el botón "Emitir factura" está deshabilitado con el texto "corrige N errores"

Escenario 3: Número de factura repetido
  Dado que ya existe la factura 3884
  Cuando ingreso el número 3884 en una factura nueva
  Entonces se muestra el error "La factura 3884 ya existe."

Escenario 4: Advertencias que exigen confirmación
  Dado una factura con el mismo cliente y total que otra emitida hace menos de 7 días
  Cuando reviso la validación
  Entonces se muestra la advertencia "Posible duplicado: la factura N del AAAA-MM-DD tiene el mismo cliente y total."
  Y "Emitir factura" solo se habilita después de marcar "Revisé las advertencias"
  Y la bitácora registra "advertencias revisadas"

Escenario 5: Referencia inválida
  Dado un contrato o proyecto que no pertenece al cliente elegido, o un contrato vencido o que todavía no inicia, o un proyecto cerrado
  Cuando lo elijo como referencia
  Entonces se muestra el error correspondiente y no se puede emitir

Escenario 6: Periodo de servicio incompleto
  Dado que indico solo la fecha "desde" o un "hasta" anterior al "desde"
  Cuando reviso la validación
  Entonces se muestra el error de periodo de servicio
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-01.1.1 | Emitir factura de contrato válida | Cliente activo con CTR vigente | 1. Inicio → Nueva factura. 2. Dejar los datos sugeridos. 3. Emitir factura | Estado Emitida, segmento Recurrente, aviso, registro en bitácora | Esc. 1 |
| CP-01.1.2 | Factura con múltiples errores | Escenario "Nueva factura · errores" | 1. Abrir el formulario con fecha 2026-09-15, cliente inactivo, PRY-1287, periodo invertido, línea vacía y precio -5 | Un error por regla y "Emitir" deshabilitado | Esc. 2, 6 |
| CP-01.1.3 | Número duplicado | Existe la factura 3884 | 1. Nueva factura. 2. N° = 3884 | Error "La factura 3884 ya existe." | Esc. 3 |
| CP-01.1.4 | Número no entero | — | 1. N° = "38A1" | Error "El número de factura debe ser un entero." | Esc. 3 |
| CP-01.1.5 | Fecha futura | — | 1. Fecha = 2026-12-20 | Error "La fecha no puede ser futura." | Esc. 2 |
| CP-01.1.6 | Posible duplicado ±7 días | Factura emitida con el mismo cliente y total hace 3 días | 1. Crear una factura idéntica. 2. Intentar emitir. 3. Marcar la confirmación. 4. Emitir | Emitir queda deshabilitado hasta confirmar; la bitácora dice "advertencias revisadas" | Esc. 4 |
| CP-01.1.7 | Contrato de otro cliente | — | 1. Elegir el cliente A. 2. Forzar un CTR del cliente B | Error "El contrato CTR-xxx no es de este cliente." | Esc. 5 |
| CP-01.1.8 | Proyecto sobre su presupuesto | Proyecto con venta presupuestada | 1. Facturar un monto que supere la venta | Advertencia "…sobre su venta presupuestada…" | Esc. 4 |
| CP-01.1.9 | Cliente unificado | Cliente con mergedInto | 1. Elegir el cliente unificado | Error "…fue unificado en X: factura al cliente destino." | Esc. 2 |

---

## HU-01.2: Guardar y retomar un borrador

Como **analista de finanzas**, quiero **guardar una factura como borrador y emitirla después**, para **no perder el trabajo cuando todavía me falta información**.
**Prioridad:** Must

**Criterios de aceptación:**
```gherkin
Escenario 1: Guardar borrador con datos incompletos
  Dado una factura con número y fecha válidos, un cliente elegido y sus líneas completas, pero sin referencia (contrato o proyecto) o sin periodo de servicio
  Cuando pulso "Guardar borrador"
  Entonces queda en estado "Borrador" con el aviso "no cuenta hasta emitirse"
  Y no suma a los ingresos
  # D13: las líneas del borrador deben estar completas; solo los datos de la cabecera pueden quedar pendientes

Escenario 2: El borrador necesita datos base válidos
  Dado una factura con número repetido, fecha en mes cerrado o sin cliente
  Cuando reviso las acciones
  Entonces "Guardar borrador" está deshabilitado

Escenario 3: Editar y emitir un borrador
  Dado un borrador en un mes abierto
  Cuando abro su detalle y pulso "Editar y emitir"
  Entonces se abre el formulario con sus datos y la nota "Editando el borrador N."
  Y al emitirlo pasa a "Emitida" sin crear una factura nueva

Escenario 4: Eliminar un borrador
  Dado un borrador en un mes abierto
  Cuando pulso "Eliminar borrador"
  Entonces desaparece del listado
  Y la bitácora registra "Eliminar borrador"
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-01.2.1 | Guardar borrador incompleto | — | 1. Nueva factura con líneas completas, sin referencia y sin periodo de servicio. 2. Guardar borrador. *(D13: las líneas del borrador deben estar completas; con una línea sin precio, "Guardar borrador" queda deshabilitado)* | Estado Borrador; el KPI de ingresos no cambia | Esc. 1 |
| CP-01.2.2 | Borrador bloqueado por número repetido | Existe la factura 3884 | 1. N° = 3884 | "Guardar borrador" deshabilitado | Esc. 2 |
| CP-01.2.3 | Editar y emitir | Borrador existente | 1. Detalle. 2. Editar y emitir. 3. Completar. 4. Emitir | Mismo número en estado Emitida; sin duplicado en el listado | Esc. 3 |
| CP-01.2.4 | Eliminar borrador | Borrador existente | 1. Detalle. 2. Eliminar borrador | Ya no está en el listado; registro en bitácora | Esc. 4 |

---

## HU-01.3: Anular una factura emitida

Como **analista de finanzas**, quiero **anular una factura emitida indicando el motivo**, para **corregir errores sin borrar el rastro**.
**Prioridad:** Must

**Criterios de aceptación:**
```gherkin
Escenario 1: Anulación válida
  Dado una factura emitida del sistema, en un mes abierto y sin egresos vinculados
  Cuando pulso "Anular factura", escribo un motivo de al menos 5 caracteres y confirmo
  Entonces la factura pasa a "Anulada" con su motivo visible en el detalle
  Y los tickets que estaban asociados a sus líneas vuelven a "sin facturar"
  Y la bitácora registra "Anular factura" con el motivo

Escenario 2: Motivo demasiado corto
  Dado que estoy anulando una factura
  Cuando el motivo tiene menos de 5 caracteres
  Entonces "Confirmar anulación" está deshabilitado y se muestra "Mínimo 5 caracteres"

Escenario 3: Factura con egresos vinculados
  Dado una factura emitida con 2 egresos vinculados
  Cuando abro su detalle
  Entonces se muestra "No se puede anular: tiene 2 egresos vinculados. Desvincúlalos primero."
  Y no aparece la acción "Anular factura"

Escenario 4: Registros que no se pueden anular
  Dado una factura histórica, de una carga L-###, o de un mes cerrado
  Cuando abro su detalle
  Entonces no hay acción de anulación y se explica cómo corregirla (ajuste, revertir el lote o reabrir el mes)
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-01.3.1 | Anular con motivo | Factura emitida con tickets asociados | 1. Detalle. 2. Anular. 3. Motivo "Error de cliente". 4. Confirmar | Estado Anulada, tickets "no", registro en bitácora | Esc. 1 |
| CP-01.3.2 | Motivo corto | — | 1. Anular. 2. Motivo "abc" | Confirmar deshabilitado y mensaje visible | Esc. 2 |
| CP-01.3.3 | Con egresos vinculados | Factura 3884 con egresos | 1. Abrir el detalle | Alerta de error; sin botón Anular | Esc. 3 |
| CP-01.3.4 | Factura histórica | Origen Histórico | 1. Abrir el detalle | Alerta "Registro migrado de QuickBooks: solo lectura." | Esc. 4 |
| CP-01.3.5 | Factura de lote | Origen L-001 | 1. Abrir el detalle | Alerta "se corrige revirtiendo el lote" | Esc. 4 |
| CP-01.3.6 | Factura en mes cerrado | Fecha en Sep 2026 | 1. Abrir el detalle | Alerta "Sep 2026 está cerrado…" | Esc. 4 |

---

## HU-01.4: Ver el detalle y el margen de una factura

Como **gerencia / account manager**, quiero **ver cada línea de la factura con su costo directo, mano de obra y margen**, para **saber si ese trabajo fue rentable**.
**Prioridad:** Should

**Criterios de aceptación:**
```gherkin
Escenario 1: Detalle con costos vinculados
  Dado una factura emitida con egresos y horas vinculados a sus líneas
  Cuando abro su detalle
  Entonces veo los KPI de total, costo vinculado, mano de obra vinculada y margen con su %
  Y una tabla de líneas con subtotal, costo directo, mano de obra, margen y margen %
  Y la lista de egresos vinculados con un link a cada uno

Escenario 2: Margen negativo destacado
  Dado una línea cuyo costo supera su subtotal
  Cuando veo la tabla de líneas
  Entonces el margen de esa línea se muestra como negativo
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-01.4.1 | Margen por línea | Factura con egresos vinculados | 1. Abrir el detalle | Los KPI y el margen cuadran: total − costo − mano de obra | Esc. 1 |
| CP-01.4.2 | Navegar a un egreso | Ídem | 1. Clic en el proveedor | Se abre el detalle del egreso | Esc. 1 |
| CP-01.4.3 | Margen negativo | Línea con costo mayor que el subtotal | 1. Abrir el detalle | Margen negativo con estilo de negativo | Esc. 2 |

---

## HU-01.5: Buscar y filtrar facturas

Como **analista de finanzas**, quiero **filtrar las facturas por año y estado y buscar por número, cliente o texto**, para **encontrar rápido la que necesito**.
**Prioridad:** Must

**Criterios de aceptación:**
```gherkin
Escenario 1: Filtros combinados
  Dado el listado de facturas
  Cuando elijo el año 2026, el estado "Emitida" y busco "Brickell"
  Entonces solo veo las facturas emitidas en 2026 cuyo número, cliente o descripción contiene "Brickell"
  Y el pie muestra el total emitido, el costo, el margen y el margen % de lo filtrado

Escenario 2: Sin resultados
  Dado filtros que no coinciden con ninguna factura
  Cuando aplico los filtros
  Entonces veo "No hay facturas con estos filtros" y la sugerencia de cambiarlos

Escenario 3: Anuladas sin histórico
  Dado el filtro "Anulada"
  Cuando no hay anulaciones del sistema
  Entonces el mensaje aclara que el histórico de QuickBooks no trae facturas anuladas
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-01.5.1 | Filtro combinado | — | 1. Año 2026. 2. Chip Emitida. 3. Buscar "Brickell" | Solo coincidencias; pie recalculado | Esc. 1 |
| CP-01.5.2 | Búsqueda sin tildes ni mayúsculas | — | 1. Buscar "BRICKELL" | Mismo resultado que "Brickell" | Esc. 1 |
| CP-01.5.3 | Sin resultados | — | 1. Buscar "zzzz" | Estado vacío con sugerencia | Esc. 2 |
| CP-01.5.4 | Anuladas vacías | Sin anulaciones | 1. Chip Anulada | Mensaje sobre el histórico | Esc. 3 |
