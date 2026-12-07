# EP-03 · Horas y tickets — Historias de usuario

> Prioridad de la épica: **Must** · Ver [01-epicas.md](../01-epicas.md)
> Parámetros por defecto: fracción 0.25 h, mínimo 0.5 h por ticket, tarifa estándar $65/h.

---

## HU-03.1: Registrar las horas de un ticket

Como **analista de finanzas**, quiero **registrar las horas de un ticket con su técnico, cliente, referencia y servicio**, para **costear la mano de obra y saber cuánto se puede cobrar**.
**Prioridad:** Must

**Notas de negocio:**
- Origen: NinjaOne u horas de proyecto.
- Se puede vincular el ticket a una línea de factura existente.
- Se puede ajustar a mano las horas a cobrar.
- **Decisión D3:** los tickets de NinjaOne también se pueden cargar por archivo (ver HU-04.5).

> **Nota de ajuste (EP-03, 2026-12-07):**
> - **Origen:** el sistema lo deduce de la referencia (proyecto: "Proyecto"; si no, "NinjaOne") y no se elige. La base solo admite esos dos valores; "Otro" del prototipo no existe.
> - **Contrato vencido o que aún no inicia:** se compara con la **fecha del ticket**, no con "hoy".
> - **Vínculo a una línea de factura:** solo a líneas de facturas **emitidas** del mismo cliente; la factura puede ser de un mes cerrado.
> - **Bolsa de horas:** el consumo suma las **horas invertidas** (decisión de Gianmarco, GATE 1).
> - **D15:** el excedente de un mes cerrado se puede facturar en un mes abierto, y esa factura se puede anular después.
> - **Facturas de horas:** se emiten directamente; "Guardar borrador" no aplica porque el borrador no conserva los tickets ni el excedente.

**Criterios de aceptación:**
```gherkin
Escenario 1: Registro válido
  Dado el ticket NJ-48213 del 2026-12-05, el técnico T01 con costo hora, el cliente "Brickell Dental Group", el contrato CTR-007 y el servicio MI:HD:LA
  Cuando registro 5.25 horas
  Entonces el ticket queda registrado con sus horas a cobrar, valor, costo y margen
  Y la bitácora registra "Registrar horas"

Escenario 2: Validaciones que bloquean
  Dado un ticket ya registrado, una fecha futura o en mes cerrado, un código de servicio inexistente, 0 horas o más de 12 horas
  Cuando reviso la validación
  Entonces se muestra el error correspondiente

Escenario 3: Técnico sin costo hora
  Dado un técnico de planilla sin horas productivas
  Cuando lo elijo
  Entonces se muestra el error "Falta el costo hora de X: completa sus horas productivas en Personal."

Escenario 4: Técnico subcontratado
  Dado un técnico subcontratado
  Cuando lo elijo
  Entonces se informa que su costo se registra por sus pagos en egresos

Escenario 5: Referencia no válida
  Dado un contrato de otro cliente, un contrato vencido o un proyecto que no está en curso
  Cuando lo elijo como referencia
  Entonces se muestra el error correspondiente

Escenario 6: Jornada excesiva
  Dado que el técnico ya tiene 12 h ese día
  Cuando registro 5 h más
  Entonces se advierte "X pasaría de 16 h el AAAA-MM-DD (17.00 h)."

Escenario 7: Vínculo a una línea de factura
  Dado una línea de factura inexistente o de otro cliente
  Cuando la indico
  Entonces se muestra un error
  Y si la línea es de otra referencia, se muestra una advertencia
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-03.1.1 | Registro válido | Datos sugeridos | 1. Registrar horas. 2. Guardar | Ticket en el registro; aviso; bitácora | Esc. 1 |
| CP-03.1.2 | Escenario de errores | Escenario "horas · errores" | 1. Abrir el formulario con NJ-48188, T11, otro cliente, BI:ZZ:LA y 14 h | Errores: ticket, costo hora, referencia, código, máximo 12 h | Esc. 2, 3, 5 |
| CP-03.1.3 | Ticket duplicado | NJ-48213 registrado | 1. Registrar el mismo ID | Error "ya está registrado" | Esc. 2 |
| CP-03.1.4 | Subcontratado | Técnico con rol subcontratado | 1. Elegirlo | Mensaje informativo; sin error de costo hora | Esc. 4 |
| CP-03.1.5 | Más de 16 h en el día | Técnico con 12 h ese día | 1. Registrar 5 h | Advertencia y confirmación | Esc. 6 |
| CP-03.1.6 | Línea de otro cliente | — | 1. Línea de factura de otro cliente | Error | Esc. 7 |

---

## HU-03.2: Calcular las horas a cobrar, el valor y el costo de un ticket

Como **gerencia**, quiero **que cada ticket muestre las horas a cobrar, la tarifa, el valor, el costo y el margen**, para **ver la rentabilidad del soporte**.
**Prioridad:** Must

**Criterios de aceptación:**
```gherkin
Escenario 1: Redondeo y mínimo
  Dado fracción 0.25 h y mínimo 0.5 h
  Cuando un ticket tiene 0.10 h invertidas
  Entonces las horas a cobrar son 0.50
  Y con 1.10 h invertidas son 1.25

Escenario 2: Ajuste manual
  Dado un ticket con ajuste de 2.00 h
  Cuando se calcula
  Entonces las horas a cobrar son 2.00 sin aplicar el redondeo

