# OnePage — ITUSA Sistema Financiero

> Versión 0.1 · 2026-12-06 · Autor: ProductOwner
> Fuente: exploración funcional del prototipo `itusa-sistema-financiero.html` (31 pantallas y paneles, 41 escenarios).

## Objetivo

Que el equipo de finanzas de IT USA Services lleve en un solo sistema la facturación, los egresos y las horas técnicas, y cierre cada mes sabiendo **cuánto gana la empresa por cliente, contrato, proyecto y línea de servicio**.

Hoy esos datos viven en QuickBooks y en planillas Excel. Con eso no se puede calcular el margen real, porque los costos y las horas no están unidos a lo facturado.

## Problema que resuelve

- **Costos sin vincular:** los costos directos (licencias, hardware, subcontratistas) no se asocian a la línea de factura que los originó, así que no se conoce el margen.
- **Horas que no se cobran:** las horas a demanda y los excedentes de las bolsas de horas se pierden.
- **Cierres que se mueven:** el mes se "cierra" pero se sigue modificando, y los resultados ya reportados cambian.
- **Datos maestros sucios:** hay clientes duplicados (por ejemplo "Reardon Yacht" y "Reardon Yatch"), contratos sin fecha de fin y técnicos sin costo hora.

## Alcance

- Registro de **facturas**: emitir, guardar como borrador y anular con motivo. Validación en vivo y detalle del margen por línea.
- Registro de **egresos**: aprobación sobre un umbral y vínculo del costo directo a una línea de factura, contrato o proyecto.
- Registro de **horas por ticket** (NinjaOne y horas de proyecto):
  - Cálculo de las horas a cobrar.
  - Facturación de las horas a demanda y de los excedentes de bolsa.
- **Carga masiva** de facturas y egresos desde archivo:
  - Validación por fila y correcciones rápidas.
  - Lotes que se pueden revertir.
- **Maestros:**
  - Comerciales: clientes (con detección de duplicados, unificación y alias), servicios, contratos y proyectos.
  - De costos: personal y costo hora, categorías de gasto, parámetros.
- **Cierre de periodo:**
  - Lista de bloqueos y observaciones.
  - Cierre con justificación y reapertura con motivo.
  - Un mes cerrado no admite cambios.
- **Reportes:**
  - Estado de resultados.
  - Rentabilidad por línea, segmento, código, contrato, técnico y cliente.
  - Cuadre de la migración y exportación a CSV.
- **Inicio:** pendientes que afectan el cierre. **Bitácora:** registro de todas las acciones.
- **Migración histórica:** QuickBooks de enero 2025 a octubre 2026, de solo lectura.

## Fuera de alcance (según el prototipo)

- Emitir o enviar facturas al cliente: el documento fiscal sigue saliendo de QuickBooks.
- Cobranza, cuentas por cobrar y conciliación bancaria.
- Pagar a proveedores: el sistema registra egresos, no los paga.
- Planilla: solo se usa el costo mensual de cada técnico para calcular su costo hora.
- Portal para clientes.

## Usuarios y roles

El prototipo funciona con **un solo usuario** ("Tú") y no tiene inicio de sesión ni roles. Los roles de abajo salen de las acciones que se ven en el prototipo y **hay que validarlos**:

| Rol (propuesto) | Qué hace en el sistema |
|---|---|
| Analista de finanzas | Registra facturas, egresos y horas. Hace cargas masivas. Vincula costos. |
| Aprobador de egresos | Aprueba o rechaza los egresos desde el umbral ($1,000 por defecto). |
| Responsable de cierre | Cierra y reabre meses, y justifica las observaciones. |
| Administrador de maestros | Mantiene clientes, servicios, contratos, proyectos, personal, categorías y parámetros. |
| Gerencia / account manager | Consulta reportes y el inicio. |

## Épicas

| # | Épica | Prioridad | Objetivo |
|---|---|---|---|
| EP-01 | Facturación | Must | Registrar facturas válidas y conocer su margen por línea |
| EP-02 | Egresos y aprobación | Must | Registrar gastos, aprobarlos y unir los costos directos a lo facturado |
| EP-03 | Horas y tickets | Must | Costear las horas técnicas y cobrar las horas a demanda y los excedentes |
| EP-04 | Carga masiva | Should | Importar facturas y egresos en lote con las mismas reglas que los formularios |
| EP-05 | Maestros comerciales | Must | Clientes, servicios, contratos y proyectos limpios y completos |
| EP-06 | Maestros de costos y parámetros | Must | Costo hora, naturaleza de los gastos y reglas de cálculo configurables |
| EP-07 | Cierre de periodo | Must | Cerrar meses sin descuadres y dejarlos inmutables |
| EP-08 | Reportes de rentabilidad | Should | Ver resultados y márgenes desde lo registrado |
| EP-09 | Inicio y bitácora | Should | Saber qué resolver hoy y quién hizo qué |
| EP-10 | Migración del histórico | Must | Traer QuickBooks 2025–2026 de solo lectura y cuadrado |
| EP-11 | Acceso y roles | Must | **Pendiente de definir:** no existe en el prototipo |

