# Micro-plan — Carga de facturas y notas de crédito desde QuickBooks Online (Carga masiva)

> Autor: dev-planner (actuando como Data/DBA para el modelo de datos) · 2026-12-08
>
> Pedido: llenar la pantalla **Operación → Carga masiva** (`src/views/carga/CargaView.vue`, hoy `EnConstruccion`) con un asistente de 4 pasos que importe el reporte de QuickBooks Online **«Sales by Customer Detail»** exportado a CSV con base **Accrual**: facturas (Invoice) y notas de crédito (Credit Memo), con lote, bitácora y reversión.
>
> Decisiones del usuario ya tomadas (no se reabren):
> 1. QuickBooks es el origen de las facturas. Las importadas son de **solo lectura** en SiFi: se corrigen en QBO y se vuelven a importar. «Nueva factura» se mantiene para casos puntuales.
> 2. La nota de crédito es un **documento propio** que resta ingresos (no es un descuento en la factura). Resta en los reportes y la rentabilidad donde hoy se suman facturas. Se vincula al cliente y, si se puede, a la factura de origen (opcional: el CSV no la trae).
> 3. Si una factura ya existe con el mismo número: si es idéntica, se omite; si cambió, el asistente muestra la diferencia (fecha, cliente, líneas y total) y el usuario confirma la actualización **factura por factura**. Solo se permite si el mes de la fecha vieja y el de la nueva están abiertos y la factura no está anulada. Nunca se duplica ni se pisa en silencio.
>
> **Leído:**
> - `02-arquitectura.md` (A2, A4, A8, A10, A12, A13 y la tabla de rutas).
> - `03-modelo-datos.md` completo.
> - `historias/EP-04-carga-masiva.md`.
> - Migraciones:
>   - 001 completa: tablas, checks, `lotes`, trigger de mes cerrado, `bitacora_maestro`, grants y RLS.
>   - 002: `unificar_clientes`, `v_clientes_listado` y `v_proyectos`.
>   - 003 completa.
>   - 006: `v_periodos`, `v_resultado_mes` y el inicio de `v_estado_cierre`.
>   - 008 completa.
>   - 011: lista de referencias de `uso_maestro` y su manejo de `foreign_key_violation`.
>   - grep de `estado = 'emitida'` en todas.
> - Script de migración: `transformar.ts` (cómo se calculan `desde` y `hasta`) y `mapeos.ts` (`resolverLinea`).
> - Front:
>   - `dominio/texto.ts`, `dominio/errores.ts`, `dominio/permisos.ts` y `dominio/factura.ts` (`textoOrigen`, `situacionDetalle`).
>   - `router/rutas.ts`.
>   - `CargaView.vue`.
>   - Cabecera de `humo_eliminar_anular.sql`.
>   - Formato de `HU-eliminar-anular-micro-plan.md`.
>   - `gate2.sh` de otra sesión (`/private/tmp/claude-501/s/753832827944/scratchpad/gate2.sh`).
> - Los dos CSV de ejemplo, **solo para entender el formato**. Nada de su contenido se copia al repo: todos los ejemplos de este plan y los fixtures son sintéticos.
>
> **No leído en detalle** (el builder debe revisarlo antes de tocarlo):
> - Las migraciones 004, 005, 007, 009 y 010, salvo lo citado.
> - El cuerpo completo de `v_estado_cierre`, `cerrar_mes` y `v_pendientes_inicio`.
> - `src/servicios/facturas.ts`, `stores/facturacion.ts`, `servicios/paginado.ts` y `components/datos/TablaDatos.vue`.
> - `PanelLateral.vue`, `FacturaDetallePanel.vue` y `FacturacionView.vue`.
> - Los humos existentes, salvo la cabecera de `humo_eliminar_anular.sql`.
> - `dominio/reportes/*` y `stores/reportes.ts`. Supongo que solo leen las columnas de las vistas `v_reporte_*` y no suman facturas por su cuenta: **hay que verificarlo** (ver riesgo R6).

---

## HU-04.6 · Importar facturas y notas de crédito desde QuickBooks

Como **analista de finanzas**, quiero **subir el CSV del reporte «Sales by Customer Detail» de QuickBooks (base Accrual)**, para **registrar en SiFi las facturas y notas de crédito sin digitarlas, sin duplicarlas y con la posibilidad de revertir la carga**.
**Prioridad:** Must (QuickBooks pasa a ser el origen de las facturas).
**Reemplaza, para facturas,** a HU-04.1 Esc. 1 y 2 (mapeo de columnas): el formato de QBO es fijo, las columnas se reconocen por su encabezado y el paso 2 pasa a ser **«Correspondencias»** (clientes y servicios). HU-04.2 a HU-04.4 se aplican con el detalle de abajo.

**Notas de negocio:**
- **Formato.**
  - Filas 1 a 3: empresa, título y rango.
  - Una fila de encabezados con `Transaction date`, `Transaction type`, `Num`, `Product/Service full name`, `Description`, `Quantity`, `Sales price`, `Amount` y `Balance`.
  - Por cada cliente: una fila de cabecera con el nombre en la columna 0 (puede ir entre comillas y con comas), las filas de detalle (columna 0 vacía) y la fila `Total for <cliente>`.
  - Al final, la fila `TOTAL` y el pie `Accrual Basis …` o `Cash Basis …`.
- **Base.** Solo se acepta **Accrual**. En base Cash, QBO reparte el monto según los cobros (qty × precio ≠ monto) y la fecha deja de ser la de la factura.
- **Tipos.**
  - `Invoice` → factura.
  - `Credit Memo` → nota de crédito. Trae cantidad y monto negativos; en SiFi se guarda en positivo y resta en los reportes.
  - Cualquier otro tipo (Sales Receipt, Refund Receipt, Journal Entry…) → documento rechazado, con el motivo.
- **Periodo de servicio (`desde`/`hasta`).** El CSV no lo trae y queda **nulo**: el histórico (EP-10) lo tomaba de las fechas de servicio de las líneas del Excel y, si no había, lo dejaba nulo. La base lo permite (`hasta is null or desde is null or …`). Ver la decisión abierta O1.
- **Referencia (contrato o proyecto).** Queda vacía por defecto, así que el segmento es `a_demanda`. La RPC acepta una referencia opcional por factura para no cerrar la puerta. Ver O2.
- **Número.** `Num` debe ser un entero positivo (`facturas.num integer`). Facturas y notas tienen numeración propia en SiFi, pero QBO suele compartir la secuencia, así que un número que en SiFi existe con el **otro** tipo es un error (`CARGA_NUM_EN_OTRO_TIPO`).

```gherkin
Característica: Importar el reporte «Sales by Customer Detail» de QuickBooks

  Antecedentes:
    Dado que tengo el rol analista
    Y estoy en Operación → Carga masiva

  Escenario 1: Archivo Accrual válido
    Dado un CSV «Sales by Customer Detail» con pie «Accrual Basis …», 3 clientes, 4 facturas y 1 nota de crédito
    Cuando lo subo en el paso 1 «Archivo»
    Entonces veo el nombre del archivo, el rango del reporte, 3 clientes, 5 documentos y el total del reporte
    Y paso al paso 2 «Correspondencias»

  Escenario 2: Archivo en base Cash
    Dado un CSV cuyo pie dice «Cash Basis …»
    Cuando lo subo
    Entonces se muestra el error bloqueante «El reporte está en base de efectivo (Cash). Vuelve a generarlo en QuickBooks con Report period del rango deseado y Accounting method = Accrual (Customize → General), y expórtalo a CSV.»
    Y no puedo avanzar al paso 2

  Escenario 3: Archivo sin pie de base o con otro reporte
    Dado un CSV sin la fila «Accrual Basis»/«Cash Basis», o sin la fila de encabezados esperada
    Cuando lo subo
    Entonces se muestra un error bloqueante que explica qué falta (por ejemplo «Activa "Show basis" en el pie del reporte (Customize → Header/footer)»)

  Escenario 4: Totales del archivo que no cuadran
    Dado un CSV en el que la suma de las filas de un cliente no coincide con su «Total for …»
    Cuando lo subo
    Entonces se muestra un error bloqueante «El total de <cliente> no cuadra (archivo editado o incompleto)»

  Escenario 5: Cliente con correspondencia automática
    Dado un cliente de QBO cuyo nombre normalizado coincide con el nombre o con un alias de un cliente de SiFi
    Cuando llego al paso 2
    Entonces ese cliente aparece resuelto, sin pedir nada

  Escenario 6: Cliente sin correspondencia
    Dado el cliente de QBO «ACME SOLUTIONS,INC», que no coincide con ningún cliente ni alias de SiFi
    Cuando llego al paso 2
    Entonces se me pide elegir el cliente de SiFi, con los parecidos sugeridos primero
    Y al contabilizar queda guardado el alias «ACME SOLUTIONS,INC» → cliente elegido
    Y en la siguiente carga ese cliente se resuelve solo

  Escenario 7: Servicio de QBO que no es un código de SiFi
    Dado una línea con Product/Service «Fee»
    Cuando llego al paso 2
    Entonces se me pide elegir el código de servicio de SiFi para «Fee»
    Y si un servicio tiene en sus notas «Código en QuickBooks: <código>», se sugiere ese servicio
    Y al contabilizar la correspondencia queda guardada para las cargas siguientes

  Escenario 8: Servicio inexistente o inactivo
    Dado una línea con un código con formato de SiFi que no existe, o que está inactivo
    Cuando se valida
    Entonces la factura queda con error «Línea N: el servicio <código> no existe / está inactivo»

  Escenario 9: Línea que no cuadra
    Dado una línea de factura con cantidad 2, precio 125.00 y monto 300.00
    Cuando se valida
    Entonces la factura queda con error «Línea N: cantidad × precio (250.00) no coincide con el monto (300.00)»

  Escenario 10: Número repetido con otro cliente o fecha dentro del archivo
    Dado la factura 9001 que aparece con dos clientes, o con dos fechas, en el mismo archivo
    Cuando se valida
    Entonces la factura 9001 queda con error y no se contabiliza

  Escenario 11: Factura nueva en un mes cerrado
    Dado una factura cuya fecha cae en un mes cerrado
    Cuando se valida
    Entonces queda con error «<Mes> está cerrado»

  Escenario 12: Factura idéntica ya registrada
    Dado una factura que ya existe en SiFi con la misma fecha, el mismo cliente y las mismas líneas
    Cuando se valida
    Entonces queda como «Sin cambios: se omite» y no cuenta como error

  Escenario 13: Factura ya registrada con cambios
    Dado la factura 9002 registrada el 10/06 por $475.25 que en el archivo viene el 12/07 con otras líneas por $750.25
    Cuando se valida
    Entonces queda como «Con cambios» y muestra la diferencia de fecha, cliente, líneas (agregadas, quitadas y modificadas) y total
    Y solo se actualiza si marco «Actualizar con los datos de QuickBooks» en esa factura
    Y si no la marco, se omite y no se toca

  Escenario 14: Cambio bloqueado
    Dado una factura con cambios cuyo mes viejo o nuevo está cerrado, o que está anulada en SiFi, o que tiene egresos, tickets o excedentes vinculados
    Cuando se valida
    Entonces queda con error y el motivo, sin opción de actualizar

  Escenario 15: Nota de crédito
    Dado una fila «Credit Memo» 9003 con cantidad -1, precio 280.17 y monto -280.17
    Cuando se contabiliza
    Entonces se crea la nota de crédito 9003 del cliente por $280.17
    Y los ingresos del mes, del cliente, del servicio y del segmento bajan $280.17 en Reportes y en Cierre

  Escenario 16: Otro tipo de transacción
    Dado una fila «Sales Receipt»
    Cuando se valida
    Entonces ese documento queda rechazado con «Tipo Sales Receipt no soportado: solo Invoice y Credit Memo»

  Escenario 17: Archivo ya cargado
    Dado un archivo con el mismo contenido (hash) que un lote contabilizado
    Cuando lo subo
    Entonces veo la advertencia «Este archivo ya se cargó en L-###» y puedo continuar (lo idéntico se omitirá)

  Escenario 18: Contabilizar
    Dado 5 documentos válidos (3 nuevos, 1 con cambio confirmado y 1 nota), 1 sin cambios y 1 con error
    Cuando pulso «Contabilizar 5 documentos (1 sin cambios, 1 rechazado)»
    Entonces se crea el lote L-### con su archivo, hash, conteos y totales, en una sola transacción
    Y las facturas y notas quedan con origen «carga» y ese lote
    Y la bitácora registra «Contabilizar carga» y un «Actualizar factura desde QuickBooks» por cada actualización, con su antes y después
    Y el paso 4 «Resultado» lo confirma

  Escenario 19: Nada que contabilizar
    Dado que todos los documentos están sin cambios o con error
    Entonces «Contabilizar» está deshabilitado

  Escenario 20: Factura importada en Facturación
    Dado una factura creada o actualizada por una carga
    Cuando la abro en Facturación
    Entonces veo «Importada de QuickBooks (L-###): se corrige en QuickBooks y se vuelve a importar.»
    Y no tengo Editar, Eliminar ni Anular

  Escenario 21: Revertir un lote
    Dado un lote contabilizado cuyos documentos están en meses abiertos, sin egresos ni tickets vinculados y sin cargas posteriores que los hayan actualizado
    Cuando pulso «Revertir lote» con un motivo de al menos 5 caracteres
    Entonces las facturas y notas creadas dejan de existir
    Y las facturas actualizadas vuelven exactamente a su estado anterior (fecha, cliente, líneas, origen y lote)
    Y el lote queda «Revertido» y la bitácora registra «Revertir carga» con el archivo y el motivo

  Escenario 22: Reversión bloqueada
    Dado un lote con documentos en un mes cerrado, o con egresos o tickets vinculados, o con una factura que otra carga posterior actualizó
    Cuando abro el lote
    Entonces se muestra «No se puede revertir: …» con el motivo y los documentos, sin la acción

  Escenario 23: Sin permiso
    Dado un usuario sin el rol analista
    Entonces no ve «Contabilizar» ni «Revertir lote»
    Y si llama la RPC directamente recibe SIN_PERMISO
```

