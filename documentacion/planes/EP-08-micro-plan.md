# Micro-plan — EP-08 · Reportes de rentabilidad (HU-08.1 a HU-08.5)

> Autor: dev-planner · 2026-12-07
>
> Entradas:
> - Historias: [historias/EP-08-reportes.md](../historias/EP-08-reportes.md) (HU-08.1 a HU-08.5, Gherkin y CP).
> - Documentos: [00-onepage.md](../00-onepage.md) (reglas 1, 4, 6 y 9; fórmulas de utilidad; D6, D7, D10, D11, D12, D15 y D17), [01-epicas.md](../01-epicas.md) (EP-08: 5 pestañas, filtro y CSV), [02-arquitectura.md](../02-arquitectura.md) (A3, A6, A7, ruta `/reportes/:tab?` con pestañas como subcomponentes, `stores/reportes`, riesgo "Reportes calculados en vivo"), [03-modelo-datos.md](../03-modelo-datos.md) (valores `_cierre`, `v_tickets`/`v_egresos` con `coalesce(_cierre, vivo)`, H1 cliente efectivo, vistas de la 006 y la 007), matriz de permisos de [EP-11](../historias/EP-11-acceso-roles.md) (reportes y CSV: todos los roles).
> - Migraciones 001 a 007 (en especial `v_tickets`, `v_egresos`, `v_facturas` de la 001; `v_contratos` de la 002; `v_factura_lineas` de la 003; `v_egresos_listado` de la 004; `v_tickets_listado` y `v_bolsas_mes` de la 005/006; `v_periodos` y `v_resultado_mes` de la 006) y `humo_inicio.sql` como modelo de humo con fechas relativas.
> - Planes y código de EP-07 y EP-09: `servicios/inicio.ts` ya lee `v_resultado_mes`; `servicios/paginado.ts` (`leerTodasLasFilas`); `TablaDatos` con `claseFila`, `pie`, `sinOrden`, `filasAbribles` y la clase `stmt` (sin modo tarjetas); `app.css` ya trae `tr.key`, `tr.bold`, `tr.ind`, `tr.ctl` de `.itu-table.stmt`, `td.neg` y la rejilla `app-grid` con `w8`/`w6`/`w4`; `BarraFiltros` siempre muestra el buscador; `usePermisos` con `reportes.ver` y `reportes.descargar` para los 6 roles; `ReportesView.vue` es un placeholder (`EnConstruccion`); la ruta `reportes/:tab?` ya existe (lazy).
> - Prototipo: `pg_reportes` (líneas 1583-1660), `agg` (1109-1131), `x.ed` y `x.td` (1087-1101), `bolsas()` (1159-1164), `filt` (1047), `pcls` (1010-1016), estado inicial `rep` (667).
>
> Fecha de referencia de las HU: el periodo de ejemplo es 2026, Ene–Oct.

---

## Patrón arquitectónico detectado

**Monolito modular SPA (Vue 3 + Pinia + TypeScript) sobre Supabase/Postgres**, igual que EP-01 a EP-09, sin cambios:
- **EP-08 no escribe datos.** Es una pantalla de lectura con 4 pestañas (la 5.ª, "Cuadre de migración", es de EP-10). Lo nuevo en la BD son **vistas mensuales** (una fila por mes × dimensión). No hay RPC ni códigos de error nuevos.
- **Las cifras de dinero se calculan en SQL** sobre `v_tickets` y `v_egresos`, que ya resuelven lo congelado y lo vivo. El navegador **solo filtra el rango de meses, suma meses y divide para los porcentajes**, como ya hace `kpisAnio` de EP-09 sobre `v_resultado_mes`.

| Capa | Patrón establecido | Cómo se aplica a EP-08 |
|---|---|---|
| `supabase/migrations/` | Una migración por épica en `begin … commit`, cabecera con reversible/destructiva/dependencias/GATE 1. Vistas `security_invoker = true` con `where interno.usuario_activo()`; `revoke all … from anon, authenticated; grant select … to authenticated` | Migración 008 `20261206190000_reportes.sql`: **6 vistas** `v_reporte_*_mes`. Sin funciones, sin RPC, sin cambios de tablas |
| `supabase/rollback/*.down.sql` | Fuera de `migrations/`, no borra datos | Quita las 6 vistas |
| `supabase/tests/humo_*.sql` | Semilla con `sifi.migracion = on`, `resultados`, `pg_temp.probar/afirmar`, usuarios por uuid, **fechas relativas** con `pg_temp.hoy/mes/ym/dia`, resumen "N de N ✅" | `humo_reportes.sql`: cuadre de cada vista contra `v_resultado_mes`, congelado al cerrar (D6, D7, D17), D10, D11, D12, permisos |
| `src/dominio/` | TS puro, textos del prototipo, interfaces estructurales mínimas, dinero con `redondear2` (A6) | Subcarpeta nueva `dominio/reportes/` (precedente: `dominio/carga/` previsto en 02-arquitectura) |
| `src/dominio/errores.ts` | `CodigoNegocio` + `traducirError` | **Sin cambios** (errores de lectura: `traducirError` genérico) |
| `src/servicios/` | Funciones finas sobre vista, `if (error) throw error`; listados grandes con `leerTodasLasFilas` ordenando por clave única | `servicios/reportes.ts`: 7 lecturas con filtro de rango `gte/lte` sobre `mes` |
| `src/stores/` | Setup-store con `estado`, `error`, `cargar(forzar)` | `stores/reportes.ts` (nombre fijado en 02-arquitectura): filtros del periodo + datos por pestaña con caché por rango |
| `src/views/` | `EncabezadoPantalla` + secciones `itu-card app-sec` + `TablaDatos`; acciones ocultas con `usePermisos().puede(...)`; avisos con `useAvisosStore().mostrar()`; errores en `itu-note--error` | `ReportesView` real + 4 subcomponentes de pestaña en `views/reportes/pestanas/` (la ruta `reportes/:tab?` ya existe) |
| Pruebas | Vitest + `supabaseFalso` + `enrutadorFalso` + `montarX.ts` + `interaccion.ts` | Nuevo `__tests__/apoyo/montarReportes.ts` |

### Cómo se respetan los valores congelados (verificado en `v_resultado_mes`)

`v_resultado_mes` **no mira `periodos`**: suma `v_tickets.costo` y `v_egresos.monto` por `v_egresos.naturaleza`. Esas dos vistas hacen `coalesce(_cierre, vivo)` fila por fila:
- `v_tickets`: `horas_cobrar`, `tarifa`, `costo_hora`, `valor` y `costo` salen de `horas_cobrar_cierre`, `tarifa_cierre` y `costo_hora_cierre` si existen (D7).
- `v_egresos`: `naturaleza` y `grupo` salen de `naturaleza_cierre` y `grupo_cierre` si existen (D6).
- `cerrar_mes` llena los `_cierre` de **todo** el mes antes de cerrarlo y `reabrir_mes` los vacía (D12). Por eso "tiene `_cierre`" equivale a "mes cerrado".
- Los ingresos salen de `factura_lineas.subtotal` de facturas `emitida` por `facturas.mes`. En un mes cerrado no cambian: el trigger `exigir_mes_abierto` lo impide, y D10/D15 cuentan en el mes de la factura.

**Regla para la 008:** toda vista nueva lee montos, horas a cobrar, tarifa, costo y naturaleza **solo** de `v_tickets`, `v_egresos`, `v_facturas`/`factura_lineas` y `v_bolsas_mes`. **Nunca** de `categorias_gasto.naturaleza`, `v_costo_hora`, `parametros` ni `contratos.tarifa_extra`. Así cada mes cerrado usa lo congelado y cada mes abierto lo vigente, igual que `v_resultado_mes`, y el humo prueba que cuadran.

**Lo que sigue en vivo aunque el mes esté cerrado** (aceptado en decisiones previas o propio de un indicador; va a 03-modelo-datos):
- **El vínculo de un egreso (D11):** puede mover un costo directo de "Sin línea" a una línea, código, segmento, contrato o cliente en un mes cerrado. El estado de resultados no cambia.
- **El cliente efectivo (H1):** al unificar clientes, el historial se agrupa en el destino.
- **`horas_incluidas` del contrato (D17):** afecta el consumo de la bolsa y el excedente en horas. El monto ya usa la tarifa congelada.
- **El nombre de la categoría** (`categorias_gasto.categoria`): D6 congela la naturaleza y el grupo, no el nombre.
- **Horas productivas y costo hora del técnico**, solo en "Horas disponibles" y "Capacidad no asignada". Son indicadores que no se restan.