Escenario 3: Tarifa
  Dado un ticket de un contrato con tarifa extra de $70
  Cuando se calcula el valor
  Entonces usa $70/h
  Y sin contrato, o sin tarifa extra, usa la tarifa estándar

Escenario 4: Costo
  Dado un técnico de planilla con costo hora de $X
  Cuando se calcula el costo
  Entonces el costo = horas invertidas × X
  Y para un subcontratado se muestra "vía egresos"
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-03.2.1 | Mínimo por ticket | Parámetros por defecto | 1. Ticket de 0.10 h | A cobrar 0.50 | Esc. 1 |
| CP-03.2.2 | Redondeo hacia arriba | Ídem | 1. Ticket de 1.10 h | A cobrar 1.25 | Esc. 1 |
| CP-03.2.3 | Valor exacto | Ídem | 1. Ticket de 1.00 h | A cobrar 1.00, no 1.25 | Esc. 1 |
| CP-03.2.4 | Ajuste | — | 1. Ajuste 2.00 | A cobrar 2.00 | Esc. 2 |
| CP-03.2.5 | Tarifa extra del contrato | CTR con extra $70 | 1. Ticket de ese CTR | Tarifa $70 | Esc. 3 |
| CP-03.2.6 | Costo vía egresos | Técnico subcontratado | 1. Ver el registro | Costo hora "vía egresos" | Esc. 4 |

---

## HU-03.3: Facturar las horas a demanda pendientes

Como **analista de finanzas**, quiero **ver por cliente las horas a demanda sin facturar y crear desde ahí la factura prellenada**, para **no dejar horas sin cobrar**.
**Prioridad:** Must

**Criterios de aceptación:**
```gherkin
Escenario 1: Resumen por cliente
  Dado tickets sin referencia y con "facturado = no"
  Cuando abro Horas y tickets
  Entonces la sección "A demanda sin facturar" los agrupa por cliente con la cantidad de tickets, las horas a cobrar y el monto por facturar

Escenario 2: Factura prellenada
  Dado un cliente con 3 tickets pendientes
  Cuando hago clic en él
  Entonces se abre "Nueva factura" con una línea por ticket (código, "Ticket ID — descripción", horas a cobrar y tarifa)
  Y la nota "Prellenada con 3 tickets a demanda: al emitirla quedarán facturados."

Escenario 3: Al emitir, los tickets quedan facturados
  Dado la factura prellenada
  Cuando la emito
  Entonces los 3 tickets quedan con "facturado = sí" y vinculados a su línea
  Y el cliente sale de la lista de pendientes

Escenario 4: Al día
  Dado que no hay horas a demanda pendientes
  Cuando abro la sección
  Entonces veo "Al día"
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-03.3.1 | Agrupación | Tickets a demanda pendientes | 1. Abrir Horas | Los totales por cliente cuadran con el registro | Esc. 1 |
| CP-03.3.2 | Prellenado | Ídem | 1. Clic en el cliente | Una línea por ticket con su nota | Esc. 2 |
| CP-03.3.3 | Emitir y marcar | Ídem | 1. Emitir la factura prellenada | Tickets facturados; cliente fuera de la lista; baja la tarjeta de Inicio | Esc. 3 |
| CP-03.3.4 | Anular y liberar | Factura de tickets emitida | 1. Anularla | Los tickets vuelven a la lista de pendientes | Esc. 3 (ver HU-01.3) |

---

## HU-03.4: Facturar los excedentes de las bolsas de horas

Como **analista de finanzas**, quiero **ver el consumo mensual de cada bolsa de horas y facturar el excedente**, para **cobrar lo que el contrato no cubre**.
**Prioridad:** Should

**Criterios de aceptación:**
```gherkin
Escenario 1: Bolsa del mes
  Dado un contrato con 10 h incluidas que consumió 13.5 h en noviembre
  Cuando veo "Bolsas de horas del mes"
  Entonces veo un excedente de 3.50 h y su monto = 3.50 × la tarifa extra

Escenario 2: El excedente se calcula mes a mes
  Dado un mes con horas de sobra y otro con exceso
  Cuando se calculan los excedentes
  Entonces un mes no compensa al otro

Escenario 3: Factura del excedente
  Dado una fila con excedente no facturado
  Cuando hago clic en ella
  Entonces se abre una factura con referencia al contrato, el periodo del mes completo y la línea "Horas excedentes — Mes (X h × $Y)"
  Y al emitirla, la fila muestra "facturado"

Escenario 4: Sin excedente
  Dado una fila sin excedente o ya facturada
  Cuando hago clic en ella
  Entonces no ocurre nada
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-03.4.1 | Cálculo del excedente | CTR con bolsa de 10 h y 13.5 h consumidas | 1. Ver la bolsa | Excedente 3.50 h; monto correcto | Esc. 1 |
| CP-03.4.2 | Sin compensación | Octubre 6/10 h y noviembre 13/10 h | 1. Ver ambos meses | Octubre 0, noviembre 3.00 | Esc. 2 |
| CP-03.4.3 | Facturar excedente | Excedente pendiente | 1. Clic. 2. Emitir | Periodo del 1 al último día del mes; fila "facturado" | Esc. 3 |
| CP-03.4.4 | Fila sin acción | Excedente 0 | 1. Clic | No se abre ningún panel | Esc. 4 |
