# OnePage — ITUSA Sistema Financiero

> Versión 0.2 · 2026-12-06 · Autor: ProductOwner · Incorpora las decisiones de Gianmarco del 2026-12-06 (D1 a D15) y del 2026-12-07 (D16 a D44).
> Fuente: exploración funcional del prototipo `prototipo/itusa-sistema-financiero.html` (31 pantallas y paneles, 41 escenarios).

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
- Registro de **egresos**: aprobación sobre un umbral y vínculo del costo directo a una línea de factura, contrato o proyecto. Eliminar un egreso pendiente y **anular con motivo** uno aprobado (D40).
- Registro de **horas por ticket** (NinjaOne y horas de proyecto):
  - Cálculo de las horas a cobrar.
  - Facturación de las horas a demanda y de los excedentes de bolsa.
- **Carga masiva** de facturas y egresos desde archivo:
  - Validación por fila y correcciones rápidas.
  - Lotes que se pueden revertir.
- **Maestros:**
  - Comerciales: clientes (con detección de duplicados, unificación y alias), servicios, contratos y proyectos.
  - De costos: personal y costo hora, categorías de gasto, parámetros.
  - Eliminar un maestro sin uso o desactivarlo (D38, D43).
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

## Fuera de alcance

- Emitir o enviar facturas al cliente: **QuickBooks sigue emitiendo el documento fiscal** (decisión D4). El sistema registra las facturas a mano o por carga masiva y calcula los márgenes.
- Cobranza, cuentas por cobrar y conciliación bancaria.
- Pagar a proveedores: el sistema registra egresos, no los paga.
- Planilla: solo se usa el costo mensual de cada técnico para calcular su costo hora.
- Portal para clientes.
- **Limpieza de alcance (2026-12-11, migración 013).** Lo que sigue **se retiró** del sistema por no estar en la especificación vigente:
  - **X1** (2026-12-11): emitir facturas desde SiFi (nueva factura, borradores, editar, anular). Las facturas entran solo por la carga de QuickBooks; el estado queda siempre `emitida`.
  - **X2** (2026-12-11): cobrar horas y bolsas de horas (horas a demanda, tarifa extra, excedentes y vínculo ticket→factura). Las horas del contrato son solo referenciales.
  - **X3** (2026-12-11): reglas de cobro de horas (fracción, mínimo, tarifa por hora, ajuste por ticket). El monto lo define QuickBooks.
  - **X4** (2026-12-11): registro manual de horas (Nuevo ticket). Los tickets llegan por NinjaOne.
  - **X5** (2026-12-11): vínculo de un egreso a una línea de factura. El egreso se imputa solo a un contrato o proyecto (los 2004 vínculos existentes pasaron al contrato o proyecto de su línea).
  - **X6** (2026-12-11): migración del histórico (generador SQL, cuadre, `migracion_controles` y pestaña Cuadre).
  - **X7** (2026-12-11): pestaña Resumen del estado de resultados completo (se conserva `v_resultado_mes` para Cierre e Inicio).
  - **X8** (2026-12-11): unificación de clientes (`unificado_en`). Los alias cubren el caso.
  - **X9** (2026-12-11): roles analista, aprobador, cierre y maestros; los reemplazan los 5 roles de abajo.
  - **X10** (2026-12-11): cálculo automático del costo hora (pago, cargas, otros). Finanzas registra `tecnicos.costo_hora`; se conservan las horas disponibles al mes.

  Detalle técnico en [03-modelo-datos.md](03-modelo-datos.md#migración-013--limpieza-de-alcance-x1x10) y plan en [planes/HU-limpieza-alcance-micro-plan.md](planes/HU-limpieza-alcance-micro-plan.md).

## Usuarios y roles

El prototipo funcionaba con **un solo usuario** ("Tú"). Desde la limpieza de alcance (2026-12-11, X9) el sistema tiene **5 roles** (los 4 anteriores analista, aprobador, cierre y maestros dejaron de existir). Sus permisos están en [EP-11](historias/EP-11-acceso-roles.md):

| Rol | Qué hace en el sistema |
|---|---|
| `admin` | Administra usuarios, maestros (clientes, servicios, categorías, técnicos, proveedores, alias y parámetros) y puede **reabrir un mes** (D2: solo `admin`). Puede todo lo de Finanzas |
| `finanzas` | Registra, aprueba, rechaza, vincula, elimina y anula egresos; carga facturas de QuickBooks; cierra meses; registra el `costo_hora` de los técnicos. Puede aprobar los que registró él mismo (D1) |
| `operaciones` | Mantiene contratos y proyectos y elimina los que no tienen uso. Consulta todo lo de lectura |
| `gerencia` | Consulta reportes, cierre e Inicio |
| `consulta` | Solo lectura: Inicio, Horas (listado), Reportes (pestaña Productividad) y Ayuda |

Los usuarios existentes se reasignaron así: analista, aprobador y cierre → `finanzas`; maestros → `admin`; gerencia → `gerencia`; admin → `admin`.

## Épicas

| # | Épica | Prioridad | Objetivo |
|---|---|---|---|
| EP-01 | Facturación | Must | Registrar facturas válidas y conocer su margen por línea |
| EP-02 | Egresos y aprobación | Must | Registrar gastos, aprobarlos y unir los costos directos a lo facturado |
| EP-03 | Horas y tickets | Must | Costear las horas técnicas y cobrar las horas a demanda y los excedentes |
| EP-04 | Carga masiva | Should | Importar facturas, egresos y tickets de NinjaOne en lote con las mismas reglas que los formularios |
| EP-05 | Maestros comerciales | Must | Clientes, servicios, contratos y proyectos limpios y completos |
| EP-06 | Maestros de costos y parámetros | Must | Costo hora, naturaleza de los gastos, proveedores y reglas de cálculo configurables |
| EP-07 | Cierre de periodo | Must | Cerrar meses sin descuadres y dejarlos inmutables |
| EP-08 | Reportes de rentabilidad | Should | Ver resultados y márgenes desde lo registrado |
| EP-09 | Inicio y bitácora | Should | Saber qué resolver hoy y quién hizo qué |
| EP-10 | Migración del histórico | Must | Traer QuickBooks 2025–2026 de solo lectura y cuadrado |
| EP-11 | Acceso y roles | Must | Entrar con un usuario propio y actuar según el rol |

El detalle está en [01-epicas.md](01-epicas.md) y en las historias de usuario de [historias/](historias/).

## Reglas de negocio transversales (observadas)

1. **Meses abiertos:**
   - No se registra, cambia, anula ni revierte nada en un mes cerrado.
   - Excepciones, solo para el vínculo (D10 y D11): marcar como facturado un ticket de un mes cerrado y vincular un egreso de un mes cerrado. Montos, fechas, estados y clasificación no cambian.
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
7. **Trazabilidad:** toda acción que cambia datos queda en la bitácora con fecha, usuario, registro y detalle, **incluidos los maestros** (D8).
8. **Histórico:**
   - Lo migrado es de solo lectura y se corrige con ajustes en un mes abierto.
   - Lo cargado en lote se corrige revirtiendo el lote.
   - Un egreso rechazado, migrado o de un lote no se elimina ni se anula (D41). Solo se elimina un pendiente del sistema y solo se anula un aprobado del sistema, ambos en un mes abierto (D40).
9. **Lo cerrado no cambia por configuración:**
   - Reclasificar una subcategoría solo afecta a los meses abiertos (D6).
   - Un cambio de parámetros recalcula los meses abiertos y deja los cerrados con los valores vigentes al cerrarlos (D7).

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
| Roles, permisos e inicio de sesión | ✅ Definido en EP-11 (D1, D2). Falta confirmar la lista final de roles y quién ocupa cada uno |
| Integración con QuickBooks | ✅ Sin integración: QuickBooks emite y el sistema registra a mano o por carga masiva (D4) |
| Integración con NinjaOne | ✅ Carga por archivo (D3). ⚠️ Falta un archivo de ejemplo para definir las columnas |
| Guardado de datos | ⚠️ El prototipo es local y pierde los datos al recargar. Lo define Architect |
| Idioma de la interfaz | ✅ Español (D5) |
| Formato de fecha | ⚠️ El prototipo usa AAAA-MM-DD (ver el informe de UX) |
| Egresos «NOT approved» de QuickBooks | ✅ Se revisan antes de migrar y se cargan ya decididos (D14) |

## Decisiones tomadas (Gianmarco, 2026-12-06)

| # | Tema | Decisión | Afecta |
|---|---|---|---|
| D1 | Aprobar egresos propios | **Se permite.** Quien registra un egreso puede aprobarlo, si tiene el permiso de aprobador. La bitácora registra quién registró y quién aprobó | HU-02.3, EP-11 |
| D2 | Reabrir un mes cerrado | **Solo el rol Responsable de cierre**, con motivo obligatorio. No necesita una segunda aprobación | HU-07.3, EP-11 |
| D3 | Tickets de NinjaOne | **Carga por archivo**, además del registro manual | HU-04.5 (nueva) |
| D4 | QuickBooks | **Convive:** QuickBooks emite la factura fiscal. El sistema la registra a mano (primera instancia) o por carga masiva | EP-01, EP-04 |
| D5 | Idioma | **Español** | Toda la interfaz |
| D6 | Reclasificar subcategorías | **Solo hacia adelante:** los meses cerrados conservan su clasificación | HU-06.2 |
| D7 | Cambio de parámetros | **Se recalculan los meses abiertos.** Los cerrados quedan fijos | HU-06.3 |
| D8 | Bitácora de maestros | **Sí:** también se registran servicios, contratos, proyectos, técnicos, subcategorías y parámetros | HU-09.2 |
| D9 | Egresos «NOT approved» de QuickBooks | ~~Se migran como Pendiente~~ **Reemplazada por D14** | HU-10.1, HU-10.2 |
| D10 | Facturar horas de un mes cerrado | **Se permite.** El ticket pasa a "facturado" y el ingreso cuenta en el mes de la factura | HU-03.3, EP-07 |
| D11 | Vincular un egreso de un mes cerrado | **Se permite.** Solo cambia el vínculo, con registro en la bitácora. Puede cambiar el margen por cliente o línea de un mes ya reportado; el estado de resultados del mes no cambia | HU-02.4, EP-07 |
| D12 | Reabrir un mes | **Se recalcula con los parámetros vigentes:** al reabrir se descartan los valores congelados del cierre | HU-07.3 |
| D13 | Líneas de un borrador de factura | **Deben estar completas y válidas** (servicio existente, descripción, cantidad > 0, precio ≥ 0), igual que al emitir. El borrador puede dejar pendientes los datos de la cabecera (referencia, periodo de servicio). No se afloja `factura_lineas` | HU-01.2, EP-01 |
| D14 | Egresos «NOT approved» de QuickBooks (reemplaza a D9) | **Se revisan antes de la migración y se cargan ya decididos** (aprobados o rechazados). Ningún egreso histórico llega como Pendiente, así que no bloquean el cierre ni quedan sin poder decidirse. El sistema no cambia: los históricos siguen siendo de solo lectura | HU-10.1, HU-10.2, EP-02 |
| D15 | Facturar el excedente de horas de un mes cerrado | **Se permite.** El vínculo del excedente con su factura cuenta en el mes de la factura (como D10 para los tickets): se puede facturar en un mes abierto el excedente de un mes cerrado y anular esa factura aunque el mes del excedente se haya cerrado después. El consumo de la bolsa suma las horas invertidas | HU-03.4, EP-07 |
| D16 | Cerrar el mes en curso (GATE 1 de EP-07) | **No se permite.** El mes en curso se cierra desde el día 1 del mes siguiente; la base rechaza con `MES_EN_CURSO` y los meses futuros con `MES_FUTURO` | HU-07.2, EP-07 |
| D17 | Bolsas de horas de meses cerrados (H-H1, GATE 1 de EP-07) | **Opción B:** `v_bolsas_mes` toma la tarifa del excedente de los valores congelados (`_cierre`) de los tickets del mes. Las horas incluidas siguen en vivo del contrato. No cambia el esquema | HU-03.4, HU-07.2, EP-07 |
| D18 | Bitácora inmutable también para el administrador de la base (GATE 1 de EP-09) | **Opción A:** nadie puede modificar ni borrar la bitácora, ni el dueño de la tabla ni la service role. Solo se permite insertar. Un trigger rechaza `update`, `delete` y `truncate` con `BITACORA_INMUTABLE`; corregir algo exige deshabilitarlo con un `alter table` explícito que queda en el historial de migraciones | HU-09.2, EP-09 |
| D19 | Qué cuenta la tarjeta «Clientes posiblemente duplicados» (GATE 1 de EP-09) | **Opción B:** cuenta **clientes** con al menos un parecido (no pares), igual que el chip «Posibles duplicados» del listado, para que el número coincida con las filas filtradas (CP-09.1.1). No cambia el esquema | HU-09.1, EP-09 |
| D20 | Contratos con un rango de varios meses en Reportes: horas incluidas y consumo de la bolsa (GATE 1 de EP-08) | **Opción B:** las horas incluidas son las horas del contrato × los meses del rango **dentro de la vigencia** del contrato, y el consumo de la bolsa es la suma mensual de mín(consumidas, incluidas) (= invertidas − excedentes). Así consumo + excedentes = horas invertidas y el excedente es el mismo de «Bolsas de horas». No cambia el esquema | HU-08.3, EP-08 |
| D21 | Formato de los números en el CSV de Reportes (GATE 1 de EP-08) | **Opción B (Excel en inglés de EE. UU.):** montos y horas como número sin formato (`1234.56`, punto decimal, sin `$` ni separador de miles); los porcentajes y el «—» como en pantalla (`50.0%`). Separador `,`, UTF-8 con BOM y fin de línea CRLF. No cambia el esquema | HU-08.5, EP-08 |
| D22 | Migración 009 de EP-10 (GATE 1 de EP-10, D-1) | **Aprobada:** tabla `migracion_controles` (valores de control del Excel v3), columna `migrado` en `servicios` y `categorias_gasto`, funciones `interno.cuadre_migracion()` e `interno.verificar_cuadre()` y vistas `v_cuadre_migracion` y `v_movimientos_origen` | HU-10.1, HU-10.2, EP-10 |
| D23 | Mecanismo de carga del histórico (GATE 1 de EP-10, D-2; ajusta A14) | **Aprobada:** la carga se aplica con `psql` (cadena de conexión del rol `postgres`) ejecutando un `.sql` generado en **una sola transacción**, con la verificación de cuadre antes del `commit`. No se usa la service role por supabase-js | HU-10.1, HU-10.2, A14 |
| D24 | Egresos de oct–dic 2024 (588; GATE 1 de EP-10) | **No se migran:** quedan excluidos por rango y el cuadre los muestra como «excluidos por rango» con su conteo y monto (Excel = migrados + excluidos, diferencia 0). Los «NOT approved» migrados son 191, no 197; los 6 de 2024 se informan en la observación | HU-10.1, HU-10.2 |
| D25 | Cómo entra la decisión D14 de los «NOT approved» (GATE 1 de EP-10) | **Un CSV de decisiones aparte** de los 191 egresos «NOT approved» en rango (generado por el script; decisión aprobado o rechazado y motivo). El script exige que estén todas, que la identidad de cada fila coincida con el Excel y que cada rechazo traiga motivo. La fuente queda intacta | HU-10.2 |
| D26 | Valores de «Aprobación (origen)» distintos de «NOT approved» (GATE 1 de EP-10) | «approved», «José», «josé», «Itusa» y el vacío se migran como **aprobados**; el texto original queda en `qbo_aprobacion` y el cuadre muestra el conteo por cada valor original | HU-10.2 |
| D27 | Filas de Costos sin naturaleza (9; GATE 1 de EP-10) | Si son filas vacías o de totales se **ignoran** (se informan como «filas no movimiento»); si son egresos reales **bloquean** la generación hasta asignarles una subcategoría | HU-10.1 |
| D28 | Cierre de los meses migrados (GATE 1 de EP-10) | Se cierran de **Ene 2025 a Sep 2026** (21 meses; `migrado_hasta = 2026-09-01`). **Oct 2026 queda abierto** con lo migrado en **solo lectura**; se completa en el sistema y se cierra con `cerrar_mes` | HU-10.1 |
| D29 | Servicios `IN:NSu:LA` e `IN:NSu:LI` de QuickBooks (GATE 1 de EP-10) | **No se fusionan** con `IN:NS`. Se migran como servicios propios con código válido **`IN:NU:LA`** e **`IN:NU:LI`** (el check exige `^[A-Z]{2}:[A-Z]{2}:(LA|LI|HW)$`), con el nombre del Excel y en `notas` «Código en QuickBooks: IN:NSu:LA» (o LI) | HU-10.1 |
| D30 | Líneas con precio negativo (descuentos de QuickBooks; GATE 1 de EP-10) | Se **aceptan** (29 líneas, −8,502.48), **solo en facturas con `origen = 'historico'`**. La app sigue exigiendo precio ≥ 0 (la RPC ya lo valida y un trigger lo respalda) | HU-10.1 |
| D31 | Clientes que solo difieren en la puntuación (GATE 1 de EP-10) | Los dos clientes se **unifican en el que tiene facturas**; el otro nombre queda como **alias** | HU-10.1 |
| D32 | Egresos sin proveedor (14; $13,891.77; GATE 1 de EP-10) | Se cargan con proveedor = **«Sin proveedor»** | HU-10.1 |
| D33 | Facturas con líneas de contrato y de proyecto mezcladas (72; GATE 1 de EP-10) | La referencia de la factura es la de la **línea de mayor subtotal** (empate: la primera línea). Los controles `facturado_<segmento>` son **informativos** | HU-10.1 |
| D34 | Proyectos con fin anterior al inicio (30; GATE 1 de EP-10) | Se migran **con las fechas tal cual**. La base lo permite solo para proyectos `migrado = true` | HU-10.1 |
| D35 | Código interno del proveedor (GATE 1 de HU-06.4) | Lo **genera el sistema** (`PRV-0001`, sin truncar más allá de `PRV-9999`); no se escribe ni se edita | HU-06.4 |
| D36 | Proveedores del histórico de QuickBooks (GATE 1 de HU-06.4) | Se crea **un proveedor por cada nombre normalizado distinto** de los egresos migrados, con `migrado = true`; «Sin proveedor» (D32) se crea **desactivado**. Sobre D32: el egreso sigue mostrando «Sin proveedor» | HU-06.4, HU-10.1 |
| D37 | Quién crea proveedores (GATE 1 de HU-06.4) | **Solo el administrador de maestros** crea, edita y desactiva. Desde el egreso, el enlace «Crear proveedor» abre el alta **en otra pestaña** con el nombre prellenado; el analista ve «Pide al administrador de maestros que lo cree.» | HU-06.4, HU-02.1, EP-11 |
| D38 | Eliminar un maestro (GATE 1 de eliminar/anular) | **Solo si no tiene ninguna referencia** (incluidos movimientos rechazados, anulados y borradores). Si la tiene, «Eliminar» aparece deshabilitado con la explicación («No se puede eliminar: tiene 3 facturas y 2 tickets.») y la acción equivalente (desactivar, cerrar, fijar fecha de fin). Rol: administrador de maestros. Sin motivo; la bitácora guarda la fila completa. El borrado va por la RPC `eliminar_maestro`, no por `delete` directo | HU-05.7, EP-05, EP-06 |
| D39 | Maestros migrados de QuickBooks (GATE 1 de eliminar/anular) | **No se eliminan desde la app** (`MAESTRO_MIGRADO`), aunque no tengan referencias: son la base de los controles de `v_cuadre_migracion`. Se pueden desactivar. El histórico se revierte entero con `scripts/migracion/revertir.sql` | HU-05.7, EP-10 |
| D40 | Eliminar y anular egresos (GATE 1 de eliminar/anular) | **Eliminar** = borrado de un egreso **pendiente** del sistema en un mes abierto (rol analista). **Anular con motivo** (≥ 5 caracteres) = estado `anulado` de un egreso **aprobado** del sistema en un mes abierto (rol aprobador). El anulado **pierde su vínculo** (queda en la bitácora), no cuenta en ningún cálculo y no se vuelve a vincular ni a «desanular». Facturación no cambia | HU-02.6, EP-02, EP-07, EP-09 |
| D41 | Qué egresos no se eliminan ni se anulan (GATE 1 de eliminar/anular) | Los **rechazados** (rastro de una decisión), los **históricos** (se corrigen con un ajuste) y los **de lote** (se corrigen revirtiendo el lote). Un mes cerrado tampoco admite ninguna de las dos acciones | HU-02.6, EP-02 |
| D42 | Quién anula un egreso aprobado (GATE 1 de eliminar/anular) | **Solo el aprobador**, también los aprobados automáticamente bajo el umbral (`aprobado_por` nulo). Anular cambia el resultado del mes igual que aprobar. Una persona con ambos roles puede hacer las dos cosas (HU-11.3) | HU-02.6, EP-11 |
| D43 | Desactivar servicios, subcategorías y técnicos (GATE 1 de eliminar/anular) | Campo «Estado» (Activo/Inactivo) en sus paneles, chip y columna en el listado. Subcategoría inactiva → `SUBCATEGORIA_INACTIVA`; técnico inactivo → `TECNICO_INACTIVO`; **servicio inactivo → solo sale de los selectores** (la base no lo valida, para no tocar facturación). Contratos: sin columna nueva, se «desactivan» fijando fecha de fin. Lo ya registrado no cambia | HU-05.7, HU-05.3, HU-06.1, HU-06.2 |
| D44 | Datos de prueba con movimientos (GATE 1 de eliminar/anular) | **Fuera de alcance, tarea separada y pendiente:** la app no borra facturas emitidas ni egresos decididos, así que los maestros de prueba con movimientos siguen chocando con la carga (`CHOQUE_DE_MAESTROS`). Su limpieza se hará fuera de la app, con un script operativo aparte o restaurando un respaldo limpio, antes de la carga | HU-05.7, EP-10 |

## Preguntas abiertas

1. ✅ **Resuelta con D14 (opción c).** **D9 frente al cierre:** los 197 egresos «NOT approved» son de meses que la migración deja cerrados (hasta septiembre 2026). Un egreso pendiente en un mes cerrado no se puede aprobar ni rechazar sin reabrir el mes, y la migración es de solo lectura. Alternativas:
   - (a) Reabrir cada mes afectado para decidirlos.
   - (b) Permitir decidir solo esos egresos aunque su mes esté cerrado, como excepción registrada en la bitácora.
   - (c) Revisarlos antes de la migración y cargarlos ya decididos.
2. **Roles finales:** ¿la lista de 5 roles de arriba es la correcta? ¿Una persona puede tener varios roles?
3. **Columnas de NinjaOne:** se necesita un archivo de ejemplo de la exportación.

## Documentos relacionados

- [01-epicas.md](01-epicas.md): detalle de las épicas.
- [02-arquitectura.md](02-arquitectura.md): stack, estructura y modelo de datos inicial.
- [03-modelo-datos.md](03-modelo-datos.md): modelo de datos detallado y migración inicial.
- [historias/](historias/): historias de usuario con criterios Gherkin y casos de prueba, un archivo por épica.
- [ux-revision-sistema-financiero.md](ux-revision-sistema-financiero.md): revisión de UX del prototipo y criterios responsive.
- Prototipo: [../prototipo/itusa-sistema-financiero.html](../prototipo/itusa-sistema-financiero.html).
