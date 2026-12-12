# Épicas — ITUSA Sistema Financiero

> Versión 0.2 · 2026-12-06 · Prioridad MoSCoW, sin estimación de esfuerzo. Incluye las decisiones D1 a D9 del OnePage.
> Anclaje: [00-onepage.md](00-onepage.md).

| # | Épica | Prioridad | HU | Archivo |
|---|---|---|---|---|
| EP-01 | Facturación | Must | 5 | [historias/EP-01-facturacion.md](historias/EP-01-facturacion.md) |
| EP-02 | Egresos y aprobación | Must | 6 | [historias/EP-02-egresos.md](historias/EP-02-egresos.md) |
| EP-03 | Horas y tickets | Must | 4 | [historias/EP-03-horas.md](historias/EP-03-horas.md) |
| EP-04 | Carga masiva | Should | 5 | [historias/EP-04-carga-masiva.md](historias/EP-04-carga-masiva.md) |
| EP-05 | Maestros comerciales | Must | 7 | [historias/EP-05-maestros-comerciales.md](historias/EP-05-maestros-comerciales.md) |
| EP-06 | Maestros de costos y parámetros | Must | 4 | [historias/EP-06-maestros-costos.md](historias/EP-06-maestros-costos.md) |
| EP-07 | Cierre de periodo | Must | 3 | [historias/EP-07-cierre.md](historias/EP-07-cierre.md) |
| EP-08 | Reportes de rentabilidad | Should | 5 | [historias/EP-08-reportes.md](historias/EP-08-reportes.md) |
| EP-09 | Inicio y bitácora | Should | 2 | [historias/EP-09-inicio-bitacora.md](historias/EP-09-inicio-bitacora.md) |
| EP-10 | Migración del histórico | Must | 2 | [historias/EP-10-migracion.md](historias/EP-10-migracion.md) |
| EP-11 | Acceso y roles | Must | 3 | [historias/EP-11-acceso-roles.md](historias/EP-11-acceso-roles.md) |

**Orden sugerido de construcción:**
1. Base: EP-11, los maestros (EP-05 y EP-06) y la migración (EP-10).
2. Operación: EP-01, EP-02 y EP-03.
3. Control: EP-07 y EP-09.
4. Escala y análisis: EP-04 y EP-08.

El cierre (EP-07) depende de que existan facturas, egresos y horas, y los reportes (EP-08) dependen de todo lo anterior.

---

## EP-01 · Facturación

> **Reducido / retirado por la limpieza de alcance 2026-12-11 (X1).** Ya no se emiten, editan ni anulan facturas en SiFi (se quitan borradores, `emitir_factura`, `guardar_borrador`, `eliminar_borrador` y `anular_factura`); las facturas entran por la carga de QuickBooks (EP-04) y el estado es siempre `emitida`. Las historias de emisión quedan obsoletas.

- **Objetivo:** registrar facturas que cumplan las reglas (mes abierto, cliente activo, referencia válida y sin duplicados) y ver el margen de cada una.
- **Prioridad:** Must.
- **Alcance:**
  - Listado con filtros.
  - Nueva factura con validación en vivo.
  - Borrador: guardar, editar, emitir y eliminar.
  - Anulación con motivo.
  - Detalle con costo, mano de obra y margen por línea.
- **Fuera de alcance:** generar el PDF, enviarla al cliente y registrar la cobranza.
- **Done cuando:** una factura válida se emite y cuenta como ingreso; una inválida no se puede emitir; un borrador no cuenta; y una anulación deja su motivo en la bitácora y libera los tickets asociados.

## EP-02 · Egresos y aprobación

> **Reducido / retirado por la limpieza de alcance 2026-12-11 (X5, X9).** El egreso ya no se vincula a una línea de factura: solo a un contrato o proyecto. Los roles analista y aprobador pasan a `finanzas` y `admin`.

- **Objetivo:** registrar gastos, aprobar los que superan el umbral y vincular cada costo directo a lo que se facturó.
- **Prioridad:** Must.
- **Alcance:**
  - Registrar un egreso (incluye devoluciones).
  - Clasificarlo por categoría y subcategoría; la naturaleza se deduce de la subcategoría.
  - Vincularlo a una línea de factura o a un contrato o proyecto.
  - Aprobar o rechazar con motivo y corregir el vínculo.
  - Eliminar un egreso pendiente y anular con motivo uno aprobado, en un mes abierto (HU-02.6, D40 a D42).
  - Listado con filtros.
