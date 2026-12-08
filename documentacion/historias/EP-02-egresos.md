# EP-02 · Egresos y aprobación — Historias de usuario

> Prioridad de la épica: **Must** · Ver [01-epicas.md](../01-epicas.md)
> Umbral de aprobación por defecto: $1,000 (configurable en Parámetros, ver EP-06).

---

## HU-02.1: Registrar un egreso

Como **analista de finanzas**, quiero **registrar un gasto con su fecha de pago, proveedor, monto y subcategoría**, para **que el sistema lo clasifique como directo, general o no operativo**.
**Prioridad:** Must

**Notas de negocio:**
- La naturaleza y el grupo se deducen de la subcategoría y son de solo lectura.
- El proveedor **se elige del maestro de proveedores** (HU-06.4, D35 a D37); ya no se escribe texto libre. Los desactivados no se pueden elegir. El egreso muestra el nombre vigente del proveedor.
- Un monto negativo solo vale para una devolución.
- Desde el umbral, el egreso queda "Pendiente". Por debajo, queda "Aprobado".

**Criterios de aceptación:**
```gherkin
Escenario 1: Egreso bajo el umbral
  Dado un egreso de $186.50 del proveedor "CDW Corporation" (elegido del maestro de proveedores), subcategoría "Hardware", en un mes abierto
  Cuando pulso "Registrar egreso"
  Entonces queda "Aprobado" con un ID E-##### (ajuste de formato: H8 del modelo de datos; el prototipo usaba E-S###)
  Y aparece el aviso "Egreso registrado y aprobado."
  Y la bitácora registra "Registrar egreso"

Escenario 2: Egreso desde el umbral
  Dado un egreso de $2,310 con umbral de $1,000
  Cuando reviso la validación
  Entonces veo la información "Quedará pendiente de aprobación (≥ $1,000)."
  Y al registrarlo queda "Pendiente" y no afecta el resultado

Escenario 3: Validaciones de datos
  Dado una fecha de pago futura o en un mes cerrado, sin proveedor elegido del maestro (o con uno desactivado), un monto 0, o una subcategoría que no corresponde a la categoría
  Cuando reviso la validación
  Entonces se muestra el error correspondiente ("Elige un proveedor de la lista." o "El proveedor está desactivado: elige otro.") y "Registrar egreso" queda deshabilitado

Escenario 4: Devolución
  Dado un monto negativo
  Cuando "Es una devolución" no está marcado
  Entonces se muestra el error "Un monto negativo solo es válido si marcas «Es una devolución»."
  Y al marcarlo, el error desaparece

Escenario 5: Posible duplicado
  Dado un egreso del mismo proveedor del maestro y el mismo monto registrado hace menos de 3 días
  Cuando reviso la validación
  Entonces se muestra la advertencia "Posible duplicado: E-xxx (…)" y el registro exige confirmación

Escenario 6: Gasto general o no operativo
  Dado una subcategoría de naturaleza General o No operativo
  Cuando la elijo
  Entonces no se muestra la sección de vínculo y se informa "Gasto general: no se vincula a facturas."
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-02.1.1 | Egreso bajo el umbral | Mes abierto | 1. Registrar egreso con los datos sugeridos ($186.50). 2. Registrar | Aprobado; aviso; registro en bitácora | Esc. 1 |
| CP-02.1.2 | Egreso sobre el umbral | Umbral $1,000 | 1. Monto 2310. 2. Revisar. 3. Registrar | Info de pendiente; estado Pendiente; aparece en "Por aprobar" | Esc. 2 |
| CP-02.1.3 | Monto exactamente en el umbral | Umbral $1,000 | 1. Monto 1000. 2. Registrar | Pendiente (la regla es ≥) | Esc. 2 |
| CP-02.1.4 | Mes cerrado | — | 1. Fecha 2026-09-10 | Error "Sep 2026 está cerrado: no admite registros." | Esc. 3 |
| CP-02.1.5 | Subcategoría de otra categoría | — | 1. Categoría A. 2. Forzar una subcategoría de B | Error "La subcategoría X no pertenece a A." | Esc. 3 |
| CP-02.1.6 | Devolución | — | 1. Monto -50 sin marcar. 2. Marcar devolución | Error y luego sin error | Esc. 4 |
| CP-02.1.7 | Duplicado ±3 días | Egreso igual hace 2 días | 1. Registrar uno idéntico | Advertencia y confirmación obligatoria | Esc. 5 |
| CP-02.1.8 | Gasto general | — | 1. Subcategoría "Telefonía e internet" | Sin sección de vínculo; info visible | Esc. 6 |

---

## HU-02.2: Vincular un costo directo

Como **analista de finanzas**, quiero **unir cada costo directo a una línea de factura emitida, o a un contrato o proyecto**, para **calcular el margen real de lo facturado**.
**Prioridad:** Must

**Notas de negocio:**
- Hay tres modos: "A una factura emitida", "A un contrato o proyecto" o "Todavía no tiene factura".
- La línea propuesta depende del grupo del costo: Licencias → LI, Hardware → HW, Técnicos → LA.

**Criterios de aceptación:**
```gherkin
Escenario 1: Vínculo a una línea de factura
  Dado un egreso directo y la factura emitida 3884
  Cuando elijo "A una factura emitida", ingreso 3884 y elijo la línea propuesta
  Entonces veo el resumen de la factura (cliente, fecha, segmento, referencia y total)
  Y el egreso se registra con el vínculo 3884-N