### Qué ya existe y se reutiliza (no se crea de nuevo)
- **`v_resultado_mes`** (006): estado de resultados y tendencia (ingresos, directos, mano de obra, generales, no operativos y utilidades por mes).
- **`v_bolsas_mes`** (005, reemplazada en la 006 por D17): excedentes por contrato y mes. Garantiza CP-08.3.1 por construcción.
- **`v_contratos`** (002, `useContratosStore`): lista de contratos con fee, horas incluidas, vigencia y cliente efectivo (`cliente_nombre`).
- **`v_costo_hora`** (001, `useTecnicosStore`): lista de técnicos con tipo, puesto, horas productivas y costo hora.
- **`v_periodos`** (`usePeriodosStore`): años disponibles. **`useParametrosStore().hoy`**: año y mes por defecto (A7).
- `TablaDatos`, `TarjetasKpi`, `EncabezadoPantalla`, `BarraFiltros`, `EtiquetaEstado` (con `tono`), `formatoMoneda`, `formatoMonedaEntera`, `formatoHoras`, `formatoPorcentaje` (ya da `'50.0%'` y `'—'` sin base), `redondear2`, `nombreMes`, `etiquetaMes`, `LINEAS_CORTAS`, `SEGMENTO_FACTURA`, `TIPO_CLIENTE`, `NATURALEZA`.

### Gráficos
**El prototipo no tiene gráficos en Reportes:** las 4 pestañas son tarjetas KPI y tablas (el ícono `chart` es solo del menú). **No se agrega ninguna dependencia** y no hay desvío. Si más adelante se pide un gráfico (por ejemplo, la tendencia), se haría con SVG en línea en un componente propio, sin librerías (ver sugerencias).

### CSV sin dependencias
El CSV se genera en el navegador: un `Blob` UTF-8 con BOM y una descarga con `<a download>`. **No hace falta SheetJS** (A13 lo prevé solo para leer archivos en EP-04).

---

## Desviación de arquitectura

- **¿Se necesita desviarse? NO.** La 008 solo crea vistas: no cambia tablas, `check`, triggers ni el modelo de datos, y no introduce un patrón nuevo. **No dispara GATE 1.**

Decisiones de diseño que encajan en el patrón, pero conviene ver (no bloquean):
1. **Vistas mensuales sin parámetro, en lugar de "funciones de reporte con parámetros de periodo"** (02-arquitectura, línea 190). El código construido no tiene ninguna función de lectura con parámetros: todas las lecturas son vistas sin parámetro (A3), y `v_resultado_mes` ya es "una fila por mes". Las funciones serían un patrón nuevo, más difícil de probar y de paginar. El rango se filtra con `gte/lte` sobre `mes`, que es columna de agrupación: Postgres empuja el filtro hasta los índices `*_mes_idx`. Se actualiza la línea 190 de 02-arquitectura.
2. **El navegador suma meses y calcula porcentajes.** 03-modelo-datos dice "no calcular márgenes en el navegador: leerlos de las vistas". Aquí la base entrega montos, costos y utilidad **por mes**, y el dominio solo suma con `redondear2` y divide para los porcentajes del rango. Es lo mismo que ya hace `kpisAnio` (EP-09). Si se prefiriera el cálculo en SQL, habría que usar funciones con parámetros (punto 1).
3. **Las líneas de servicio se derivan de la vista por código** (`left(servicio_codigo, 2)`) en el dominio, en lugar de crear otra vista. Así la suma por línea es igual al total **por construcción** (CP-08.1.3). Los costos directos sin código caen en "Sin línea asignada".
4. **Subcarpeta `src/dominio/reportes/`** con un archivo por pestaña. El dominio de esta épica es grande (≈30 funciones) y un solo archivo pasaría de 800 líneas.
5. **Una sola definición de tabla para la pantalla y el CSV** (`TablaReporte` del dominio): cada columna trae su texto de pantalla y su valor de CSV. HU-08.5 Esc. 2 ("con los datos de la pantalla") se cumple por construcción.

---

## Preguntas para Gianmarco (decisiones de negocio no resueltas en la documentación)

1. **Contratos con un rango de varios meses: horas incluidas y consumo de la bolsa.** El prototipo usa `horas incluidas = horas del contrato × meses del rango` y `consumo = mín(invertidas, incluidas)`. Pero los excedentes se calculan mes a mes (la nota de la pestaña lo dice, y CP-08.3.1 pide que coincidan con "Bolsas de horas"). Con eso, consumo + excedente puede no dar las horas invertidas. Ejemplo: un mes con 12 h y otro con 6 h, sobre una bolsa de 10 h, muestra consumo 18 y excedente 2, aunque solo se invirtieron 18 h. Además, el prototipo cuenta los meses en que el contrato aún no empezaba o ya había vencido.
   - (A) Como el prototipo.
   - **(B) Recomendada:** `horas incluidas = horas del contrato × meses del rango dentro de la vigencia del contrato`; `consumo de bolsa = Σ mensual de mín(consumidas, incluidas)` (= invertidas − excedentes); `% uso = invertidas / incluidas`. Así consumo + excedentes = invertidas, y el excedente es el mismo de "Bolsas de horas". La vista entrega `consumo_bolsa` por mes y el dominio suma.
2. **Formato de los números en el CSV** (CP-08.5.2: "abrir en Excel, mismas filas y totales"). ¿En qué configuración regional abre Excel el equipo?
   - (A) Los textos exactos de la pantalla (`$1,234.56`, `50.0%`). Excel en inglés los convierte en número; en español quedan como texto.
   - **(B) Recomendada (Excel en inglés de EE. UU.):** montos y horas como número sin formato (`1234.56`, punto decimal, sin `$` ni separador de miles), porcentajes como en pantalla (`50.0%`) y `—` como en pantalla. Separador `,`, UTF-8 con BOM y fin de línea CRLF. Excel suma las columnas sin convertir nada.
   - (C) Excel en español: separador `;` y coma decimal (`1234,56`).

### Decisiones que toma el plan (avísame si no estás de acuerdo; no bloquean)
- **4 pestañas:** Resumen, Por servicio, Contratos y Productividad. **"Cuadre de migración" queda para EP-10** (HU-10.2): el chip no se muestra hasta entonces, y `/reportes/cuadre` (o cualquier pestaña desconocida) redirige a `/reportes/resumen` con `router.replace`.
- **Periodo por defecto:** el año de `fecha_hoy()`, de Ene al mes en curso. Para un año anterior, de Ene a Dic. **Años disponibles:** los de `v_periodos`, del más reciente al más antiguo. Siempre dentro de un año, como el prototipo.
- **Rango invertido:** si "Mes desde" queda después de "Mes hasta", el otro selector se mueve al mismo mes. Nunca hay un rango vacío.
- **El periodo vive en el store** y se conserva al cambiar de pestaña (Esc. 1: "todas las pestañas se recalculan"). La pestaña vive en la ruta (`/reportes/:tab`). El periodo no va en la URL (ver sugerencias).
- **Filas que se muestran:**
  - **Por línea:** las 6 líneas del catálogo más "Sin línea asignada", siempre (como el prototipo).
  - **Por segmento:** "Recurrente (anual)", "Proyecto", "A demanda" y "Sin segmento", siempre.
  - **Por código:** los códigos con algún movimiento en el rango.
  - **Contratos:** los vigentes en algún mes del rango o con movimientos en el rango.
  - **Técnicos:** los activos, más los inactivos con horas en el rango.
  - **Clientes:** los que tienen movimientos en el rango, agrupados por cliente efectivo (H1).
- **Segmento de un costo directo:** si está vinculado a una línea, el de su factura; si está vinculado a un contrato, Recurrente; a un proyecto, Proyecto. Si no tiene vínculo, o tiene solo cliente, "Sin segmento". Es el mismo criterio de `v_egresos_listado.segmento`.
- **"Egresos por categoría y subcategoría"** agrupa por categoría, subcategoría y **naturaleza efectiva**. Si una subcategoría se reclasificó (D6) y el rango cruza meses cerrados y abiertos, aparece en dos filas, una por naturaleza. Es lo correcto: el total por naturaleza cuadra con el estado de resultados.
- **El estado de resultados incluye la fila de control** "Control: egresos sin naturaleza (debe ser $0)", como el prototipo. Se calcula como `total aprobado − directos − generales − no operativos` y muestra "Cuadra" o "Diferencia". En la BD siempre es 0, porque `naturaleza` es `not null`.
- **Se incluye "Capacidad no asignada"**, como el prototipo, aunque la HU no la pide: la tarjeta del Resumen y la columna de Productividad. Usa las horas productivas y el costo hora **vigentes** (es un indicador que no se resta).
- **Notas fijas del prototipo que dependen de los datos de la migración:**
  - `'Octubre 2026 viene incompleto en la fuente de QuickBooks.'`: si el año es 2026 y "Mes hasta" ≥ Oct.
  - `'Solo hay horas registradas desde Nov 2026: la utilización de meses anteriores no es representativa.'`: en Productividad.
  - Van como constantes del dominio (`MES_FUENTE_INCOMPLETA = '2026-10'`) y se pueden quitar sin tocar nada más.
- **"Utilidad negativa destacada" (HU-08.2 Esc. 1, CP-08.4.3)** = la celda con la clase `neg`, como el prototipo, no la fila entera.
- **Cómo queda el CSV:**
  - Todas las filas, aunque la tabla esté paginada.
  - El **orden por defecto** de cada tabla. El orden que el usuario eligió en el encabezado es estado interno de `TablaDatos` y no se exporta.
  - Un bloque por tabla de la pestaña: fila de título, encabezados, filas y fila de total, separados por una línea vacía.
  - Las tarjetas KPI no van: sus cifras ya están en las tablas.
