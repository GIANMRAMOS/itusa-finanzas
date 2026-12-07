# Modelo de datos — ITUSA Sistema Financiero — 2026-12-06

> Autor: Data/DBA · Modo: **diseño nuevo**, sobre la propuesta inicial de [02-arquitectura.md](02-arquitectura.md#modelo-de-datos-inicial).
> Insumos: [OnePage](00-onepage.md) (D1 a D9), [historias](historias/) y los datos del prototipo.
> Entregables:
> - Migración [`supabase/migrations/20261206120000_esquema_inicial.sql`](../supabase/migrations/20261206120000_esquema_inicial.sql) y su rollback en `supabase/rollback/`.
> - Migración 002 de maestros [`supabase/migrations/20261206130000_maestros.sql`](../supabase/migrations/20261206130000_maestros.sql) y su rollback en `supabase/rollback/`.
> - Migración 003 de facturación [`supabase/migrations/20261206140000_facturacion.sql`](../supabase/migrations/20261206140000_facturacion.sql) y su rollback en `supabase/rollback/`.
> - Migración 004 de egresos [`supabase/migrations/20261206150000_egresos.sql`](../supabase/migrations/20261206150000_egresos.sql) y su rollback en `supabase/rollback/`.
> - Migración 005 de horas [`supabase/migrations/20261206160000_horas.sql`](../supabase/migrations/20261206160000_horas.sql) y su rollback en `supabase/rollback/`.
> - Pruebas de humo en [`supabase/tests/`](../supabase/tests/): **32 de 32 casos ✅** en Postgres 17 (esquema inicial), **51 de 51** en `humo_maestros.sql`, **126 de 126** en `humo_facturacion.sql`, **151 de 151** en `humo_egresos.sql` y **141 de 141** en `humo_horas.sql`.

## Contexto del dominio

El modelo gira en torno a una idea del prototipo: **la línea de factura es el centro**, y a ella se unen los costos (egresos) y la mano de obra (tickets). **El mes es el candado:** cuando se cierra, nada de lo que cae en él cambia.

```
clientes ─┬─< contratos ─┐
          ├─< proyectos ─┤ (la referencia siempre es del mismo cliente)
          │              ▼
          ├─< facturas ─< factura_lineas ─< egresos   (costo directo vinculado)
          │                     ▲
          └─< tickets ──────────┘                      (horas facturadas)
                 │
           tecnicos (costo hora)          categorias_gasto ─< egresos

periodos (candado por mes) · lotes (origen de cargas) · bitacora (solo inserción)
perfiles ─< usuario_roles (varios roles por usuario)
```

**Volumen:** unas 13,000 filas al migrar y unos pocos miles por año. Con esto, el diseño prioriza la **integridad** sobre el rendimiento.

---

## Cambios respecto de la propuesta de Architect

| # | Severidad | Hallazgo | Decisión |
|---|---|---|---|
| H1 | 🔴 | **Unificar clientes choca con el mes cerrado.** HU-05.2 dice que las facturas del origen "pasan al destino". Si se cambia el `cliente_id` de facturas históricas, el trigger de mes cerrado lo rechaza, y si se permitiera, se reescribiría lo ya reportado | **No se mueve nada.** El origen queda con `unificado_en = destino` y las vistas resuelven el **cliente efectivo** (`cliente_efectivo_id`). Los reportes agrupan por ese campo. El escenario de la HU se cumple sin tocar el histórico, y la unificación se puede deshacer |
| H2 | 🔴 | **Encontrado en las pruebas:** en un trigger BEFORE, Postgres todavía no calculó las columnas generadas. El trigger de mes cerrado leía `mes` vacío y **dejaba insertar en meses cerrados** | El trigger calcula el mes desde `fecha`. Lo cubren los casos 1 y 3 |
| H3 | 🟠 | **Supabase da todos los permisos de tabla** a `anon` y `authenticated` por defecto. Un permiso por columna no anula uno de tabla: con eso, el rol Maestros podía tocar `unificado_en` | La migración **quita todos los permisos** y da solo los necesarios. Lo cubre el caso 26 |
| H4 | 🟠 | **Vínculos de un mes cerrado:** facturar en diciembre un ticket de noviembre, o vincular después un egreso de noviembre, con noviembre ya cerrado, cambia una fila de un mes cerrado | **Excepción acotada solo al vínculo (D10, D11):** en `tickets` solo puede cambiar `factura_linea_id`; en `egresos`, solo `factura_linea_id`, `cliente_id`, `contrato_id` y `proyecto_id`. Montos, fechas, estado y clasificación siguen bloqueados. Lo cubren los casos 5 a 8 |
| H5 | 🟠 | **Usuarios y bitácora:** si la Edge Function crea el perfil con la service role, no hay `auth.uid()` y la bitácora quedaría sin usuario | La Edge Function **solo crea la cuenta** en Auth. Perfil y roles se guardan con una RPC llamada con la sesión del admin. Cambia el alcance de A11 |
| H6 | 🟡 | `segmento` lo fijaba un trigger | **Columna generada** a partir de la referencia: no se puede escribir ni desalinear (regla 4) |
| H7 | 🟡 | `contrato_id` y `cliente_id` podían ser de clientes distintos | **FK compuestas** `(contrato_id, cliente_id)` y `(proyecto_id, cliente_id)` en facturas, egresos y tickets. Lo cubre el caso 12 |
| H8 | 🟡 | Claves de negocio como clave primaria (`num`, `CTR-###`…) | Clave **`bigint` identity** en todas las tablas, más un `codigo` legible, único y generado (C001, CTR-001, PRY-1001, E-00001, L-001, T01). Excepciones con clave natural: `servicios.codigo` (formato fijo), `facturas.num` (viene de QuickBooks) y `tickets.codigo` (viene de NinjaOne) |
| H9 | 🟡 | El mes como `char(7)` | `date` con el día 1 (`2026-11-01`), generado desde `fecha`. Permite comparar y ordenar fechas sin convertir texto |

---

## Decisiones justificadas

### Normalización
- **Tercera forma normal** en todo, con tres desnormalizaciones deliberadas:
  1. **Valores `_cierre`** en `egresos` (naturaleza y grupo) y en `tickets` (horas a cobrar, tarifa y costo hora). Son una foto que se toma al cerrar el mes (D6, D7). Mientras el mes está abierto quedan nulos y las vistas calculan en vivo con `coalesce(_cierre, valor en vivo)`.
  2. **`mes`** generado en facturas, egresos y tickets: evita repetir `date_trunc` en cada filtro y permite indexarlo.
  3. **`subtotal`** generado en `factura_lineas`, redondeado a 2 decimales.
- **No se guarda** ningún total de factura, margen ni estado de facturación de los tickets: se calculan en vistas. Con este volumen no hace falta guardarlos, y así no hay riesgo de descuadres.

### Integridad (la base de datos hace imposible el estado inválido)

| Regla | Cómo se aplica |
|---|---|
| Mes cerrado (regla 1) | Trigger `exigir_mes_abierto` en facturas, líneas, egresos, tickets y excedentes (D10, D11 y D15: tickets, egresos y excedentes tienen excepción o mes propio solo para el vínculo; el excedente cuenta el mes de su factura). Mira el mes de **antes y de después**, así que tampoco se puede mover un registro hacia o desde un mes cerrado |
| Cerrar en orden y reabrir desde el más reciente | Trigger en `periodos`: `MES_ANTERIOR_ABIERTO` y `MES_POSTERIOR_CERRADO` |
| Unicidad sin mayúsculas, espacios ni tildes (regla 2) | `nombre_norm` generado con `interno.normalizar()` (con `unaccent`) y una restricción `unique`. Lo mismo para los alias |
| Un alias no es el nombre de otro cliente vigente | Trigger `validar_alias` |
| Unificación sin cadenas | Trigger `validar_unificacion` y un `check` que exige que el cliente unificado quede inactivo |
| Una sola referencia por factura, egreso o ticket | `check (num_nonnulls(contrato_id, proyecto_id) <= 1)` |
| Egreso vinculado a una línea **o** a un cliente con contrato o proyecto | `check` de exclusión |
| Monto negativo solo si es devolución | `check (monto > 0 or devolucion)` |
| Anular exige motivo; rechazar exige motivo | `check ((estado = 'anulada') = (motivo no vacío))` y su equivalente en egresos |
| Origen "carga" exige lote | `check ((origen = 'carga') = (lote_id is not null))` |
| Subcategoría directa exige grupo | `check ((naturaleza = 'directo') = (grupo is not null))` |
| Código de servicio `LÍNEA:SUBSERVICIO:TIPO` | `check` con una expresión regular. Línea y tipo son columnas generadas, y la línea tiene FK a `lineas_servicio` |
| Horas de un ticket entre 0 y 12 | `check (horas > 0 and horas <= 12)` |
| Excedente de bolsa facturado una sola vez | PK `(contrato_id, mes)` en `excedentes_facturados` |
| Valores `_cierre` completos o vacíos | `check (num_nulls(...) in (0, 3))` en tickets |
| Siempre un administrador activo (HU-11.2) | Constraint trigger **diferido** `exigir_un_admin`: permite pasar el rol a otra persona dentro de una sola transacción |
| Toda acción de la app con usuario real (HU-11.1) | `interno.registrar` rechaza escribir sin sesión, salvo en el script de migración (`sifi.migracion = on`), que queda marcado como `origen = 'migracion'` |

**Borrados (`ON DELETE`):**
- `restrict` (el valor por defecto) en todas las FK de negocio. No se borran clientes, contratos ni técnicos con historia: se desactivan.
- `cascade` solo en: líneas al borrar un borrador, alias al borrar su cliente y excedentes al borrar su factura.
- `set null` en `tickets.factura_linea_id`: al borrar un borrador, sus tickets quedan libres.
- Un egreso vinculado **impide** borrar la línea (`restrict`). Esto cumple "revertir un lote exige que no tenga egresos vinculados" (EP-04).

### Índices
Postgres **no indexa las FK** por sí solo. Con este volumen, solo se agregan índices donde hay una consulta real:

| Índice | Consulta que acelera |
|---|---|
| `mes` en facturas, egresos y tickets | Reportes por periodo, lista de cierre e Inicio |
| `facturas (cliente_id, fecha)` | Detalle del cliente y duplicados probables (±7 días) |
| `egresos (normalizar(proveedor), monto, fecha)` | Duplicados probables (±3 días) |
| FK de referencia (contrato, proyecto, línea, lote), **parciales** `where … is not null` | Costo vinculado, bolsas, revertir un lote. Son parciales porque la mayoría de las filas no tiene esa referencia |
| `facturas (mes) where estado = 'borrador'` y `egresos (mes) where estado = 'pendiente'` | Bloqueos del cierre y tarjetas de Inicio |
| `tickets (cliente_id) where sin factura y sin contrato` | "Horas a demanda sin facturar" |
| `tickets (tecnico_id, fecha)` | Productividad por técnico |
| `bitacora (ts desc)` y `(entidad, registro)` | Bitácora completa e historial de un registro |

**Sin índice a propósito:** estados con poca variedad (fuera de los índices parciales), `descripcion` y `notas`. No se busca texto completo; si hiciera falta, se agregaría `pg_trgm`.

### RLS y permisos

| Tablas | Leer | Escribir |
|---|---|---|
| Todas las de negocio, `bitacora` y `perfiles` | Cualquier usuario **activo** (`interno.usuario_activo()`) | — |
| Movimientos (`facturas`, `factura_lineas`, `egresos`, `tickets`, `excedentes_facturados`), `periodos`, `lotes`, `bitacora`, `perfiles`, `usuario_roles` | (arriba) | **Sin permiso directo.** Solo las RPC `security definer`, que validan el rol con `interno.tiene_rol()` |
| Maestros (`clientes`, `cliente_alias`, `servicios`, `contratos`, `proyectos`, `categorias_gasto`, `tecnicos`, `lineas_servicio`) | (arriba) | Insert y update con la política `tiene_rol('maestros')`. Sin delete (se desactivan), salvo los alias |
| `clientes.unificado_en` | (arriba) | Solo la RPC `unificar_clientes` (permiso por columna) |
| `parametros` | (arriba) | Update de columnas con `tiene_rol('maestros')`. `migrado_hasta` solo lo escribe la migración |
| `usuario_roles` | El propio usuario, o el admin | Solo la RPC de usuarios |
| Todo, para `anon` | ❌ | ❌ |

- Las **vistas** usan `security_invoker = true`: aplican la RLS de quien consulta, no la de su dueño.
- Las funciones internas viven en el esquema **`interno`**, que la API de Supabase no expone.
- Todas las funciones fijan `search_path = ''` para que no las puedan secuestrar con objetos de otro esquema.
- Un usuario **desactivado** no ve ninguna fila aunque conserve su token. Cubierto por los casos 29 y 30.

### Tipos y convenciones
- Nombres en español y en `snake_case`. Tablas en plural.
- **Dinero:** `numeric(12,2)`; los montos de lote, `numeric(14,2)`. **Horas:** `numeric(5,2)`.
- **Fechas** de negocio como `date`; marcas de tiempo como `timestamptz`. "Hoy" es `interno.hoy()` en `America/New_York` (A7).
- **Estados y catálogos** como `text` con `check`, no como `enum` de Postgres. Agregar o quitar un valor es un `alter … check` reversible, y los valores se leen tal cual en las consultas.
- **Valores internos en minúscula y sin tildes** (`a_demanda`, `en_curso`, `no_operativo`). El frontend los traduce al texto de pantalla, por ejemplo "Recurrente (anual)".
- **Errores de negocio** con código legible (`MES_CERRADO`, `ULTIMO_ADMIN`, `SIN_USUARIO`…) que `dominio/` traduce al texto del prototipo (A4).

---

## Vistas base (incluidas en la migración)

| Vista | Qué entrega |
|---|---|
| `v_clientes` | Clientes con su `cliente_efectivo_id` (H1) |
| `v_costo_hora` | Costo hora de cada técnico = (pago × (1 + cargas) + otros) / horas productivas. Nulo para subcontratados o si faltan horas productivas |
| `v_tickets` | Horas a cobrar, tarifa, valor, costo y estado de facturación (`facturado`, `bolsa` o `sin_facturar`). Toma los valores congelados si existen y, si no, los calcula en vivo |
| `v_egresos` | Naturaleza y grupo efectivos (congelados o en vivo), categoría y la marca `directo_sin_vinculo` (observación del cierre) |
| `v_facturas` | Total, costo directo aprobado, mano de obra y margen, más el cliente efectivo |

**Vistas de la migración 002 (maestros, EP-05 y EP-06).** Todas con `security_invoker = true`; `anon` no las lee.

| Vista | Qué entrega |
|---|---|
| `v_clientes_listado` | Cliente con sus alias (arreglo), el nombre del cliente en que fue unificado, y `facturas` y `facturado` ya agrupados por cliente efectivo (suma el historial de los unificados) |
| `v_contratos` | Contrato con cliente efectivo, nombre del servicio, `valor_anual` (fee × 12), `estado` (`vigente`, `por_vencer`, `vencido`, `sin_fecha_fin`, según `fecha_hoy()` y `alerta_dias`) e `incompleto` (sin fin o sin horas incluidas) |
| `v_proyectos` | Proyecto con facturado (solo emitidas), horas, mano de obra, egresos directos aprobados por grupo, `pendientes`, `costo_total`, `utilidad`, `margen`, `desvio_costo`, `avance_venta` y `sobrecosto`. Sin movimientos devuelve 0, no nulo |
| `v_categorias` | Subcategoría con `registros`, `monto_aprobado` y el impacto de reclasificar (D6): `abiertos_n`, `abiertos_monto` y `abiertos_vinculados`, que cuentan los egresos aprobados con `naturaleza_cierre is null` |

Las vistas de cada pantalla (`v_bolsas_mes`, `v_pendientes_inicio`, `v_estado_cierre`, `v_cuadre_migracion` y los reportes) se agregan en la migración de su épica.

**Comprobado en las pruebas** (con fracción 0.25, mínimo 0.5 y tarifa 65):
- 1.10 h → 1.25 h a cobrar; 0.30 h → 0.50 h.
- Tarifa del contrato $75 cuando tiene tarifa extra.
- Costo hora de Carlos Medina: (4,200 × 1.22 + 150) / 152 = **$34.70**.

---

## Contrato de las RPC (las escribe Developer, épica por épica)

Todas siguen el mismo patrón:
1. `security definer`, con `set search_path = ''`.
2. Valida el rol con `interno.tiene_rol()`.
3. Vuelve a validar las invariantes.
4. Escribe.
5. Llama a `interno.registrar()`.

Todo ocurre en una sola transacción: o se hace completo o no se hace nada.

| RPC | Rol | Puntos que no puede olvidar |
|---|---|---|
| `guardar_borrador` | analista | **Implementada (migración 003).** Crea o actualiza (`p_id`) un borrador del sistema. Valida solo los datos base (número, fecha en mes abierto y no futura, cliente activo y no unificado, referencia del mismo cliente, periodo no invertido) **y exige líneas completas y válidas (D13)**: `factura_lineas` conserva sus `NOT NULL`. Acepta cero líneas. Errores: `SIN_PERMISO`, `FACTURA_NUM_INVALIDO`, `FACTURA_DUPLICADA`, `FECHA_INVALIDA`, `FECHA_FUTURA`, `MES_CERRADO`, `CLIENTE_NO_EXISTE`, `CLIENTE_UNIFICADO`, `CLIENTE_INACTIVO`, `REFERENCIA_DOBLE`, `REFERENCIA_OTRO_CLIENTE`, `PERIODO_INVERTIDO`, `LINEA_INVALIDA` (detail = n de la línea), `FACTURA_NO_EXISTE`, `FACTURA_NO_BORRADOR`, `FACTURA_HISTORICA`, `FACTURA_DE_LOTE` |
| `emitir_factura` | analista | **Implementada (migración 003).** Crea la factura emitida o convierte un borrador (misma fila). Validación completa: además de las del borrador, `CONTRATO_NO_INICIA`, `CONTRATO_VENCIDO`, `PROYECTO_CERRADO` (un proyecto suspendido no bloquea), `PERIODO_INCOMPLETO`, `FACTURA_SIN_LINEAS` y `TOTAL_CERO`. **Ampliada en la migración 005 (misma firma):** `p_lineas[i].tickets` (arreglo de ids) vincula tickets a la línea y `p_datos.excedente = {contrato_id, mes 'YYYY-MM'}` registra el excedente de la bolsa. Sin esas claves se comporta igual que en la 003. Errores nuevos, con detail = código del ticket: `TICKET_NO_EXISTE` (detail = id), `TICKET_REPETIDO`, `TICKET_OTRO_CLIENTE`, `TICKET_YA_FACTURADO`, `TICKET_EN_BOLSA`, `TICKET_OTRA_REFERENCIA`; y `EXCEDENTE_INVALIDO`, `EXCEDENTE_SIN_BOLSA`, `EXCEDENTE_OTRO_CONTRATO` (detail = contrato), `EXCEDENTE_SIN_HORAS` y `EXCEDENTE_YA_FACTURADO` (detail `CTR-xxx\|YYYY-MM`). `LINEA_INVALIDA` también cubre `tickets` mal formado |
| `eliminar_borrador` | analista | **Implementada (migración 003).** Solo en estado `borrador`, del sistema y en mes abierto. La cascada borra las líneas y los excedentes, y `set null` libera los tickets. Errores: `SIN_PERMISO`, `FACTURA_NO_EXISTE`, `FACTURA_NO_BORRADOR`, `FACTURA_HISTORICA`, `FACTURA_DE_LOTE`, `MES_CERRADO` |
| `anular_factura` | analista | **Implementada (migración 003).** Exige motivo de 5 o más caracteres. Rechaza históricas, de lote, no emitidas, de mes cerrado y con egresos vinculados no rechazados. Pone `factura_linea_id = null` en sus tickets (D10), borra su excedente y deja la bitácora. Errores: `SIN_PERMISO`, `MOTIVO_CORTO`, `FACTURA_NO_EXISTE`, `FACTURA_HISTORICA`, `FACTURA_DE_LOTE`, `FACTURA_NO_EMITIDA`, `MES_CERRADO`, `FACTURA_CON_EGRESOS` (detail = cantidad) |
| `registrar_egreso` | analista | **Implementada (migración 004).** `(p_datos jsonb, p_vinculo jsonb, p_advertencias text[]) returns bigint`. Estado `aprobado` si el monto absoluto es menor al umbral (con `aprobado_en = now()` y `aprobado_por` nulo); `pendiente` si llega al umbral. Con `devolucion` guarda `-abs(monto)`. Solo los costos directos se vinculan. No escribe `metodo_pago` ni `qbo_*`. Errores, en este orden: `SIN_PERMISO`, `FECHA_INVALIDA`, `MES_CERRADO`, `FECHA_FUTURA`, `PROVEEDOR_INVALIDO`, `MONTO_INVALIDO`, `MONTO_NEGATIVO_SIN_DEVOLUCION`, `SUBCATEGORIA_NO_EXISTE`, `SUBCATEGORIA_INACTIVA`, `SUBCATEGORIA_OTRA_CATEGORIA` (detail `sub\|cat`), y los del vínculo (ver `vincular_egreso`) más `EGRESO_NO_DIRECTO` |
| `aprobar_egreso`, `rechazar_egreso` | aprobador | **Implementadas (migración 004).** Se puede aprobar un egreso propio (D1): no comparan `registrado_por` (la bitácora marca `autoaprobado`). `rechazar_egreso` exige motivo de 5 o más caracteres y conserva el vínculo; no hay columna `rechazado_por` (quién rechazó queda en la bitácora). Errores: `SIN_PERMISO`, `MOTIVO_CORTO` (solo al rechazar), `EGRESO_NO_EXISTE`, `EGRESO_HISTORICO`, `EGRESO_NO_PENDIENTE`, `MES_CERRADO` |
| `vincular_egreso` | analista | **Implementada (migración 004).** `(p_id bigint, p_vinculo jsonb) returns void`. Se permite aunque el egreso sea de un mes cerrado (D11): cambia **solo** las cuatro columnas del vínculo y deja en la bitácora «Corregir vínculo» con `anterior → nuevo`. Usa la naturaleza efectiva (D6). Sirve para vincular, cambiar y **quitar** el vínculo (`modo 'ninguno'`, necesario para poder anular una factura con costos aprobados). Si el vínculo no cambia, no escribe ni deja bitácora. Errores: `SIN_PERMISO`, `EGRESO_NO_EXISTE`, `EGRESO_HISTORICO`, `EGRESO_RECHAZADO`, `EGRESO_NO_DIRECTO`, `VINCULO_INVALIDO`, `VINCULO_FACTURA_NO_EXISTE` (detail = n° o `(vacía)`), `VINCULO_FACTURA_NO_EMITIDA`, `VINCULO_LINEA_NO_EXISTE` (detail = `n-x`), `VINCULO_SIN_CLIENTE`, `CLIENTE_NO_EXISTE`, `VINCULO_SIN_REFERENCIA`, `REFERENCIA_DOBLE`, `REFERENCIA_OTRO_CLIENTE`, `PROYECTO_CERRADO` |
| `registrar_horas` | analista | **Implementada (migración 005).** `(p_datos jsonb, p_advertencias text[]) returns bigint`. El origen se deduce de la referencia (`proyecto` si hay proyecto; si no, `ninjaone`). El contrato se evalúa con la fecha del ticket. Vínculo opcional a una línea de factura **emitida** (`linea_factura = '3886-1'`; puede ser de un mes cerrado, solo se lee). La jornada de 16 h es una advertencia del front: la base no la bloquea. Errores, en este orden: `SIN_PERMISO`, `TICKET_CODIGO_INVALIDO`, `TICKET_DUPLICADO`, `FECHA_INVALIDA`, `MES_CERRADO`, `FECHA_FUTURA`, `TECNICO_NO_EXISTE`, `TECNICO_INACTIVO`, `TECNICO_SIN_COSTO_HORA` (detail = nombre), `CLIENTE_NO_EXISTE`, `CLIENTE_UNIFICADO`, `CLIENTE_INACTIVO`, `REFERENCIA_DOBLE`, `REFERENCIA_OTRO_CLIENTE`, `CONTRATO_NO_INICIA`, `CONTRATO_VENCIDO`, `PROYECTO_NO_EN_CURSO`, `SERVICIO_NO_EXISTE`, `HORAS_INVALIDAS`, `HORAS_MAXIMO`, `AJUSTE_INVALIDO`, `LINEA_FACTURA_INVALIDA`, `LINEA_FACTURA_NO_EXISTE`, `LINEA_FACTURA_NO_EMITIDA`, `LINEA_OTRO_CLIENTE` |
| `guardar_cliente` | maestros | **Implementada (migración 002).** Crea o edita el cliente, sincroniza sus alias y, si recibe `p_parecidos`, deja la nota «Parecido revisado» en la bitácora. Errores: `SIN_PERMISO`, `CLIENTE_NO_EXISTE`, `CLIENTE_YA_UNIFICADO`, `CLIENTE_DUPLICADO`, `ALIAS_DUPLICADO` |
| `unificar_clientes` | maestros | **Implementada (migración 002).** Fija `unificado_en` y el estado `inactivo`; mueve los alias del origen al destino y agrega el nombre del origen como alias. **No mueve facturas** (H1). Devuelve `{facturas, monto}`. Errores: `SIN_PERMISO`, `UNIFICAR_MISMO_CLIENTE`, `CLIENTE_NO_EXISTE`, `CLIENTE_YA_UNIFICADO`, `UNIFICACION_EN_CADENA` |
| `contabilizar_lote` | analista | Crear el lote `en_proceso`, insertar en bloque con `jsonb_to_recordset` y pasarlo a `contabilizado` |
| `revertir_lote` | analista | Borrar sus registros. El trigger rechaza si el mes está cerrado y la FK rechaza si hay egresos vinculados |
| `cerrar_mes` | cierre | 1) Validar los bloqueos. 2) **Congelar** los valores `_cierre` de tickets y egresos del mes. 3) Recién entonces marcar `cerrado`. En ese orden el trigger no necesita ninguna excepción |
| `reabrir_mes` | cierre (D2) | Exige motivo. Marcar `abierto` y **vaciar los `_cierre`** del mes para que vuelva a calcularse con los parámetros vigentes (D7, D12) |
| `guardar_usuario` | admin | Perfil y roles con la sesión del admin (H5). La Edge Function solo crea la cuenta en Auth |