El detalle está en [01-epicas.md](01-epicas.md) y en las historias de usuario de [historias/](historias/).

## Reglas de negocio transversales (observadas)

1. **Meses abiertos:**
   - No se registra, cambia, anula ni revierte nada en un mes cerrado.
   - Los meses migrados quedan cerrados hasta septiembre 2026.
2. **Unicidad:** no se repiten los números de factura, los tickets, los códigos de servicio ni los nombres de cliente (sin distinguir mayúsculas, espacios ni tildes).
3. **Errores y advertencias:**
   - Los errores bloquean el guardado.
   - Las advertencias exigen marcar "Revisé las advertencias" para poder confirmar.
4. **Segmento deducido:** sale de la referencia y nunca lo elige el usuario.
   - Con contrato: Recurrente.
   - Con proyecto: Proyecto.
   - Sin referencia: A demanda.
5. **Duplicados probables:**
   - Facturas con el mismo cliente y el mismo total en ±7 días.
   - Egresos con el mismo proveedor y el mismo monto en ±3 días.
6. **Solo cuenta lo confirmado:** solo las facturas *emitidas* son ingreso y solo los egresos *aprobados* afectan el resultado.
7. **Trazabilidad:** toda acción que cambia datos queda en la bitácora con fecha, usuario, registro y detalle.
8. **Histórico:**
   - Lo migrado es de solo lectura y se corrige con ajustes en un mes abierto.
   - Lo cargado en lote se corrige revirtiendo el lote.

## Fórmulas clave (observadas)

- **Horas a cobrar** = máx(mínimo por ticket, horas invertidas redondeadas hacia arriba a la fracción facturable). Admite un ajuste manual. Valores por defecto: mínimo 0.5 h, fracción 0.25 h.
- **Tarifa por hora** = la tarifa extra del contrato o, si no tiene, la tarifa estándar ($65/h por defecto).
- **Costo hora del técnico** = (pago × (1 + % cargas) + otros costos) / horas productivas. Los subcontratados se costean por sus pagos registrados en egresos.
- **Utilidad bruta** = ingresos − costos directos − mano de obra.
- **Generales netos** = generales − mano de obra, para no contar la planilla dos veces.
- **Utilidad operativa** = utilidad bruta − generales netos.
- **Resultado** = utilidad operativa − partidas no operativas.

## Qué viene de la exploración y qué falta validar

| Tema | Estado |
|---|---|
| Pantallas, formularios, validaciones, fórmulas y estados | ✅ Observado en el prototipo |
| Roles, permisos e inicio de sesión | ⚠️ No existe en el prototipo: pendiente (EP-11) |
| Segregación de funciones (¿quien registra un egreso puede aprobarlo?) | ⚠️ Pendiente. El prototipo guarda "registrado por", pero no lo controla |
| Integración con QuickBooks y NinjaOne (API o archivo) | ⚠️ El prototipo solo muestra la carga por archivo y tickets con origen "NinjaOne" |
| Guardado de datos | ⚠️ El prototipo es local y pierde los datos al recargar |
| Idioma de la interfaz | ⚠️ El prototipo está en español y el DS de IT USA pide inglés de EE. UU. para el público externo. Al ser un sistema interno, hay que confirmar el idioma |
| Formato de fecha | ⚠️ El prototipo usa AAAA-MM-DD (ver el informe de UX) |

## Preguntas abiertas para Gianmarco

1. ¿Quiénes usarán el sistema y con qué roles? ¿Una misma persona puede registrar y aprobar el mismo egreso?
2. ¿Quién puede reabrir un mes cerrado? ¿Necesita aprobación de otra persona?
3. ¿Los tickets de NinjaOne llegan por integración automática o se cargan a mano o por archivo?
4. ¿El sistema convive con QuickBooks (QuickBooks emite y el sistema analiza) o algún día lo reemplaza?
5. ¿La interfaz queda en español o pasa a inglés?

## Documentos relacionados

- [01-epicas.md](01-epicas.md): detalle de las épicas.
- [historias/](historias/): historias de usuario con criterios Gherkin y casos de prueba, un archivo por épica.
- [ux-revision-sistema-financiero.md](ux-revision-sistema-financiero.md): revisión de UX del prototipo y criterios responsive.
- Prototipo: [../itusa-sistema-financiero.html](../itusa-sistema-financiero.html).