- **Nombre del archivo:** `reporte_<pestaña>_<YYYY-MM>_<YYYY-MM>.csv` (por ejemplo `reporte_resumen_2026-01_2026-10.csv`). Aviso: `'CSV generado: reporte_resumen_2026-01_2026-10.csv'`, como el prototipo.
- **El botón "Descargar CSV" se oculta sin `reportes.descargar`.** Hoy lo tienen los 6 roles, pero se respeta la matriz.
- **Sin gráficos** (el prototipo no tiene).

---

## GATE 1 · Decisiones de Gianmarco

Tomadas el 2026-12-07. Quedan registradas como **D20** y **D21** en [00-onepage.md](../00-onepage.md) y en [03-modelo-datos.md](../03-modelo-datos.md).

1. **D20 · Opción B (contratos en rango de varios meses).** Horas incluidas = horas del contrato × meses del rango **dentro de la vigencia** del contrato; consumo de la bolsa = Σ mensual de mín(consumidas, incluidas) (= invertidas − excedentes); % uso = invertidas / incluidas. La vista `v_reporte_contratos_mes` entrega por mes `horas_incluidas`, `consumo_bolsa` y `en_vigencia` (el mes cae dentro de la vigencia), y el dominio suma. Esto cierra la pregunta 1.
2. **D21 · Opción B (CSV para Excel en inglés de EE. UU.).** Montos y horas como número sin formato (`1234.56`, punto decimal, sin `$` ni separador de miles); porcentajes (`50.0%`) y `—` como en pantalla. Separador `,`, UTF-8 con BOM y fin de línea CRLF. Solo afecta al front (chunks B y D). Esto cierra la pregunta 2.

---

## Alcance frente a otras épicas

| Tema | Épica dueña | Qué entra en EP-08 | Qué NO entra |
|---|---|---|---|
| Cuadre de migración (pestaña) | EP-10 (HU-10.2) | La lista de pestañas se define en el dominio para poder agregarla | La pestaña, `v_cuadre_migracion` y el chip |
| Estado de resultados por mes | EP-07 (`v_resultado_mes`) | Se reutiliza tal cual | Cambiar sus fórmulas |
| Bolsas y excedentes | EP-03 / EP-07 (`v_bolsas_mes`, D17) | Se reutiliza dentro de `v_reporte_contratos_mes` | Congelar `horas_incluidas` |
| KPI del año en Inicio | EP-09 | — | Unificar con el Resumen |
| `_cierre` de los meses migrados | EP-10 | Hallazgo H-R1 (los reportes de un mes cerrado dependen de que estén cargados) | La carga |

---

## Diseño SQL — Migración 008

Archivo: `supabase/migrations/20261206190000_reportes.sql`.
- **Reversible: SÍ**, con `supabase/rollback/20261206190000_reportes.down.sql`.
- **Destructiva: NO.** Solo crea vistas.
- **Dependencias:** 001 a 007. Usa `facturas`, `factura_lineas`, `servicios`, `clientes`, `contratos`, `interno.usuario_activo`, `v_tickets`, `v_egresos`, `v_facturas` (001) y `v_bolsas_mes` (005/006). No usa `parametros`, `v_costo_hora` ni `categorias_gasto.naturaleza` (regla de congelado).
- Cabecera: "GATE 1 sin desviación: no se tocan tablas, checks ni triggers. Solo vistas de lectura" y la regla de congelado.

### Vistas (`security_invoker = true`; `where interno.usuario_activo()` en el `select` final; `revoke all … from anon, authenticated; grant select … to authenticated`)

Convenciones comunes:
- Una fila por `mes` × dimensión, **solo con movimientos** (sin ceros de relleno).
- Cada vista arma un `union all` de las fuentes (ingresos, tickets y egresos) y después hace `group by mes, dimensión`, sin subconsultas por fila.
- Montos con `round(sum(…), 2)` y `coalesce(…, 0)`. Horas con `round(sum(…), 2)`.
- Fuentes y filtros: ingresos = facturas `estado = 'emitida'`, por `facturas.mes`; egresos = `v_egresos` con `estado = 'aprobado'` (las devoluciones restan, porque el monto ya es negativo), por `egresos.mes`; tickets = todos los de `v_tickets` (facturados o no), por `tickets.mes`, igual que `v_resultado_mes`.

**`v_reporte_servicios_mes`** — por mes y código de servicio (base de "Por código" y, en el dominio, de "Por línea").

| Columna | Cálculo |
|---|---|
| `mes` | date |
| `servicio_codigo` | Código de la línea de factura / del ticket / de la línea vinculada al egreso. **Nulo** para costos directos sin vínculo a línea (incluye los vinculados solo a contrato, proyecto o cliente) |
| `servicio_nombre` | `servicios.nombre` (`left join`; nulo si el código es nulo) |
| `linea` | `left(servicio_codigo, 2)` (nulo si el código es nulo) |
| `ingresos` | Σ `factura_lineas.subtotal` de facturas emitidas |
| `mano_obra`, `horas_invertidas`, `horas_cobrar`, `tickets` | Σ `v_tickets.costo`, Σ `horas`, Σ `horas_cobrar`, `count(*)` |
| `valor_tarifa` | Σ `v_tickets.valor` (referencial) |
| `costo_directo` | Σ `v_egresos.monto` con `naturaleza = 'directo'`, por el código de `factura_lineas` vinculada (`left join`) |

**`v_reporte_segmentos_mes`** — por mes y segmento (`recurrente`, `proyecto`, `a_demanda` o nulo).
- Ingresos: `facturas.segmento`.
- Tickets: `case when contrato_id … 'recurrente' when proyecto_id … 'proyecto' else 'a_demanda'`, como `v_tickets_listado.segmento`.
- Directos: el segmento de la factura de la línea vinculada; si no, `contrato_id` → `recurrente` y `proyecto_id` → `proyecto`; si no, **nulo**. Es el mismo `case` de `v_egresos_listado.segmento`.
- Columnas: `mes`, `segmento`, `ingresos`, `mano_obra`, `costo_directo`, `horas_invertidas`, `horas_cobrar`, `tickets`.

**`v_reporte_categorias_mes`** — por mes, categoría, subcategoría y naturaleza efectiva.
- `mes`, `categoria`, `subcategoria`, `naturaleza`, `grupo` (de `v_egresos`: congelados o vivos), `monto` (Σ, aprobados), `registros` (`count(*)`).
- Sirve para "Egresos por categoría y subcategoría", para los generales por categoría del estado de resultados y para la identidad de egresos.

**`v_reporte_contratos_mes`** — por mes y contrato (solo filas con algo).

| Columna | Cálculo |
|---|---|
| `mes`, `contrato_id`, `contrato_codigo` | |
| `facturado` | Σ `v_facturas.total` de facturas emitidas con `contrato_id` |
| `horas_invertidas`, `tickets`, `mano_obra` | De `v_tickets` con `contrato_id` |
| `licencias` | Σ directos aprobados con `grupo = 'licencias'` cuyo contrato es `coalesce(egresos.contrato_id, facturas.contrato_id de la línea vinculada)` |
| `otros_directos` | Ídem, el resto de los directos (`grupo <> 'licencias'`) |
| `horas_incluidas` | `v_bolsas_mes.incluidas` (nulo si el contrato no tiene bolsa) |
| `consumo_bolsa` | `least(v_bolsas_mes.consumidas, v_bolsas_mes.incluidas)` (nulo sin bolsa). Sirve para la opción B de la pregunta 1 |
| `excedente_horas`, `excedente_monto` | `v_bolsas_mes.excedente` y `monto` (0 sin bolsa) |
| `excedente_por_facturar` | `monto` si `not facturado`, si no 0 |

**`v_reporte_tecnicos_mes`** — por mes y técnico: `mes`, `tecnico_id`, `horas_invertidas`, `horas_cobrar`, `tickets`, `mano_obra` (Σ `costo`), `valor_tarifa` (Σ `valor`). Las horas disponibles y la capacidad se calculan en el dominio con `v_costo_hora` (vigente).

**`v_reporte_clientes_mes`** — por mes y **cliente efectivo** (H1).
- `mes`, `cliente_efectivo_id`, `cliente_efectivo_nombre`, `cliente_tipo` (el `tipo` del cliente efectivo).
- `ingresos`: Σ `v_facturas.total` de facturas emitidas por `cliente_efectivo_id`.
- `costo_directo`: Σ directos aprobados por el cliente efectivo de `v_egresos.cliente_vinculo_id`. Los directos sin cliente no cuentan, como el prototipo.
- `mano_obra`, `horas`, `tickets`: de `v_tickets` por el cliente efectivo del ticket.

### Permisos
- `revoke all on public.v_reporte_servicios_mes, … (las 6) from anon, authenticated; grant select on … to authenticated;`
- Sin funciones nuevas: no hay `search_path` que probar.

### Rollback `supabase/rollback/20261206190000_reportes.down.sql`
- En `begin … commit`: `drop view if exists` de las 6 vistas.
- **No destructivo:** no toca filas.
- Se prueba que la 008 se reaplica limpia.