---

## Migración

| | |
|---|---|
| **SQL** | [`20261206120000_esquema_inicial.sql`](../supabase/migrations/20261206120000_esquema_inicial.sql): 19 tablas, 5 vistas, 12 funciones internas, triggers, índices, permisos y RLS |
| **Reversible** | **SÍ**, con [`20261206120000_esquema_inicial.down.sql`](../supabase/rollback/20261206120000_esquema_inicial.down.sql). Probado: quita todo y la migración vuelve a aplicarse limpia |
| **Destructiva** | La migración, **NO** (solo crea objetos). El rollback, **SÍ**: borra todas las tablas. DevOps debe exigir un respaldo verificado antes de usarlo en un ambiente con datos |
| **Dependencias** | La extensión `unaccent` (incluida en Supabase), en el esquema `extensions` |

### Migración 002 · Maestros (EP-05 y EP-06)

| | |
|---|---|
| **SQL** | [`20261206130000_maestros.sql`](../supabase/migrations/20261206130000_maestros.sql): catálogo de `lineas_servicio` (idempotente), `fecha_hoy()`, bitácora «Cambiar parámetros» (`interno.bitacora_maestro` acepta un tercer argumento con el nombre fijo de la acción), RPC `guardar_cliente` y `unificar_clientes`, el trigger `proyectos_validar_cierre` (`PROYECTO_CON_PENDIENTES`: no se cierra un proyecto con egresos pendientes de aprobación) y las vistas `v_clientes_listado`, `v_contratos`, `v_proyectos` y `v_categorias` |
| **Reversible** | **SÍ**, con [`20261206130000_maestros.down.sql`](../supabase/rollback/20261206130000_maestros.down.sql). Quita las vistas, las funciones y el trigger nuevos, y restaura `interno.bitacora_maestro` y `parametros_bitacora` como estaban. **El rollback conserva `lineas_servicio`**, porque los servicios la referencian |
| **Destructiva** | **NO**, ni la migración ni el rollback: no borran datos ni la bitácora |
| **Dependencias** | La migración 001 |

