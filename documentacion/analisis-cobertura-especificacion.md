# Análisis de cobertura — Especificación Funcional vs. SiFi construido — 2026-12-11

> Autor: Architect · Insumo: «Sistema Financiero – Especificación Funcional» (ProductOwner, 2026-12-09, 23 págs.; **versión actualizada del 2026-12-11** que cierra 4 de las 6 decisiones abiertas) contrastada con el código (`src/`), las 12 migraciones (`supabase/migrations/`) y la documentación vigente.

## Resumen

- **Modo:** auditoría de cobertura funcional sobre un sistema existente (Vue 3 + Pinia + Supabase/Postgres con RPC `security definer`, RLS, trigger de mes cerrado y bitácora).
- **La arquitectura sirve.** El cambio de alcance es de **modelo de datos y de funcionalidad**, no de arquitectura: monolito modular, una vista por menú, RPC con validación en la base, lotes reversibles y cierre de mes encajan con la especificación.
- **Cambio de fondo:** la especificación convierte a SiFi en un sistema de **análisis de rentabilidad**, no de facturación. Todo dato se **imputa a un proyecto o contrato** antes de llegar a los reportes, y lo que no se reconoce queda en una **bandeja de pendientes**. Hoy SiFi factura y cobra horas, y la imputación es opcional y por factura completa.
- **Cobertura estimada por módulo:**

| # | Módulo de la especificación | Cobertura | Comentario |
|---|---|---|---|
| 0 | Catálogos maestros | 🟡 ~45 % | Existen todos los maestros, pero con otra estructura (servicios, categorías de egreso, personal sin historial, sin mapeos NinjaOne) |
| 1 | Ingresos (QuickBooks) | 🟢 ~70 % | Carga, deduplicación, notas de crédito, diferencias y reversión ya funcionan. Falta imputar **por línea** y la bandeja de pendientes |
| 2 | Proyectos y contratos | 🟠 ~30 % | Existen como maestros simples. Faltan categorías con presupuesto, estados nuevos, ficha de rentabilidad y alertas |
| 3 | Egresos | 🟡 ~40 % | Registro, aprobación, anulación y cierre funcionan. Falta el árbol de 3 niveles, la imputación obligatoria por categoría, el prorrateo, la distribución y la carga masiva |
| 4 | Horas (NinjaOne) | 🔴 ~10 % | Solo existe el registro manual de tickets. Falta todo el módulo de carga, reglas de asignación y costeo con vigencia |
| 5 | Reportes | 🟠 ~30 % | Hay 5 pestañas, pero no son los 5 reportes pedidos. Falta comparación, Excel/PDF, gráficos, drill-down y envío por correo |
| 6 | Administración | 🟡 ~55 % | Usuarios, roles, bitácora con antes/después y cierre funcionan. Los roles no coinciden; falta SSO/2FA y ocultar tarifas por rol |

---

## Parte 1 · Lo que NO está cubierto, agrupado y priorizado

Prioridad: **P0** bloquea a todo lo demás · **P1** núcleo de la especificación · **P2** completa el valor · **P3** requisitos no funcionales o fase posterior.

### Grupo A · Catálogos y mapeos (P0, base de todo)