---

## Patrón arquitectónico detectado

Monolito modular SPA (Vue 3 + Pinia + TS) sobre Supabase/Postgres, igual que EP-01 a HU-eliminar-anular.

| Pieza | Patrón establecido (verificado) | Cómo se aplica aquí |
|---|---|---|
| Escritura de movimientos | Solo por RPC `security definer` con `set search_path = ''`: `interno.tiene_rol()` al inicio, validación con códigos `P0001` en mayúsculas (detalle en `detail`), escritura e `interno.registrar(...)`. Se hace `revoke all … from public, anon` y `grant execute … to authenticated`. El trigger `exigir_mes_abierto` es la segunda defensa | RPC `contabilizar_lote_facturas` y `revertir_lote` (nombres de A13 y del contrato de 03-modelo-datos). Todo o nada |
| Lote de carga | La tabla `lotes` ya existe (001): `tipo 'facturas'`, `archivo`, `filas`, `rechazadas`, `monto`, `estado en_proceso/contabilizado/revertido` y los datos de la reversión. `facturas.origen 'carga'` con check `(origen = 'carga') = (lote_id is not null)` | Se reutiliza `lotes` (tipo `facturas`) con columnas nuevas. Los documentos importados quedan con `origen = 'carga'` (ver D-QB1) |
| Solo lectura de lo cargado | `guardar_borrador`, `emitir_factura`, `eliminar_borrador` y `anular_factura` ya rechazan `origen = 'carga'` con `FACTURA_DE_LOTE`. `situacionDetalle` (front) ya deja sin acciones a las facturas de carga | Sin tocar las RPC de facturación: solo cambia el texto del front |
| Mes cerrado | Trigger genérico por `fecha` en cabeceras; las líneas toman el mes de su cabecera (rama `factura_lineas`) | `notas_credito` usa el trigger genérico tal cual (rama por `fecha`). `nota_credito_lineas` usa una **función nueva** que mira el mes de su nota, así que el trigger existente no se toca |
| Lecturas | Vistas `security_invoker = true` con `where interno.usuario_activo()` donde aplica. Un reemplazo conserva las columnas (`create or replace`) y el rollback restaura la definición previa idéntica | Se reemplazan `v_resultado_mes` (006) y 4 vistas `v_reporte_*_mes` (008) **con las mismas columnas**. Vistas nuevas: `v_lotes`, `v_lote_documentos`, `v_notas_credito` y `v_documentos_quickbooks` |
| Maestros y alias | `cliente_alias` con `alias_norm = interno.normalizar(alias)` único; escritura directa con el rol `maestros`; bitácora automática con `bitacora_maestro` | Tabla nueva `servicio_alias` con el mismo patrón. Desde la carga, la RPC escribe los alias de cliente y de servicio (ver D-QB7) |
| Normalización | `interno.normalizar` conserva los signos; el front tiene `normalizarComoBd` (igual a la BD) y `normalizar` (sin signos, para parecidos) | La correspondencia automática usa `normalizarComoBd` contra `nombre_norm`/`alias_norm`. Las sugerencias usan `sonParecidos` |
| Dominio | TypeScript puro en `src/dominio`, sin Vue ni Supabase; errores con código traducidos en `dominio/errores.ts` | Parser CSV y validación en `src/dominio/carga/` (la carpeta `carga/` está prevista en 02-arquitectura) |
| Servicios / stores / vistas | `servicios/*.ts` es el único lugar con supabase-js (paginado con `servicios/paginado.ts` por `max_rows = 1000`). Stores Pinia con `estado: 'inicial' \| 'cargando' \| 'lista' \| 'error'`. Paneles como rutas hijas con `meta.panel` y `meta.roles` | `servicios/carga.ts`, `stores/carga.ts`, `CargaView.vue` con sus pasos y la ruta hija `carga/lotes/:id` (prevista en 02-arquitectura) |
| Permisos front | `MATRIZ_PERMISOS`: `carga.contabilizar` y `lote.revertir` ya existen con `['analista']` | Se reutilizan sin cambios |
| Humos | `supabase/tests/humo_*.sql` sobre una base nueva (stub + migraciones), con `pg_temp.probar/afirmar`, meses relativos y salida `\| ✅ \|`. `gate2.sh` corre cada humo con sus migraciones | `humo_carga_quickbooks.sql` sobre stub + **todas** las migraciones (como `humo_eliminar_anular`) |

### Inventario: dónde se suman ingresos (facturas emitidas) y qué pasa con las notas de crédito

| Objeto (migración) | Qué suma | Acción |
|---|---|---|
| `v_resultado_mes` (006) | Σ líneas de facturas emitidas por `facturas.mes` | **Reemplazar** (mismas columnas): `ingresos` = facturas − notas del mes |
| `v_estado_cierre` (006, reemplazada en la 011) | Lee `v_resultado_mes` | Ninguna: hereda |
| `cerrar_mes` (006): bitácora con ingresos | Lee `v_resultado_mes` (supuesto, no leído entero) | Ninguna: hereda. El builder lo verifica |
| `v_reporte_servicios_mes` (008) | `fl.subtotal` por servicio | **Reemplazar**: `union all` de las líneas de notas con `-subtotal` |
| `v_reporte_segmentos_mes` (008) | Σ por `f.segmento` | **Reemplazar**: notas con el segmento de su factura de origen, o `a_demanda` si no tiene (O6) |
| `v_reporte_clientes_mes` (008) | Σ por cliente efectivo | **Reemplazar**: notas por el cliente efectivo de la nota |
| `v_reporte_contratos_mes` (008) | `facturado` por contrato | **Reemplazar**: resta las notas cuya factura de origen tiene contrato. Sin factura de origen, no se atribuyen a ningún contrato |
| `v_reporte_categorias_mes`, `v_reporte_tecnicos_mes` (008) | Egresos y tickets | Ninguna |
| `v_facturas` / `v_facturas_listado` / `v_factura_lineas` (001/003) | Total y margen **por factura** | Ninguna: la nota es otro documento (decisión 2) |
| `v_proyectos.facturado` (002) | Facturas emitidas con proyecto | **Fuera de alcance** (O9). Solo afectaría a notas con factura de origen de proyecto |
| `v_clientes_listado.facturado` (002), `unificar_clientes` (002) | Facturado histórico por cliente | **Fuera de alcance** (O9) |
| `interno.cuadre_migracion` / `v_cuadre_migracion` (009) | Facturas con `origen = 'historico'` (y `resumen_ingresos_2026_01_10`, todas las emitidas de 2026-01 a 2026-10) | Ninguna. Ojo: actualizar una factura histórica (decisión 3) o importar facturas de oct-2026 **cambia el cuadre** (ver D-QB8 y R1) |
| `v_movimientos_origen` (009) | Facturas por origen y lote | Ninguna: las facturas de carga ya aparecen por lote. Las notas no se cuentan (sugerencia) |
| `v_periodos` (006) | `least(min(mes))` de facturas, egresos y tickets | Ninguna: una nota anterior al primer mes con datos es improbable (R8) |