### Migración 003 · Facturación (EP-01)

| | |
|---|---|
| **SQL** | [`20261206140000_facturacion.sql`](../supabase/migrations/20261206140000_facturacion.sql): helpers `interno.a_numero`, `interno.a_fecha`, `interno.leer_factura_datos` e `interno.escribir_lineas`; RPC `guardar_borrador`, `emitir_factura`, `eliminar_borrador` y `anular_factura`; vistas `v_facturas_listado` y `v_factura_lineas` (`v_facturas` no se toca) |
| **Reversible** | **SÍ**, con [`20261206140000_facturacion.down.sql`](../supabase/rollback/20261206140000_facturacion.down.sql). Quita las vistas y las funciones nuevas. Probado: revierte limpio y la 003 se reaplica sin errores |
| **Destructiva** | **NO**, ni la migración ni el rollback: no cambian tablas ni borran datos o bitácora |
| **Dependencias** | Las migraciones 001 y 002 (usa `v_facturas`, `v_tickets`, `lineas_servicio` y `interno.registrar`) |
| **D13** | Las líneas de un borrador deben estar completas y válidas. Por eso **no se modifica `factura_lineas`** (`servicio_codigo`, `cantidad` y `precio` siguen `NOT NULL`) ni hay trigger `exigir_lineas_completas`. Un borrador puede dejar pendientes solo datos de la cabecera (referencia, periodo de servicio) |