### Documentación
- `documentacion/03-modelo-datos.md`:
  - Cabecera: entregable 008 y conteo de `humo_reportes.sql`.
  - Sección "Migración 008 · Reportes (EP-08)": SQL, reversible, destructiva, dependencias y GATE 1 sin desviación.
  - Tabla "Vistas de la migración 008".
  - Línea 152: los reportes llegaron con la 008.
  - Hallazgos H-R1 a H-R3 (abajo), con la lista de "lo que sigue en vivo".
  - Pruebas: `humo_reportes.sql` y la regresión de los siete humos anteriores.
- `documentacion/02-arquitectura.md`, línea 190: "Funciones de reporte con parámetros de periodo" → "Vistas `v_reporte_*_mes` (una fila por mes × dimensión, filtradas por rango desde el front)".

### Códigos de error
Ninguno nuevo. Los errores de lectura se muestran con `traducirError` (red, permisos).

---

## Contrato front ↔ BD (para que B, C y D avancen en paralelo)

```ts
// servicios/reportes.ts
interface RangoMeses { desde: string; hasta: string }        // 'YYYY-MM-01' ambos, inclusive

interface FilaResultadoRango {                                // v_resultado_mes (006), todas las columnas
  mes: string; ingresos: number; costo_directo: number; mano_obra: number; generales: number
  no_operativo: number; utilidad_bruta: number; generales_netos: number; utilidad_operativa: number; resultado: number
}
interface FilaServicioMes {
  mes: string; servicio_codigo: string | null; servicio_nombre: string | null; linea: string | null
  ingresos: number; mano_obra: number; costo_directo: number
  horas_invertidas: number; horas_cobrar: number; tickets: number; valor_tarifa: number
}
interface FilaSegmentoMes {
  mes: string; segmento: 'recurrente' | 'proyecto' | 'a_demanda' | null
  ingresos: number; mano_obra: number; costo_directo: number; horas_invertidas: number; horas_cobrar: number; tickets: number
}
interface FilaCategoriaMes {
  mes: string; categoria: string; subcategoria: string
  naturaleza: 'directo' | 'general' | 'no_operativo'; grupo: string | null; monto: number; registros: number
}
interface FilaContratoMes {
  mes: string; contrato_id: number; contrato_codigo: string
  facturado: number; horas_invertidas: number; tickets: number; mano_obra: number
  licencias: number; otros_directos: number
  horas_incluidas: number | null; consumo_bolsa: number | null
  excedente_horas: number; excedente_monto: number; excedente_por_facturar: number
  en_vigencia: boolean                                        // GATE 1 · D20: el mes cae dentro de la vigencia del contrato
}
interface FilaTecnicoMes {
  mes: string; tecnico_id: number; horas_invertidas: number; horas_cobrar: number
  tickets: number; mano_obra: number; valor_tarifa: number
}
interface FilaClienteMes {
  mes: string; cliente_efectivo_id: number; cliente_efectivo_nombre: string; cliente_tipo: string | null
  ingresos: number; costo_directo: number; mano_obra: number; horas: number; tickets: number
}

listarResultadoRango(r): Promise<FilaResultadoRango[]>  // from('v_resultado_mes').select('*').gte('mes', r.desde).lte('mes', r.hasta).order('mes')
listarServiciosMes(r): Promise<FilaServicioMes[]>      // leerTodasLasFilas; .gte/.lte; .order('mes').order('servicio_codigo', { nullsFirst: true }).range()
listarSegmentosMes(r): Promise<FilaSegmentoMes[]>      // ≤ 48 filas al año; .order('mes').order('segmento', { nullsFirst: true })
listarCategoriasMes(r): Promise<FilaCategoriaMes[]>    // leerTodasLasFilas; .order('mes').order('subcategoria').order('naturaleza')
listarContratosMes(r): Promise<FilaContratoMes[]>      // leerTodasLasFilas; .order('mes').order('contrato_id')
listarTecnicosMes(r): Promise<FilaTecnicoMes[]>        // leerTodasLasFilas; .order('mes').order('tecnico_id')
listarClientesMes(r): Promise<FilaClienteMes[]>        // leerTodasLasFilas; .order('mes').order('cliente_efectivo_id')
```

Los maestros se leen con los stores existentes: `useContratosStore().filas` (`FilaContrato` de `v_contratos`) y `useTecnicosStore().filas` (`FilaTecnico` de `v_costo_hora`).

---

## Archivos a crear/modificar

### Chunk A — Base de datos y documentación (independiente del front)
- `supabase/migrations/20261206190000_reportes.sql` — **crear** — las 6 vistas y sus permisos.
- `supabase/rollback/20261206190000_reportes.down.sql` — **crear**. **Nunca** en `migrations/`.
- `supabase/tests/humo_reportes.sql` — **crear** — casos del plan de pruebas, con la estructura de `humo_inicio.sql` (copiar `pg_temp.hoy/mes/ym/dia`, `probar` y `afirmar`).
- `documentacion/03-modelo-datos.md` y `documentacion/02-arquitectura.md` — **modificar** — sección "Documentación".
- **No toca** los humos existentes. Si alguno falla con la 008, se corrige la 008.

### Chunk B — Dominio puro (TS sin Vue ni Supabase), carpeta `src/dominio/reportes/`

Tipos estructurales mínimos (subconjuntos de las `Fila*` del contrato, sin importar `servicios/`). Toda suma de dinero pasa por `redondear2`; los porcentajes usan `formatoPorcentaje` (`'—'` sin base).

**`tabla.ts`** — **crear**:
- `ColumnaReporte<T>`, estructuralmente compatible con `Columna<T>` de `components/datos/tipos.ts`: `clave`, `etiqueta`, `numerica?`, `valor(fila)` = texto de pantalla, `orden?`, `clase?`, `sinOrden?`, **más** `csv?(fila): string | number`. Si falta `csv`, se usa `valor`.
- `TablaReporte<T> { id, titulo, columnas, filas, clave(fila), pie?: { pantalla: string[]; csv: (string | number)[] }, claseFila?, clase?, tamanoPagina, vacio, nota? }`.
- Ayudas: `colMoneda`, `colHoras`, `colPct(a, b)`, `colPorHora(monto, horas)` (`'—'` sin horas) y `colEntero`.

**`periodo.ts`** — **crear**:
- `PESTANAS = [['resumen', 'Resumen'], ['servicio', 'Por servicio'], ['contratos', 'Contratos'], ['productividad', 'Productividad']] as const`, `type Pestana` y `esPestana(x)`.
- `MESES_OPCIONES` (`{ valor: '01', texto: 'Ene' }` … `'Dic'`).
- `periodoInicial(hoy)` → `{ anio: '2026', desde: '01', hasta: '12' (si hoy es dic) }`. Para un año anterior al de hoy, `hasta = '12'`.
- `aniosDisponibles(meses, hoy)` → años de `v_periodos` del más reciente al más antiguo; siempre incluye el de hoy.
- `ajustarRango(desde, hasta, cambiado: 'desde' | 'hasta')`.
- `rangoDe(anio, desde, hasta)` → `{ desde: '2026-01-01', hasta: '2026-10-01', ym1: '2026-01', ym2: '2026-10', meses: 10 }`.
- `textoPeriodo(r)` → `'Ene 2026 – Oct 2026'` (raya `–`).
- `SUBTITULO_REPORTES = 'Salen de lo registrado: facturas emitidas por fecha de factura y egresos aprobados por fecha de pago'` y `subtituloReportes(r)` → `SUBTITULO_REPORTES + ' · ' + textoPeriodo(r)`.
- `aviso2025(anio, pestana)` → `{ titulo: 'En 2025 casi todo figura como «IT Services» (A demanda).', detalle: 'La clasificación por segmento solo es comparable desde 2026.' } | null` (solo en Resumen con 2025).
- `MES_FUENTE_INCOMPLETA = '2026-10'` y `notaFuente(r)` → `'Octubre 2026 viene incompleto en la fuente de QuickBooks.' | null`.
- `nombreArchivoCsv(pestana, r)` → `'reporte_resumen_2026-01_2026-10.csv'`; `avisoCsv(nombre)` → `'CSV generado: ' + nombre`.
- `mesesDeVigencia(inicio, fin, r)` → meses del rango dentro de la vigencia (pregunta 1, opción B).

**`sumas.ts`** — **crear** — `sumarPor<T, K>(filas, clave, campos)` → `Map<K, Record<campo, number>>` con `redondear2`; `sumarCampos(filas, campos)`.

**`resumen.ts`** — **crear**:
- `totalesRango(resultados)` → `{ ing, dir, mo, gen, noop, ub, gn, uo, res }` (suma de `v_resultado_mes`).
- `kpisResumen(t)` → las 5 tarjetas de `pg_reportes`:
  - `ingresos` (nota `'facturas emitidas'`);
  - `utilidad bruta` (`'margen X%'`);
  - `gastos generales netos` (`'X% del ingreso'`);
  - `utilidad operativa` (`'margen X%'`, `clave: true`);
  - `resultado final` (`'después de $N no operativos'`).
  - Valores con `formatoMonedaEntera`.