- **Fuera de alcance:** pagar a proveedores y conciliar con el banco.
- **Done cuando:** un egreso bajo el umbral queda aprobado al registrarse; uno desde el umbral queda pendiente y no afecta el resultado hasta que se aprueba; y un costo directo sin vínculo aparece como observación del cierre.

## EP-03 · Horas y tickets

> **Reducido / retirado por la limpieza de alcance 2026-12-11 (X2, X3, X4, X10).** Retirados el cobro de horas, las bolsas y excedentes, las reglas de cobro (fracción, mínimo, tarifa, ajuste), el registro manual de tickets y el cálculo automático del costo hora. Queda el costeo de las horas con el `costo_hora` que registra Finanzas; las horas incluidas del contrato son referenciales.

- **Objetivo:** registrar las horas por ticket, calcular cuánto se cobra y cuánto cuestan, y convertir en facturas las horas a demanda y los excedentes de bolsa.
- **Prioridad:** Must.
- **Alcance:**
  - Registrar horas con sus validaciones.
  - Calcular horas a cobrar, tarifa, valor, costo y margen por ticket.
  - Ver las horas a demanda sin facturar, agrupadas por cliente.
  - Ver las bolsas de horas del mes y sus excedentes.
  - Crear facturas prellenadas desde los tickets o desde un excedente.
- **Fuera de alcance:** la integración por API con NinjaOne. Los tickets llegan por registro manual o por archivo (D3, HU-04.5).
- **Done cuando:** al emitir una factura de horas, sus tickets quedan como "facturado" y el excedente como "facturado"; y al anularla, los tickets vuelven a "sin facturar".

## EP-04 · Carga masiva

- **Objetivo:** importar facturas (Revenue de QuickBooks), egresos (banco y tarjeta) y tickets de NinjaOne (D3) en lote, con las mismas reglas que los formularios.
- **Prioridad:** Should.
- **Alcance:**
  - Asistente de 4 pasos: archivo, columnas, validación y resultado.
  - Mapeo de columnas.
  - Estado de cada fila: correcta, advertencia o error.
  - Correcciones rápidas: guardar un alias o crear un cliente.
  - Contabilizar el lote y revertirlo.
  - Tickets de NinjaOne por archivo (HU-04.5). Falta un archivo de ejemplo.