Hallazgos para Data/DBA (no bloquean EP-01):
- **H-F1 · Excedentes en mes cerrado (EP-03). Resuelto (D15, migración 005).** `excedentes_facturados` tenía el trigger de mes cerrado sobre el mes del excedente, no el de la factura: facturar en diciembre el excedente de un noviembre cerrado fallaba, y también anular esa factura. Gianmarco eligió la opción A: `interno.exigir_mes_abierto` mira el mes de la **factura** para los excedentes, como ya hacía con `factura_lineas`.
- **H-F2 · Funciones `interno.*` ejecutables por PUBLIC.** En 001 solo se revocó `interno.registrar`; `mes_cerrado`, `normalizar` y otras siguen ejecutables por `authenticated` (son de solo lectura). Las funciones nuevas de la 003 sí se revocan.

### Migración 004 · Egresos (EP-02)

| | |
|---|---|
| **SQL** | [`20261206150000_egresos.sql`](../supabase/migrations/20261206150000_egresos.sql): helpers `interno.monto_texto`, `interno.texto_vinculo_egreso` e `interno.leer_vinculo_egreso`; RPC `registrar_egreso`, `aprobar_egreso`, `rechazar_egreso` y `vincular_egreso`; vista `v_egresos_listado` (`v_egresos` no se toca) |
| **Reversible** | **SÍ**, con [`20261206150000_egresos.down.sql`](../supabase/rollback/20261206150000_egresos.down.sql). Quita la vista y las funciones nuevas. Probado sobre una base con datos del humo: conserva egresos y bitácora y la 004 se reaplica sin errores |
| **Destructiva** | **NO**, ni la migración ni el rollback: no cambian tablas ni borran datos o bitácora |
| **Dependencias** | Las migraciones 001, 002 y 003 (usa `v_egresos`, `interno.a_numero`, `interno.a_fecha`, `interno.mes_cerrado`, `interno.hoy` e `interno.registrar`) |
| **GATE 1** | **Sin desviación:** no se tocan tablas, `check` ni triggers |