---

## Desviación de arquitectura

- **¿Se necesita desviarse? SÍ.** Es un cambio **estructural**: tablas nuevas, columnas nuevas en `lotes` y vistas de reportes reemplazadas. **Dispara GATE 1.**

| # | Desviación / cambio estructural | Por qué | Alternativa descartada |
|---|---|---|---|
| **D-QB1** | Los documentos importados usan **`origen = 'carga'`** (valor existente) y el lote se marca con **`lotes.fuente = 'quickbooks'`**, en lugar de un `origen = 'quickbooks'` nuevo | `'carga'` ya da solo lectura en las 4 RPC de facturación (`FACTURA_DE_LOTE`), en `situacionDetalle` y en `textoOrigen` (muestra `L-###`), y cumple el check `(origen = 'carga') = (lote_id is not null)`. Un origen nuevo obliga a reemplazar `guardar_borrador`, `emitir_factura` (versión de la 005), `eliminar_borrador` y `anular_factura`, más el check y el front: más riesgo y un rollback más caro, sin ganancia funcional | `origen = 'quickbooks'`: se puede si el usuario lo exige, pero con esas 4 RPC en la migración (y en el rollback) |
| **D-QB2** | Tablas nuevas **`notas_credito`** y **`nota_credito_lineas`** (documento propio, montos guardados en positivo) | Decisión 2 del usuario. Separarlas de `facturas` mantiene sus invariantes (`cantidad > 0`, `precio >= 0`, vínculos de tickets/egresos/excedentes a líneas de factura, `segmento` generado) y la unicidad de `num` por tipo | `facturas.tipo = 'nota_credito'`: obligaría a tocar todas las vistas, checks y RPC que suponen que una factura suma |
| **D-QB3** | Tabla nueva **`servicio_alias`** (Product/Service de QBO → código de SiFi) | Hace falta recordar correspondencias como «Fee» o «IN:NSu:LA». Mismo patrón que `cliente_alias` | Notas libres en `servicios`: no es consultable ni único |
| **D-QB4** | Tabla nueva **`lote_documentos`** (qué hizo el lote con cada documento, con una **foto `antes`** de las facturas actualizadas) y columnas nuevas en **`lotes`** | Revertir un lote que **actualizó** facturas exige restaurar su estado exacto, incluidos el origen y el lote anterior, y detectar si una carga posterior ya las tocó | Releer la bitácora: es inmutable, pero no es una fuente estructurada para restaurar |
| **D-QB5** | **Reemplazo de 5 vistas** (`v_resultado_mes`, `v_reporte_servicios_mes`, `v_reporte_segmentos_mes`, `v_reporte_clientes_mes` y `v_reporte_contratos_mes`), con las **mismas columnas** | Las notas deben restar ingresos (decisión 2). Con las mismas columnas, el front de Reportes y Cierre no cambia | Columna `notas_credito` aparte: cambia columnas y obliga a recrear `v_estado_cierre` en el rollback |
| **D-QB6** | **Función nueva** `interno.exigir_mes_abierto_nota_linea()` para `nota_credito_lineas`. `notas_credito` usa el trigger existente `interno.exigir_mes_abierto()` (su rama por `fecha`) **sin modificarlo** | Así no se toca la función núcleo del cierre (A8) | `create or replace` de `interno.exigir_mes_abierto` con una rama más |
| **D-QB7** | El **analista** puede crear **alias de cliente y de servicio** a través de la RPC de carga. Hoy `cliente_alias` solo lo escribe el rol `maestros` | La correspondencia se resuelve en el asistente. Sin esto, cada cliente nuevo de QBO exigiría a otra persona. Queda trazado: el trigger `bitacora_maestro` deja «Crear alias» con el usuario | Exigir el rol `maestros` para contabilizar si hay alias nuevos |
| **D-QB8** | Actualizar una factura **histórica** (por ejemplo, el caso real informado de la 3874) la pasa a `origen = 'carga'` con el lote nuevo; la foto guarda `historico` para la reversión. **El cuadre de la migración (`v_cuadre_migracion`) mostrará diferencias** en `facturas_n`, `lineas_n` y `facturado_*` | La factura pasa a tener QuickBooks como fuente y queda de solo lectura igual. El cuadre fue un control del momento de la carga (D23) | Conservar `historico`: el cuadre cambia igual por el monto, y se pierde el rastro del lote |

La lógica nueva no cambia ninguna RPC existente ni el trigger `exigir_mes_abierto`.

---

## Diseño de datos (migración 012 · `20261208120000_carga_quickbooks.sql`)

> Convenciones de 03-modelo-datos: `bigint identity`, `snake_case` en español, dinero `numeric(12,2)` (`numeric(14,2)` en lotes), estados en `text` con `check`, `search_path = ''`, RLS en todas las tablas, `revoke all` de `anon`/`authenticated` y luego solo los grants necesarios.

### 1. `lotes` (columnas nuevas, todas con valor por defecto: no rompen filas ni código existente)

| Columna | Tipo | Regla |
|---|---|---|
| `fuente` | `text` | `check (fuente in ('quickbooks'))`, nulo para futuros lotes genéricos. Check `lotes_fuente_tipo`: `fuente is null or tipo = 'facturas'` |
| `archivo_hash` | `text` | SHA-256 hexadecimal del contenido (`check (archivo_hash ~ '^[0-9a-f]{64}$')`), nulo en los lotes no QBO |
| `periodo_reporte` | `text` | El rango tal como lo trae QBO (fila 3), solo informativo |
| `facturas_creadas`, `facturas_actualizadas`, `notas_creadas`, `notas_actualizadas`, `omitidas` | `integer not null default 0 check (>= 0)` | Conteos del resultado. `filas` (existente) = documentos del archivo; `rechazadas` (existente) = documentos con error que no se enviaron |
| `monto_facturas`, `monto_notas` | `numeric(14,2) not null default 0` | Totales escritos (creadas + actualizadas, **después** del cambio). `monto` (existente) = `monto_facturas − monto_notas` |

- Índice: ninguno (tabla pequeña). La advertencia de «archivo ya cargado» filtra por `archivo_hash` en `v_lotes`.
- Grants/RLS: sin cambios (`lotes` ya es de solo lectura para `authenticated`).
- Hallazgo latente: `lotes.codigo` usa `lpad(id, 3)`, que trunca desde el id 1,000 (H-P2). Queda fuera de alcance; ver la sugerencia S4.

### 2. `notas_credito` (cabecera)

| Columna | Tipo | Regla |
|---|---|---|
| `id` | `bigint generated always as identity primary key` | |
| `num` | `integer not null` | `check (num > 0)`; `constraint notas_credito_num_unico unique (num)` |
| `fecha` | `date not null` | |
| `mes` | `date generated always as (date_trunc('month', fecha::timestamp)::date) stored` | Igual que en facturas |
| `cliente_id` | `bigint not null references clientes(id)` | |
| `factura_id` | `bigint references facturas(id)` | **Opcional** (factura de origen). La RPC valida que sea del mismo cliente efectivo y esté emitida. Sin FK compuesta: el cliente de la factura puede estar unificado |
| `origen` | `text not null default 'carga'` | `check (origen in ('sistema', 'carga'))`. `sistema` queda reservado (hoy no hay alta manual) |
| `lote_id` | `bigint references lotes(id)` | `check ((origen = 'carga') = (lote_id is not null))` |
| `registrado_por` | `uuid references perfiles(id)` | |
| `creado_en` | `timestamptz not null default now()` | |

- Sin `estado` ni anulación: las notas importadas se corrigen en QBO y se revierten por lote. Si mañana hay alta manual, se agrega `estado` con su check (alter reversible).
- Índices:
  - `notas_credito_mes_idx (mes)`: reportes y cierre.
  - `notas_credito_cliente_idx (cliente_id, fecha)`: reporte por cliente y uso del maestro.
  - `notas_credito_factura_idx (factura_id) where factura_id is not null`.
  - `notas_credito_lote_idx (lote_id) where lote_id is not null`: revertir.
- Trigger `notas_credito_mes_abierto before insert or update or delete … execute function interno.exigir_mes_abierto()`: la función existente cae en su rama genérica por `fecha`. **Comprobar en el humo** (caso NC-3).

### 3. `nota_credito_lineas`

| Columna | Tipo | Regla |
|---|---|---|
| `id` | `bigint identity pk` | |
| `nota_credito_id` | `bigint not null references notas_credito(id) on delete cascade` | |
| `n` | `smallint not null check (n > 0)` | `unique (nota_credito_id, n)` |
| `servicio_codigo` | `text not null references servicios(codigo)` | |
| `descripcion` | `text not null` | |
| `cantidad` | `numeric(10,2) not null check (cantidad > 0)` | Valor absoluto de la cantidad de QBO |
| `precio` | `numeric(12,2) not null check (precio >= 0)` | |
| `subtotal` | `numeric(12,2) generated always as (round(cantidad * precio, 2)) stored` | En positivo: las vistas lo restan |

- Índice: `nota_credito_lineas_servicio_idx (servicio_codigo)`. Sirve a la FK y al reporte por servicio.
- Trigger `nota_credito_lineas_mes_abierto` con la función nueva `interno.exigir_mes_abierto_nota_linea()` (`search_path = ''`, sin `execute` para `public`, `anon` ni `authenticated`). Toma el mes de `notas_credito` por `old.nota_credito_id`/`new.nota_credito_id`, como la rama `factura_lineas`, y lanza `MES_CERRADO` con el mismo formato de `detail`.

### 4. `servicio_alias`

| Columna | Tipo | Regla |
|---|---|---|
| `id` | `bigint identity pk` | |
| `alias` | `text not null check (length(btrim(alias)) > 0)` | Texto de Product/Service de QBO tal cual (por ejemplo, `Fee`) |
| `alias_norm` | `text generated always as (interno.normalizar(alias)) stored` | `constraint servicio_alias_unico unique (alias_norm)` |
| `servicio_codigo` | `text not null references servicios(codigo) on delete cascade` | Como `cliente_alias`: el alias cae con su servicio |
| `creado_en` | `timestamptz not null default now()` | |