| ID | Falta | Hoy en SiFi | Severidad |
|---|---|---|---|
| A1 | **Código de servicio con subcategoría de más de 2 letras** (`IN:NSu:LA`) | `servicios.codigo` exige `^[A-Z]{2}:[A-Z]{2}:(LA\|LI\|HW)$`: **rechaza NSu** | 🔴 Crítico: una factura real no se puede cargar |
| A2 | Servicios en 3 niveles con nombre de categoría y subcategoría (6 categorías, 27 subcategorías, 56 códigos) y **modalidad** (proyecto / contrato / otro) | `lineas_servicio` + `servicios` (código, nombre, unidad, precio ref.) sin tabla de subcategoría ni modalidad | 🟠 Alto |
| A3 | **Categorías de egreso en 3 niveles con ID** (categoría GAD → subcategoría SUB020 → concepto C057), 305 combinaciones válidas, marca «requiere imputación» y **carga del catálogo por CSV** | `categorias_gasto` de 2 niveles (categoría, subcategoría) con naturaleza (directo/general/no operativo) y grupo | 🟠 Alto |
| A4 | **Personal: costo hora registrado por Finanzas con fecha de vigencia** (historial; se aplica el vigente en la fecha de la hora; el sistema **no lo calcula**), usuario NinjaOne, rol | `tecnicos` **calcula** el costo con pago, cargas, otros y horas productivas: un solo costo, sin historial | 🟠 Alto |
| A5 | **Mapeos editables**: técnico NinjaOne → persona; categoría de ticket NinjaOne → categoría de servicio; organización NinjaOne → cliente | Existen alias de cliente (QBO) y alias de servicio (QBO). **No hay nada para NinjaOne** | 🟠 Alto |
| A6 | Cliente con razón social, nombre en QuickBooks y nombre en NinjaOne | Nombre + alias genéricos | 🟡 Medio |
| A7 | Proveedor con Tax ID y categoría habitual | Solo nombre | 🟡 Medio |
| A8 | Exportar cualquier catálogo a Excel | Solo los reportes exportan (CSV) | 🟢 Bajo |

### Grupo B · Proyectos y contratos como centros de costo (P0)

| ID | Falta | Hoy en SiFi | Severidad |
|---|---|---|---|
| B1 | **Proyecto con varias categorías de servicio, cada una con monto presupuestado**, presupuesto de costo por rubro y responsable | Proyecto con un presupuesto de venta y uno de costo | 🟠 Alto |
| B2 | Estados de proyecto **Propuesto → En ejecución → Cerrado → Anulado** | en_curso / suspendido / cerrado | 🟡 Medio |
| B3 | **Contrato con varios servicios**, valor anual, **fee mensual fijo** (pago recurrente cada mes), **horas referenciales** (solo informativas) y renovación automática | Contrato con **un solo servicio**, fee, bolsa de horas incluidas y tarifa extra | 🟠 Alto |
| B4 | Estados de contrato **Vigente → Por renovar → Vencido → Cancelado** | Sin estado (solo fechas) | 🟡 Medio |
| B5 | Códigos **PRJ-AAAA-NNN** y **CTR-AAAA-NNN** (se usan en NinjaOne) | PRY-1000+id y CTR-### | 🟠 Alto: es la llave con NinjaOne |
| B6 | **No aceptar egresos ni horas** en un proyecto cerrado o contrato vencido | No se valida | 🟡 Medio |
| B7 | **Ficha de rentabilidad**: facturado, egresos por rubro, horas, margen y avance contra presupuesto (acumulado y por mes) | Detalle básico del maestro | 🟠 Alto |
| B8 | Alerta de **renovación 60 días antes** del vencimiento. Las horas del contrato **no generan alertas**: la ficha muestra las horas invertidas de NinjaOne | Parámetro de alerta de 30 días; bolsas de horas con excedente por mes | 🟡 Medio |

### Grupo C · Horas desde NinjaOne (P1, el módulo que más falta)