Escenario 2: Factura inexistente o no emitida
  Dado un número de factura que no existe o que no está emitida
  Cuando lo ingreso
  Entonces se muestra "La factura N no existe." o "La factura N no está emitida."

Escenario 3: Tipo de línea distinto al grupo del costo
  Dado un costo de grupo Licencias vinculado a una línea de tipo Hardware
  Cuando reviso la validación
  Entonces se muestra una advertencia por la diferencia de tipo

Escenario 4: Margen negativo
  Dado que con este costo la línea quedaría con margen negativo
  Cuando reviso la validación
  Entonces se muestra "La línea N quedaría con margen negativo ($X)."

Escenario 5: Sin vínculo
  Dado que elijo "Todavía no tiene factura"
  Cuando reviso la validación
  Entonces se advierte "Quedará sin vínculo: aparecerá como observación en el cierre del mes."

Escenario 6: Vínculo a un contrato o proyecto
  Dado que elijo "A un contrato o proyecto"
  Cuando no elijo el cliente o la referencia, o la referencia es de otro cliente
  Entonces se muestra el error correspondiente
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-02.2.1 | Vincular a la línea propuesta | Factura 3884 emitida | 1. Egreso directo. 2. Modo factura. 3. N° 3884. 4. Registrar | Vínculo 3884-N y resumen visible | Esc. 1 |
| CP-02.2.2 | Factura inexistente | — | 1. N° 99999 | Error "no existe" | Esc. 2 |
| CP-02.2.3 | Factura en borrador | Borrador existente | 1. N° del borrador | Error "no está emitida" | Esc. 2 |
| CP-02.2.4 | Tipo distinto | Factura con línea HW | 1. Costo Licencias → línea HW | Advertencia | Esc. 3 |
| CP-02.2.5 | Margen negativo | Línea de $300 | 1. Costo de $2,310 a esa línea | Advertencia de margen negativo | Esc. 4 |
| CP-02.2.6 | Sin vínculo | — | 1. Modo "Todavía no tiene factura" | Advertencia; aparece en "Directos sin vínculo" | Esc. 5 |
| CP-02.2.7 | Referencia de otro cliente | — | 1. Modo referencia. 2. Cliente A, referencia de B | Error "no es de ese cliente" | Esc. 6 |

---

## HU-02.3: Aprobar o rechazar egresos

Como **aprobador de egresos**, quiero **aprobar o rechazar con motivo los egresos pendientes**, para **que solo los gastos validados afecten el resultado**.
**Prioridad:** Must

> **Decisión D1:** quien registró el egreso **puede aprobarlo**, siempre que tenga el permiso de aprobador (EP-11). No hay control de segregación de funciones: la trazabilidad queda en la bitácora.

**Criterios de aceptación:**
```gherkin
Escenario 1: Aprobar
  Dado un egreso "Pendiente" en un mes abierto
  Cuando pulso "Aprobar"
  Entonces pasa a "Aprobado"
  Y aparece el aviso "Egreso aprobado: ya afecta el resultado."
  Y la bitácora registra "Aprobar egreso"

Escenario 2: Rechazar con motivo
  Dado un egreso "Pendiente"
  Cuando pulso "Rechazar" y escribo un motivo de al menos 5 caracteres
  Entonces pasa a "Rechazado" con su motivo
  Y la bitácora registra "Rechazar egreso"

Escenario 3: Motivo corto
  Dado que estoy rechazando
  Cuando el motivo tiene menos de 5 caracteres
  Entonces "Confirmar rechazo" está deshabilitado

Escenario 4: Mes cerrado o histórico
  Dado un egreso de un mes cerrado o migrado de QuickBooks
  Cuando abro su detalle
  Entonces no hay acciones de aprobación y se explica por qué

Escenario 5: Aprobar un egreso propio
  Dado que registré un egreso pendiente y tengo el permiso de aprobador
  Cuando lo apruebo
  Entonces queda "Aprobado"
  Y su detalle muestra quién lo registró y quién lo aprobó (el mismo usuario)
  Y la bitácora tiene ambas entradas con mi usuario

Escenario 6: Sin permiso de aprobador
  Dado un usuario sin el permiso de aprobador
  Cuando abre un egreso pendiente
  Entonces no ve las acciones "Aprobar" ni "Rechazar"
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-02.3.1 | Aprobar | Egreso pendiente | 1. Egresos → Por aprobar. 2. Abrir. 3. Aprobar | Aprobado; sale de "Por aprobar"; resultado actualizado | Esc. 1 |
| CP-02.3.2 | Rechazar | Egreso pendiente | 1. Rechazar. 2. Motivo "Duplicado de E-S004". 3. Confirmar | Rechazado; motivo visible | Esc. 2 |
| CP-02.3.3 | Motivo corto | — | 1. Rechazar. 2. Motivo "no" | Confirmar deshabilitado | Esc. 3 |
| CP-02.3.4 | Egreso de mes cerrado | Escenario "egreso · cerrado" | 1. Abrir el detalle | Alerta de mes cerrado; sin acciones | Esc. 4 |
| CP-02.3.5 | Autoaprobación | Usuario con rol de analista y de aprobador | 1. Registrar un egreso de $2,310. 2. Aprobarlo | Aprobado; registrado y aprobado por el mismo usuario | Esc. 5 |
| CP-02.3.6 | Sin permiso | Usuario solo analista | 1. Abrir un egreso pendiente | Sin botones de aprobación | Esc. 6 |

---

## HU-02.4: Corregir el vínculo de un egreso

Como **analista de finanzas**, quiero **cambiar o agregar el vínculo de un costo directo ya registrado**, para **resolver los costos sin vínculo antes del cierre**.
**Prioridad:** Should

**Criterios de aceptación:**
```gherkin
Escenario 1: Cambiar el vínculo
  Dado un egreso directo, no rechazado, en un mes abierto o cerrado (D11)
  Cuando pulso "Vincular a factura" (o "Cambiar vínculo"), ingreso una factura emitida y elijo la línea
  Entonces el vínculo se actualiza
  Y la bitácora registra "Corregir vínculo" con el valor anterior → el nuevo