- Índice: `servicio_alias_servicio_idx (servicio_codigo)`.
- RLS:
  - `servicio_alias_leer`: usuarios activos.
  - `_crear`, `_modificar` y `_eliminar`: rol `maestros`, para corregir un alias mal elegido.
  - Grants: `select, insert (alias, servicio_codigo), update (servicio_codigo), delete` a `authenticated`.
- Bitácora: trigger `interno.bitacora_maestro('alias de servicio', 'alias')`.
- Regla de la RPC: no se crea un alias cuyo `alias_norm` sea **ya un código de servicio existente** (normalizado), porque sería ambiguo.

### 5. `lote_documentos`

| Columna | Tipo | Regla |
|---|---|---|
| `id` | `bigint identity pk` | |
| `lote_id` | `bigint not null references lotes(id)` | |
| `tipo` | `text not null check (tipo in ('factura', 'nota_credito'))` | |
| `num` | `integer not null` | `unique (lote_id, tipo, num)` |
| `documento_id` | `bigint not null` | id de `facturas` o `notas_credito` (FK polimórfica: no se declara). La integridad la garantiza la RPC. Ver R7 |
| `accion` | `text not null check (accion in ('crear', 'actualizar'))` | Lo omitido no se guarda: solo cuenta en `lotes.omitidas` |
| `antes` | `jsonb` | `check ((accion = 'actualizar') = (antes is not null))`. Foto `{cabecera: {...columnas escribibles...}, lineas: [{n, servicio_codigo, descripcion, cantidad, precio}]}` |
| `total` | `numeric(12,2) not null` | Total escrito por el lote |

- Índices: `lote_documentos_lote_idx (lote_id)` y `lote_documentos_doc_idx (tipo, documento_id)` (historial de un documento).
- RLS: solo lectura para usuarios activos. Escribe la RPC.
- Columnas de la foto: `num`, `fecha`, `cliente_id`, `contrato_id`, `proyecto_id`, `desde`, `hasta`, `estado`, `origen`, `lote_id`, `motivo_anulacion`, `registrado_por`, `emitida_en` y `anulada_en`. Sin `id`, `creado_en` ni columnas generadas (`mes`, `segmento`).

### 6. RPC `contabilizar_lote_facturas(p_lote jsonb, p_documentos jsonb, p_alias jsonb) returns jsonb`

`security definer`, `set search_path = ''`. Rol `analista` (`SIN_PERMISO`). Todo en una transacción.

**Contrato de entrada** (ejemplo sintético):

```json
// p_lote
{ "archivo": "Sales by Customer Detail.csv", "hash": "<64 hex>", "periodo_reporte": "December 1-8, 2026",
  "base": "accrual", "filas": 7, "rechazadas": 1 }
// p_alias
{ "clientes":  [{ "alias": "ACME SOLUTIONS,INC", "cliente_id": 12 }],
  "servicios": [{ "alias": "Fee", "servicio_codigo": "BI:PF:LA" }] }
// p_documentos
[{ "tipo": "factura", "num": 9002, "accion": "actualizar", "fecha": "2026-12-07", "cliente_id": 12,
   "cliente_qbo": "ACME SOLUTIONS,INC", "contrato_id": null, "proyecto_id": null, "factura_origen_num": null,
   "lineas": [{ "servicio_codigo": "BI:OI:HW", "servicio_qbo": "BI:OI:HW", "descripcion": "…",
                "cantidad": 1, "precio": 300.25, "monto": 300.25 }] },
 { "tipo": "nota_credito", "num": 9003, "accion": "crear", "fecha": "2026-12-04", "cliente_id": 7,
   "factura_origen_num": null, "lineas": [{ "servicio_codigo": "BI:PR:HW", "descripcion": "…",
   "cantidad": 1, "precio": 280.17, "monto": 280.17 }] }]
```

En las notas, cantidad, precio y monto llegan **en positivo**: el front ya invirtió el signo.

**Orden de validación y escritura** (primer error lanza y no se escribe nada):

1. **Rol y forma del lote.**
   - `SIN_PERMISO`.
   - `CARGA_DATOS_INVALIDOS`: `p_lote` no es objeto, falta `archivo`, el `hash` no tiene el formato o `p_documentos` no es un arreglo.
   - `CARGA_BASE_NO_ACCRUAL`: `base <> 'accrual'`. Defensa en profundidad: la verificación real del pie está en el dominio.
   - `CARGA_SIN_DOCUMENTOS`: arreglo vacío.
   - Límite: `CARGA_DEMASIADOS_DOCUMENTOS` si hay más de 5,000 documentos o 10,000 líneas en total.
2. `lock table public.periodos in row exclusive mode`, que choca con el `share row exclusive` de `cerrar_mes` (H-C2). Así no se cuela una nota en un mes que se está cerrando, aunque `cerrar_mes` no bloquee `notas_credito`. Mismo orden de bloqueo que `cerrar_mes`: primero `periodos`.
3. **Alias.** Se insertan antes que los documentos.
   - Cliente: que el cliente exista. Si `alias_norm` ya existe para el mismo cliente, no se hace nada. Si existe para otro, `CARGA_ALIAS_OTRO_CLIENTE` (detail = alias). `ALIAS_ES_OTRO_CLIENTE` sale del trigger existente.
   - Servicio: `CARGA_ALIAS_SERVICIO_INVALIDO` (detail = alias) si el servicio no existe, si el alias ya apunta a otro servicio o si el alias es un código existente.
4. **Por documento, en el orden recibido.** Detail de todos los errores = `F:<num>` o `NC:<num>`, más `|extra` cuando aplica.
   - `CARGA_DOC_INVALIDO`: tipo o acción desconocidos, `num` no entero o ≤ 0, o líneas vacías.
   - `CARGA_DOC_REPETIDO`: mismo tipo y número dos veces en el lote.
   - `CARGA_NUM_EN_OTRO_TIPO`: el número existe en la otra tabla, o aparece con los dos tipos en el lote.
   - `CARGA_FECHA_INVALIDA` y `CARGA_FECHA_FUTURA`: contra `interno.hoy()`.
   - `CARGA_MES_CERRADO` (`|YYYY-MM`): mes de la fecha nueva y, al actualizar, también el de la fecha vieja.
   - `CARGA_CLIENTE_INVALIDO` (`|no_existe`, `|inactivo` o `|unificado:<nombre destino>`). El front ya resuelve el cliente unificado al destino; la base no lo resuelve sola.
   - Referencia opcional: `CARGA_REFERENCIA_INVALIDA` (`|doble`, `|otro_cliente:<código>`, `|contrato_no_vigente:<código>` o `|proyecto_cerrado:<código>`), con las mismas reglas de `leer_factura_datos` con `p_emitir = true`. Solo para facturas.
   - Factura de origen (solo notas): `CARGA_FACTURA_ORIGEN_INVALIDA` (`|no_existe`, `|otro_cliente` o `|no_emitida`), comparando el cliente efectivo.
   - Por línea:
     - `CARGA_SERVICIO_INVALIDO` (`|<n>|<código>|no_existe` o `|inactivo`). Aquí sí se valida `servicios.activo`, que H-EA1 dejaba solo al front.
     - `CARGA_LINEA_INVALIDA` (`|<n>`) si la descripción está vacía, la cantidad es ≤ 0 o el precio es < 0, o si `round(cantidad × precio, 2) <> round(monto, 2)`: el servidor exige cuadre exacto al centavo, porque el front ya resolvió la tolerancia.
   - `CARGA_TOTAL_CERO`: total ≤ 0.
   - Acción contra lo existente (`select … for update` del documento existente por `num`):
     - `crear` cuando ya existe → `CARGA_DOC_YA_EXISTE` (el front quedó desactualizado: hay que volver a validar).
     - `actualizar` cuando no existe → `CARGA_DOC_NO_EXISTE`.
     - `actualizar` sobre una anulada → `CARGA_DOC_ANULADO`.
     - `actualizar` con vínculos → `CARGA_DOC_CON_VINCULOS` (`|egresos=n,tickets=m,excedentes=k`). Cuenta **todo** egreso cuya línea es de la factura, en cualquier estado, porque la FK `restrict` no distingue. También tickets con `factura_linea_id` y `excedentes_facturados`.
     - `actualizar` cuando el contenido es **idéntico** a lo existente (misma regla de comparación que el dominio) → no escribe y suma a `omitidas`. Así reintentar es seguro.
   - **`CARGA_SIN_CAMBIOS`** (ajuste del GATE 1: sin lote vacío): si, tras revalidar en el servidor, **no hay nada que crear ni actualizar** (todo quedó omitido), la RPC falla con el mensaje «No hay nada nuevo que cargar» (`detail` = cantidad de documentos omitidos) y **no crea el lote**, ni deja alias ni bitácora de la carga. Ocurre cuando el front quedó desactualizado o alguien cargó el mismo archivo entre la validación y el envío.
5. **Escritura.**
   - Crear el lote (`estado 'en_proceso'`, `tipo 'facturas'`, `fuente 'quickbooks'`, `cargado_por = auth.uid()`).
   - Crear: `insert` de la cabecera (factura: `estado 'emitida'`, `origen 'carga'`, `lote_id`, `registrado_por`, `emitida_en = now()`, `desde`/`hasta` nulos) y de las líneas con `n` = posición. Las líneas se insertan en bloque desde `jsonb_to_recordset`.
   - Actualizar:
     - Se guarda la foto en `lote_documentos.antes`.
     - `update` de la cabecera **en la misma fila** (mismo `id`): `fecha`, `cliente_id`, `origen = 'carga'`, `lote_id`, `estado = 'emitida'` (un borrador del sistema pasa a emitida, con `emitida_en = now()`).
     - `contrato_id`, `proyecto_id`, `desde` y `hasta` **se conservan si el cliente no cambia**; si cambia, quedan nulos, porque la FK compuesta lo exige. Se muestra en la diferencia.
     - Se borran y se reinsertan las líneas (sin vínculos, ya comprobado).
     - Para una histórica con precio negativo, el trigger D30 se dispara al insertar las líneas nuevas con `origen = 'carga'`: como el precio debe ser ≥ 0, ya está validado.
   - `lote_documentos` para cada documento escrito.
   - Al final: conteos y montos en `lotes` y `estado = 'contabilizado'`.