| ID | Falta | Severidad |
|---|---|---|
| C1 | **Carga de CSV de NinjaOne** con plantilla de mapeo de columnas (tiempo en minutos, decimales o hh:mm) | 🔴 Crítico |
| C2 | **Reglas de asignación 1 a 6** (campo Proyecto/Contrato, asignación previa del ticket, cliente + vigencia, categoría del ticket, modalidad, pendiente), guardando la regla que decidió | 🔴 Crítico |
| C3 | **Bandeja «Pendientes de clasificar»** y «horas no imputadas»; asignación manual que se propaga a los demás registros del ticket, también en cargas futuras | 🔴 Crítico |
| C4 | **Modalidad remoto / presencial** y **facturable / interna** por registro; observación si una hora remota va a un proyecto | 🟠 Alto |
| C5 | Costo = horas × costo hora **vigente en la fecha**; externos con costo 0 (su costo entra por «Pago a Técnicos») | 🟠 Alto |
| C6 | Deduplicación por **ID de registro de tiempo** y solapamientos (misma persona con más de 24 h en un día) | 🟠 Alto |
| C7 | Reversión, reproceso del lote (respetando asignaciones manuales) y recálculo del mes abierto si cambia una tarifa | 🟡 Medio |
| C8 | **Ajustes del modelo `tickets`**: hoy un ticket = una fila (`codigo` único), máximo 12 h, y la regla `origen = 'proyecto' ⇔ proyecto_id` impide horas de NinjaOne en proyectos | 🔴 Crítico (bloquea C1) |

### Grupo D · Ingresos de QuickBooks (P1, completar lo existente)

| ID | Falta | Hoy en SiFi | Severidad |
|---|---|---|---|
| D1 | **Imputación por línea de factura** a proyecto o contrato (una factura se reparte entre varios) | Contrato o proyecto **en la cabecera** de la factura | 🔴 Crítico |
| D2 | **Reglas de asignación** de líneas: cliente + categoría del código, palabra clave («Monthly Fee»), período en la descripción; si hay varios candidatos, pedir elegir | No existe | 🟠 Alto |
| D3 | Lo no resuelto (cliente, código o imputación) va a **pendientes** y no llega a los reportes | Hoy se resuelve en el asistente o se rechaza la carga | 🟠 Alto |
| D4 | **Conciliación bloqueante** contra «Total for …» por cliente y contra «TOTAL» | Se calcula el neto, pero no bloquea por cliente | 🟡 Medio |
| D5 | Recarga por rango: **reemplazar completo** cada documento del rango (por Num) | Muestra diferencias y actualiza; avisa faltantes | 🟢 Bajo (casi cubierto) |
| D6 | Datos sugeridos desde la descripción: período de servicio, modalidad, horas facturadas, cliente final | No existe | 🟡 Medio |
| D7 | ~~Reconocer el ingreso de un contrato anual en 12 partes~~ **Ya no aplica (versión 2026-12-11):** el contrato se factura mes a mes y el ingreso del mes es la factura de ese mes | Así funciona hoy | ✅ Cubierto |
| D8 | Reasignar manualmente una línea a otro proyecto, contrato o servicio, con auditoría | No existe (lo importado es de solo lectura) | 🟠 Alto |
| D9 | Conservar el **CSV original** de cada lote | Solo se guarda el hash del archivo | 🟡 Medio |
| D10 | Vincular una nota de crédito a una factura o proyecto | La nota es un documento propio, sin vínculo | 🟢 Bajo |

### Grupo E · Egresos (P1–P2)

| ID | Falta | Hoy en SiFi | Severidad |
|---|---|---|---|
| E1 | Clasificar con **categoría + subcategoría + concepto** (solo combinaciones válidas) | Subcategoría de 2 niveles | 🟠 Alto (depende de A3) |
| E2 | **Imputación obligatoria** a proyecto o contrato si la categoría lo exige (GPR) | Opcional; se puede vincular a una línea de factura | 🟠 Alto |
| E3 | Cantidad, costo unitario, N.º de documento, **adjunto**, forma de pago y estado pagado | Monto, proveedor, descripción | 🟡 Medio |
| E4 | **Prorrateo** de un gasto anual en los meses que cubre | No existe | 🟡 Medio |
| E5 | **Distribución de un gasto entre varios proyectos por porcentaje** | Un egreso, un vínculo | 🟡 Medio |
| E6 | **Carga masiva de egresos** por plantilla CSV/Excel | El esquema la prevé (`lotes.tipo = 'egresos'`), pero no está construida | 🟡 Medio |
| E7 | **Mano de obra como egreso de solo lectura** en «Gastos de Proyectos», generada desde las horas, y planilla contada una sola vez con lo asignado aparte | Hoy la mano de obra se calcula en las vistas, no aparece como egreso | 🟠 Alto |
| E8 | Gastos personales y préstamos otorgados **fuera de lo operativo** | Existe la naturaleza «no operativo» | 🟢 Bajo (casi cubierto) |