**Vista de la migración 004** (`security_invoker = true`; `anon` no la lee):

| Vista | Qué entrega |
|---|---|
| `v_egresos_listado` | Una fila por egreso, sobre `v_egresos` (naturaleza y grupo efectivos). Agrega el vínculo a línea (`factura_num`, `linea_n`, `linea_servicio`, `tipo_linea`, `linea_descripcion`), el vínculo a referencia (`contrato_codigo`, `proyecto_codigo`), y los derivados `vinculo` (`3884-1`, `CTR-001` o `PRY-1001`), `referencia`, `segmento`, `cliente_efectivo_id` y `cliente_efectivo_nombre` (resuelve `unificado_en`, H1), `lote_codigo`, `registrado_por_nombre`, `aprobado_por_nombre` y `mes_cerrado` |

**Reglas que fija la 004:**
- **D1:** no hay control de segregación; la trazabilidad queda en `registrado_por`, `aprobado_por`, `aprobado_en` y dos entradas de bitácora.
- **Aprobación automática (bajo el umbral):** `aprobado_en = now()` y `aprobado_por` nulo. El detalle debe mostrarlo como «Aprobado automáticamente (bajo el umbral)».
- **Históricos:** `aprobar_egreso`, `rechazar_egreso` y `vincular_egreso` rechazan `origen = 'historico'` con `EGRESO_HISTORICO` (ver la pregunta pendiente de los «NOT approved»).
- **Egresos de lote:** se pueden aprobar, rechazar y vincular como los del sistema.
- **Sin edición ni borrado de egresos:** un error se corrige rechazando (si está pendiente) o registrando una devolución.