- `estadoResultados(t, categorias)` → `TablaReporte` con `clase: 'stmt'`, `sinOrden`, sin paginar y columnas Concepto / Monto / % del ingreso. Filas, en este orden:
  - `Ingresos` (`bold`), `− Costos directos`, `− Mano de obra` y `= Utilidad bruta` (`bold`).
  - `− {categoría}` por cada categoría con generales (`ind`, de mayor a menor monto).
  - `+ Planilla reclasificada a mano de obra` (= `mo`, `ind`), `= Gastos generales netos` (`bold`) y `= UTILIDAD OPERATIVA` (`key bold`).
  - `− Partidas no operativas`, `= Resultado` (`bold`) y `Control: egresos sin naturaleza (debe ser $0)` (`ctl`, con "Cuadra"/"Diferencia" en la tercera columna).
  - Los conceptos que restan llevan el monto en negativo. El % es `formatoPorcentaje(monto, ing)`. La clase de cada fila sale de `claseFila`.
- `rentabilidadPorLinea(servicios, t)` → agrupa `FilaServicioMes` por `linea`, en el orden `MI, BI, NC, IN, CI, AD` con los nombres de `LINEAS_CORTAS`, más `'Sin línea asignada'` para `null`. Columnas del prototipo:
  - Línea de servicio, Ingresos, Mano de obra, Costos directos, Costo total;
  - Utilidad bruta (`neg` si < 0), Margen, % ingreso;
  - Horas invertidas, Horas a cobrar, Ingreso por hora, Costo por hora.
  - Pie "Total" con los totales de `t` y de las horas.
- `rentabilidadPorSegmento(segmentos, t)` → igual, con `SEGMENTO_FACTURA` más `'Sin segmento'`.
- `tendenciaMensual(resultados, segmentos)` → una fila por mes del rango presente en `v_resultado_mes` (Esc. 4). Columnas: Mes (`etiquetaMes`), Recurrente, Proyecto, A demanda, Ingresos, Mano de obra, Directos, Utilidad bruta, Margen, Generales netos, Utilidad operativa, Margen operativo y Horas. Montos con `formatoMonedaEntera`, `sinOrden` y pie "Total".
- `capacidadNoAsignada(tecnicos, tecnicosMes, meses)` → Σ sobre los técnicos de planilla con horas productivas de `max(0, hp × meses − horas invertidas) × costo_hora`. Tarjeta `{ etiqueta: 'indicador · no se resta', valor, nota: 'Horas productivas de planilla × N meses no registradas en tickets, valorizadas a costo hora. Antes de Nov 2026 no había registro de horas.' }`.

**`servicio.ts`** — **crear**:
- `rentabilidadPorCodigo(servicios)` → códigos no nulos, agrupados por código, ordenados por código. Columnas: Código, Servicio, Ingresos, Mano de obra, Directos, Utilidad (`neg` si < 0), Margen, Horas e Ingreso por hora. `tamanoPagina: 40`.
- `notaSinCodigo(servicios)` → `'Costos directos sin código de servicio (sin vínculo o vinculados solo a contrato o proyecto): $X.'` (Σ `costo_directo` con código nulo).
- `egresosPorCategoria(categorias)` → agrupa por categoría, subcategoría y naturaleza. Columnas: Categoría, Subcategoría, Naturaleza (`EtiquetaEstado` con `tono: 'ink'` si es Directo y `'mut'` si no; ranura en la vista), Monto y % del egreso total. Sin paginar; pie con el total.
- `identidadEgresos(categorias)` → `'Identidad: egresos $T = directos $D + generales $G + no operativos $N ✓'` (con `✓` si la diferencia es < 0.01).

**`contratos.ts`** — **crear**:
- `NOTA_EXCEDENTES = 'Los excedentes se calculan mes a mes: un mes con horas de sobra no compensa otro con exceso.'`
- `rentabilidadPorContrato(contratos, contratosMes, r)` → filas según la regla de "Filas que se muestran" y la pregunta 1. Columnas del prototipo:
  - Contrato, Cliente, Fee, Facturado;
  - Horas incluidas (`'—'` sin bolsa), Invertidas, Consumo de bolsa (`'—'` sin bolsa, CP-08.3.2);
  - Excedentes (`neg` si > 0), Excedente por facturar (`'—'` si 0), % uso (`'—'` sin bolsa);
  - Mano de obra, Licencias, Otros directos, Costo total, Utilidad, Margen;
  - Tickets, Horas/ticket, Costo/ticket (`mo / tickets`).
  - Pie "Total". `tamanoPagina: 25`.

**`productividad.ts`** — **crear**:
- `NOTA_HORAS = 'Solo hay horas registradas desde Nov 2026: la utilización de meses anteriores no es representativa.'`
- `productividadPorTecnico(tecnicos, tecnicosMes, meses)` → columnas:
  - Técnico, Rol (`puesto`).
  - Horas disponibles: `'vía egresos'` si es subcontratado; `'falta'` (etiqueta) si es de planilla sin horas productivas; si no, `hp × meses`.
  - Invertidas, A cobrar, Tickets, Horas/ticket.
  - % utilización = `formatoPorcentaje(invertidas, disponibles)` (`'—'` sin disponibles; CP-08.4.1: 80/160 → `'50.0%'`).
  - % facturabilidad = `formatoPorcentaje(a cobrar, invertidas)`.
  - Mano de obra, Valor a tarifa (referencial), Capacidad no asignada (`'—'` sin disponibles).
  - Sin paginar.
- `rentabilidadPorCliente(clientesMes)` → agrupa por cliente efectivo y ordena por ingresos de mayor a menor. Columnas: Cliente, Tipo (`TIPO_CLIENTE` o `'sin tipo'`), Ingresos, Horas, Mano de obra, Costos directos, Utilidad (`neg` si < 0, con `orden` numérico, CP-08.4.3), Margen, Ingreso por hora, Tickets y Horas/ticket. `tamanoPagina: 30`.

**`pestanas.ts`** — **crear** — `armarPestana(pestana, datos, r)` → `{ kpis?, tablas: TablaReporte[], notas: string[], capacidad? }`. Es la única fuente de lo que se ve y de lo que se exporta.

**`csv.ts`** — **crear**:
- `celdaCsv(v)`: los números con `String(redondear2(v))`; el texto entre comillas si contiene `,`, `"`, salto de línea o espacios al borde, con `"` duplicada.
- `tablaACsv(tabla)`: título, encabezados, filas (con `csv ?? valor`) y pie `csv`.
- `reporteACsv(tablas)`: bloques unidos por una línea vacía, con fin de línea `\r\n`. **Sin BOM**: lo pone la descarga.
- Con la opción C de la pregunta 2, el separador y el decimal se parametrizan.

**Pruebas — crear:** `src/dominio/reportes/__tests__/periodo.spec.ts`, `resumen.spec.ts`, `servicio.spec.ts`, `contratos.spec.ts`, `productividad.spec.ts` y `csv.spec.ts`.

### Chunk C — Servicios y stores
- `src/servicios/reportes.ts` — **crear** — el contrato de arriba.
- `src/stores/reportes.ts` — **crear** — `useReportesStore`:
  - **Filtros:** `anio`, `desde` y `hasta` (`'01'`…`'12'`); `rango` computado con `rangoDe`; `aniosDisponibles` (de `usePeriodosStore` y `useParametrosStore().hoy`).
  - `inicializar()`: carga parámetros (para `hoy`) y periodos, y fija `periodoInicial` **solo la primera vez**.
  - `cambiarAnio`, `cambiarDesde` y `cambiarHasta` usan `ajustarRango`.
  - **Datos:** `resultados`, `servicios`, `segmentos`, `categorias`, `contratosMes`, `tecnicosMes` y `clientesMes`, con un `estado` y un `error` por pestaña.
  - `cargar(pestana)` lee solo lo que pide la pestaña **para el rango actual**:
    - resumen → resultado, servicios, segmentos, categorías, `tecnicosMes` y `useTecnicosStore().cargar()`;
    - servicio → servicios y categorías;
    - contratos → `contratosMes` y `useContratosStore().cargar()`;
    - productividad → `tecnicosMes`, `clientesMes` y `useTecnicosStore().cargar()`.
  - **Caché por conjunto y rango:** cambiar de pestaña sin cambiar el rango no relee.
  - **Contador de solicitudes:** si llega una respuesta de un rango anterior, se descarta (cambios rápidos de rango).
  - El error se guarda traducido con `traducirError` y no se propaga.
  - `armado` (computado) = `armarPestana(pestanaActual, datos, rango)`.
- `src/__tests__/apoyo/supabaseFalso.ts` — **modificar (compatible)** — agregar `gte: vi.fn(() => constructor)` y `lte: vi.fn(() => constructor)` al constructor. Ningún spec existente cambia.
- Pruebas — **crear**: `src/servicios/__tests__/reportes.spec.ts` y `src/stores/__tests__/reportes.spec.ts`.

