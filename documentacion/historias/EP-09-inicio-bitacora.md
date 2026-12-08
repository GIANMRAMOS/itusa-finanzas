# EP-09 · Inicio y bitácora — Historias de usuario

> Prioridad de la épica: **Should** · Ver [01-epicas.md](../01-epicas.md)

---

## HU-09.1: Ver lo que hay que resolver hoy

Como **analista de finanzas**, quiero **una pantalla de inicio con los pendientes que afectan el cierre y los KPI del año**, para **empezar el día por lo importante**.
**Prioridad:** Should

**Notas de negocio — tarjetas de pendientes:**
- **Críticas** (bloquean o distorsionan el cierre):
  - Egresos por aprobar.
  - Facturas en borrador.
  - Costos directos sin vínculo en meses abiertos.
  - Horas a demanda sin facturar.
- **Normales:**
  - Contratos vencidos, por vencer o sin fin.
  - Proyectos en curso sin presupuesto.
  - Técnicos sin costo hora.
  - Clientes posiblemente duplicados.

**Criterios de aceptación:**
```gherkin
Escenario 1: Tarjetas con conteo
  Dado 3 egresos por aprobar
  Cuando abro Inicio
  Entonces la tarjeta "Egresos por aprobar" muestra 3, con estilo crítico y la acción "Resolver"

Escenario 2: Tarjeta al día
  Dado 0 facturas en borrador
  Cuando abro Inicio
  Entonces su tarjeta muestra 0, la nota "Al día" y la acción "Ver"

Escenario 3: Ir al listado filtrado
  Dado la tarjeta "Clientes posiblemente duplicados"
  Cuando pulso "Resolver"
  Entonces llego a Clientes con el filtro "Posibles duplicados"

Escenario 4: KPI y movimientos
  Dado el año en curso
  Cuando abro Inicio
  Entonces veo los ingresos, los costos directos más la mano de obra, la utilidad bruta con su margen, y los últimos 8 movimientos de la bitácora
  Y los accesos "Nueva factura", "Registrar egreso", "Registrar horas" y "Carga masiva"
```

> **Nota de ajuste (eliminar y anular, 2026-12-07):** las tarjetas «Egresos por aprobar» y «Costos directos sin vínculo» (conteo y monto) no cuentan los egresos **anulados**; eliminar un pendiente baja «Por aprobar» en 1 (HU-02.6, D40). La bitácora suma las acciones «Eliminar egreso», «Anular egreso» y «Eliminar <entidad>» de los maestros (HU-05.7).

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-09.1.1 | Conteo de pendientes | Datos de ejemplo | 1. Abrir Inicio | Cada conteo coincide con su listado filtrado | Esc. 1, 3 |
| CP-09.1.2 | Tarjeta al día | Aprobar todos los pendientes | 1. Volver a Inicio | "Al día" y "Ver" | Esc. 2 |
| CP-09.1.3 | Navegación de las 8 tarjetas | — | 1. Pulsar cada tarjeta | Llega al destino con su filtro | Esc. 3 |
| CP-09.1.4 | Badges del menú | Hay pendientes | 1. Ver el menú lateral | Badges en Inicio, Facturación, Egresos, Horas y Cierre | Esc. 1 |

---

## HU-09.2: Consultar la bitácora

Como **responsable de cierre** (y auditoría), quiero **ver todas las acciones que cambiaron datos, con fecha, usuario, registro y detalle**, para **saber quién hizo qué y por qué**.
**Prioridad:** Must

**Notas de negocio — acciones registradas en el prototipo:**
- Facturas: Emitir factura, Guardar borrador, Eliminar borrador, Anular factura.
- Egresos: Registrar egreso, Aprobar egreso, Rechazar egreso, Corregir vínculo.
- Horas: Registrar horas.
- Carga masiva: Contabilizar carga, Revertir carga, Agregar alias.
- Clientes: Crear cliente, Modificar cliente, Unificar clientes.
- Parámetros y cierre: Cambiar parámetros, Cerrar mes, Reabrir mes.

**Criterios de aceptación:**
```gherkin
Escenario 1: Registro de cada acción
  Dado cualquiera de las acciones listadas
  Cuando se ejecuta
  Entonces aparece primera en la bitácora, con la fecha y hora, el usuario, la acción, el registro afectado y el detalle (incluye los motivos y las justificaciones)

Escenario 2: La bitácora no se edita
  Dado la bitácora
  Cuando la consulto
  Entonces no hay acciones para editar ni borrar entradas

Escenario 3: Registro de los maestros (D8)
  Dado que guardo un servicio, contrato, proyecto, técnico o subcategoría
  Cuando se guarda
  Entonces la bitácora registra "Crear …" o "Modificar …" con el registro y los campos que cambiaron
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-09.2.1 | Acción registrada | — | 1. Emitir una factura. 2. Abrir la bitácora | Primera fila: "Emitir factura", con el cliente y el total | Esc. 1 |
| CP-09.2.2 | Motivo en el detalle | — | 1. Anular con motivo. 2. Bitácora | El motivo aparece en el detalle | Esc. 1 |
| CP-09.2.3 | Inmutable | — | 1. Inspeccionar la bitácora | Sin acciones de editar o borrar | Esc. 2 |
| CP-09.2.4 | Cobertura de maestros | — | 1. Crear un contrato. 2. Editar un técnico. 3. Bitácora | Entradas "Crear contrato" y "Modificar técnico" con su detalle | Esc. 3 |

> **Decisión D8:** los maestros también quedan en la bitácora. El prototipo no lo hacía.