**Pregunta resuelta (D14): egresos «NOT approved» de QuickBooks (D9 y pregunta abierta 1 del OnePage).** Con D9 llegan como `pendiente` y, al ser históricos, nadie puede decidirlos. **Resuelta: Gianmarco eligió la opción (c), registrada como D14** (2026-12-06): se revisan antes de migrar y se cargan ya decididos, lo que no cambia EP-02. Si elige (a), basta quitar `EGRESO_HISTORICO` de las RPC cuando el mes esté abierto (sin GATE 1); si elige (b), hace falta una excepción del trigger para `estado` en un mes cerrado (**GATE 1**, migración aparte).

Hallazgos para Data/DBA y DevOps (no bloquean EP-02):
- **H-E1 · `max_rows = 1000` de PostgREST (`supabase/config.jsonc`).** Hay 6,694 egresos históricos: sin paginar, el listado y la detección de duplicados verían solo 1,000 filas sin avisar. Por eso `listarEgresos` pagina con `range`. **También afecta a EP-01:** `listarFacturas` no pagina y el histórico trae 1,189 facturas, así que el listado de Facturación ya está truncado en silencio. Conviene extraer el paginado a un helper común, aplicarlo en `facturas.ts` y confirmar el `max_rows` del proyecto **remoto** (el `config.jsonc` es solo local).
- **H-E2 · El prototipo contradice D11** («cambiar el vínculo exige un mes abierto»). Se siguió D11 y se ajustó HU-02.4; UX o ProductOwner deben alinear el prototipo.