### Chunk D2 — Componentes compartidos (independiente de B y C)
- `src/components/datos/BarraFiltros.vue` — **modificar (compatible)** — prop `sinBusqueda?: boolean` que oculta el buscador (el `filt` del prototipo no lo muestra en Reportes). Sin la prop, el HTML queda idéntico.
- `src/components/datos/EtiquetaEstado.vue` — **modificar** — `'Cuadra'` en `VERDES` y `'Diferencia'` en `ROJOS` (`pcls` del prototipo).
- `src/composables/useDescargaArchivo.ts` — **crear** — `descargarTexto(nombre, contenido, tipo = 'text/csv;charset=utf-8')`: `Blob(['﻿' + contenido])`, `URL.createObjectURL`, un `<a download>` temporal con `click()` y `URL.revokeObjectURL`. Es el único lugar con efectos de DOM; el contenido viene armado del dominio.
- Pruebas: `src/components/datos/__tests__/BarraFiltros.spec.ts` (crear o ampliar: caso `sinBusqueda`), `EtiquetaEstado.spec.ts` (casos nuevos) y `src/composables/__tests__/useDescargaArchivo.spec.ts` (con `URL.createObjectURL` simulado: nombre, BOM y tipo del `Blob`).

### Chunk D1 — Vistas (depende de B, C y D2)
- `src/views/reportes/ReportesView.vue` — **reescribir**:
  - `EncabezadoPantalla` kicker "Control", título "Reportes", subtítulo `subtituloReportes(rango)`.
  - Acción "Descargar CSV" (`itu-btn--secondary`), **solo con `puede('reportes.descargar')`** y deshabilitada mientras carga. Al pulsar: `reporteACsv(armado.tablas)` → `descargarTexto(nombreArchivoCsv(...))` → aviso `avisoCsv(nombre)`.
  - `BarraFiltros` `sin-busqueda` con 3 `select` (Año, Mes desde, Mes hasta; mismo marcado `itu-filter app-fsel` que `FacturacionView`) y los chips de `PESTANAS` (el chip activo es el de la ruta; al pulsar, `router.push({ name: 'reportes', params: { tab } })`).
  - Alerta `itu-note--warn` de `aviso2025`, texto `mut` de `notaFuente`, error de carga en `itu-note--error`.
  - La pestaña activa como subcomponente (`defineAsyncComponent` por pestaña, para cargarlas bajo demanda).
  - `tab` ausente → `resumen`; desconocido → `router.replace({ name: 'reportes', params: { tab: 'resumen' } })`.
  - Al montar: `store.inicializar()` y después `store.cargar(tab)`. `watch` de `tab` y de `rango` → `store.cargar(tab)`.
- `src/views/reportes/pestanas/PestanaResumen.vue` — **crear**:
  - Sección `'Resumen ' + textoPeriodo` con `TarjetasKpi` (`kpisResumen`).
  - "Rentabilidad por línea de servicio" y "Rentabilidad por segmento".
  - En `app-grid`: "Estado de resultados" (`w8`; `TablaDatos` con `clase="stmt"` y `claseFila`; ranura de la tercera columna en la fila de control con `EtiquetaEstado` "Cuadra"/"Diferencia") y "Capacidad no asignada" (`w4`).
  - "Tendencia mensual".
- `src/views/reportes/pestanas/PestanaServicio.vue` — **crear** — "Rentabilidad por código de servicio" + `notaSinCodigo`; "Egresos por categoría y subcategoría" (ranura Naturaleza con `EtiquetaEstado`) + `identidadEgresos`.
- `src/views/reportes/pestanas/PestanaContratos.vue` — **crear** — "Rentabilidad por contrato" con `NOTA_EXCEDENTES` (texto `mut`) encima de la tabla.
- `src/views/reportes/pestanas/PestanaProductividad.vue` — **crear** — "Por técnico" (ranura Horas disponibles: `'vía egresos'` como texto y `'falta'` como `EtiquetaEstado`) + `NOTA_HORAS`; "Por cliente" (ranura Tipo con `EtiquetaEstado`).
- Las 4 pestañas son presentacionales: reciben `armado` y renderizan cada `TablaReporte` con `TablaDatos` (`filasAbribles: false`, `pie = tabla.pie?.pantalla`).
- `src/router/rutas.ts` — **sin cambios** (la ruta `reportes/:tab?` ya existe).
- `src/__tests__/apoyo/montarReportes.ts` — **crear**:
  - `fecha_hoy = 2026-12-05`; `v_periodos` con meses de 2025 y 2026.
  - `v_resultado_mes` de 2026 Ene–Oct, con números que cuadran (ver CP-08.1.1).
  - `v_reporte_*_mes` coherentes con esos totales: servicios de las 6 líneas más una fila con código nulo; segmentos con nulo; categorías generales de 2 categorías; contrato con bolsa y excedente, y contrato sin bolsa; T01 de planilla con hp 160 y 80 h en un mes, T02 subcontratado y T03 de planilla sin hp; un cliente con pérdida y uno sin tipo.
  - `v_contratos` y `v_costo_hora`.
  - `abrirReportes(ruta, roles)`, `desmontar()` y `simularDescarga()`, que espía `URL.createObjectURL` y guarda el texto del `Blob`.
- Pruebas de vista — **crear**: `src/views/__tests__/ReportesView.spec.ts`, `ReportesResumen.spec.ts`, `ReportesPestanas.spec.ts` y `ReportesCsv.spec.ts`.

### Paralelización
- **A** es totalmente independiente: SQL y documentación.
- **B**, **C** y **D2** van **en paralelo**: no comparten archivos.
  - C importa de B solo tipos, `rangoDe`, `periodoInicial`, `ajustarRango`, `armarPestana` y `traducirError`. Si B no terminó, C usa las firmas de este plan (B las publica con esos nombres).
  - D2 no importa de B ni de C.
- **D1** va **después** de B, C y D2.
- **Archivos compartidos y su único dueño:**
  - C: `supabaseFalso.ts`.
  - D2: `BarraFiltros.vue`, `EtiquetaEstado.vue` y `useDescargaArchivo.ts`.
  - D1: `ReportesView.vue`.
  - Nadie toca `errores.ts`, `rutas.ts`, `permisos.ts` ni `TablaDatos.vue` (ya tiene todo lo necesario: `claseFila`, `pie` y la clase `stmt`).

---

## Plan de pruebas

### Camino feliz
- **Gerencia abre `/reportes`** → redirige a la pestaña Resumen 2026, Ene → mes en curso. Ve las 5 tarjetas KPI, la tabla por línea (7 filas), la tabla por segmento (4 filas), el estado de resultados en cascada, la capacidad y la tendencia (una fila por mes).
- Cambia a "Por servicio", "Contratos" y "Productividad": cada pestaña muestra sus tablas con el mismo periodo.
- Pulsa "Descargar CSV" → se descarga `reporte_productividad_2026-01_2026-12.csv` y aparece el aviso `'CSV generado: …'`.

### Bordes y errores (además de los CP)
- **Rango sin datos** (por ejemplo, un año sin movimientos): KPI en `$0` con `'—'` en los márgenes, tablas vacías con su mensaje, sin `NaN` ni `Infinity`.
- **Rango invertido:** elegir "Mes desde" = Nov con "Mes hasta" = Mar → "Mes hasta" pasa a Nov.
- **Devoluciones** (montos negativos): restan en los directos, en la categoría y en el contrato.
- **Facturas en borrador o anuladas y egresos pendientes o rechazados** no cuentan en ninguna pestaña (humo y dominio).
- **Ticket de un subcontratado:** mano de obra 0 y horas sí cuentan. Su fila dice "vía egresos" en las horas disponibles y `'—'` en la utilización.
- **Técnico de planilla sin horas productivas:** "falta" en las horas disponibles y `'—'` en la utilización y la capacidad.
- **Contrato sin bolsa:** `'—'` en horas incluidas, consumo y % uso, y 0.00 en excedentes (CP-08.3.2).
- **Contrato que empieza a mitad del rango:** con la pregunta 1 = B, sus horas incluidas solo cuentan los meses de su vigencia.
- **Cliente unificado:** sus movimientos suman en el cliente efectivo (una sola fila).
- **Costos directos sin vínculo:** "Sin línea asignada", "Sin segmento" y la nota "Costos directos sin código de servicio…".
- **Mes cerrado frente a abierto:** tras cambiar parámetros, costo hora o la naturaleza de una subcategoría, el mes cerrado conserva sus cifras y el abierto cambia (humo 13 a 16).
- **Cambio rápido de rango** (dos cambios seguidos): se muestra el último, aunque la primera respuesta llegue después (store).
- **Error de red** en una lectura → `itu-note--error` con "No se pudo conectar con el servidor…"; el filtro y las pestañas siguen usables.
- **Usuario inactivo:** las vistas devuelven 0 filas; la pantalla queda vacía, sin romperse.
- **Ruta `/reportes/cuadre` o `/reportes/xyz`** → redirige a `/reportes/resumen`.
- **CSV con comas o comillas** en un nombre de cliente o categoría (por ejemplo `Smith, Jones & "Co"`) → celda entre comillas con `""`.
- **CSV de una tabla paginada** (por código, más de 40 filas) → trae todas las filas.

### Criterios de aceptación → casos de prueba

**Unitarias de dominio**