### Grupo F · Reportes (P2)

| ID | Falta | Hoy en SiFi | Severidad |
|---|---|---|---|
| F1 | **Los 5 reportes pedidos**: 1 Facturación mensual · 2 Egresos por categoría · 3 Rentabilidad por proyecto y contrato · 4 Horas del personal por modalidad (utilización = horas registradas ÷ horas disponibles) · 5 Horas por cliente (horas invertidas por contrato; las referenciales solo informativas, sin exceso) | Resumen (estado de resultados), Servicio, Contratos, Productividad y Cuadre de migración | 🟠 Alto |
| F10 | **Estado de cobro** en Facturación mensual (cobrado, por cobrar, filtro por estado de cobro). **Decisión N1:** se marca a mano en Facturación | No existe. «Sales by Customer Detail» no trae pagos | 🟠 Alto |
| F11 | **Acción «Marcar como cobrada»** en Facturación, sobre facturas importadas: fecha de cobro obligatoria, deshacer con motivo, acción masiva para varias facturas, bitácora. Es la única edición permitida sobre una factura importada; una recarga del CSV **no la pisa**; se permite aunque el mes de la factura esté cerrado (no cambia montos). Las notas de crédito no se cobran | No existe | 🟠 Alto |
| F2 | Comparación contra **mes anterior y mismo mes del año previo** | No existe | 🟡 Medio |
| F3 | Exportar a **Excel y PDF** | Solo CSV | 🟡 Medio |
| F4 | **Gráficos** (barras apiladas, margen ordenado, remoto/presencial) y semáforo de margen | Solo tablas | 🟡 Medio |
| F5 | **Drill-down** de cualquier total al detalle | No existe | 🟡 Medio |
| F6 | Ranking de servicios por **suma de líneas**, con «facturas de origen» sin duplicar | El reporte por servicio ya suma líneas; falta la columna y el drill-down | 🟢 Bajo |
| F7 | **Tablero inicial** con 5 indicadores (facturación, egresos, margen, horas, top 5 clientes por horas) | Inicio muestra KPI y pendientes de otra naturaleza | 🟡 Medio |
| F8 | Marca **«preliminar»** en meses abiertos | No existe | 🟢 Bajo |
| F9 | Envío programado por correo tras el cierre | No existe | 🟢 Bajo (P3) |

### Grupo G · Administración, seguridad y no funcionales (P2–P3)

| ID | Falta | Hoy en SiFi | Severidad |
|---|---|---|---|
| G1 | **Roles de la especificación**: Administrador, Finanzas, Operaciones/Jefe de soporte, Gerencia, Consulta | analista, aprobador, cierre, maestros, gerencia, admin | 🟠 Alto |
| G2 | **Tarifas y salarios visibles solo para Administrador y Finanzas** (Consulta ve horas sin costos) | Todo usuario activo ve costos | 🟠 Alto (dato sensible) |
| G3 | Cierre solo cuando están cargados QuickBooks, NinjaOne y egresos | El cierre revisa bloqueos de otro tipo | 🟡 Medio |
| G4 | SSO corporativo y doble factor | Correo y contraseña de Supabase | 🟡 Medio (P3) |
| G5 | Moneda original + USD con tipo de cambio | Solo USD | 🟢 Bajo (P3) |
| G6 | Interfaz en español e inglés | Solo español | 🟢 Bajo (P3) |
| G7 | 10 000 filas en < 1 min; reportes en < 5 s; copias diarias y retención 7 años | No medido; depende del plan de Supabase | 🟢 Bajo (P3) |