### Migración 005 · Horas (EP-03)

| | |
|---|---|
| **SQL** | [`20261206160000_horas.sql`](../supabase/migrations/20261206160000_horas.sql): `create or replace` de `interno.exigir_mes_abierto` (D15); helpers `interno.texto_horas` e `interno.leer_ticket_datos`; RPC `registrar_horas`; `create or replace` de `emitir_factura` (misma firma de la 003, con tickets y excedente); vistas `v_tickets_listado`, `v_horas_a_demanda` y `v_bolsas_mes` (`v_tickets` no se toca) |
| **Reversible** | **SÍ**, con [`20261206160000_horas.down.sql`](../supabase/rollback/20261206160000_horas.down.sql). Quita vistas y funciones nuevas y restaura `emitir_factura` de la 003 y el trigger de la 001. Probado: revierte limpio, conserva `tickets`, `excedentes_facturados` y bitácora, la 005 se reaplica sin errores y `humo_facturacion.sql` pasa sobre la base revertida. Advertencia: tras el rollback, una factura con el excedente de un mes ya cerrado vuelve a ser inanulable (H-F1) |
| **Destructiva** | **NO**, ni la migración ni el rollback: no cambian tablas ni borran datos |
| **Dependencias** | Las migraciones 001 a 004 |
| **GATE 1 (D15)** | Gianmarco eligió la opción A de H-F1: el trigger mira el mes de la factura para `excedentes_facturados`. El resto del trigger queda idéntico a la 001 |
| **Consumo de la bolsa** | Suma las **horas invertidas** (como el prototipo), mes a mes: un mes no compensa a otro |

Hallazgos para Data/DBA (no bloquean EP-03):
- **H-H1 · Bolsas de meses cerrados leen el contrato en vivo.** `v_bolsas_mes` usa `horas_incluidas` y `tarifa_extra` actuales del contrato; si se editan tras cerrar un mes, cambia el excedente mostrado (no el facturado). EP-07 decide si los congela al cerrar.
- **H-H2 · Excedente del mes en curso.** Se puede facturar el excedente de un mes abierto que aún recibe tickets; la PK impide facturar después el resto. El front lo advierte.

### Orden de carga para la migración del histórico (EP-10)
1. Ejecutar con la service role y `set sifi.migracion = 'on'`: las entradas de la bitácora quedan con `origen = 'migracion'`.
2. Cargar maestros, después facturas y líneas, después egresos y tickets, **con todos los meses abiertos**.
3. **Crear los contratos antes que las facturas.** Las facturas "Recurring" de QuickBooks que no tengan contrato quedarían como `a_demanda`, porque el segmento sale de la referencia.
4. Cargar los valores `_cierre` y **al final** insertar los periodos de enero 2025 a septiembre 2026 como `cerrado`. Así el trigger no necesita ninguna excepción para la migración.

### Pruebas
- **Archivos:** [`supabase/tests/stub_supabase.sql`](../supabase/tests/stub_supabase.sql) simula lo mínimo de Supabase (`auth.users`, `auth.uid()`, roles y permisos por defecto). Con eso se prueba en un Postgres local, sin Docker.
- **Casos:** [`supabase/tests/humo_esquema_inicial.sql`](../supabase/tests/humo_esquema_inicial.sql) tiene 32 casos y todos deben dar ✅.
- **Maestros:** [`supabase/tests/humo_maestros.sql`](../supabase/tests/humo_maestros.sql) prueba la migración 002 (unificar, guardar cliente, vistas, cierre de proyecto, reclasificación D6, parámetros, permisos y `search_path`). La línea del catálogo de `humo_esquema_inicial.sql` usa `on conflict do nothing` para convivir con la migración 002.
- **Facturación:** [`supabase/tests/humo_facturacion.sql`](../supabase/tests/humo_facturacion.sql) prueba la migración 003 (emitir, borradores con líneas completas por D13, actualizar y emitir un borrador, eliminar, anular con tickets y excedentes, atomicidad, vistas, permisos y `search_path`). Se ejecuta sobre stub + 001 + 002 + 003.
- **Egresos:** [`supabase/tests/humo_egresos.sql`](../supabase/tests/humo_egresos.sql) prueba la migración 004 (registrar con umbral, devoluciones y validaciones, vínculos a factura y a referencia, aprobar y rechazar, D1, D6, D11, quitar el vínculo también en un mes cerrado, interacción con `anular_factura`, atomicidad, vista, permisos y `search_path`). Se ejecuta sobre stub + 001 + 002 + 003 + 004, **en una base limpia**. El rollback se prueba aparte.
- **Horas:** [`supabase/tests/humo_horas.sql`](../supabase/tests/humo_horas.sql) prueba la migración 005 (registrar horas y sus validaciones, redondeo, vínculo a línea, facturar horas a demanda con un ticket de mes cerrado, bolsas y excedente, D15, interacción con EP-01, vistas, permisos y `search_path`). Se ejecuta sobre stub + 001 a 005 en una base limpia. Los cuatro humos anteriores también deben pasar sobre una base con la 005. El rollback se prueba aparte.
- **Más adelante:** cuando exista la CLI de Supabase, pasar estos casos a pgTAP (A18).