| CP / Esc. | Archivo | Afirmación |
|---|---|---|
| HU-08.1 Esc. 1 / CP-08.1.1 | `resumen.spec.ts` | `estadoResultados` sobre totales de ejemplo: `= Utilidad bruta` = ing − dir − mo; `= UTILIDAD OPERATIVA` = UB − GN; `= Resultado` = UO − no operativos; filas en el orden del prototipo, con las clases `bold`/`key`/`ind`/`ctl`; cada concepto con su `% del ingreso`; generales por categoría de mayor a menor |
| CP-08.1.2 | `resumen.spec.ts` | El monto de `− Mano de obra` y el de `+ Planilla reclasificada a mano de obra` son iguales con signo opuesto; los generales netos = generales − mo |
| HU-08.1 Esc. 2 / CP-08.1.3 | `resumen.spec.ts` | `rentabilidadPorLinea`: Σ ingresos de las filas = total; el costo directo con código nulo cae en "Sin línea asignada"; columnas de la HU (ingresos, mo, directos, UB, margen, horas invertidas, a cobrar, ingreso por hora); `rentabilidadPorSegmento` con "Sin segmento" |
| HU-08.1 Esc. 3 / CP-08.1.4 | `periodo.spec.ts` | `aviso2025('2025', 'resumen')` → el texto del prototipo; con 2026 o en otra pestaña → `null` |
| HU-08.1 Esc. 4 | `resumen.spec.ts` | `tendenciaMensual`: una fila por mes del rango, con ingresos por segmento, UB y margen; pie de totales |
| HU-08.2 Esc. 1 / CP-08.2.1 | `servicio.spec.ts` | `rentabilidadPorCodigo`: código, nombre, ingresos, costos, utilidad y margen; la utilidad negativa tiene la clase `neg`; se excluye el código nulo |
| HU-08.2 Esc. 2 / CP-08.2.2 | `servicio.spec.ts` | `egresosPorCategoria`: categoría, subcategoría, naturaleza y monto; Σ = total aprobado; `identidadEgresos` con `✓` |
| HU-08.3 Esc. 1 / CP-08.3.1 | `contratos.spec.ts` | `rentabilidadPorContrato`: horas invertidas, consumo, excedentes (= Σ `excedente_horas` de las filas del contrato), mano de obra, licencias, otros directos, tickets, horas/ticket y costo/ticket; `NOTA_EXCEDENTES` |
| CP-08.3.2 | `contratos.spec.ts` | Un contrato sin bolsa → `'—'` en consumo, horas incluidas y % uso |
| HU-08.4 Esc. 1 / CP-08.4.1 | `productividad.spec.ts` | Técnico con hp 160, 1 mes y 80 h invertidas → disponibles `'160.00'`, utilización `'50.0%'`; facturabilidad = a cobrar / invertidas |
| CP-08.4.2 | `productividad.spec.ts` | Subcontratado → `'vía egresos'` en horas disponibles |
| HU-08.4 Esc. 2 / CP-08.4.3 | `productividad.spec.ts` | `rentabilidadPorCliente`: tipo (`'sin tipo'` si falta), ingresos, costos, utilidad y margen; el `orden` de Utilidad es numérico (ascendente = pérdidas primero) y la clase `neg` está en las negativas |
| HU-08.5 Esc. 1 / CP-08.5.1 | `periodo.spec.ts` | `rangoDe('2026', '07', '09')` → `desde '2026-07-01'`, `hasta '2026-09-01'`, `meses 3`; `subtituloReportes` termina en `'Jul 2026 – Sep 2026'`; `ajustarRango` |
| HU-08.5 Esc. 2 | `periodo.spec.ts` | `nombreArchivoCsv('resumen', Ene–Oct 2026)` → `'reporte_resumen_2026-01_2026-10.csv'`; `avisoCsv` → `'CSV generado: reporte_resumen_2026-01_2026-10.csv'` |
| CP-08.5.2 | `csv.spec.ts` | `tablaACsv`: mismas filas y mismo pie que la tabla (`csv ?? valor`); escape de `,`, `"` y saltos de línea; números sin formato (pregunta 2 = B); bloques separados por una línea vacía; `\r\n` |

**Servicios y stores:**
- Cada `listar*` lee su vista con `gte('mes', desde)` y `lte('mes', hasta)`. Las paginadas leen dos páginas con `responderTablaPaginada`. `listarResultadoRango` ordena por `mes`.
- `reportes.inicializar` fija el periodo por defecto con `hoy = 2026-12-05` → 2026, `'01'`–`'12'`; una segunda llamada no lo pisa.
- `cargar('contratos')` lee solo `v_reporte_contratos_mes` y los contratos; volver a `cargar('contratos')` con el mismo rango no relee; con otro rango, sí.
- Respuesta tardía de un rango anterior → se descarta.
- Error de lectura → `error` traducido, sin lanzar.

**Permisos por rol (vistas):**

| Rol | Ver Reportes (4 pestañas) | "Descargar CSV" |
|---|---|---|
| analista, aprobador, cierre, maestros, gerencia, admin | ✅ | ✅ (matriz EP-11) |
| Sin `reportes.descargar` (rol simulado en la prueba) | ✅ | ❌ (oculto) |

**Vistas:**
- `ReportesView.spec.ts`:
  - `/reportes` → Resumen; `/reportes/xyz` → Resumen con `replace`.
  - Los 4 chips sin "Cuadre de migración".
  - Al cambiar de chip cambia la ruta y no se piden de nuevo las vistas ya leídas.
  - **CP-08.5.1:** elegir Jul–Sep → se piden las vistas con `2026-07-01`/`2026-09-01`, el subtítulo muestra `'Jul 2026 – Sep 2026'` y las cifras cambian. **Esc. 1:** al pasar a otra pestaña se mantiene el rango.
  - Sin buscador en la barra.
  - Error de carga visible.
  - Permisos del botón CSV.
- `ReportesResumen.spec.ts`: CP-08.1.1 (las 5 KPI y la cascada en pantalla con sus %), CP-08.1.2, CP-08.1.3 (el pie de la tabla por línea = KPI de ingresos), CP-08.1.4 (con 2025 la alerta es visible; con 2026, no), Esc. 2 ("Sin línea asignada" y "Sin segmento"), Esc. 4 (tendencia con una fila por mes) y la nota "Octubre 2026 viene incompleto…".
- `ReportesPestanas.spec.ts`:
  - CP-08.2.1 (celda `neg` en un código con pérdida) y CP-08.2.2 (pie de categorías = total).
  - CP-08.3.1 (la nota de excedentes y el excedente del contrato con bolsa) y CP-08.3.2 (`'—'`).
  - CP-08.4.1 (`'50.0%'`), CP-08.4.2 (`'vía egresos'`) y CP-08.4.3 (clic en el encabezado "Utilidad" → la primera fila es la de pérdida, con `td.neg`).
- `ReportesCsv.spec.ts` (**CP-08.5.2 / HU-08.5 Esc. 2**):
  - En cada pestaña, "Descargar CSV" genera `reporte_<pestaña>_2026-01_2026-12.csv` con BOM, y aparece `'CSV generado: …'`.
  - Al parsear el CSV, cada bloque tiene el mismo título, los mismos encabezados, el mismo número de filas que la tabla en pantalla (todas las páginas) y el mismo pie (comparado con el valor numérico del texto de pantalla).
- Specs de D2: `BarraFiltros` con `sinBusqueda`, `EtiquetaEstado` ("Cuadra" verde, "Diferencia" roja) y `useDescargaArchivo`.

**Humo SQL (`supabase/tests/humo_reportes.sql`)**

Fechas **relativas a `pg_temp.hoy()`**: M0 (mes en curso), M1 y M2; en M0, siempre el día 1. Ninguna fecha fija de calendario (los contratos usan `hoy ± días`).

Semilla con `sifi.migracion = on`:
- **Usuarios:** admin `:A`, analista `:B`, cierre `:K`, maestros `:M`, gerencia `:G` y gerencia inactivo `:I`.
- **Parámetros:** por defecto (fracción 0.25, mínimo 0.5, tarifa 65).
- **Servicios:** `MI:HD:LA`, `BI:OS:LA`, `IN:AP:HW`, `NC:CT:LA`.
- **Técnicos:** T01 de planilla, pago 3470, hp 100 (costo $34.70); T02 subcontratado.
- **Clientes:** C1 (tipo `recurrente`), C2 (sin tipo) y C3 unificado en C1.
- **Contratos:** K1 de C1 con bolsa de 10 h, tarifa extra 70 y fee 1850 (`inicio = hoy − 400`, sin fin); K2 de C2 sin bolsa. **Proyecto:** P1 de C1.
- **Subcategorías:** Licencias (directo, licencias), Hardware (directo, hardware_materiales), Renta (general, "Gastos Administrativos"), Software (general, "Tecnología") e Intereses (no operativo).
- **M2 (se cerrará):**
  - Facturas emitidas: 3001 de C1 con K1 (`MI:HD:LA` $1,850) y 3002 de C2 a demanda (`BI:OS:LA` $300 + `IN:AP:HW` $640).
  - Factura 3003 anulada de C2 ($999): no cuenta.
  - Egresos aprobados: Licencias $200 vinculado a 3001-1; Licencias $100 vinculado a K1; Hardware $500 vinculado a 3002-2; devolución Hardware −$30 vinculada a 3002-2; Hardware $80 sin vínculo; Renta $300; Software $120; Intereses $50.
  - Tickets: T01 en K1 `MI:HD:LA` 12 h (excedente 2 h × $70 = $140); T01 a demanda de C2 `BI:OS:LA` 1.10 h (a cobrar 1.25); T02 en P1 `NC:CT:LA` 3 h (costo 0); T01 a demanda de **C3** `BI:OS:LA` 1 h.