Escenario 2: Datos incompletos
  Dado que la factura no existe o no elegí la línea
  Cuando reviso la acción
  Entonces "Guardar vínculo" está deshabilitado

Escenario 3: Quitar el vínculo
  Dado un egreso directo, no rechazado, con un vínculo
  Cuando pulso "Quitar vínculo"
  Entonces el egreso queda sin vínculo ("Vínculo quitado.")
  Y la bitácora registra "Corregir vínculo" con el valor anterior → sin vínculo
```

> **Nota de ajuste (EP-02, 2026-12-06):**
> - **D11:** el vínculo también se puede corregir en un mes cerrado. En ese caso solo cambian las cuatro columnas del vínculo; aprobar o rechazar sigue exigiendo un mes abierto. El prototipo decía lo contrario (ver H-E2 en [03-modelo-datos.md](../03-modelo-datos.md)).
> - **Escenario 3:** se agregó "Quitar vínculo". Sin él, una factura con un costo aprobado vinculado nunca podría anularse (EP-01 pide "desvincúlalos primero"). Lo cubre `vincular_egreso` con modo `ninguno`.
> - **ID del egreso:** E-##### en lugar de E-S### (HU-02.1 Esc. 1). Los ejemplos "E-S004" y "E-S001" de los casos de prueba son datos del prototipo.

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-02.4.1 | Vincular un egreso sin vínculo | Directo sin vínculo | 1. Abrir. 2. Vincular a factura. 3. N° y línea. 4. Guardar | Vínculo actualizado; bitácora "sin vínculo → N-x" | Esc. 1 |
| CP-02.4.2 | Línea no elegida | — | 1. Ingresar N° sin elegir la línea | Guardar deshabilitado | Esc. 2 |
| CP-02.4.3 | Quitar el vínculo | Directo con vínculo, también de un mes cerrado | 1. Abrir. 2. Quitar vínculo | Sin vínculo; bitácora "N-x → sin vínculo" | Esc. 3 |

---

## HU-02.5: Consultar y filtrar egresos

Como **analista de finanzas**, quiero **ver los egresos por aprobar y filtrar el registro por estado, naturaleza y texto**, para **priorizar lo que bloquea el cierre**.
**Prioridad:** Must

**Criterios de aceptación:**
```gherkin
Escenario 1: Sección "Por aprobar"
  Dado que existen egresos pendientes
  Cuando abro Egresos
  Entonces veo la sección "Por aprobar (N)" destacada, separada del registro

Escenario 2: Filtros
  Dado el registro de egresos
  Cuando elijo "Directos sin vínculo en meses abiertos" y la naturaleza "Directo"
  Entonces solo veo los directos no rechazados, en meses abiertos y sin vínculo
  Y el pie muestra el total aprobado de lo filtrado

Escenario 3: Sin pendientes
  Dado que no hay egresos pendientes
  Cuando abro Egresos
  Entonces la sección "Por aprobar" dice "No hay egresos por aprobar"
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-02.5.1 | Ver pendientes | Hay pendientes | 1. Abrir Egresos | Sección destacada con el conteo | Esc. 1 |
| CP-02.5.2 | Filtro sin vínculo | — | 1. Chip "Directos sin vínculo…" | Solo filas que cumplen; el conteo coincide con la tarjeta de Inicio | Esc. 2 |
| CP-02.5.3 | Búsqueda por ID | — | 1. Buscar "E-S001" | Solo ese egreso | Esc. 2 |
| CP-02.5.4 | Sin pendientes | Todo aprobado | 1. Abrir Egresos | Estado vacío | Esc. 3 |