6. **Bitácora.**
   - Una entrada `Contabilizar carga` (entidad `lotes`, registro `L-###`, detalle `«archivo» · N documentos · $total`, `datos` con hash, conteos, montos y la lista de números creados y actualizados).
   - Por cada actualización, `Actualizar factura desde QuickBooks` (o `Actualizar nota de crédito desde QuickBooks`), registro `Factura N`, con `datos = {lote, antes: {fecha, cliente, total, lineas}, despues: {…}}`.
   - Los alias quedan registrados por los triggers.
7. **Devuelve** `{lote_id, codigo, facturas_creadas, facturas_actualizadas, notas_creadas, notas_actualizadas, omitidas, monto}`.

**Regla de «idéntico»**, la misma en SQL y en `dominio`:
- Igual `fecha`, igual `cliente_id`, igual cantidad de líneas.
- Línea a línea, en orden de `n`: igual `servicio_codigo`, `cantidad` y `precio` (a 2 decimales) y la descripción comparada con `btrim(regexp_replace(x, '\s+', ' ', 'g'))` (colapsar espacios y saltos de línea y **después** recortar; con el orden inverso un `\r\n` final dejaba un espacio y daba un falso «cambió»). Esto evita falsos «cambió» por saltos de línea o CRLF. El dominio debe usar la misma regla.
- No se comparan `desde`, `hasta`, la referencia, el origen ni el lote.

### 7. RPC `revertir_lote(p_id bigint, p_motivo text) returns void`

`security definer`. Rol `analista`. Orden de errores:

1. `SIN_PERMISO`, `MOTIVO_CORTO` (< 5) y `LOTE_NO_EXISTE`.
2. `LOTE_TIPO_NO_SOPORTADO`: hoy solo `tipo = 'facturas'`; egresos y tickets quedan para EP-04 genérico.
3. `LOTE_NO_CONTABILIZADO`: ya revertido o en proceso.
4. `lock table public.periodos in row exclusive mode` y `for update` del lote.
5. `LOTE_SUPERADO` (detail = `F:9002 (L-007)` …): algún documento del lote tiene hoy un `lote_id` distinto (otra carga lo actualizó después) o ya no existe.
6. `LOTE_MES_CERRADO` (detail = `YYYY-MM` separados por coma): mes actual de cada documento y, en las actualizaciones, el mes de la foto `antes`.
7. `LOTE_CON_EGRESOS` (detail = códigos `E-00001,…`) y `LOTE_CON_TICKETS` (detail = códigos de ticket): vínculos a líneas de sus facturas. Incluye egresos rechazados y anulados con vínculo, porque la FK no distingue.
   - **`LOTE_CON_NOTAS`** (detail = `NC:9031,…`; agregado al construir): una nota de **otro** lote tiene como factura de origen una factura creada por este lote. Borrarla violaría la FK `notas_credito.factura_id`, así que se bloquea con un error claro: primero hay que revertir esa nota.
   - El bloqueo lo calcula una sola función, `interno.bloqueo_reversion_lote(lote)`, que usan `revertir_lote` y `v_lotes` (así la vista y el error coinciden siempre).
8. **Escritura.**
   - `delete` de las notas creadas (las líneas caen en cascada) y de las facturas creadas (sus líneas y excedentes en cascada).
   - Para cada factura o nota actualizada: `update` de la cabecera desde `antes.cabecera` (vuelve el `origen`, el `lote_id` anterior y el estado), `delete` de las líneas y reinserción desde `antes.lineas`.
   - En las históricas, el orden importa: primero la cabecera vuelve a `origen = 'historico'` y después se reinsertan las líneas, porque el trigger D30 permite precio negativo solo en las históricas.
9. `lotes`: `estado 'revertido'`, `revertido_en`, `revertido_por` y `motivo_reversion`.
10. Bitácora `Revertir carga` (registro `L-###`, detalle = motivo, `datos` con el archivo, los conteos y los números).

### 8. Vistas nuevas (`security_invoker = true`, `where interno.usuario_activo()`, solo `select` a `authenticated`)

| Vista | Columnas |
|---|---|
| `v_lotes` | Las de `lotes` + `cargado_por_nombre`, `revertido_por_nombre`, `documentos_n` y `bloqueo_reversion` (`null`, `'mes_cerrado'`, `'egresos'`, `'tickets'`, `'superado'` o `'no_contabilizado'`, en el mismo orden que la RPC) + `bloqueo_detalle` (texto con meses, códigos o números) |
| `v_lote_documentos` | `lote_id`, `tipo`, `num`, `accion`, `documento_id`, `total`, `fecha` y `cliente_nombre` actuales (nulos si ya no existe), `fecha_antes`, `cliente_antes_nombre` y `total_antes` (desde la foto), `vigente` (`lote_id` actual = este lote) |
| `v_notas_credito` | Cabecera + `total`, `cliente_nombre`, `cliente_efectivo_id`, `cliente_efectivo_nombre`, `factura_num` (origen) y `lote_codigo` |
| `v_documentos_quickbooks` | **Ajuste del GATE 1: facturas faltantes (solo lectura).** Facturas y notas con `origen = 'carga'` de lotes `fuente = 'quickbooks'` **no revertidos**: `tipo` (`factura` / `nota_credito`), `documento_id`, `num`, `fecha`, `mes`, `cliente_id`, `cliente_nombre`, `cliente_efectivo_id`, `cliente_efectivo_nombre`, `total`, `lote_id` y `lote_codigo`. El dominio la filtra por el rango del reporte (`gte`/`lte` sobre `fecha`) y advierte de las que ya no vienen en el archivo. No anula nada. Los valores de `v_lotes.bloqueo_reversion` incluyen también `tipo_no_soportado` (lotes de egresos o tickets) y `notas` |

### 9. Vistas reemplazadas (mismas columnas, mismo orden y tipos)

- `v_resultado_mes`: `ing` = Σ facturas emitidas por `mes` − Σ subtotales de notas por `mes`. Se calcula con dos CTE y una diferencia `coalesce`: un mes con solo notas da ingresos negativos, y es correcto.
- `v_reporte_servicios_mes`: `union all` de `nota_credito_lineas` con `ingresos = -subtotal` por `nc.mes` y `servicio_codigo`.
- `v_reporte_segmentos_mes`: notas con `coalesce(f.segmento, 'a_demanda')` de su factura de origen (O6).
- `v_reporte_clientes_mes`: notas por `coalesce(c.unificado_en, c.id)` de la nota.
- `v_reporte_contratos_mes`: `facturado` resta las notas con factura de origen que tiene `contrato_id`, por `nc.mes`.
- **El humo exige** que, con notas, la suma de `ingresos` de cada `v_reporte_*` del mes siga cuadrando con `v_resultado_mes.ingresos`. Así lo hace ya `humo_reportes` sin notas. En contratos, solo la parte atribuible.

### 10. Permisos

- `revoke all on function` de las 2 RPC `from public, anon` + `grant execute … to authenticated`.
- `interno.exigir_mes_abierto_nota_linea()` sin `execute` para nadie.
- `revoke all` de las 4 tablas y las 3 vistas nuevas `from anon, authenticated` + `grant select … to authenticated` (más los grants de `servicio_alias` del punto 4).
- RLS `enable` en las 4 tablas nuevas, con la política `_leer` de usuario activo.

### 11. Rollback `supabase/rollback/20261208120000_carga_quickbooks.down.sql`

- **Aborta con `CARGAS_QUICKBOOKS_EXISTEN`** si hay filas en `notas_credito` o en `lote_documentos`: perdería documentos o las fotos necesarias para revertir. Como en la 011, primero hay que revertir los lotes desde la app.
- Restaura las 5 vistas **idénticas** a su definición de origen: `v_resultado_mes` de la 006 y las 4 `v_reporte_*` de la 008. Se comprueba con `pg_get_viewdef` contra una base de la 001 a la 011.
- Quita las 3 vistas nuevas, las 2 RPC, la función de trigger, las 4 tablas (`servicio_alias` se pierde: se avisa en la cabecera) y las columnas y checks nuevos de `lotes`.
- Las facturas con `origen = 'carga'` quedan (son válidas sin la 012), pero ya no se pueden revertir desde la app.
- **Destructiva:** la migración, NO. El rollback pierde `servicio_alias` y los conteos de `lotes`.

---

## Diseño del dominio (`src/dominio/carga/`)

Todo puro y testeable. Los textos van en español y los códigos se traducen en `errores.ts`.