- **M1:**
  - Factura 3101 emitida de C1 con P1 (`NC:CT:LA` $2,000) y borrador 3102 ($150): no cuenta.
  - Egresos: pendiente Renta $1,500 (no cuenta), rechazado Hardware $70 (no cuenta), Renta $300 y Software $40.
  - Tickets: T01 en P1 `NC:CT:LA` 4 h y T01 en K1 `MI:HD:LA` 1.10 h.
- **M0:** un ticket de T01 y una factura emitida pequeña.

| # | Caso | Espera |
|---|---|---|
| 1 | `v_reporte_servicios_mes` de M2 | `MI:HD:LA`: ing 1850, mo 416.40, dir 200, hi 12; `BI:OS:LA`: ing 300, hi 2.10, hc 2.25; `IN:AP:HW`: ing 640, dir 470; `NC:CT:LA`: mo 0, hi 3; código **nulo**: dir 180 (100 + 80) |
| 2 | **Cuadre** de servicios contra `v_resultado_mes`, en M2, M1 y M0 | Σ `ingresos`, Σ `mano_obra` y Σ `costo_directo` = las columnas de `v_resultado_mes` |
| 3 | **CP-08.1.3:** `group by left(servicio_codigo, 2)` (nulo = sin línea) | Σ por línea = ingresos totales; "sin línea" solo con directos |
| 4 | `v_reporte_segmentos_mes` de M2 | recurrente: ing 1850, dir 300 (200 de la línea + 100 de K1), hi 12; a_demanda: ing 940, dir 470, hi 2.10; proyecto: hi 3, mo 0; **nulo**: dir 80. Σ = `v_resultado_mes` (ing, mo, dir) |
| 5 | `v_reporte_categorias_mes` de M2 | Filas Licencias 300, Hardware 550 (500 − 30 + 80), Renta 300, Software 120, Intereses 50; **CP-08.2.2:** Σ = Σ `monto` de `v_egresos_listado` aprobados del mes; Σ por naturaleza = `costo_directo`, `generales` y `no_operativo` de `v_resultado_mes` |
| 6 | Estados que no cuentan | La anulada 3003, el borrador 3102, el pendiente y el rechazado de M1 no aparecen en ninguna vista (ing de M1 = 2000, generales de M1 = 340) |
| 7 | **CP-08.3.1:** `v_reporte_contratos_mes` de K1 en M2 | facturado 1850, hi 12, tickets 1, mo 416.40, licencias 300, otros 0, horas_incluidas 10, consumo 10, excedente 2 / 140, por facturar 140 = `excedente` y `monto` de `v_bolsas_mes` |
| 8 | **CP-08.3.2:** K2 (sin bolsa), con una factura emitida en M1 | `horas_incluidas` y `consumo_bolsa` nulos, excedentes 0 |
| 9 | `v_reporte_tecnicos_mes` de M2 | T01: hi 14.10, hc 14.25, tickets 3; T02: hi 3, mo 0. Σ mo = `mano_obra` de `v_resultado_mes` |
| 10 | `v_reporte_clientes_mes` de M2 | C1 (efectivo) incluye el ticket de C3; no hay fila de C3; C2: ing 940, dir 470; Σ ing y Σ mo = `v_resultado_mes`; `cliente_tipo` de C1 = `recurrente` |
| 11 | **D10:** factura en M1 con el ticket a demanda de M2 | El ingreso cuenta en M1 (servicios, segmentos y clientes); el ticket sigue en M2 (mo, horas) |
| 12 | `:K` `cerrar_mes(M2, justificación de 10+ caracteres)` | OK (prepara los casos 13 a 16) |
| 13 | **D7:** `parametros.tarifa` 80 y `fraccion` 0.5; T01 `pago` 5000 (cambia el costo hora) | Las 6 vistas en M2 **no cambian** (hc, valor_tarifa, mano_obra, licencias…); en M1 sí cambian (hc del ticket de 1.10 h → 1.50; mo con el costo nuevo); el cuadre del caso 2 sigue en M1 y M2 |
| 14 | **D6:** reclasificar "Software" de general a directo (`otros_directos`) | M2: Software sigue `general` en categorías y en `v_resultado_mes`; M1: Software pasa a `directo`, suma en los directos de servicios (código nulo), en segmentos (nulo) y en `costo_directo` de `v_resultado_mes` |
| 15 | **D17:** `contratos.tarifa_extra` de K1 a 90 | `excedente_monto` de K1 en M2 sigue en 140 |
| 16 | **D11:** `:B` `vincular_egreso` del Hardware $80 sin vínculo de M2 a la línea 3002-2 | `v_resultado_mes` de M2 sin cambios; en `v_reporte_servicios_mes` de M2 los $80 pasan del código nulo a `IN:AP:HW` (documentado); los totales no cambian |
| 17 | **D12:** `:K` `reabrir_mes(M2, motivo)` | M2 ahora usa lo vigente: hc del ticket de 1.10 h → 1.50, la mano de obra de T01 con el pago 5000, Software como directo; el cuadre del caso 2 se mantiene |
| 18 | Usuario inactivo `:I` | 0 filas en las 6 vistas |
| 19 | `anon` | `permission denied` ×6 |
| 20 | Permisos | `authenticated` solo tiene `select` en las 6 (`has_table_privilege` de `insert`/`update`/`delete` falso) |
| 21 | `security_invoker` | Las 6 tienen `reloptions` con `security_invoker=true` |
| 22 | Rollback (aparte) | El `.down.sql` quita las 6 vistas; las tablas no cambian; la 008 se reaplica sin errores |

**Regresión obligatoria:** `humo_esquema_inicial.sql` (32), `humo_maestros.sql` (51), `humo_facturacion.sql` (126), `humo_egresos.sql` (151), `humo_horas.sql` (141), `humo_cierre.sql` (117) y `humo_inicio.sql` (80), cada uno en una base limpia con stub + 001…008. Todos ✅. Y la suite completa de Vitest sin cambios en sus expectativas.

---

## Riesgos, hallazgos y sugerencias

### Riesgos técnicos
- **Rendimiento de las vistas sobre `v_tickets` y `v_egresos`** (≈13,000 filas al migrar). El filtro `mes between` está sobre la columna de agrupación y debe empujarse hasta los índices `*_mes_idx`, a través del `union all`. Medir en staging con `explain analyze` un año completo. Si alguna pasa de 1 s, la opción ya prevista en 02-arquitectura es una vista materializada de los meses cerrados (sin hacerlo antes de medir).
- **Lecturas por pestaña:** el Resumen hace 5 lecturas en paralelo más los técnicos. Con la caché por rango, cambiar de pestaña no relee.
- **`URL.createObjectURL` no existe en jsdom:** las pruebas de la descarga deben simularlo (`montarReportes.simularDescarga`). Es el único efecto de DOM nuevo.
- **Un mes abierto puede cambiar** entre dos descargas del mismo rango. Es lo esperado (solo los meses cerrados son fijos), pero conviene saberlo al comparar CSV.

### Hallazgos para Data/DBA (anotar en 03-modelo-datos.md)
- **H-R1 · Los reportes de un mes cerrado dependen de que sus `_cierre` estén cargados.** `cerrar_mes` los llena siempre. Pero si la migración (EP-10) deja tickets o egresos de un mes cerrado con `_cierre` nulos, esos meses se calcularían con la configuración vigente. Se propone que el cuadre de EP-10 compruebe que `count(*)` de tickets y egresos de meses cerrados con `_cierre` nulo sea 0.
- **H-R2 · Atributos que siguen en vivo en un mes cerrado:** el vínculo de egresos (D11), el cliente efectivo (H1), `horas_incluidas` (D17), el nombre de la categoría y las horas productivas y el costo hora (solo en los indicadores de capacidad). Ninguno cambia el estado de resultados del mes.
- **H-R3 · "Sin segmento" incluye los egresos vinculados solo a un cliente** (sin contrato ni proyecto), igual que `v_egresos_listado`. Si negocio quiere que cuenten como "A demanda", es un cambio de una línea en `v_reporte_segmentos_mes` y en `v_egresos_listado`.

### Sugerencias fuera de alcance (no van en este plan)
- La pestaña "Cuadre de migración" (EP-10, HU-10.2) sobre `v_cuadre_migracion`.
- Llevar el periodo a la URL (`?anio=2026&desde=01&hasta=10`) para compartir un enlace al reporte.
- Un gráfico de la tendencia mensual con SVG en línea (sin librerías), si negocio lo pide.
- Rango de varios años (hoy, como el prototipo, es dentro de un año).
- Vista materializada para los meses cerrados, si el rendimiento lo exige (riesgo ya previsto en 02-arquitectura).
- Destacar la fila completa (`rerr`) además de la celda en las utilidades negativas.