---

## Criterios verificables (para Demoleitor y Auditor)

- [ ] Ninguna tabla de `public` tiene RLS desactivada (`select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity` devuelve 0 filas).
- [ ] `anon` no puede leer ninguna tabla ni vista (caso 21).
- [ ] `authenticated` no tiene `insert`, `update` ni `delete` sobre movimientos, periodos, lotes, bitácora ni usuarios (casos 23 y 28).
- [ ] No se puede insertar, modificar, borrar ni mover un registro hacia o desde un mes cerrado por ninguna vía (casos 1 a 4).
- [ ] Las únicas excepciones al mes cerrado son el vínculo de tickets y egresos (casos 5 a 8): el monto y el estado de un egreso de un mes cerrado no cambian.
- [ ] No se puede cerrar un mes con uno anterior abierto (caso 10).
- [ ] No existen dos clientes con el mismo nombre normalizado (caso 11).
- [ ] Una factura, egreso o ticket no puede referir a un contrato o proyecto de otro cliente (caso 12).
- [ ] Un usuario desactivado no ve filas ni escribe, aunque conserve su token (casos 29 y 30).
- [ ] Siempre queda al menos un administrador activo (caso 31).
- [ ] Toda entrada de la bitácora con `origen = 'app'` tiene `usuario_id` (check y caso 32).
- [ ] Todas las funciones `security definer` fijan `search_path`.

---

## Decisiones de negocio sobre el modelo (Gianmarco, 2026-12-06)

Las preguntas P1 a P3 se respondieron y quedaron en el OnePage como D10 a D12:

| # | Pregunta | Decisión | Efecto en el esquema |
|---|---|---|---|
| D10 (P1) | ¿Facturar horas de un mes cerrado? | **Sí** | Excepción del trigger para `tickets.factura_linea_id` |
| D11 (P2) | ¿Vincular un egreso de un mes cerrado? | **Sí** | Excepción del trigger para las columnas del vínculo de `egresos`. El estado de resultados del mes no cambia (el egreso ya contaba por su naturaleza), pero sí el margen por cliente o línea de ese mes |
| D12 (P3) | ¿Reabrir recalcula con los parámetros vigentes? | **Sí** | `reabrir_mes` vacía los valores `_cierre` del mes |

Decisión posterior, al construir EP-01 (GATE 1, Gianmarco):

| # | Pregunta | Decisión | Efecto en el esquema |
|---|---|---|---|
| D13 | ¿Un borrador puede guardar líneas incompletas? | **No.** Las líneas deben estar completas y válidas; solo la cabecera puede quedar pendiente | **Ninguno:** `factura_lineas` conserva sus `NOT NULL`; `guardar_borrador` valida las líneas como `emitir_factura` |
| D14 | ¿Qué hacer con los egresos «NOT approved» de QuickBooks? | **Opción (c):** se revisan antes de migrar y se cargan ya decididos (reemplaza a D9) | **Ninguno:** los históricos siguen de solo lectura (`EGRESO_HISTORICO`) |
| D15 | ¿Se puede facturar el excedente de horas de un mes cerrado? (H-F1) | **Opción A:** se permite; el vínculo del excedente cuenta en el mes de la factura (como D10 para tickets) | **`create or replace` de `interno.exigir_mes_abierto`** (misma firma): la rama de `excedentes_facturados` mira `facturas.mes` |

## Hallazgos abiertos para Data/DBA

Detectados al construir los maestros. No se tocaron: cada uno necesita decisión o una migración propia.

1. **`interno.normalizar` no quita signos.** «S.B.K. Legal» y «SBK LEGAL» son distintos para el `unique` de la base, pero iguales para la interfaz. La UI lo bloquea (CP-05.1.2), pero por la API directa entraría. Cambiarlo exige recalcular `nombre_norm` y `alias_norm` (columnas generadas *stored*): es una migración propia.
2. **Formato del subservicio.** La base exige subservicio de 2 letras (`[A-Z]{2}`) y el prototipo aceptaba de 2 a 4 caracteres alfanuméricos. La interfaz se alineó con la base (2 letras). Hay que confirmar con negocio que no existan códigos de 3 o 4 caracteres que migrar.
3. **D6 depende de EP-07.** La reclasificación solo protege los meses cerrados si `cerrar_mes` congela `naturaleza_cierre` y `grupo_cierre`. Mientras exista un mes `cerrado` con egresos sin congelar, reclasificar **sí** los cambiaría. Por eso `v_categorias` cuenta «los que cambian» como `naturaleza_cierre is null`, que es lo verdadero.

---

## Coordinación necesaria

- **Con Architect:** H5 cambia el alcance de la Edge Function `admin-usuarios` (A11): solo crea la cuenta y el resto lo hace una RPC. H1 hace que los reportes agrupen por `cliente_efectivo_id`.
- **Con Developer:**
  - Seguir el contrato de las RPC.
  - Traducir los códigos de error en `dominio/`.
  - No calcular márgenes en el navegador: leerlos de las vistas.
- **Con DevOps:**
  - Aplicar primero en staging.
  - El rollback es destructivo.
  - Confirmar que `unaccent` esté disponible en el esquema `extensions` de ambos proyectos.