| Archivo | Responsabilidad | Firma principal (contrato para C y D) |
|---|---|---|
| `carga/csv.ts` | Lector CSV RFC 4180: comillas, `""` escapado, comas y saltos de línea dentro de comillas, CRLF/LF/CR, BOM UTF-8 al inicio y filas de largo distinto | `parsearCsv(texto: string): string[][]` |
| `carga/quickbooks/tipos.ts` | Tipos compartidos con el store y la UI | `ReporteQbo`, `FilaDetalleQbo` (con `filaArchivo` para citar la fila), `DocumentoQbo` (`tipo: 'factura' \| 'nota_credito' \| 'otro'`, `tipoQbo`, `num`, `numTexto`, `fecha`, `clienteQbo`, `lineas`), `LineaQbo`, `ErrorArchivo`, `ResultadoValidacion`, `DocumentoValidado` (`estado: 'nuevo' \| 'sin_cambios' \| 'con_cambios' \| 'error' \| 'rechazado'`, `hallazgos`, `diferencias`, `actualizable`) |
| `carga/quickbooks/numeros.ts` | Números y fechas de QBO | `parsearMontoQbo('"1,250.00"' \| '$2,599.00' \| '-280.17' \| '(280.17)' \| '-$5.00' \| '')` → `number \| null` (centavos exactos); `parsearFechaQbo('12/07/2026')` → `'2026-12-07' \| null` (fecha real) |
| `carga/quickbooks/reporte.ts` | Estructura del reporte | `leerReporteQbo(filas: string[][]): { reporte: ReporteQbo } \| { error: ErrorArchivo }`. Detecta el título `Sales by Customer Detail`, el rango, la fila de encabezados (columnas **por nombre**, con alias tolerados: `Product/Service` y `Product/Service full name`, `Qty` y `Quantity`, `Rate` y `Sales price`, `Memo/Description` y `Description`), los bloques de cliente, `Total for …`, `TOTAL` y el pie de base (`Accrual Basis` / `Cash Basis` / ausente). Errores de archivo: `ARCHIVO_VACIO`, `ARCHIVO_NO_ES_REPORTE`, `FALTAN_COLUMNAS` (con la lista), `BASE_CASH`, `BASE_DESCONOCIDA`, `TOTAL_CLIENTE_NO_CUADRA` (cliente y montos), `TOTAL_GENERAL_NO_CUADRA`, `DEMASIADAS_FILAS` (> 10,000, HU-04.1 Esc. 3) y `FILA_FUERA_DE_BLOQUE` (detalle sin cliente) |
| `carga/quickbooks/documentos.ts` | Agrupar filas en documentos y resolver líneas | `agruparDocumentos(reporte): DocumentoQbo[]`, en orden de aparición, con `n` = posición. `resolverLineaQbo(cant, precio, monto, tipo)` porta `resolverLinea` de `scripts/migracion/mapeos.ts`. En notas invierte el signo (cantidad −1 → 1, monto −280.17 → 280.17). Cantidad vacía → 1 con precio = monto (advertencia). Si `|cant × precio − monto| <= 0.01` pero no cuadra al centavo con 2 decimales → cantidad 1, precio = monto y `[QB: c × p]` en la descripción (advertencia). Si la diferencia es mayor → error. Monto negativo en una factura, o positivo en una nota → error (O4) |
| `carga/quickbooks/correspondencias.ts` | Clientes y servicios | `resolverClientes(nombresQbo, clientes, alias)`: automático si `normalizarComoBd(nombre)` coincide con `nombre_norm` o `alias_norm`; si el cliente está unificado, pasa a su destino con una advertencia; si no hay coincidencia, sugerencias con `sonParecidos` y la coincidencia sin signos (`normalizar`) primero. `resolverServicios(productosQbo, servicios, aliasServicio)`: automático si el texto es un código existente o un alias; sugerencia si las `notas` de un servicio contienen `Código en QuickBooks: <texto>` (D29) |
| `carga/quickbooks/diferencias.ts` | Comparar con lo existente | `compararDocumento(existente, nuevo): Diferencia[]` con `fecha`, `cliente`, `linea_agregada`, `linea_quitada`, `linea_cambiada` (campo a campo) y `total`. `esIdentico(...)` usa la regla de la sección 6 |
| `carga/quickbooks/validacion.ts` | Reglas por documento | `validarCarga(documentos, contexto, decisiones): ResultadoValidacion`. **Contexto:** clientes, alias, servicios, alias de servicio, facturas y notas existentes por número (con líneas, estado, origen, lote, vínculos y mes cerrado), periodos, hoy y lotes con el mismo hash. **Decisiones:** correspondencias elegidas, números a actualizar y referencias opcionales. **Reglas:** tipo soportado, número entero, mismo número con otro cliente, otra fecha u otro tipo dentro del archivo, fecha válida y no futura, mes cerrado (nuevo y viejo), cliente resuelto, activo y no unificado, servicio resuelto, existente y activo, líneas (`resolverLineaQbo`), total > 0, existente (idéntico → `sin_cambios`; con cambios → `con_cambios` y `actualizable` si no está anulada, sin vínculos y con los meses abiertos), número en el otro tipo en SiFi. **Resumen:** KPI de documentos, nuevos, sin cambios, con cambios (confirmados y sin confirmar), con error, rechazados y totales |
| `carga/quickbooks/payload.ts` | Armar la llamada a la RPC | `armarPayload(resultado, decisiones, archivo): { p_lote, p_documentos, p_alias }`. Solo documentos `nuevo` y `con_cambios` confirmados. Los alias son las correspondencias **elegidas** por el usuario (las automáticas no se reenvían) |
| `carga/quickbooks/textos.ts` | Textos de pantalla | Mensajes de cada hallazgo y error de archivo, incluida la instrucción para cambiar a Accrual y activar el pie de base |
| `dominio/errores.ts` (modificar) | Traducción | Códigos `CARGA_*`, `LOTE_*` y `CARGAS_QUICKBOOKS_EXISTEN` en `CodigoNegocio` y `MENSAJES_NEGOCIO`. `enriquecerMensaje` interpreta `F:<num>` / `NC:<num>` y los sufijos `\|…` («Factura 9002: el mes Oct 2026 está cerrado») |
| `dominio/factura.ts` (modificar) | Solo lectura de lo importado | En `situacionDetalle`, rama `origen === 'carga'`: texto «Importada de QuickBooks (L-###): se corrige en QuickBooks y se vuelve a importar.» Se mantiene sin acciones. `FACTURA_DE_LOTE` en `errores.ts` pasa a decir lo mismo |

**Fixtures:** solo sintéticos, en `src/dominio/carga/quickbooks/__tests__/fixtures/` como cadenas TS. Llevan nombres inventados (`ACME SOLUTIONS,INC`, `Cliente Ejemplo Uno LLC`), números 9001 en adelante y descripciones multilínea inventadas, y reproducen la **forma** del reporte real: cabeceras, comillas, miles con coma, `$` en los totales, `Credit Memo` negativo, `Fee`, `IN:NSu:LA`, pie Accrual y pie Cash. **Prohibido** copiar filas de los CSV de `~/Downloads`.

---

## Archivos a crear/modificar

### Chunk A · Migración, rollback y humo (Data/DBA) — independiente

- `supabase/migrations/20261208120000_carga_quickbooks.sql` — crear. Secciones 1 a 10 del diseño, con la cabecera de GATE 1 (D-QB1 a D-QB8), reversible, destructiva NO y dependencias 001 a 011.
- `supabase/rollback/20261208120000_carga_quickbooks.down.sql` — crear. Sección 11.
- `supabase/tests/humo_carga_quickbooks.sql` — crear. Sobre stub + **todas** las migraciones, con meses relativos (`pg_temp.mes(k)`) y semillas con `proveedor_id` (copiar el bloque de semilla de `humo_eliminar_anular.sql`). Casos en el plan de pruebas.
- `documentacion/03-modelo-datos.md` — modificar. Sección «Migración 012 · Carga de QuickBooks», filas nuevas en «Contrato de las RPC» (`contabilizar_lote_facturas` y `revertir_lote` implementadas), D-QB1 a D-QB8 en «Decisiones» cuando se aprueben, y `notas_credito` en el diagrama.
- `gate2.sh` (scratchpad de la sesión anterior, fuera del repo) — agregar `carga_quickbooks` a la lista y al `case` de «todas las migraciones». Comprobar que `humo_proveedores`, `humo_migracion`, `humo_eliminar_anular` y `humo_migracion_maestros` siguen en verde con la 012 aplicada.

### Chunk B · Dominio: parser, validación y textos — independiente de A (solo depende del contrato de la sección 6)

- `src/dominio/carga/csv.ts` — crear.
- `src/dominio/carga/quickbooks/tipos.ts` — crear. **Primero**: C y D lo importan.
- `src/dominio/carga/quickbooks/numeros.ts`, `reporte.ts`, `documentos.ts`, `correspondencias.ts`, `diferencias.ts`, `validacion.ts`, `payload.ts` y `textos.ts` — crear.
- `src/dominio/carga/__tests__/csv.spec.ts` y `src/dominio/carga/quickbooks/__tests__/*.spec.ts` (uno por archivo) + `__tests__/fixtures/reportes.ts` — crear.
- `src/dominio/errores.ts` — modificar (códigos nuevos) + `src/dominio/__tests__/errores*.spec.ts` si existe (el builder lo verifica).
- `src/dominio/factura.ts` — modificar el texto de la rama `carga` + ajustar `factura.reglas.spec.ts` y los specs de vista que afirmen el texto viejo (`FacturaDetalleReglas.spec.ts`; buscar «se corrige revirtiendo el lote»).

### Chunk C · Servicios y store — depende de B1 (`tipos.ts`) y del contrato de A (nombres de RPC y vistas). Se puede hacer en paralelo con mocks

- `src/servicios/carga.ts` — crear.
  - `leerContextoCarga()`: clientes con alias (`v_clientes_listado`), servicios (con `activo` y `notas`), `servicio_alias`, periodos y hoy. Reutiliza lo que ya existe en `servicios/clientes.ts`, `servicios.ts` y `periodos.ts`.
  - `documentosExistentes(nums)`: `v_facturas_listado` + `v_factura_lineas` y `v_notas_credito` + `nota_credito_lineas`, filtrados con `.in('num', …)` en bloques de 200 números y paginados con `paginado.ts`.
  - `lotesConHash(hash)`.
  - `contabilizarLoteFacturas(payload)` → `rpc('contabilizar_lote_facturas')`.
  - `listarLotes()` (`v_lotes`), `detalleLote(id)` (`v_lotes` + `v_lote_documentos`) y `revertirLote(id, motivo)`.
- `src/stores/carga.ts` — crear. Estado del asistente:
  - `paso` 1 a 4, `archivo` (nombre y hash), `errorArchivo`, `reporte`, `documentos`, `decisiones` (`clientes`, `servicios`, `actualizar: Set<num>`), `resultado` y `lote`.
  - Acciones: `leerArchivo(file)` (texto + SHA-256 con `crypto.subtle`), `cargarContexto`, `validar` (pura, se recalcula al cambiar decisiones), `elegirCliente`, `elegirServicio`, `alternarActualizar`, `contabilizar` (en caso de error del servidor: `traducirError` y recargar el contexto + `validar`, porque `CARGA_DOC_YA_EXISTE` indica datos viejos), `reiniciar`, `cargarLotes`, `revertir`.
  - Getters: `pendientesCorrespondencia`, `puedeAvanzar`, `contabilizables` y `textoBotonContabilizar`.
- `src/servicios/__tests__/carga.spec.ts` y `src/stores/__tests__/carga.spec.ts` — crear.

### Chunk D · UI — depende de C. D1 y D2 en paralelo (archivos disjuntos)

- **D1 · Asistente**
  - `src/views/carga/CargaView.vue` — modificar (reemplaza `EnConstruccion`). Encabezado, indicador de 4 pasos (1 Archivo, 2 Correspondencias, 3 Validación, 4 Resultado), `<RouterView>` para el panel de lote y la sección «Lotes recientes» (monta `LotesRecientes.vue` de D2).
  - `src/views/carga/PasoArchivo.vue` — crear. Tipo fijo «Facturas de QuickBooks (Sales by Customer Detail, CSV)», `<input type="file" accept=".csv">`, lectura en el navegador (sin subirlo a storage), errores de archivo con su instrucción y resumen (rango, clientes, documentos, total, advertencia de hash repetido).
  - `src/views/carga/PasoCorrespondencias.vue` — crear. Dos tablas: clientes QBO → selector de cliente con las sugerencias primero y enlace «Crear cliente» que abre `/maestros/clientes/nuevo` en otra pestaña (O8); servicios QBO → selector de código activo. «Validar» queda deshabilitado mientras falte alguna.
  - `src/views/carga/PasoValidacion.vue` — crear. KPI con `TarjetasKpi`, chips de filtro (Todos, Nuevos, Con cambios, Sin cambios, Errores, Rechazados), tabla con `TablaDatos` (documento, tipo, cliente, fecha, total, estado, detalle), fila expandible con `DiferenciaDocumento` y la casilla «Actualizar con los datos de QuickBooks» solo si es `actualizable`, y el botón «Contabilizar N documentos (X sin cambios, Y rechazados)», deshabilitado si N = 0.
  - `src/views/carga/DiferenciaDocumento.vue` — crear. Antes y después de fecha, cliente, líneas (agregada, quitada o cambiada) y total.
  - `src/views/carga/PasoResultado.vue` — crear. Lote L-###, conteos y montos, enlace al lote y «Nueva carga».
  - `src/views/__tests__/CargaView*.spec.ts` — crear (flujos con el store y los servicios simulados).
- **D2 · Lotes y reversión**
  - `src/views/carga/LotesRecientes.vue` — crear. Tabla de `v_lotes` con código, fecha, archivo, documentos, monto y estado; enlace al panel.
  - `src/views/carga/LoteDetallePanel.vue` — crear. Usa `PanelLateral`: datos del lote, documentos (`v_lote_documentos`) y alerta de `bloqueo_reversion` con su detalle. Si no hay bloqueo y `puede('lote.revertir')`: motivo (≥ 5, `validarMotivo`) y «Revertir lote».
  - `src/router/rutas.ts` — modificar. Hija de `carga`: `{ path: 'lotes/:id', name: 'carga-lote', component: LoteDetallePanel, props: true, meta: { titulo: 'Lote', seccion: 'Operación', panel: true } }`.
  - `src/views/__tests__/LoteDetallePanel.spec.ts` — crear.

**Paralelismo:** A ‖ B desde el inicio. C empieza cuando exista `tipos.ts` (B1) y usa el contrato de A con mocks. D1 ‖ D2 después de C. Archivos compartidos con un solo dueño: `errores.ts` y `factura.ts` → B; `CargaView.vue` → D1; `rutas.ts` → D2. La integración real (RPC contra la base) se prueba cuando el usuario aplique la 012 (`db push`).

---

## Plan de pruebas

### Humo SQL (`humo_carga_quickbooks.sql`, todos ✅)

- **Esquema.**
  - QB-1: existen las 4 tablas, las columnas de `lotes`, los checks, los índices y RLS activada.
  - QB-2: `anon` no lee; `authenticated` no tiene `insert`/`update`/`delete` sobre `notas_credito`, `nota_credito_lineas`, `lote_documentos` ni `lotes`.
  - QB-3: las funciones fijan `search_path`.
- **Camino feliz.**
  - QB-4: un lote con 2 facturas nuevas, 1 nota y 2 alias (cliente y servicio) crea el lote `contabilizado` con sus conteos y montos, documentos `origen 'carga'` con su `lote_id`, `lote_documentos` y las bitácoras «Contabilizar carga», «Crear alias» y «Crear alias de servicio».
  - QB-5: una factura histórica (`origen 'historico'`, mes abierto) con cambios y `accion 'actualizar'` mantiene su id, cambia fecha y líneas, pasa a `origen 'carga'` y guarda la foto `antes`, y deja la bitácora «Actualizar factura desde QuickBooks».
  - QB-6: `actualizar` con contenido idéntico → `omitidas = 1` y sin escritura.
  - QB-6c a QB-6f (ajuste «sin lote vacío»): si todo es idéntico, `CARGA_SIN_CAMBIOS`: no crea el lote ni gasta su número, y tampoco deja alias ni bitácora.
- **Errores, uno por código y en orden.**
  - QB-7: sin el rol analista → `SIN_PERMISO`; usuario inactivo → `SIN_PERMISO`.
  - QB-8: `CARGA_BASE_NO_ACCRUAL`, `CARGA_SIN_DOCUMENTOS` y `CARGA_DATOS_INVALIDOS`.
  - QB-9: `CARGA_DOC_REPETIDO` y `CARGA_NUM_EN_OTRO_TIPO`, en el lote y contra la base.
  - QB-10: `CARGA_FECHA_FUTURA` y `CARGA_MES_CERRADO` (mes nuevo cerrado y, al actualizar, mes viejo cerrado).
  - QB-11: `CARGA_CLIENTE_INVALIDO` (inactivo y unificado).
  - QB-12: `CARGA_SERVICIO_INVALIDO` (inexistente e inactivo).
  - QB-13: `CARGA_LINEA_INVALIDA` (monto ≠ cant × precio, precio < 0).
  - QB-14: `CARGA_DOC_YA_EXISTE`, `CARGA_DOC_NO_EXISTE`, `CARGA_DOC_ANULADO` y `CARGA_DOC_CON_VINCULOS` (egreso vinculado, ticket vinculado).
  - QB-15: `CARGA_ALIAS_OTRO_CLIENTE` y `CARGA_ALIAS_SERVICIO_INVALIDO`.
  - QB-16: `CARGA_FACTURA_ORIGEN_INVALIDA`.
- **Atomicidad.** QB-17: un lote con 3 documentos y el tercero inválido no deja lote, documentos, alias ni bitácora.
- **Mes cerrado como segunda defensa.**
  - NC-3: `insert` directo (como dueño) de una nota o una línea de nota en un mes cerrado → `MES_CERRADO`.
  - NC-4: `update` de la fecha de una nota hacia un mes cerrado → `MES_CERRADO`.
- **Reportes.**
  - QB-18: con una nota de $280.17 en M1, `v_resultado_mes.ingresos` de M1 baja $280.17.
  - QB-19: `v_reporte_servicios_mes`, `_segmentos_mes` y `_clientes_mes` restan lo mismo y su suma de ingresos de M1 cuadra con `v_resultado_mes`.
  - QB-20: una nota con factura de origen con contrato resta en `v_reporte_contratos_mes.facturado`; sin factura de origen, no cambia.
  - QB-21: tras `cerrar_mes(M1)`, los ingresos de M1 no cambian. Una nota nueva en M1 ya no se puede cargar.
- **Reversión.**
  - QB-22: revertir el lote de QB-4 borra lo creado y deja el lote `revertido` y la bitácora «Revertir carga».
  - QB-23: revertir el lote de QB-5 restaura la factura **idéntica**: fecha, cliente, líneas (con precio negativo si lo tenía, D30), `origen 'historico'` y `lote_id` nulo.
  - QB-24: `LOTE_SUPERADO` (L1 crea 9001, L2 la actualiza → revertir L1 falla; revertir L2 y después L1 funciona).
  - QB-25: `LOTE_MES_CERRADO`, `LOTE_CON_EGRESOS` y `LOTE_CON_TICKETS`.
  - QB-26: `MOTIVO_CORTO`, `LOTE_NO_CONTABILIZADO` (revertir dos veces) y `LOTE_TIPO_NO_SOPORTADO`.
  - QB-27: `v_lotes.bloqueo_reversion` coincide con el error que daría la RPC en cada caso.
  - QB-25h/QB-27d: `LOTE_CON_NOTAS`.
  - QB-30: `v_notas_credito`, `v_lote_documentos`, `v_lotes` y `v_documentos_quickbooks` (facturas faltantes): lista lo importado vigente, no lo del sistema y deja de listar lo revertido.
- **Solo lectura.** QB-28: `anular_factura`, `guardar_borrador` y `eliminar_borrador` sobre una factura importada → `FACTURA_DE_LOTE`. Las RPC no se tocaron.
- **Concurrencia.** QB-29: el cuerpo de las RPC contiene `lock table public.periodos`. La carrera real con `cerrar_mes` se prueba a mano en staging con dos sesiones.
- **Rollback** (aparte, documentado en la cabecera):
  - Con notas → aborta con `CARGAS_QUICKBOOKS_EXISTEN`.
  - Sin datos de carga → `pg_get_viewdef` de las 5 vistas idéntico al de una base de la 001 a la 011. Se reaplica la 012 sin errores y `humo_eliminar_anular.sql` pasa sobre la base revertida.
- **Regresión:** `humo_proveedores`, `humo_migracion`, `humo_eliminar_anular` y `humo_migracion_maestros` en verde con la 012 aplicada.

### Vitest — dominio (chunk B)

- **`csv`**:
  - Comillas con comas (`"ACME SOLUTIONS,INC"`).
  - Salto de línea dentro de comillas (descripción de 5 líneas).
  - `""` escapado, CRLF, BOM y última línea sin `\n`.
  - Filas vacías.
  - Campo vacío al final (`…,`).
- **`numeros`**:
  - `"1,250.00"` → 1250; `$2,599.00` → 2599; `-280.17`; `(280.17)` → −280.17; `-$5.00`; vacío → null; `abc` → null.
  - Fechas `12/07/2026` → ISO; `02/30/2026` → null; `2026-12-07` → null (formato inesperado).
- **`reporte`**:
  - Reporte Accrual sintético completo → N clientes y N filas.
  - Pie Cash → `BASE_CASH`; sin pie → `BASE_DESCONOCIDA`.
  - Encabezado con alias de columnas (`Qty`, `Rate`).
  - Falta `Amount` → `FALTAN_COLUMNAS`.
  - `Total for` que no cuadra; `TOTAL` que no cuadra.
  - Otro reporte (`Profit and Loss`) → `ARCHIVO_NO_ES_REPORTE`.
  - 10,001 filas → `DEMASIADAS_FILAS`.
  - Cliente con comas y comillas.
- **`documentos`**:
  - Agrupa líneas por `(tipo, num)` y conserva el orden.
  - Credit Memo → nota con valores positivos.
  - Cantidad vacía → 1 (advertencia).
  - Tolerancia 0.01 → `[QB: …]` (advertencia).
  - Diferencia mayor → error.
  - Monto negativo en una Invoice → error.
  - `Sales Receipt` → `otro`.
  - `Num` no entero → error.
- **`correspondencias`**:
  - Coincidencia exacta por `normalizarComoBd` (mayúsculas, tildes y espacios).
  - Por alias.
  - Cliente unificado → destino + advertencia.
  - Sin coincidencia → sugerencias (`sonParecidos`), con la coincidencia sin signos primero (`ACME SOLUTIONS INC` frente a `Acme Solutions, Inc`).
  - Servicio por código, por alias y sugerido por `notas` (D29).
- **`diferencias`**:
  - Igual salvo espacios y CRLF en la descripción → idéntico.
  - Cambio de fecha, cliente, línea agregada, quitada o cambiada y total.
  - El caso tipo «9002: 10/06 $475.25 → 12/07 $750.25» lista fecha, líneas y total.
- **`validacion`** — un caso por Gherkin:
  - Esc. 8 a 14 y 16.
  - Misma factura con dos clientes o dos fechas.
  - Mismo número como factura y nota.
  - Número que en SiFi es del otro tipo.
  - Mes viejo cerrado al actualizar.
  - Anulada.
  - Con vínculos.
  - Borrador del sistema con cambios → actualizable.
  - Sin confirmar → no se envía.
  - KPI que cuadran con la tabla.
- **`payload`**:
  - Solo `nuevo` y `con_cambios` confirmados.
  - Notas en positivo.
  - Los alias son solo los elegidos a mano.
  - Hash y conteos.
- **`errores`**:
  - Cada `CARGA_*` y `LOTE_*` traducido.
  - `F:9002|2026-10` → «Factura 9002: Oct 2026 está cerrado…».
- **`factura.situacionDetalle`**: el texto nuevo de la rama `carga`.

### Vitest — servicios, store y vistas (chunks C y D)

- **`servicios/carga`**:
  - `documentosExistentes` parte los números en bloques y pagina.
  - Llama la RPC con los 3 parámetros.
  - Los errores se propagan.
- **`stores/carga`**:
  - Flujo de pasos.
  - `puedeAvanzar` bloquea ante un error de archivo o correspondencias pendientes.
  - Revalida al elegir una correspondencia.
  - `contabilizar` éxito → paso 4.
  - `CARGA_DOC_YA_EXISTE` → recarga el contexto, revalida y muestra el aviso.
  - `revertir`.
- **`CargaView` / pasos**:
  - Esc. 1 a 3 con archivos sintéticos (`File`).
  - Esc. 6 y 7: selector + guardar.
  - Esc. 13: diferencia visible y casilla.
  - Esc. 19: botón deshabilitado.
  - Esc. 23: sin el rol analista no hay botones.
- **`LoteDetallePanel`**:
  - Esc. 21: motivo < 5 deshabilita; éxito → aviso y recarga.
  - Esc. 22: cada `bloqueo_reversion` con su texto y sin la acción.

### Criterios de aceptación → casos

| Gherkin | Dominio | Store/Vista | Humo SQL |
|---|---|---|---|
| Esc. 1 a 4 (archivo) | reporte, numeros, csv | CargaView/PasoArchivo | QB-8 (base) |
| Esc. 5 a 7 (correspondencias) | correspondencias | PasoCorrespondencias | QB-4, QB-15 |
| Esc. 8 y 9 (servicio, línea) | documentos, validacion | PasoValidacion | QB-12, QB-13 |
| Esc. 10 y 11 | validacion | — | QB-9, QB-10 |
| Esc. 12 a 14 (existentes) | diferencias, validacion | DiferenciaDocumento | QB-5, QB-6, QB-14 |
| Esc. 15 (nota) | documentos | — | QB-4, QB-18 a QB-21 |
| Esc. 16 (otro tipo) | documentos, validacion | PasoValidacion | — |
| Esc. 17 (hash) | validacion | PasoArchivo | — |
| Esc. 18 y 19 (contabilizar) | payload | PasoResultado, store | QB-4, QB-17 |
| Esc. 20 (solo lectura) | factura.situacionDetalle | FacturaDetallePanel (spec existente) | QB-28 |
| Esc. 21 y 22 (revertir) | — | LoteDetallePanel | QB-22 a QB-27 |
| Esc. 23 (permiso) | — | CargaView, LoteDetallePanel | QB-7 |

Caso real informado (factura 3874: migrada el 10/06/2026 por $475.25, en QBO el 12/07/2026 por $750.25): se verifica **a mano en staging** tras el `db push`, con el CSV real cargado en el navegador (nunca en el repo). Debe aparecer «Con cambios» con fecha, líneas y total; al confirmarla queda en Dic 2026 con origen carga, y al revertir el lote vuelve a Oct 2026 como histórica.

---

## Decisiones abiertas (para el usuario, en el GATE 1)

| # | Pregunta | Recomendación |
|---|---|---|
| O1 | `desde`/`hasta` de lo importado | **Nulos** (como el histórico sin fechas de servicio). Alternativa: primer y último día del mes de la fecha, que sería un dato inventado |
| O2 | Referencia contrato o proyecto | **Vacía** (segmento `a_demanda`). Riesgo R2: los reportes por segmento y por contrato pierden lo recurrente. La RPC ya acepta una referencia opcional; agregar en el paso 3 un selector opcional por factura, con una sugerencia si el cliente tiene un solo contrato vigente, es poco trabajo (mismo chunk D1) |
| O3 | Actualizar una factura con egresos, tickets o excedente vinculados | **Bloquear** (`CARGA_DOC_CON_VINCULOS`): se desvincula y se vuelve a importar. Alternativa: actualizar las líneas por `n` en el lugar, con riesgo de dejar vínculos a líneas que ya significan otra cosa |
| O4 | Líneas de factura con monto negativo (descuentos de QBO) | **Error del documento** (la app mantiene precio ≥ 0, D30). Alternativa: permitirlas en `origen = 'carga'` cambiando el trigger D30 (GATE aparte) |
| O5 | Sales Receipt / Refund Receipt / Journal Entry | **Rechazar el documento** con el motivo. Si se usan Sales Receipts como venta real, haría falta tratarlos como factura |
| O6 | Segmento de una nota sin factura de origen | **`a_demanda`** |
| O7 | Cliente inactivo en SiFi con facturas nuevas en QBO | **Error** con «Actívalo en Clientes». Alternativa: advertencia |
| O8 | Cliente que no existe en SiFi | Enlace a **Clientes → Nuevo** en otra pestaña (rol maestros, como D37) y «Volver a validar». No se crea desde la carga |
| O9 | Notas en `v_proyectos.facturado` y `v_clientes_listado.facturado` | **Fuera de alcance**, migración aparte si se quiere |
| O10 | ¿Dónde se ven las notas de crédito? | En el detalle del lote (`v_lote_documentos`) y en los reportes. Un listado en Facturación queda fuera de alcance (S1) |
| O11 | D-QB1: `origen 'carga'` frente a `'quickbooks'` | **`'carga'` + `lotes.fuente`** |
| O12 | D-QB7: el analista crea alias de clientes | **Sí**, solo desde la carga y con bitácora |

## Riesgos

- **R1 · Cuadre de la migración.** Actualizar históricas e importar facturas de oct-2026 hace que `v_cuadre_migracion` muestre diferencias (bloqueantes en `facturas_n`, `lineas_n` y `facturado_*`; informativa en `resumen_ingresos_2026_01_10`). Hay que comunicarlo en la pantalla de Migración. Como sugerencia, una nota en el cuadre de que las diferencias posteriores vienen de cargas de QBO.
- **R2 · Segmentos.** Sin referencia, todo lo importado es `a_demanda`, y los reportes por segmento y contrato se degradan (O2).
- **R3 · Variaciones del CSV de QBO.**
  - Nombres de columna por configuración o idioma.
  - Negativos con paréntesis.
  - Pie de base oculto.
  - Columnas extra.
  - Mitigación: columnas por nombre con alias, error explícito y fixtures por variante. Si QBO está en otro idioma, `ARCHIVO_NO_ES_REPORTE`. Los ejemplos reales que se vieron están en inglés de EE. UU.
- **R4 · Falsos «cambió» en el histórico.** Las descripciones migradas pueden diferir de QBO (por ejemplo, `[QB: …]` agregado por `resolverLinea` en la migración). El asistente pedirá confirmar actualizaciones que solo cambian el texto. La diferencia debe mostrar con claridad cuando es «solo descripción».
- **R5 · `uso_maestro` (011) no conoce las tablas nuevas.**
  - Eliminar un servicio usado solo por una nota, o un cliente con solo notas, cae en la FK y responde `MAESTRO_EN_USO` con `referencia_nueva` («acaba de usarse»): no corrompe datos, pero el mensaje engaña. Un servicio con solo alias de servicio se borra con su alias (cascada), como `cliente_alias`.
  - Sugerencia S2: migración aparte que sume `notas_credito` y `lineas_nota_credito` a `uso_maestro` y a `usoMaestro.ts`.
- **R6 · Front de Reportes y Cierre.** Supongo que no suma facturas por su cuenta; si lo hiciera, no restaría las notas. El builder de A o B debe comprobarlo con grep de `factura` en `dominio/reportes` y `stores/reportes.ts`.
- **R7 · `lote_documentos.documento_id` sin FK** (polimórfico). Si alguien borra un documento por fuera de la RPC (solo el dueño de la base), la vista lo muestra como «ya no existe» y `revertir_lote` responde `LOTE_SUPERADO`.
- **R8 · Lo que no se toca.** `v_periodos` no cuenta las notas en su primer mes, y `cerrar_mes` no bloquea `notas_credito` (mitigado con el `lock` de `periodos`).
- **R9 · Tamaño.** 10,000 filas son unos 3 MB de JSON. Inserción en bloque con `jsonb_to_recordset`; medir en staging. Si pasa el límite, partir en bloques dentro del mismo lote (A13).
- **R10 · Datos de clientes.** Los CSV reales no entran al repo: los fixtures son sintéticos y la prueba con el archivo real es manual en staging.
- **R11 · Choque con un número manual.** Una nota de QBO cuyo número coincida con una factura creada con «Nueva factura» da `CARGA_NUM_EN_OTRO_TIPO`, y hay que resolverlo a mano.

## Sugerencias fuera de alcance

- S1: chip «Notas de crédito» (o una pestaña) en Facturación, sobre `v_notas_credito`.
- S2: sumar notas y alias de servicio a `uso_maestro` (R5).
- S3: deducir la factura de origen de una nota: misma descripción, servicio y precio en una factura del mismo cliente, como sugerencia en el paso 3.
- S4: corregir el `lpad` de `lotes.codigo` y `tecnicos.codigo` (H-P2).
- S5: pantalla de mantenimiento de `servicio_alias` en Maestros → Servicios.
- S6: importar también desde `.xlsx` (SheetJS, A13). Hoy solo CSV.