---

## Parte 2 · Lo que sobra (fuera del alcance) — propuesta de eliminación

**No se eliminó nada todavía.** Se borran funciones, pantallas, tablas y datos de producción; requiere confirmación.

| # | Funcionalidad actual | Motivo en la especificación | Qué se elimina | Riesgo |
|---|---|---|---|---|
| X1 | **Emitir facturas en SiFi** (Nueva factura, borradores, editar, emitir, anular, lupa de servicio) | «Emisión de facturas: QuickBooks sigue siendo el sistema oficial» | `FacturaFormPanel`, `LineasFactura`, `BuscadorServicio`, RPC de emitir/guardar/anular, estados borrador/anulada | Contradice la decisión del 2026-12-08 («Nueva factura se mantiene para casos puntuales»). Facturas `origen='sistema'` existentes en producción |
| X2 | **Cobrar horas y bolsas de horas** (horas a demanda, bolsa de horas incluidas, tarifa extra, excedentes, vincular tickets a líneas de factura) | La facturación se hace en QuickBooks; el contrato es un fee mensual fijo y sus horas son **solo referenciales** (versión 2026-12-11) | `v_horas_a_demanda`, `v_bolsas_mes`, `excedentes_facturados`, `contratos.tarifa_extra`, vínculo `tickets.factura_linea_id`, bloque de horas del formulario de factura, pantalla «Bolsas de horas» | Las `horas_incluidas` pasan a ser «horas referenciales» (se conserva la columna, cambia el significado) |
| X3 | **Reglas de cobro de horas** (fracción, mínimo, tarifa por hora, ajuste por ticket, horas a cobrar) | La especificación solo costea horas; el monto lo define QuickBooks | Parámetros `fraccion`, `minimo`, `tarifa`; columna `ajuste`; cálculos de valor | Bajo |
| X4 | **Registro manual de horas** (Nuevo ticket) | Las horas llegan solo por CSV de NinjaOne; lo manual es la asignación de pendientes | `TicketFormPanel`, ruta `horas/nuevo` | Tickets manuales ya registrados |
| X5 | **Vínculo de egreso a una línea de factura** | El egreso se imputa a proyecto o contrato, no a una factura | `egresos.factura_linea_id` y su selector | Egresos ya vinculados (p. ej., el de la factura 3874) pasarían al proyecto/contrato de esa línea |
| X6 | **Migración del histórico** (EP-10: generador SQL, cuadre, `migracion_controles`, pestaña Cuadre) | No está en el alcance | `scripts/migracion`, pestaña Cuadre, tabla y vistas de controles | Datos `origen='historico'` ya cargados quedarían sin su cuadre |
| X7 | **Estado de resultados completo** (generales, no operativos, utilidad operativa) | «Nómina, contabilidad general e impuestos» fuera; la rentabilidad muestra margen de contribución | Pestaña Resumen tal como está (se reemplaza por los 5 reportes) | Bajo |
| X8 | **Unificación de clientes** (`unificado_en`) | La especificación usa tablas de equivalencia, no fusión | Flujo de unificar | Decidir: los alias ya cubren el caso |
| X10 | **Cálculo automático del costo hora** (pago + cargas + otros ÷ horas productivas) | Finanzas registra el costo hora con fecha de vigencia; «el sistema no lo calcula» (versión 2026-12-11) | Columnas `pago`, `cargas_pct`, `otros` y la vista `v_costo_hora` como fórmula | Se conserva **horas disponibles al mes** por persona: la necesita la utilización del reporte 4 |
| X9 | **Roles** aprobador / cierre / maestros / analista | Se reemplazan por los 5 roles de la especificación | Matriz de permisos y RLS por rol | Reasignar usuarios existentes |