- **Fuera de alcance:** archivos de más de 10,000 filas.
- **Done cuando:** solo se contabilizan las filas sin error; el lote queda con su ID (L-###); y revertirlo elimina sus registros si su mes sigue abierto y no tiene egresos vinculados.

## EP-05 · Maestros comerciales

> **Reducido / retirado por la limpieza de alcance 2026-12-11 (X8, X9).** Retirada la unificación de clientes (`unificado_en`); los alias cubren el caso. Los maestros los administra `admin`; contratos y proyectos también `operaciones`.

- **Objetivo:** mantener completos y sin duplicados los clientes, servicios, contratos y proyectos.
- **Prioridad:** Must.
- **Alcance:**
  - Clientes: crear y editar, detectar parecidos, unificar y guardar alias.
  - Servicios: código con el formato LÍNEA:SUBSERVICIO:TIPO.
  - Contratos: fee, bolsa de horas, tarifa extra y estados.
  - Proyectos: presupuesto, estado, costo real y desvío.
  - Eliminar un maestro sin uso o desactivarlo (HU-05.7, D38, D39 y D43); aplica también a los maestros de EP-06.
- **Fuera de alcance:** un CRM y la gestión comercial.
- **Done cuando:** no se pueden crear duplicados exactos; los parecidos piden confirmación; unificar traspasa el historial al cliente destino; y contratos y proyectos muestran su estado y sus alertas.

## EP-06 · Maestros de costos y parámetros

> **Reducido / retirado por la limpieza de alcance 2026-12-11 (X3, X10).** Retirados los parámetros de cobro (fracción, mínimo, tarifa) y el cálculo del costo hora (pago, cargas, otros): `tecnicos.costo_hora` lo registra Finanzas y `horas_disponibles` se conserva.

- **Objetivo:** que el sistema conozca el costo hora de cada técnico y la naturaleza de cada gasto, y que las reglas de cálculo se puedan configurar.
- **Prioridad:** Must.
- **Alcance:**
  - Personal: pago, cargas, otros costos, horas productivas y costo hora. Los subcontratados se costean vía egresos.
  - Categorías y subcategorías de gasto, con naturaleza y grupo, y reclasificación con aviso de impacto.
  - Parámetros: fracción facturable, mínimo por ticket, tarifa estándar, umbral de aprobación y alerta de vencimiento.
  - Proveedores: nombre (máx. 100 caracteres) y código interno generado por el sistema (`PRV-0001`), con búsqueda desde la 3.ª letra al registrar un egreso; solo el administrador de maestros los crea (HU-06.4, D35 a D37).
  - Desactivar técnicos, subcategorías y proveedores y eliminarlos si no tienen uso (HU-05.7).
- **Done cuando:** un técnico de planilla sin horas productivas impide registrar sus horas, y cada cambio de parámetros queda en la bitácora.

## EP-07 · Cierre de periodo

- **Objetivo:** cerrar cada mes sin descuadres y que después ya no cambie.
- **Prioridad:** Must.
- **Alcance:**
  - Lista de meses con sus bloqueos y observaciones.
  - Lista de cierre del mes.
  - Cerrar: con justificación si hay observaciones.
  - Reabrir: con motivo y empezando por el mes más reciente.
  - Bloqueo de toda escritura en los meses cerrados.
- **Done cuando:**
  - No se puede cerrar un mes si hay borradores, egresos por aprobar o un mes anterior abierto.
  - Las observaciones exigen una justificación de al menos 10 caracteres.
  - Ninguna pantalla permite modificar datos de un mes cerrado.

## EP-08 · Reportes de rentabilidad

> **Reducido / retirado por la limpieza de alcance 2026-12-11 (X7).** Retirada la pestaña Resumen y `v_reporte_segmentos_mes`; se conserva `v_resultado_mes` (lo usan Cierre e Inicio). Las pestañas dependen del rol.

- **Objetivo:** ver el resultado y los márgenes calculados desde lo registrado.
- **Prioridad:** Should.
- **Alcance:**
  - Pestañas:
    - Resumen: estado de resultados, rentabilidad por línea y por segmento, y tendencia mensual.
    - Por servicio.
    - Contratos.
    - Productividad.
    - Cuadre de migración.
  - Filtro por año y rango de meses.
  - Descarga en CSV.
- **Done cuando:** las cifras cuadran con las fórmulas del OnePage y el CSV contiene lo que se ve en pantalla.

## EP-09 · Inicio y bitácora

- **Objetivo:** saber qué hay que resolver hoy y poder auditar quién hizo qué.
- **Prioridad:** Should.
- **Alcance:**
  - Inicio con tarjetas de pendientes, que llevan al listado filtrado.
  - KPI del año.
  - Últimos movimientos.
  - Bitácora completa.
- **Done cuando:** cada tarjeta lleva al listado ya filtrado y toda acción que cambia datos aparece en la bitácora.

## EP-10 · Migración del histórico

> **Reducido / retirado por la limpieza de alcance 2026-12-11 (X6).** Retirados el generador SQL, el cuadre, `migracion_controles` y la pestaña Cuadre. Los datos históricos ya cargados se conservan, de solo lectura.

- **Objetivo:** traer el histórico de QuickBooks (enero 2025 a octubre 2026, Excel v3) de solo lectura y cuadrado contra la fuente.
- **Prioridad:** Must.
- **Alcance:**
  - Facturas: 1,189 facturas con 3,404 líneas.
  - 6,694 egresos.
  - Clientes y contratos derivados.
  - Meses cerrados hasta septiembre 2026.
  - Reporte de cuadre.
- **Done cuando:** el reporte de cuadre muestra diferencia cero en conteos y montos, y ningún registro histórico se puede editar.

## EP-11 · Acceso y roles

> **Reducido / retirado por la limpieza de alcance 2026-12-11 (X9).** Los roles analista, aprobador, cierre y maestros se reemplazan por `admin`, `finanzas`, `operaciones`, `gerencia` y `consulta`. Solo `admin` reabre un mes.

- **Objetivo:** que cada persona entre con su usuario y solo haga lo que le corresponde según su rol.
- **Prioridad:** Must.
- **Alcance:**
  - Inicio y cierre de sesión.
  - Administración de usuarios con uno o varios roles.
  - Matriz de permisos aplicada en la pantalla y en el servidor.
- **Decisiones:**
  - D1: quien registra un egreso puede aprobarlo si tiene el rol de aprobador.
  - D2: solo el Responsable de cierre reabre meses.
- **Fuera de alcance:** el método técnico de inicio de sesión (lo define Architect).
- **Done cuando:** ninguna acción sensible se puede ejecutar sin el rol que corresponde, ni desde la pantalla ni llamando directo al servidor, y toda entrada de la bitácora tiene un usuario real.
- **Pendiente:** confirmar la lista final de roles y quién es el administrador del sistema.