**Se conserva** (encaja en la especificación): carga de QuickBooks y lotes reversibles, notas de crédito, alias de cliente y de servicio, proveedores, aprobación de egresos sobre un monto, anulación con motivo, cierre y reapertura con motivo, bitácora con antes/después, usuarios.

---

## Parte 3 · Orden propuesto para desarrollar

| Fase | Contenido | Por qué en este orden |
|---|---|---|
| **0 · Limpieza** | X1–X10 confirmados | Evita construir lo nuevo sobre lógica que se va a borrar |
| **1 · Cimientos (P0)** | A1–A5, B1–B5, G1 | Catálogos, proyectos/contratos y roles son la llave de todo lo importado |
| **2 · Imputación de ingresos (P1)** | D1–D3, D8 + bandeja de pendientes común | Reutiliza la carga de QuickBooks que ya funciona |
| **3 · Horas NinjaOne (P1)** | C8, C1–C7, E7 | Requiere personal con vigencia (A4), mapeos (A5) y códigos (B5) |
| **4 · Egresos (P1–P2)** | E1–E6 | Requiere el árbol de categorías (A3) |
| **5 · Reportes y ficha (P2)** | F1–F8, F10, F11, B7, B8, G2, G3 | Necesita los datos ya imputados |
| **6 · No funcionales (P3)** | G4–G7, F9, D9, A6–A8 | No bloquean el uso |

## Decisiones de la especificación (estado al 2026-12-11)

| # | Decisión | Estado | Impacto en este análisis |
|---|---|---|---|
| 1 | Reporte de QuickBooks y uso de Class/Projects | ✅ Cerrada: «Sales by Customer Detail»; cada línea se asigna por cliente + categoría del código | Confirma D1–D2 (imputación por línea) |
| 2 | Columnas del export de NinjaOne, remoto/presencial y campo Proyecto/Contrato | ⏳ **Abierta** (se revisará en NinjaOne) | Bloquea C1 y C4; C8 y las reglas C2–C3 se pueden construir antes con una plantilla de mapeo configurable |
| 3 | Costo hora | ✅ Cerrada: Finanzas lo registra por persona con fecha de vigencia; el sistema no lo calcula | Redefine A4; agrega X10 |
| 4 | Contratos y bolsa de horas | ✅ Cerrada: fee mensual fijo; horas referenciales sin alertas; se miden las horas invertidas | Redefine B3 y B8; D7 ya no aplica; amplía X2 (bolsas y excedentes) |
| 5 | Árbol de categorías de egreso | ✅ Cerrada: se mantiene como está (10 categorías, 305 combinaciones) | Confirma A3 y E1; las observaciones de calidad de datos se dejan como están |
| 6 | Prorrateo de gastos generales | ✅ Cerrada: no se prorratean ni se mezclan con proyectos o contratos | Confirma el margen de contribución; sin trabajo adicional |
| 7 | Plataforma (web propia o low-code) | ⏳ Abierta en el documento | **Recomendación: cerrarla.** SiFi ya es una aplicación web propia (Vue 3 + Supabase/PostgreSQL), que es la opción del documento; cambiar a low-code implicaría rehacer lo construido |
| N1 | Fuente del estado de cobro (cobrado / por cobrar) del reporte 1 | ✅ Cerrada (2026-12-11): **se marca en Facturación** con la acción «Marcar como cobrada» | Agrega F11; F10 deja de estar bloqueado |

## Fortalezas que se reutilizan

- Patrón RPC `security definer` + RLS + bitácora: sirve tal cual para las nuevas cargas y reasignaciones.
- Carga de QuickBooks (parser, deduplicación, diferencias, reversión, hash): es la plantilla para la carga de NinjaOne y la de egresos.
- Cierre con valores congelados: cubre la regla «los meses cerrados no se modifican» y «preliminar» en abiertos.
- Una vista por menú con carga bajo demanda: agregar los módulos nuevos no requiere reestructurar el front.
