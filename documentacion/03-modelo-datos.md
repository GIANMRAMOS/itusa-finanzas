# Modelo de datos — ITUSA Sistema Financiero — 2026-12-07

> Autor: Data/DBA · Modo: **diseño nuevo**, sobre la propuesta inicial de [02-arquitectura.md](02-arquitectura.md#modelo-de-datos-inicial).
> Insumos: [OnePage](00-onepage.md) (D1 a D9), [historias](historias/) y los datos del prototipo.
> Entregables:
> - Migración [`supabase/migrations/20261206120000_esquema_inicial.sql`](../supabase/migrations/20261206120000_esquema_inicial.sql) y su rollback en `supabase/rollback/`.
> - Migración 002 de maestros [`supabase/migrations/20261206130000_maestros.sql`](../supabase/migrations/20261206130000_maestros.sql) y su rollback en `supabase/rollback/`.
> - Migración 003 de facturación [`supabase/migrations/20261206140000_facturacion.sql`](../supabase/migrations/20261206140000_facturacion.sql) y su rollback en `supabase/rollback/`.
> - Migración 004 de egresos [`supabase/migrations/20261206150000_egresos.sql`](../supabase/migrations/20261206150000_egresos.sql) y su rollback en `supabase/rollback/`.
> - Migración 005 de horas [`supabase/migrations/20261206160000_horas.sql`](../supabase/migrations/20261206160000_horas.sql) y su rollback en `supabase/rollback/`.
> - Migración 006 de cierre [`supabase/migrations/20261206170000_cierre.sql`](../supabase/migrations/20261206170000_cierre.sql) y su rollback en `supabase/rollback/`.
> - Migración 007 de inicio y bitácora [`supabase/migrations/20261206180000_inicio.sql`](../supabase/migrations/20261206180000_inicio.sql) y su rollback en `supabase/rollback/`.
> - Migración 008 de reportes [`supabase/migrations/20261206190000_reportes.sql`](../supabase/migrations/20261206190000_reportes.sql) y su rollback en `supabase/rollback/`.
> - Migración 009 de migración del histórico [`supabase/migrations/20261206200000_migracion.sql`](../supabase/migrations/20261206200000_migracion.sql) y su rollback en `supabase/rollback/`.
> - Migración 010 de proveedores (HU-06.4) [`supabase/migrations/20261207120000_proveedores.sql`](../supabase/migrations/20261207120000_proveedores.sql) y su rollback en `supabase/rollback/`.
> - Migración 011 de eliminar y anular (D38 a D44) [`supabase/migrations/20261207130000_eliminar_anular.sql`](../supabase/migrations/20261207130000_eliminar_anular.sql) y su rollback en `supabase/rollback/`.
> - Migración 012 de carga de QuickBooks (HU-04.6) [`supabase/migrations/20261208120000_carga_quickbooks.sql`](../supabase/migrations/20261208120000_carga_quickbooks.sql) y su rollback en `supabase/rollback/`.
> - Migración 013 de limpieza de alcance (X1 a X10) [`supabase/migrations/20261211120000_limpieza_alcance.sql`](../supabase/migrations/20261211120000_limpieza_alcance.sql) y su rollback en `supabase/rollback/`.
> - Migración 014 de correcciones QA de la 013 (QA-FUN-01, 02, 03 y 05) [`supabase/migrations/20261212120000_correcciones_qa.sql`](../supabase/migrations/20261212120000_correcciones_qa.sql) y su rollback en `supabase/rollback/`.
> - Migración 015 de cobro de facturas (F11) [`supabase/migrations/20261212180000_cobro_facturas.sql`](../supabase/migrations/20261212180000_cobro_facturas.sql) y su rollback en `supabase/rollback/` (**destructivo**: borra las marcas de cobro).
> - Migración 016 de catálogos de servicios y de gastos a tres niveles [`supabase/migrations/20261212190000_catalogos_tres_niveles.sql`](../supabase/migrations/20261212190000_catalogos_tres_niveles.sql) y su rollback en `supabase/rollback/` (reversible; la bajada pierde `egresos.concepto_codigo`).
> - Migración 017 de vínculo de líneas de factura a proyecto o contrato [`supabase/migrations/20261215120000_vinculo_lineas_factura.sql`](../supabase/migrations/20261215120000_vinculo_lineas_factura.sql) y su rollback en `supabase/rollback/` (reversible mientras ninguna factura esté repartida).
> - Pruebas de humo en [`supabase/tests/`](../supabase/tests/): **32 de 32 casos ✅** en Postgres 17 (esquema inicial), **51 de 51** en `humo_maestros.sql`, **126 de 126** en `humo_facturacion.sql`, **151 de 151** en `humo_egresos.sql`, **141 de 141** en `humo_horas.sql` **117 de 117** en `humo_cierre.sql`, **80 de 80** en `humo_inicio.sql` **52 de 52** en `humo_reportes.sql`, **73 de 73** en `humo_proveedores.sql` **11 de 11** en `humo_proveedores_relleno.sql` **153 de 153** en `humo_limpieza_alcance.sql` (013) **175 de 175** en `humo_correcciones_qa.sql` (014) **101 de 101** en `humo_cobro_facturas.sql` (015) y **47 de 47** en `humo_catalogos_tres_niveles.sql` (016).

## Contexto del dominio

El modelo gira en torno a una idea del prototipo: **la línea de factura es el centro**, y a ella se unen los costos (egresos) y la mano de obra (tickets). **El mes es el candado:** cuando se cierra, nada de lo que cae en él cambia.

```
clientes ─┬─< contratos ─┐
          ├─< proyectos ─┤ (la referencia siempre es del mismo cliente)
          │              ▼
          ├─< facturas ─< factura_lineas ─< egresos   (costo directo vinculado)
          │      ▲              ▲
          │      │              └─< tickets            (horas facturadas)
          └─< notas_credito ─< nota_credito_lineas      (resta ingresos; factura de origen opcional)
                 │
           tecnicos (costo hora)          categorias_gasto ─< egresos

periodos (candado por mes) · lotes ─< lote_documentos (origen de cargas y qué hizo cada una) · bitacora (solo inserción)
servicios ─< servicio_alias (correspondencias de QuickBooks)
perfiles ─< usuario_roles (varios roles por usuario)
```

**Volumen:** unas 13,000 filas al migrar y unos pocos miles por año. Con esto, el diseño prioriza la **integridad** sobre el rendimiento.

---

## Cambios respecto de la propuesta de Architect

| # | Severidad | Hallazgo | Decisión |
|---|---|---|---|
| H1 | 🔴 | **Obsoleto desde la 013 (X8: ya no se unifican clientes).** Texto histórico: **Unificar clientes choca con el mes cerrado.** HU-05.2 dice que las facturas del origen "pasan al destino". Si se cambia el `cliente_id` de facturas históricas, el trigger de mes cerrado lo rechaza, y si se permitiera, se reescribiría lo ya reportado | **No se mueve nada.** El origen queda con `unificado_en = destino` y las vistas resuelven el **cliente efectivo** (`cliente_efectivo_id`). Los reportes agrupan por ese campo. El escenario de la HU se cumple sin tocar el histórico, y la unificación se puede deshacer |
| H2 | 🔴 | **Encontrado en las pruebas:** en un trigger BEFORE, Postgres todavía no calculó las columnas generadas. El trigger de mes cerrado leía `mes` vacío y **dejaba insertar en meses cerrados** | El trigger calcula el mes desde `fecha`. Lo cubren los casos 1 y 3 |
| H3 | 🟠 | **Supabase da todos los permisos de tabla** a `anon` y `authenticated` por defecto. Un permiso por columna no anula uno de tabla: con eso, el rol Maestros podía tocar `unificado_en` | La migración **quita todos los permisos** y da solo los necesarios. Lo cubre el caso 26 |
| H4 | 🟠 | **Vínculos de un mes cerrado:** facturar en diciembre un ticket de noviembre, o vincular después un egreso de noviembre, con noviembre ya cerrado, cambia una fila de un mes cerrado | **Excepción acotada solo al vínculo (D10, D11):** en `tickets` solo puede cambiar `factura_linea_id`; en `egresos`, solo `factura_linea_id`, `cliente_id`, `contrato_id` y `proyecto_id`. Montos, fechas, estado y clasificación siguen bloqueados. Lo cubren los casos 5 a 8 |
| H5 | 🟠 | **Usuarios y bitácora:** si la Edge Function crea el perfil con la service role, no hay `auth.uid()` y la bitácora quedaría sin usuario | La Edge Function **solo crea la cuenta** en Auth. Perfil y roles se guardan con una RPC llamada con la sesión del admin. Cambia el alcance de A11 |
| H6 | 🟡 | `segmento` lo fijaba un trigger | **Columna generada** a partir de la referencia: no se puede escribir ni desalinear (regla 4) |
| H7 | 🟡 | `contrato_id` y `cliente_id` podían ser de clientes distintos | **FK compuestas** `(contrato_id, cliente_id)` y `(proyecto_id, cliente_id)` en facturas, egresos y tickets. Lo cubre el caso 12 |
| H8 | 🟡 | Claves de negocio como clave primaria (`num`, `CTR-###`…) | Clave **`bigint` identity** en todas las tablas, más un `codigo` legible, único y generado (C001, CTR-001, PRY-1001, E-00001, L-001, T01). Excepciones con clave natural: `servicios.codigo` (formato fijo), los maestros de la 016 (`subservicios`, `gasto_categorias`, `gasto_subcategorias`, `gasto_conceptos`, con el código del catálogo interno), `facturas.num` (viene de QuickBooks) y `tickets.codigo` (viene de NinjaOne) |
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
| Código de servicio `LÍNEA:SUBSERVICIO:TIPO` | `servicios_codigo_formato` (desde la 016, A1): `^[A-Z]{2}:[A-Z][A-Za-z]{1,2}:(LA|LI|HW)$`, es decir, el segmento central tiene 2 o 3 caracteres con minúscula (`IN:NSu:LA`). Línea, tipo y subservicio son columnas generadas; la línea tiene FK a `lineas_servicio` y `(línea, subservicio)` FK a `subservicios`. Índice único `servicios_codigo_ci` sobre `upper(codigo)` |
| Horas de un ticket entre 0 y 12 | `check (horas > 0 and horas <= 12)` |
| ~~Excedente de bolsa facturado una sola vez~~ **(obsoleto desde la 013: la tabla `excedentes_facturados` se eliminó)** | ~~PK `(contrato_id, mes)` en `excedentes_facturados`~~ |
| ~~Valores `_cierre` completos o vacíos~~ **(obsoleto desde la 013: solo queda `costo_hora_cierre`)** | ~~`check (num_nulls(...) in (0, 3))` en tickets~~ |
| Siempre un administrador activo (HU-11.2) | Constraint trigger **diferido** `exigir_un_admin`: permite pasar el rol a otra persona dentro de una sola transacción |
| Toda acción de la app con usuario real (HU-11.1) | `interno.registrar` rechaza escribir sin sesión, salvo en el script de migración (`sifi.migracion = on`), que queda marcado como `origen = 'migracion'` |

**Borrados (`ON DELETE`):**
- `restrict` (el valor por defecto) en todas las FK de negocio. No se borran clientes, contratos ni técnicos con historia: se desactivan. Un maestro **sin ninguna referencia** sí se puede eliminar, pero solo por la RPC `eliminar_maestro` (D38, migración 011).
- `cascade` solo en: líneas al borrar un borrador, alias al borrar su cliente y excedentes al borrar su factura.
- `set null` en `tickets.factura_linea_id`: al borrar un borrador, sus tickets quedan libres.
- Un egreso vinculado **impide** borrar la línea (`restrict`). Esto cumple "revertir un lote exige que no tenga egresos vinculados" (EP-04).

### Índices
Postgres **no indexa las FK** por sí solo. Con este volumen, solo se agregan índices donde hay una consulta real:

| Índice | Consulta que acelera |
|---|---|
| `mes` en facturas, egresos y tickets | Reportes por periodo, lista de cierre e Inicio |
| `facturas (cliente_id, fecha)` | Detalle del cliente y duplicados probables (±7 días) |
| `egresos (proveedor_id, fecha)` (`egresos_proveedor_idx`, migración 010; reemplaza a `egresos (normalizar(proveedor), monto, fecha)`) | Sirve a la FK, al conteo de `v_proveedores` y a un futuro aviso de duplicados por proveedor (±3 días). El índice anterior (`egresos_dup_idx`) no lo usaba ninguna consulta: el aviso vive en el front |
| FK de referencia (contrato, proyecto, línea, lote), **parciales** `where … is not null` | Costo vinculado, bolsas, revertir un lote. Son parciales porque la mayoría de las filas no tiene esa referencia |
| `facturas (mes) where estado = 'borrador'` y `egresos (mes) where estado = 'pendiente'` | Bloqueos del cierre y tarjetas de Inicio |
| `tickets (cliente_id) where sin factura y sin contrato` | "Horas a demanda sin facturar" |
| `tickets (tecnico_id, fecha)` | Productividad por técnico |
| `bitacora (ts desc)` y `(entidad, registro)` | Bitácora completa e historial de un registro |

**Sin índice a propósito:** estados con poca variedad (fuera de los índices parciales), `descripcion` y `notas`. No se busca texto completo; si hiciera falta, se agregaría `pg_trgm`.

### RLS y permisos

| Tablas | Leer | Escribir |
|---|---|---|
| Todas las de negocio, `bitacora` y `perfiles` | Cualquier usuario **activo** (`interno.usuario_activo()`), salvo las 8 del grupo A de abajo | — |
| **Grupo A (014, QA-FUN-03):** `bitacora`, `egresos`, `facturas`, `factura_lineas`, `notas_credito`, `nota_credito_lineas`, `lotes`, `lote_documentos` | Solo `admin`, `finanzas`, `operaciones` y `gerencia` (`interno.tiene_algun_rol`; ya exige usuario activo). **`consulta` no las lee por API** | — |
| Movimientos (`facturas`, `factura_lineas`, `egresos`, `tickets`; ~~`excedentes_facturados`~~ eliminada en la 013), `periodos`, `lotes`, `bitacora`, `perfiles`, `usuario_roles` | (arriba) | **Sin permiso directo.** Solo las RPC `security definer`, que validan el rol con `interno.tiene_rol()` o, desde la 013, `interno.tiene_algun_rol(text[])` |
| Maestros (`clientes`, `cliente_alias`, `servicios`, `contratos`, `proyectos`, `categorias_gasto`, `tecnicos`, `lineas_servicio`) | (arriba) | Insert y update con la política de su rol. **Desde la 013 (X9):** `admin` en todos; `admin` u `operaciones` en `contratos` y `proyectos`; `admin` o `finanzas` en `tecnicos` (Finanzas registra el `costo_hora`); ~~`tiene_rol('maestros')`~~. **Sin delete directo** (se desactivan), salvo los alias. El borrado de un maestro sin uso solo va por la RPC `eliminar_maestro` (D38, migración 011): `authenticated` sigue sin permiso de `delete` |
| ~~`clientes.unificado_en`~~ | (arriba) | **Obsoleto (013, X8):** columna y RPC eliminadas |
| `parametros` | (arriba) | Update de columnas con el rol `admin` (013; antes `maestros`). `migrado_hasta` solo lo escribe la migración |
| `usuario_roles` | El propio usuario, o el admin | Solo la RPC de usuarios. **Roles válidos desde la 013:** `admin`, `finanzas`, `operaciones`, `gerencia`, `consulta` (check `usuario_roles_rol_valido`; antes analista, aprobador, cierre, maestros, gerencia, admin) |
| Todo, para `anon` | ❌ | ❌ |

- Las **vistas** usan `security_invoker = true`: aplican la RLS de quien consulta, no la de su dueño. **Excepción aprobada en el Gate 1 de la 014 (opción A1):** `v_periodos`, `v_resultado_mes`, `v_pendientes_inicio` y `v_reporte_clientes_mes` usan `security_invoker = false` (leen con los permisos del dueño) para que `consulta` siga viendo los agregados de Inicio, Horas y Productividad sin leer el detalle. Es una lista cerrada; la prueba `humo_correcciones_qa` (C13) falla si aparece otra vista sin `security_invoker`. Siguen filtrando por `interno.usuario_activo()` (usa `auth.uid()`, no `current_user`), `anon` no tiene `select` y el linter de Supabase las marcará como 0010 (`security_definer_view`): se acepta. Una vista invoker anidada aplica el RLS de quien consulta aunque la de arriba lea como dueño, por eso las tres vistas que leían `v_egresos` la expanden en línea (ver 014).
- Las funciones internas viven en el esquema **`interno`**, que la API de Supabase no expone.
- Todas las funciones fijan `search_path = ''` para que no las puedan secuestrar con objetos de otro esquema.
- Un usuario **desactivado** no ve ninguna fila aunque conserve su token. Cubierto por los casos 29 y 30.
- **Deuda anotada (013, P2):** las vistas conservan los nombres de columna `cliente_efectivo_id` y `cliente_efectivo_nombre`, que desde la 013 son iguales al cliente propio (ya no hay unificación). Renombrarlos tocaría unos 40 archivos del front sin valor funcional; queda pendiente.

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
| ~~`v_clientes`~~ | **Obsoleta (013, X8): eliminada.** Antes: clientes con su `cliente_efectivo_id` (H1) |
| ~~`v_costo_hora`~~ | **Obsoleta (013, X10): eliminada;** el costo hora es la columna `tecnicos.costo_hora`. Antes: costo hora de cada técnico = (pago × (1 + cargas) + otros) / horas productivas. Nulo para subcontratados o si faltan horas productivas |
| `v_tickets` | Horas a cobrar, tarifa, valor, costo y estado de facturación (`facturado`, `bolsa` o `sin_facturar`). Toma los valores congelados si existen y, si no, los calcula en vivo |
| `v_egresos` | Naturaleza y grupo efectivos (congelados o en vivo), categoría y la marca `directo_sin_vinculo` (observación del cierre). **No incluye `proveedor_id`** (H-P3): la 010 no la toca |
| `v_facturas` | Total, costo directo aprobado, mano de obra y margen, más el cliente efectivo |

**Vistas de la migración 002 (maestros, EP-05 y EP-06).** Todas con `security_invoker = true`; `anon` no las lee.

| Vista | Qué entrega |
|---|---|
| `v_clientes_listado` | Cliente con sus alias (arreglo), el nombre del cliente en que fue unificado, y `facturas` y `facturado` ya agrupados por cliente efectivo (suma el historial de los unificados) |
| `v_contratos` | Contrato con cliente efectivo, nombre del servicio, `valor_anual` (fee × 12), `estado` (`vigente`, `por_vencer`, `vencido`, `sin_fecha_fin`, según `fecha_hoy()` y `alerta_dias`) e `incompleto` (sin fin o sin horas incluidas) |
| `v_proyectos` | Proyecto con facturado (solo emitidas), horas, mano de obra, egresos directos aprobados por grupo, `pendientes`, `costo_total`, `utilidad`, `margen`, `desvio_costo`, `avance_venta` y `sobrecosto`. Sin movimientos devuelve 0, no nulo |
| `v_categorias` | Subcategoría con `registros`, `monto_aprobado` y el impacto de reclasificar (D6): `abiertos_n`, `abiertos_monto` y `abiertos_vinculados`, que cuentan los egresos aprobados con `naturaleza_cierre is null` |

Las vistas de cada pantalla (`v_cuadre_migracion` y los reportes) se agregan en la migración de su épica. ~~`v_bolsas_mes` llegó con la 005~~ (**obsoleta: la eliminó la 013, X2**), `v_periodos`, `v_resultado_mes` y `v_estado_cierre` con la 006 (esta última no recibe parámetro: devuelve una fila por mes) `v_pendientes_inicio` y `v_bitacora` con la 007 y los reportes (`v_reporte_*_mes`) con la 008.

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
| ~~`guardar_borrador`~~ | ~~analista~~ | **OBSOLETA: eliminada por la migración 013 (X1).** Texto histórico: **Implementada (migración 003).** Crea o actualiza (`p_id`) un borrador del sistema. Valida solo los datos base (número, fecha en mes abierto y no futura, cliente activo y no unificado, referencia del mismo cliente, periodo no invertido) **y exige líneas completas y válidas (D13)**: `factura_lineas` conserva sus `NOT NULL`. Acepta cero líneas. Errores: `SIN_PERMISO`, `FACTURA_NUM_INVALIDO`, `FACTURA_DUPLICADA`, `FECHA_INVALIDA`, `FECHA_FUTURA`, `MES_CERRADO`, `CLIENTE_NO_EXISTE`, `CLIENTE_UNIFICADO`, `CLIENTE_INACTIVO`, `REFERENCIA_DOBLE`, `REFERENCIA_OTRO_CLIENTE`, `PERIODO_INVERTIDO`, `LINEA_INVALIDA` (detail = n de la línea), `FACTURA_NO_EXISTE`, `FACTURA_NO_BORRADOR`, `FACTURA_HISTORICA`, `FACTURA_DE_LOTE` |
| ~~`emitir_factura`~~ | ~~analista~~ | **OBSOLETA: eliminada por la migración 013 (X1).** Texto histórico: **Implementada (migración 003).** Crea la factura emitida o convierte un borrador (misma fila). Validación completa: además de las del borrador, `CONTRATO_NO_INICIA`, `CONTRATO_VENCIDO`, `PROYECTO_CERRADO` (un proyecto suspendido no bloquea), `PERIODO_INCOMPLETO`, `FACTURA_SIN_LINEAS` y `TOTAL_CERO`. **Ampliada en la migración 005 (misma firma):** `p_lineas[i].tickets` (arreglo de ids) vincula tickets a la línea y `p_datos.excedente = {contrato_id, mes 'YYYY-MM'}` registra el excedente de la bolsa. Sin esas claves se comporta igual que en la 003. Errores nuevos, con detail = código del ticket: `TICKET_NO_EXISTE` (detail = id), `TICKET_REPETIDO`, `TICKET_OTRO_CLIENTE`, `TICKET_YA_FACTURADO`, `TICKET_EN_BOLSA`, `TICKET_OTRA_REFERENCIA`; y `EXCEDENTE_INVALIDO`, `EXCEDENTE_SIN_BOLSA`, `EXCEDENTE_OTRO_CONTRATO` (detail = contrato), `EXCEDENTE_SIN_HORAS` y `EXCEDENTE_YA_FACTURADO` (detail `CTR-xxx\|YYYY-MM`). `LINEA_INVALIDA` también cubre `tickets` mal formado |
| ~~`eliminar_borrador`~~ | ~~analista~~ | **OBSOLETA: eliminada por la migración 013 (X1).** Texto histórico: **Implementada (migración 003).** Solo en estado `borrador`, del sistema y en mes abierto. La cascada borra las líneas y los excedentes, y `set null` libera los tickets. Errores: `SIN_PERMISO`, `FACTURA_NO_EXISTE`, `FACTURA_NO_BORRADOR`, `FACTURA_HISTORICA`, `FACTURA_DE_LOTE`, `MES_CERRADO` |
| ~~`anular_factura`~~ | ~~analista~~ | **OBSOLETA: eliminada por la migración 013 (X1).** Texto histórico: **Implementada (migración 003).** Exige motivo de 5 o más caracteres. Rechaza históricas, de lote, no emitidas, de mes cerrado y con egresos vinculados no rechazados. Pone `factura_linea_id = null` en sus tickets (D10), borra su excedente y deja la bitácora. Errores: `SIN_PERMISO`, `MOTIVO_CORTO`, `FACTURA_NO_EXISTE`, `FACTURA_HISTORICA`, `FACTURA_DE_LOTE`, `FACTURA_NO_EMITIDA`, `MES_CERRADO`, `FACTURA_CON_EGRESOS` (detail = cantidad) |
| `registrar_egreso` | ~~analista~~ `finanzas`, `admin` (013); sin vínculo a línea (X5) | **Implementada (migración 004).** `(p_datos jsonb, p_vinculo jsonb, p_advertencias text[]) returns bigint`. Estado `aprobado` si el monto absoluto es menor al umbral (con `aprobado_en = now()` y `aprobado_por` nulo); `pendiente` si llega al umbral. Con `devolucion` guarda `-abs(monto)`. Solo los costos directos se vinculan. No escribe `metodo_pago` ni `qbo_*`. Errores, en este orden: `SIN_PERMISO`, `FECHA_INVALIDA`, `FECHA_ANTERIOR_A_SISTEMA` (014; detail `YYYY-MM` de la cota), `MES_CERRADO`, `FECHA_FUTURA`, `PROVEEDOR_INVALIDO`, `MONTO_INVALIDO`, `MONTO_NEGATIVO_SIN_DEVOLUCION`, `SUBCATEGORIA_NO_EXISTE`, `SUBCATEGORIA_INACTIVA`, `SUBCATEGORIA_OTRA_CATEGORIA` (detail `sub\|cat`), y los del vínculo (ver `vincular_egreso`) más `EGRESO_NO_DIRECTO` |
| `aprobar_egreso`, `rechazar_egreso` | ~~aprobador~~ `finanzas`, `admin` (013) | **Implementadas (migración 004).** Se puede aprobar un egreso propio (D1): no comparan `registrado_por` (la bitácora marca `autoaprobado`). `rechazar_egreso` exige motivo de 5 o más caracteres y conserva el vínculo; no hay columna `rechazado_por` (quién rechazó queda en la bitácora). Errores: `SIN_PERMISO`, `MOTIVO_CORTO` (solo al rechazar), `EGRESO_NO_EXISTE`, `EGRESO_HISTORICO`, `EGRESO_NO_PENDIENTE`, `MES_CERRADO` |
| `eliminar_egreso` | ~~analista~~ `finanzas`, `admin` (013) | **Implementada (migración 011, D40).** `(p_id bigint) returns void`. Borra un egreso `pendiente`, de origen `sistema`, en un mes abierto; cualquier analista (no se exige que sea quien lo registró). Errores, en este orden: `SIN_PERMISO`, `EGRESO_NO_EXISTE`, `EGRESO_HISTORICO`, `EGRESO_DE_LOTE`, `EGRESO_NO_PENDIENTE`, `MES_CERRADO`. Bitácora «Eliminar egreso» con la fila en `datos` |
| `anular_egreso` | ~~aprobador~~ `finanzas`, `admin` (013; se pierde la separación por rol, D42) | **Implementada (migración 011, D40 y D42).** `(p_id bigint, p_motivo text) returns void`. Exige motivo de 5 o más caracteres. Pasa un egreso `aprobado` del sistema, en un mes abierto, a `anulado` (con `motivo_anulacion`, `anulado_por`, `anulado_en`) y **le quita el vínculo** (las cuatro columnas a nulo). También anula los aprobados automáticamente bajo el umbral (`aprobado_por` nulo). Errores: `SIN_PERMISO`, `MOTIVO_CORTO`, `EGRESO_NO_EXISTE`, `EGRESO_HISTORICO`, `EGRESO_DE_LOTE`, `EGRESO_NO_APROBADO`, `MES_CERRADO`. Bitácora «Anular egreso» con el motivo y el vínculo anterior en `datos` |
| `eliminar_maestro`, `uso_maestro` | ~~maestros~~ `admin` (y `operaciones` para contrato y proyecto; 013) / usuario activo | **Implementadas (migración 011, D38 y D39).** `(p_tipo text, p_clave text)`; tipos `cliente`, `contrato`, `proyecto`, `servicio`, `subcategoria`, `tecnico` y `proveedor`; la clave es el id en texto (el código en `servicio`). `uso_maestro` devuelve `jsonb` con las referencias, `total`, `eliminable` y `motivo` (`null`, `MAESTRO_MIGRADO` o `MAESTRO_EN_USO`) y la puede llamar cualquier usuario activo. `eliminar_maestro` (`returns void`, rol `maestros`) comprueba y borra; errores: `SIN_PERMISO`, `MAESTRO_TIPO_INVALIDO`, `MAESTRO_NO_EXISTE`, `MAESTRO_MIGRADO`, `MAESTRO_EN_USO` (`detail` = `facturas=2,tickets=1`, o `referencia_nueva` si alguien lo usó en medio). La bitácora la deja el trigger `bitacora_maestro` («Eliminar <entidad>»); la RPC no escribe una entrada aparte |
| `vincular_egreso` | ~~analista~~ `finanzas`, `admin` (013); solo cliente, contrato y proyecto (X5) | **Implementada (migración 004; reemplazada en la 011 con `EGRESO_ANULADO`).** `(p_id bigint, p_vinculo jsonb) returns void`. Se permite aunque el egreso sea de un mes cerrado (D11): cambia **solo** las cuatro columnas del vínculo y deja en la bitácora «Corregir vínculo» con `anterior → nuevo`. Usa la naturaleza efectiva (D6). Sirve para vincular, cambiar y **quitar** el vínculo (`modo 'ninguno'`, necesario para poder anular una factura con costos aprobados). Si el vínculo no cambia, no escribe ni deja bitácora. Errores: `SIN_PERMISO`, `EGRESO_NO_EXISTE`, `EGRESO_HISTORICO`, `EGRESO_RECHAZADO`, `EGRESO_NO_DIRECTO`, `VINCULO_INVALIDO`, `VINCULO_FACTURA_NO_EXISTE` (detail = n° o `(vacía)`), `VINCULO_FACTURA_NO_EMITIDA`, `VINCULO_LINEA_NO_EXISTE` (detail = `n-x`), `VINCULO_SIN_CLIENTE`, `CLIENTE_NO_EXISTE`, `VINCULO_SIN_REFERENCIA`, `REFERENCIA_DOBLE`, `REFERENCIA_OTRO_CLIENTE`, `PROYECTO_CERRADO` |
| ~~`registrar_horas`~~ | ~~analista~~ | **OBSOLETA: eliminada por la migración 013 (X2/X4).** Texto histórico: **Implementada (migración 005).** `(p_datos jsonb, p_advertencias text[]) returns bigint`. El origen se deduce de la referencia (`proyecto` si hay proyecto; si no, `ninjaone`). El contrato se evalúa con la fecha del ticket. Vínculo opcional a una línea de factura **emitida** (`linea_factura = '3886-1'`; puede ser de un mes cerrado, solo se lee). La jornada de 16 h es una advertencia del front: la base no la bloquea. Errores, en este orden: `SIN_PERMISO`, `TICKET_CODIGO_INVALIDO`, `TICKET_DUPLICADO`, `FECHA_INVALIDA`, `MES_CERRADO`, `FECHA_FUTURA`, `TECNICO_NO_EXISTE`, `TECNICO_INACTIVO`, `TECNICO_SIN_COSTO_HORA` (detail = nombre), `CLIENTE_NO_EXISTE`, `CLIENTE_UNIFICADO`, `CLIENTE_INACTIVO`, `REFERENCIA_DOBLE`, `REFERENCIA_OTRO_CLIENTE`, `CONTRATO_NO_INICIA`, `CONTRATO_VENCIDO`, `PROYECTO_NO_EN_CURSO`, `SERVICIO_NO_EXISTE`, `HORAS_INVALIDAS`, `HORAS_MAXIMO`, `AJUSTE_INVALIDO`, `LINEA_FACTURA_INVALIDA`, `LINEA_FACTURA_NO_EXISTE`, `LINEA_FACTURA_NO_EMITIDA`, `LINEA_OTRO_CLIENTE` |
| `guardar_cliente` | ~~maestros~~ `admin` (013; sin `CLIENTE_YA_UNIFICADO`) | **Implementada (migración 002).** Crea o edita el cliente, sincroniza sus alias y, si recibe `p_parecidos`, deja la nota «Parecido revisado» en la bitácora. Errores: `SIN_PERMISO`, `CLIENTE_NO_EXISTE`, `CLIENTE_YA_UNIFICADO`, `CLIENTE_DUPLICADO`, `ALIAS_DUPLICADO`; desde la 014, los triggers rechazan además `ALIAS_ES_OTRO_CLIENTE` (el alias es el nombre de otro cliente) y `CLIENTE_ES_ALIAS_DE_OTRO` (el nombre es el alias de otro cliente) |
| ~~`unificar_clientes`~~ | ~~maestros~~ | **OBSOLETA: eliminada por la migración 013 (X8).** Texto histórico: **Implementada (migración 002).** Fija `unificado_en` y el estado `inactivo`; mueve los alias del origen al destino y agrega el nombre del origen como alias. **No mueve facturas** (H1). Devuelve `{facturas, monto}`. Errores: `SIN_PERMISO`, `UNIFICAR_MISMO_CLIENTE`, `CLIENTE_NO_EXISTE`, `CLIENTE_YA_UNIFICADO`, `UNIFICACION_EN_CADENA` |
| `contabilizar_lote_facturas` | ~~analista~~ `finanzas`, `admin` (013; sin las ramas de unificado, `CARGA_DOC_ANULADO` ni `CARGA_DOC_CON_VINCULOS`) | **Implementada (migración 012, HU-04.6).** `(p_lote jsonb, p_documentos jsonb, p_alias jsonb) returns jsonb`. Carga facturas y notas de crédito del reporte «Sales by Customer Detail» (base Accrual) en un lote `fuente = 'quickbooks'`, en una sola transacción, y devuelve `{lote_id, codigo, facturas_creadas, facturas_actualizadas, notas_creadas, notas_actualizadas, omitidas, monto}`. Bloquea `periodos` en `row exclusive` (choca con el `share row exclusive` de `cerrar_mes`, H-C2). Escribe primero los alias (cliente y servicio) y, por documento, `crear` (origen `carga`) o `actualizar` (misma fila, con foto «antes» en `lote_documentos`); lo idéntico se omite. **Sin lote vacío:** si no hay nada que crear ni actualizar, no crea el lote. El `detail` de los errores de documento es `F:<num>` o `NC:<num>` más `\|extra`. Errores, en este orden: `SIN_PERMISO`, `CARGA_DATOS_INVALIDOS`, `CARGA_BASE_NO_ACCRUAL`, `CARGA_SIN_DOCUMENTOS`, `CARGA_DEMASIADOS_DOCUMENTOS` (más de 5,000 documentos o 10,000 líneas); de los alias: `CARGA_CLIENTE_INVALIDO` (detail `ALIAS:<alias>\|no_existe` o `\|unificado:<destino>`), `CARGA_ALIAS_OTRO_CLIENTE` (detail = alias), `CARGA_ALIAS_SERVICIO_INVALIDO` (detail = alias); de los documentos: `CARGA_DOC_INVALIDO` (detail `#<posición>` si no hay número), `CARGA_DOC_REPETIDO`, `CARGA_NUM_EN_OTRO_TIPO`, `CARGA_FECHA_INVALIDA`, `CARGA_FECHA_ANTERIOR_A_SISTEMA` (014; `F:<num>\|2025-01`), `CARGA_FECHA_FUTURA`, `CARGA_MES_CERRADO` (`\|YYYY-MM`; al actualizar, también el mes de la fecha vieja), `CARGA_CLIENTE_INVALIDO` (`\|no_existe`, `\|inactivo`, `\|unificado:<destino>`), `CARGA_REFERENCIA_INVALIDA` (`\|doble`, `\|otro_cliente:<código>`, `\|contrato_no_vigente:<código>`, `\|proyecto_cerrado:<código>`), `CARGA_FACTURA_ORIGEN_INVALIDA` (`\|no_existe`, `\|otro_cliente`, `\|no_emitida`), `CARGA_SERVICIO_INVALIDO` (`\|<n>\|<código>\|no_existe` o `\|inactivo`), `CARGA_LINEA_INVALIDA` (`\|<n>`; cuadre exacto al centavo de cantidad × precio con el monto), `CARGA_TOTAL_CERO`, `CARGA_DOC_YA_EXISTE`, `CARGA_DOC_NO_EXISTE`, `CARGA_DOC_ANULADO` y `CARGA_DOC_CON_VINCULOS` (`\|egresos=n,tickets=m,excedentes=k`); y al final **`CARGA_SIN_CAMBIOS`** («No hay nada nuevo que cargar»; detail = documentos omitidos). Bitácora: «Contabilizar carga» y, por cada actualización, «Actualizar factura desde QuickBooks» (o «…nota de crédito…») con antes y después; los alias dejan «Crear alias» y «Crear alias de servicio» por trigger |
| `revertir_lote` | ~~analista~~ `finanzas`, `admin` (013; sin `LOTE_CON_EGRESOS` ni `LOTE_CON_TICKETS`) | **Implementada (migración 012).** `(p_id bigint, p_motivo text) returns void`. Hoy solo lotes `tipo = 'facturas'`. Borra lo creado por el lote y devuelve lo actualizado a su foto «antes» (fecha, cliente, líneas, origen, lote y estado), en una sola transacción, y deja el lote `revertido`. Los alias creados por la carga no se revierten. El bloqueo sale de `interno.bloqueo_reversion_lote()`, la misma función que alimenta `v_lotes.bloqueo_reversion`. Errores, en este orden: `SIN_PERMISO`, `MOTIVO_CORTO`, `LOTE_NO_EXISTE`, `LOTE_TIPO_NO_SOPORTADO`, `LOTE_NO_CONTABILIZADO`, `LOTE_SUPERADO` (detail `F:9002 (L-007), …`: otra carga lo actualizó después o el documento ya no existe), `LOTE_MES_CERRADO` (detail `YYYY-MM,…`), `LOTE_CON_EGRESOS` (detail = códigos `E-00001,…`, también anulados y rechazados), `LOTE_CON_TICKETS` (detail = códigos de ticket) y `LOTE_CON_NOTAS` (detail `NC:9031,…`: una nota de otro lote apunta a una factura creada por este). Bitácora «Revertir carga» con el archivo, el motivo y los números |
| `cerrar_mes` | ~~cierre~~ `finanzas`, `admin` (013; congela solo `costo_hora_cierre`) | **Implementada (migración 006).** `(p_mes text, p_justificacion text default null) returns void`; `p_mes` es `'YYYY-MM'`. Orden: `SIN_PERMISO`, `MES_INVALIDO` (detail = texto recibido o `(vacío)`; también un mes anterior al primero de la serie), `lock table` de `periodos`, `facturas`, `factura_lineas`, `egresos` y `tickets` (H-C2), `MES_FUTURO`, `MES_EN_CURSO` (D16), `MES_YA_CERRADO`, `MES_ANTERIOR_ABIERTO` (detail = primer mes abierto; se valida contra la serie de `v_periodos`, H-C1), `MES_CON_BLOQUEOS` (detail = borradores + egresos pendientes), `JUSTIFICACION_CORTA` (detail = caracteres que faltan; solo si hay observaciones, si no la justificación se ignora). Luego **congela** los `_cierre` de tickets y egresos del mes, hace *upsert* de la fila de `periodos` como `cerrado` y deja la bitácora `Cerrar mes` (registro `Oct 2026`, `datos` con observaciones, ingresos, utilidad operativa y conteos congelados). El detail de los errores de mes es `YYYY-MM` |
| `reabrir_mes` | ~~cierre~~ **solo `admin`** (013, D2) | **Implementada (migración 006).** `(p_mes text, p_motivo text) returns void`. Orden: `SIN_PERMISO`, `MES_INVALIDO`, `MOTIVO_REAPERTURA_CORTO` (menos de 10 caracteres), `MES_NO_CERRADO`, `MES_POSTERIOR_CERRADO` (detail = el posterior cerrado más reciente). Marca el mes `abierto` (el motivo queda en `periodos.justificacion`; `cerrado_en` y `cerrado_por` quedan nulos) y **después vacía los `_cierre`** del mes (D7, D12). Bitácora `Reabrir mes` con `justificacion_anterior` y los conteos liberados |
| `marcar_facturas_cobradas` | `finanzas`, `admin` (015) | **Implementada (migración 015, F11).** `(p_ids bigint[], p_fecha text) returns integer` (cuántas marcó). Marca como cobradas (en pantalla, «pagadas») todas las facturas dadas con una misma fecha; todo o nada. Los ids se deduplican (máximo 1000). Se permite aunque el mes esté cerrado. Errores, en este orden: `SIN_PERMISO`, `COBRO_SIN_FACTURAS`, `COBRO_DEMASIADAS` (detail = cuántas), `FECHA_INVALIDA`, `FECHA_ANTERIOR_A_SISTEMA`, `FECHA_FUTURA`, `FACTURA_NO_EXISTE` (detail = ids), `FACTURA_YA_COBRADA` (detail = números), `COBRO_ANTES_DE_FACTURA` (detail = números de las facturas posteriores a la fecha). Bitácora: «Marcar factura como pagada», una entrada por factura |
| `quitar_cobro_facturas` | `finanzas`, `admin` (015) | **Implementada (migración 015, F11).** `(p_ids bigint[], p_motivo text) returns integer`. Quita la marca de cobro; todo o nada. El motivo (mínimo 5 caracteres) queda solo en la bitácora. Errores: `SIN_PERMISO`, `MOTIVO_CORTO`, `COBRO_SIN_FACTURAS`, `COBRO_DEMASIADAS`, `FACTURA_NO_EXISTE`, `FACTURA_NO_COBRADA` (detail = números). Bitácora: «Quitar pagada de factura», una entrada por factura, con la fecha y el usuario anteriores |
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
- **H-H1 · Bolsas de meses cerrados leen el contrato en vivo.** `v_bolsas_mes` usa `horas_incluidas` y `tarifa_extra` actuales del contrato; si se editan tras cerrar un mes, cambia el excedente mostrado (no el facturado). **Resuelto en la 006 con D17 (opción B):** la tarifa sale de los tickets congelados; `horas_incluidas` sigue en vivo.
- **H-H2 · Excedente del mes en curso.** Se puede facturar el excedente de un mes abierto que aún recibe tickets; la PK impide facturar después el resto. El front lo advierte.

### Migración 006 · Cierre (EP-07)

| | |
|---|---|
| **SQL** | [`20261206170000_cierre.sql`](../supabase/migrations/20261206170000_cierre.sql): helpers `interno.nombre_mes` e `interno.leer_mes`; RPC `cerrar_mes` y `reabrir_mes`; vistas `v_periodos`, `v_resultado_mes` y `v_estado_cierre`; `create or replace` de `v_bolsas_mes` (mismas columnas) |
| **Reversible** | **SÍ**, con [`20261206170000_cierre.down.sql`](../supabase/rollback/20261206170000_cierre.down.sql). Quita vistas y funciones y restaura `v_bolsas_mes` de la 005. Probado: conserva `periodos`, los `_cierre` y la bitácora, la 006 se reaplica sin errores y `humo_horas.sql` pasa sobre la base revertida. Advertencia: tras el rollback, los meses cerrados por la app siguen cerrados y solo se reabren por SQL con la service role |
| **Destructiva** | **NO**, ni la migración ni el rollback. Las RPC escriben `periodos`, los `_cierre` y la bitácora, como estaba previsto |
| **Dependencias** | Las migraciones 001 a 005 (`periodos`, `public.fecha_hoy()` de la 002, `v_tickets`, `v_egresos`, `v_bolsas_mes`) |
| **GATE 1** | Sin desviación: no se tocan tablas, checks ni triggers. Decisiones de Gianmarco: **D16** (el mes en curso no se puede cerrar, `MES_EN_CURSO`) y **D17** (bolsas de meses cerrados con la tarifa congelada) |

**Vistas de la migración 006.** Todas con `security_invoker = true`; `anon` no las lee y filtran con `interno.usuario_activo()`.

| Vista | Qué entrega |
|---|---|
| `v_periodos` | Una fila por mes desde el primer mes con datos (`least` de periodos, facturas, egresos y tickets) hasta el mes en curso, cruzada con `periodos`: un mes sin fila es `abierto`. Trae `cerrado_el` (fecha en `America/New_York`), quién cerró, `nota` (`Sin observaciones`, la justificación o `Reabierto: …`), `en_curso` y `futuro` |
| `v_resultado_mes` | Estado de resultados por mes: `ingresos`, `costo_directo`, `mano_obra`, `generales`, `no_operativo`, `utilidad_bruta`, `generales_netos`, `utilidad_operativa` y `resultado`. Con los `_cierre` congelados, un mes cerrado ya no cambia |
| `v_estado_cierre` | `v_periodos` + `v_resultado_mes` + la lista de cierre: borradores, egresos pendientes, mes anterior abierto, directos sin vínculo, horas a demanda y excedentes sin facturar (cantidad y monto), `bloqueos` y `observaciones` (nulos si el mes está cerrado) y `posterior_cerrado` |

Hallazgos para Data/DBA:
- **H-C1 · Los meses abiertos no tienen fila en `periodos`.** El trigger `validar_periodo` solo mira filas existentes y no detecta un mes anterior abierto sin fila. **Resuelto:** `cerrar_mes` valida contra la serie de `v_periodos`; el trigger queda como segunda defensa. `listarPeriodos` pasa a leer `v_periodos`.
- **H-C2 · Carrera entre cerrar y registrar.** `cerrar_mes` toma `share row exclusive` sobre `periodos`, `facturas`, `factura_lineas`, `egresos` y `tickets` durante la transacción (primero `periodos`, después los movimientos, para evitar interbloqueos). El humo solo comprueba que el cuerpo de la función contiene los bloqueos; la concurrencia real se prueba a mano en staging con dos sesiones.
- **H-C3 · Reabrir un mes migrado descarta sus `_cierre` de la migración** (D12). Al volver a cerrarlo se congelan con los parámetros vigentes. La bitácora guarda los conteos liberados, no los valores.

### Migración 007 · Inicio y bitácora (EP-09)

| | |
|---|---|
| **SQL** | [`20261206180000_inicio.sql`](../supabase/migrations/20261206180000_inicio.sql): vistas `v_pendientes_inicio` y `v_bitacora`; función `interno.bitacora_inmutable()` y los triggers `bitacora_inmutable` (`before update or delete`, por fila) y `bitacora_sin_truncate` (`before truncate`). **Sin RPC nuevas** |
| **Reversible** | **SÍ**, con [`20261206180000_inicio.down.sql`](../supabase/rollback/20261206180000_inicio.down.sql). Quita las vistas, los dos triggers y la función. Probado: la bitácora conserva sus filas y la 007 se reaplica sin errores |
| **Destructiva** | **NO**, ni la migración ni el rollback (no tocan filas) |
| **Dependencias** | Las migraciones 001 a 006 (`bitacora`, `perfiles`, `clientes`, `tecnicos`, `public.fecha_hoy()`, `v_egresos`, `v_tickets`, `v_contratos` y `v_periodos`) |
| **GATE 1** | Sin cambios de tablas ni checks. Decisiones de Gianmarco: **D18** (la bitácora es inmutable también para el dueño de la tabla y la service role) y **D19** (la tarjeta de duplicados cuenta clientes, no pares; se calcula en el front) |

**Vistas de la migración 007.** Ambas con `security_invoker = true`; `anon` no las lee y `authenticated` solo tiene `select`.

| Vista | Qué entrega |
|---|---|
| `v_pendientes_inicio` | **Una fila** (ninguna si el usuario está inactivo, por `interno.usuario_activo()`): `hoy`, `umbral`, `egresos_por_aprobar_n`, `borradores_n`, `directos_sin_vinculo_n` y `_monto` (naturaleza efectiva directa, sin vínculo, no rechazados y de un mes **no** cerrado), `horas_demanda_tickets`, `_horas` y `_monto` (tickets a demanda sin facturar, incluidos los de meses cerrados por D10), `contratos_atencion_n` (estado distinto de `vigente`), `proyectos_sin_presupuesto_n` (en curso con venta nula o 0), `tecnicos_sin_costo_n` (planilla sin horas productivas, activos o no) y `meses_abiertos` (`date[]` ascendente, `{}` si no hay). Cada criterio es el del listado destino de su tarjeta (CP-09.1.1). Los duplicados de clientes no están aquí: salen del algoritmo del front (D19) |
| `v_bitacora` | Una fila por entrada de `bitacora`, sin orden (lo pide el servicio) y con las columnas de la tabla más `fecha_hora` (`YYYY-MM-DD HH24:MI` en `America/New_York`), `usuario_nombre` (nulo en la migración) y `registro_texto`: `Parámetros` para `parametros`, el nombre actual para `clientes` y `tecnicos` (el registro guarda el código) y el nombre del perfil para `usuario_roles` (el registro guarda el uuid); el resto conserva el registro |

**Bitácora inmutable (D18).** `interno.bitacora_inmutable()` lanza `BITACORA_INMUTABLE` (`errcode P0001`, `detail` = `UPDATE`, `DELETE` o `TRUNCATE`) ante cualquier `update`, `delete` o `truncate`, también del dueño de la tabla y de la service role. Solo se permite `insert` (`interno.registrar` y el script de migración). No hay excepción. El código solo lo ve quien opera la base: `authenticated` ya no tiene permiso de escritura, así que no llega al front. Para corregir una entrada hay que deshabilitar el trigger con un `alter table … disable trigger` explícito.

Hallazgos para Data/DBA:
- **H-B1 · Ruido de alias en la bitácora.** `guardar_cliente` sincroniza los alias con borrados e inserciones, así que editar un cliente puede dejar varias entradas «Crear alias» o «Eliminar alias» además de «Modificar cliente». No es un error.
- **H-B2 · `registro_texto` muestra el nombre actual.** Si se renombra un cliente o un técnico, las entradas viejas muestran el nombre nuevo; `datos` conserva el valor de la época.
- **H-B3 · `v_bitacora` no es actualizable** (tiene `join`). Un `insert` o `update` sobre ella falla con «cannot insert into view» o «cannot update view» antes de llegar al permiso; igual `authenticated` solo tiene `select`.

### Migración 008 · Reportes (EP-08)

| | |
|---|---|
| **SQL** | [`20261206190000_reportes.sql`](../supabase/migrations/20261206190000_reportes.sql): 6 vistas `v_reporte_*_mes`. **Sin RPC, sin funciones y sin cambios de tablas** |
| **Reversible** | **SÍ**, con [`20261206190000_reportes.down.sql`](../supabase/rollback/20261206190000_reportes.down.sql). Quita las 6 vistas. Probado: las tablas conservan sus filas y la 008 se reaplica sin errores |
| **Destructiva** | **NO**, ni la migración ni el rollback (no tocan filas) |
| **Dependencias** | Las migraciones 001 a 007 (`facturas`, `factura_lineas`, `clientes`, `contratos`, `servicios`, `interno.usuario_activo()`, `v_tickets`, `v_egresos` y `v_bolsas_mes`) |
| **GATE 1** | Sin cambios de tablas, checks ni triggers (solo vistas de lectura). Decisiones de Gianmarco: **D20** (contratos de varios meses: horas incluidas = horas del contrato × meses del rango dentro de la vigencia; consumo = suma mensual de mín(consumidas, incluidas)) y **D21** (el CSV sale para Excel en inglés de EE. UU.: montos sin formato, porcentajes y «—» como en pantalla; se resuelve en el front) |

**Regla de congelado.** Toda cifra sale de `v_tickets`, `v_egresos`, `facturas`/`factura_lineas` y `v_bolsas_mes`, que ya resuelven `coalesce(_cierre, vivo)` fila por fila (D6, D7). Ninguna vista lee la naturaleza de `categorias_gasto`, `v_costo_hora`, `parametros` ni `contratos.tarifa_extra`. Así un mes cerrado conserva sus cifras y un mes abierto usa lo vigente, igual que `v_resultado_mes`; el humo comprueba que los totales de cada vista cuadran con `v_resultado_mes`. Ingresos: facturas `emitida` por `facturas.mes`. Egresos: `aprobado` por `egresos.mes` (las devoluciones restan). Tickets: todos, por `tickets.mes`.

**Vistas de la migración 008.** Todas con `security_invoker = true` y `where interno.usuario_activo()`; `anon` no las lee y `authenticated` solo tiene `select`. Una fila por mes × dimensión, solo con movimientos. El front filtra con `gte/lte` sobre `mes`, suma meses y calcula los porcentajes.

| Vista | Columnas |
|---|---|
| `v_reporte_servicios_mes` | `mes`, `servicio_codigo` (nulo = costo directo sin vínculo a una línea de factura, incluidos los vinculados solo a contrato, proyecto o cliente), `servicio_nombre`, `linea` (`left(servicio_codigo, 2)`), `ingresos`, `mano_obra`, `costo_directo`, `horas_invertidas`, `horas_cobrar`, `tickets`, `valor_tarifa` |
| `v_reporte_segmentos_mes` | `mes`, `segmento` (`recurrente`, `proyecto`, `a_demanda` o nulo = directo sin vínculo o vinculado solo a un cliente), `ingresos`, `mano_obra`, `costo_directo`, `horas_invertidas`, `horas_cobrar`, `tickets` |
| `v_reporte_categorias_mes` | `mes`, `categoria`, `subcategoria`, `naturaleza` y `grupo` efectivos, `monto`, `registros` |
| `v_reporte_contratos_mes` | `mes`, `contrato_id`, `contrato_codigo`, `facturado`, `horas_invertidas`, `tickets`, `mano_obra`, `licencias`, `otros_directos` (directos aprobados del contrato del egreso o de la factura de su línea), `horas_incluidas` (nulo sin bolsa), `consumo_bolsa` (mín(consumidas, incluidas); nulo sin bolsa), `excedente_horas`, `excedente_monto`, `excedente_por_facturar` (de `v_bolsas_mes`; 0 sin bolsa) y `en_vigencia` (el mes cae dentro de la vigencia del contrato; sirve para D20) |
| `v_reporte_tecnicos_mes` | `mes`, `tecnico_id`, `horas_invertidas`, `horas_cobrar`, `tickets`, `mano_obra`, `valor_tarifa`. Las horas disponibles y la capacidad se calculan en el front con `v_costo_hora` |
| `v_reporte_clientes_mes` | `mes`, `cliente_efectivo_id`, `cliente_efectivo_nombre`, `cliente_tipo`, `ingresos`, `costo_directo` (directos aprobados por el cliente del vínculo; los que no tienen cliente no cuentan), `mano_obra`, `horas`, `tickets` |

Hallazgos para Data/DBA:
- **H-R1 · Los reportes de un mes cerrado dependen de que sus `_cierre` estén cargados.** `cerrar_mes` los llena siempre, pero si la migración (EP-10) deja tickets o egresos de un mes cerrado con `_cierre` nulos, ese mes se calcularía con la configuración vigente. Se propone que el cuadre de EP-10 compruebe que no queden filas de meses cerrados con `_cierre` nulo.
- **H-R2 · Atributos que siguen en vivo en un mes cerrado:** el vínculo de un egreso (D11; mueve un costo directo entre código, segmento, contrato o cliente sin cambiar el estado de resultados), el cliente efectivo (H1), `horas_incluidas` del contrato (D17), el nombre de la categoría y las horas productivas y el costo hora del técnico (solo en los indicadores de capacidad). Ninguno cambia el estado de resultados del mes.
- **H-R3 · «Sin segmento» incluye los egresos vinculados solo a un cliente** (sin contrato ni proyecto), igual que `v_egresos_listado`. Si negocio quiere que cuenten como «A demanda», es un cambio de una línea en `v_reporte_segmentos_mes` y en `v_egresos_listado`.
- **H-R4 · Rendimiento.** Las vistas recorren `v_tickets` y `v_egresos` (≈13,000 filas al migrar). Medir con `explain analyze` un año completo en staging; si alguna pasa de 1 s, la opción prevista en 02-arquitectura es una vista materializada de los meses cerrados.

### Migración 009 · Migración del histórico (EP-10)

| | |
|---|---|
| **SQL** | [`20261206200000_migracion.sql`](../supabase/migrations/20261206200000_migracion.sql): columna `migrado` en `servicios` y `categorias_gasto`, tabla `migracion_controles`, funciones `interno.cuadre_migracion()` e `interno.verificar_cuadre()` y vistas `v_cuadre_migracion` y `v_movimientos_origen`. **Sin RPC nuevas ni cambios en RPC o vistas existentes.** Sí relaja dos checks (D30 y D34): `factura_lineas_precio_check` pasa a un trigger y `proyectos_check` pasa a `proyectos_fin_check` |
| **Reversible** | **SÍ**, con [`20261206200000_migracion.down.sql`](../supabase/rollback/20261206200000_migracion.down.sql). Probado: las tablas de movimientos conservan sus filas y la 009 se reaplica sin errores. El rollback restaura los checks originales (`factura_lineas_precio_check` y `proyectos_check`): **falla** si hay líneas con precio negativo o proyectos con fin < inicio; en ese caso correr antes `scripts/migracion/revertir.sql` |
| **Destructiva** | **NO** para movimientos. El rollback pierde los valores de control y las marcas `migrado` de `servicios` y `categorias_gasto`; si hay datos migrados, correr antes `scripts/migracion/revertir.sql` o aceptar perder las marcas |
| **Dependencias** | Las migraciones 001 a 008 (`facturas`, `factura_lineas`, `egresos`, `lotes`, `periodos`, `parametros`, maestros, `interno.normalizar` e `interno.usuario_activo()`) |
| **GATE 1** | **D22** (esta migración) y **D23** (carga por `psql` en una sola transacción). Además D24 a D28 (alcance de la carga: rango, D14, valores de aprobación, filas sin naturaleza y cierre hasta Sep 2026) y D29 a D34 (reglas de datos: servicios `IN:NU`, precio negativo histórico, clientes homónimos, egresos sin proveedor, referencia mixta y proyectos con fechas invertidas) |

**Tabla `migracion_controles`** (`clave` PK, `orden`, `grupo` en `facturas`/`egresos`/`maestros`/`cierre`/`fuente`, `descripcion`, `tipo` `conteo`/`monto`, `valor_fuente numeric(14,2)`, `bloqueante`, `nota`, `cargado_en`). RLS con lectura para usuarios activos; `anon` y `authenticated` no escriben: solo la carga, como dueño. Los valores de la fuente se calculan desde las **filas crudas** del Excel, no desde lo transformado.

**`interno.cuadre_migracion()`** une los controles con el valor que calcula el sistema (`security invoker`, `search_path = ''`, sin filtrar por usuario para poder usarla desde `psql`). `estado`: `informativo` si el control no es bloqueante; `cuadra` si la diferencia es 0; `diferencia` si no, o si el sistema no sabe calcular la clave (bloqueante sin cálculo cuenta como diferencia). **`interno.verificar_cuadre()`** lanza `CUADRE_FALLIDO` (`P0001`, `detail` = claves separadas por coma) y solo la ejecuta el dueño: el SQL generado la llama antes del `commit`, así que si no cuadra no queda nada cargado.

**Claves del cuadre.** Bloqueantes salvo donde se indica:

| Clave | Fuente (Excel v3) | Sistema |
|---|---|---|
| `facturas_n`, `lineas_n` | N.º de facturas distintas; filas con N.º de factura | facturas y líneas `historico` |
| `facturado_total`, `facturado_2025`, `facturado_2026` | Σ Subtotal (total y por año) | Σ `subtotal` de líneas de facturas `historico` emitidas (por `facturas.mes`) |
| `facturado_recurrente`, `facturado_proyecto`, `facturado_a_demanda` (**no bloqueantes**) | Σ por la columna Segmento | Σ por `facturas.segmento` |
| `egresos_fuente_n`, `egresos_fuente_monto`, `egresos_excluidos_n`, `egresos_excluidos_monto` (**no bloqueantes**, solo referencia) | Todas las filas de Costos y las de oct–dic 2024 | sin cálculo (valor del sistema nulo) |
| `egresos_n`, `egresos_monto` | Fuente − excluidos − filas no movimiento | egresos `historico` (Σ `monto` con signo) |
| `egresos_aprobado_monto` | Fuente − excluidos − rechazados D14 | Σ `monto` de egresos `historico` aprobados |
| `not_approved_n` | Filas «NOT approved» en rango | `historico` con `qbo_aprobacion` = «not approved» (sin mayúsculas ni tildes) |
| `not_approved_rechazado_n`, `not_approved_rechazado_monto` | Según el CSV D14 | egresos `historico` rechazados |
| `egresos_pendientes_historicos` | 0 | egresos `historico` pendientes |
| `egresos_cierre_nulo` (H-R1) | 0 | egresos de meses `cerrado` con `naturaleza_cierre` nulo |
| `meses_cerrados` | 21 | periodos cerrados entre 2025-01 y `parametros.migrado_hasta` |
| `clientes_n`, `contratos_n`, `proyectos_n`, `servicios_n`, `categorias_n`, `tecnicos_n` | Filas de cada maestro | filas con `migrado = true` |
| `aprobacion_<valor>_n` (**no bloqueante**) | Conteo por valor original de «Aprobación (origen)» | conteo por `qbo_aprobacion` |
| `resumen_ingresos_2026_01_10` (**no bloqueante**) | Celda en caché de la hoja Resumen | Σ de líneas de facturas emitidas con `mes` entre 2026-01 y 2026-10 |
| `fecha_corte` (**no bloqueante**) | Fecha de corte de los datos como AAAAMMDD | sin cálculo |

`aprobacion_<valor>_n`: `<valor>` es el texto original pasado por `interno.normalizar` (minúsculas, sin tildes, espacios colapsados) con los espacios cambiados por `_`, y `vacio` si está vacío; así «José» y «josé» suman en `aprobacion_jose_n` y «Approved» con «approved» en `aprobacion_approved_n`. El generador debe emitir las claves con esa regla.

**Reglas de datos D30 y D34 (cambian dos checks).**
- **D30, precio negativo.** Se quita el check de columna `factura_lineas_precio_check` (`precio >= 0`) y lo reemplaza el trigger `factura_lineas_validar_precio` (`before insert or update of precio, factura_id`), que llama a `interno.validar_precio_linea()` (`search_path = ''`, sin `execute` para `public`, `anon` ni `authenticated`). Si `precio < 0` y la factura no es `origen = 'historico'`, lanza `PRECIO_NEGATIVO` (`P0001`). La app sigue exigiendo precio ≥ 0: la RPC de facturación ya lo valida y el trigger lo respalda. También se revisa al mover una línea a otra factura (`factura_id`).
- **D34, fechas invertidas.** Se reemplaza `proyectos_check` por `proyectos_fin_check` = `check (fin is null or fin >= inicio or migrado)`. Un proyecto nuevo de la app sigue exigiendo `fin >= inicio`.
- **Ninguna RPC valida fechas de proyecto.** Maestros (`20261206130000_maestros.sql`) no tiene RPC de proyectos (se escriben por la tabla con RLS), así que solo lo valida el check. Al editar un proyecto migrado con fechas invertidas, la base lo deja pasar mientras siga `migrado = true`; el formulario de proyectos debe exigir que se corrijan (`fin >= inicio`) al guardar la edición.

**Vistas de la migración 009.** `security_invoker = true` y `where interno.usuario_activo()`; `anon` no las lee y `authenticated` solo tiene `select`.

| Vista | Columnas |
|---|---|
| `v_cuadre_migracion` | `orden`, `grupo`, `clave`, `descripcion`, `tipo`, `valor_fuente`, `valor_sistema` (nulo si el sistema no lo calcula), `diferencia`, `estado` (`cuadra`, `diferencia`, `informativo`), `bloqueante`, `nota`. Sin migración ejecutada, 0 filas |
| `v_movimientos_origen` | Una fila por origen y lote: `origen` (`historico`, `sistema`, `carga`), `lote_id`, `lote_codigo`, `facturas_n` (todas), `facturas_emitidas_n`, `facturado_emitido` (Σ subtotal de las emitidas), `egresos_n`, `egresos_aprobado_monto`, `egresos_rechazado_n`. Solo aparecen los orígenes con movimientos |

Hallazgos para Data/DBA:
- **H-M1 · `v_periodos` empieza en el primer mes con datos.** Cualquier movimiento anterior a 2025-01 obliga a cerrar también esos meses, o `cerrar_mes` falla con `MES_ANTERIOR_ABIERTO`. Por eso D24 excluye los egresos de oct–dic 2024.
- **H-M2 · La reversión no limpia la bitácora (D18).** Revertir la migración deja las entradas «Crear …», «Cerrar mes» y «Decidir egreso migrado» con origen Migración, más las de «Eliminar …». Para una bitácora limpia, la vía es restaurar el respaldo.
- **H-M3 · `migrado` editable por el rol Maestros.** Con el grant de tabla de `insert`/`update`, el rol Maestros puede cambiar `migrado` por la API en servicios, contratos, proyectos, técnicos y categorías (como en H3). No afecta los movimientos, pero sí el cuadre de maestros. Sugerencia: un trigger que impida cambiar `migrado` fuera de `sifi.migracion = 'on'` (migración aparte).

### Migración 010 · Maestro de proveedores (HU-06.4)

| | |
|---|---|
| **SQL** | [`20261207120000_proveedores.sql`](../supabase/migrations/20261207120000_proveedores.sql): tabla `proveedores`; columna `egresos.proveedor_id` (`not null`, con relleno de los egresos existentes); `registrar_egreso` (misma firma) con `proveedor_id`; `v_egresos_listado` ampliada; vista `v_proveedores`; índice `egresos_proveedor_idx` en lugar de `egresos_dup_idx` |
| **Reversible** | **SÍ**, con [`20261207120000_proveedores.down.sql`](../supabase/rollback/20261207120000_proveedores.down.sql). Probado: restaura `registrar_egreso` y `v_egresos_listado` idénticas a las de la 004 (misma definición), conserva los egresos y su texto `proveedor`, y la 010 se reaplica sin errores (con relleno) |
| **Destructiva** | **NO** la migración (crea una tabla, agrega una columna con relleno y reemplaza un índice sin uso). El rollback **SÍ** pierde el maestro, su estado, los renombres y el enlace `proveedor_id`; los egresos conservan el texto del proveedor |
| **Dependencias** | Las migraciones 001 a 009. Orden de despliegue: **009 → 010 → front → carga del histórico**. La 010 y el front salen juntos |
| **GATE 1** | **D35, D36 y D37** (aprobados 2026-12-07) y las desviaciones **D-1** (esta migración), **D-2** (`egresos.proveedor` queda como texto original congelado) y **D-3** (el generador de EP-10 crea los proveedores del histórico) |

**Tabla `proveedores`:**
- `id` identity; `codigo` generado y almacenado `PRV-0001` (con id ≥ 10000 sigue con el número completo: `lpad` truncaría, H-P2), con `proveedores_codigo_unico`.
- `nombre` (2 a 100 caracteres tras `btrim`, salvo `migrado`, como en D34; `proveedores_nombre_largo`) y `nombre_norm = interno.normalizar(nombre)` con `proveedores_nombre_unico`.
- `activo` (por defecto `true`), `migrado` (por defecto `false`) y `creado_en`.
- **RLS:** `proveedores_leer` (usuarios activos), `proveedores_crear` y `proveedores_modificar` (rol `maestros`). Sin política ni grant de `delete`.
- **Grants por columna:** `authenticated` tiene `select`, `insert (nombre)` y `update (nombre, activo)`. El código, `migrado` y `creado_en` quedan fuera de la API. Un `insert` o `update` que nombre `codigo` falla con el error de columna generada (antes de llegar al permiso).
- **Bitácora:** trigger `interno.bitacora_maestro('proveedor', 'codigo')` → «Crear proveedor» y «Modificar proveedor»; desactivar es un «Modificar» con `activo: true → false` en `datos`.

**`egresos.proveedor_id` y la nueva semántica de `egresos.proveedor` (D-2):**
- `proveedor_id bigint not null references proveedores`. El relleno crea un proveedor por cada nombre normalizado distinto de los egresos existentes (gana la grafía del egreso más antiguo; `migrado = false`) y enlaza todos los egresos, **incluidos los de meses cerrados**: para eso deshabilita `egresos_mes_abierto` **solo dentro de la transacción** (H-P4) y lo rehabilita antes de `commit`. Con `set local sifi.migracion = 'on'` (H-P5), las altas quedan en la bitácora con origen «Migración».
- Si algún `btrim(proveedor)` de los egresos existentes tiene menos de 2 o más de 100 caracteres, la 010 aborta con `PROVEEDOR_TEXTO_INVALIDO` (con los textos en `detail`) y no deja nada a medias; hay que corregirlos a mano antes.
- `egresos.proveedor` (texto) **se conserva congelado como «texto original»**: en la app guarda el nombre del maestro al registrar; en lo migrado, el texto de QuickBooks. Lo que se **muestra** es el nombre vigente del maestro.

**Cambios en las vistas y la RPC:**
- `registrar_egreso(p_datos jsonb, p_vinculo jsonb, p_advertencias text[])`: lee `p_datos ->> 'proveedor_id'` (ya no `proveedor`). Errores nuevos (`P0001`): `PROVEEDOR_REQUERIDO` (falta o no es un id válido), `PROVEEDOR_NO_EXISTE` y `PROVEEDOR_INACTIVO`. Deja de lanzar `PROVEEDOR_INVALIDO`. La bitácora «Registrar egreso» suma `proveedor_codigo` en `datos`. `aprobar_egreso`, `rechazar_egreso` y `vincular_egreso` no cambian (usan el texto congelado en su bitácora).
- `v_egresos_listado`: la columna `proveedor` pasa a ser el **nombre vigente** del maestro (`pv.nombre`, misma posición y tipo); **columnas nuevas al final:** `proveedor_id`, `proveedor_codigo`, `proveedor_activo` y `proveedor_original` (el texto congelado). Obtiene el proveedor con un `join` por PK a `egresos` y a `proveedores`.
- `v_proveedores` (`security_invoker`, solo usuarios activos): `id`, `codigo`, `nombre`, `nombre_norm`, `activo`, `migrado`, `creado_en`, `egresos_n` (entero) y `ultimo_egreso` (fecha o nulo).
- Otras RPC que escriben egresos: **ninguna** (no hay edición de egresos; la carga masiva EP-04 aún no existe y deberá resolver el proveedor por código o por nombre exacto de un proveedor activo).

**Hallazgos de la 010:**
- **H-P1 · Hay dos normalizaciones distintas.** `interno.normalizar` (BD) pasa a minúsculas, quita tildes, colapsa espacios y **conserva los signos**; `normalizar` de `src/dominio/texto.ts` los quita. El front necesita una función igual a la de la BD (`normalizarComoBd`); en el script ya existe `normalizarBD`. «CDW, Inc» y «CDW Inc» son proveedores distintos.
- **H-P2 · `lpad` trunca.** `lpad('12345', 4, '0') = '1234'`; por eso el código de proveedor usa el número completo desde el id 10,000. El mismo defecto latente existe en `tecnicos.codigo` (`lpad(…, 2)`, desde el id 100) y en `lotes.codigo` (desde el 1,000): conviene corregirlo en una migración aparte.
- **H-P3 · Cambiar `v_egresos` sale caro al revertir.** Usa `e.*` y de ella dependen `v_proyectos`, las vistas de cierre, inicio y reportes. Por eso no se toca y `v_egresos_listado` toma el proveedor con su propio `join`.
- **H-P4 · El trigger de mes cerrado bloquea el relleno.** Se deshabilita solo dentro de la transacción de la 010 (probado: tras aplicar, `tgenabled = 'O'`).
- **H-P5 · La bitácora sin sesión exige `sifi.migracion = 'on'`.** El relleno lo fija con `set local`.
- **H-P6 · El aviso de duplicado vive en el front** (`posibleDuplicado`, sobre el listado cargado). En la BD solo queda el índice `egresos_proveedor_idx`.
- **H-P7 · `migrado` no es editable en proveedores.** A diferencia de H-M3, los grants por columna lo dejan fuera de la API.

### Migración 011 · Eliminar y anular (D38 a D44)

| | |
|---|---|
| **SQL** | [`20261207130000_eliminar_anular.sql`](../supabase/migrations/20261207130000_eliminar_anular.sql): estado `anulado` y columnas `motivo_anulacion`, `anulado_por` y `anulado_en` en `egresos`; RPC `eliminar_egreso`, `anular_egreso`, `eliminar_maestro` y `uso_maestro` (con `interno.uso_maestro`); reemplazo de `vincular_egreso`, `v_egresos_listado`, `v_estado_cierre` y `v_pendientes_inicio` |
| **Reversible** | **SÍ**, con [`20261207130000_eliminar_anular.down.sql`](../supabase/rollback/20261207130000_eliminar_anular.down.sql), con una condición: **aborta con `EGRESOS_ANULADOS_EXISTEN`** si hay egresos anulados (como el rollback de la 009). Restaura las vistas y `vincular_egreso` idénticas a las de su migración de origen y el check original de `estado` con su nombre |
| **Destructiva** | **NO** la migración. El rollback tampoco borra filas, pero **lo eliminado con la función no vuelve** (maestros y egresos pendientes borrados): solo queda su fila en `datos` de la bitácora |
| **Dependencias** | Las migraciones 001 a 010. Orden de despliegue: **010 → 011 → front → carga del histórico**. La 011 y el front salen juntos (un front viejo contra la 011 sigue funcionando; uno nuevo contra la 010 falla al llamar las RPC) |
| **GATE 1** | **D38 a D44** (aprobados 2026-12-07) y las desviaciones D-1 (estado `anulado`), D-2 (borrado de maestros por RPC, en lugar de abrir `delete`) y D-3 (reemplazo de 4 objetos) |

**Egresos (D40, D41):**
- `egresos.estado` admite `'anulado'`: el check de columna original se reemplaza por `egresos_estado_valido` (`pendiente`, `aprobado`, `rechazado`, `anulado`). Columnas nuevas: `motivo_anulacion text`, `anulado_por uuid` (→ `perfiles`) y `anulado_en timestamptz`. Checks `egresos_anulado_motivo` (`estado = 'anulado'` si y solo si hay motivo no vacío) y `egresos_anulado_en` (un anulado tiene fecha de anulación).
- Un egreso anulado **pierde su vínculo** (`factura_linea_id`, `cliente_id`, `contrato_id` y `proyecto_id` a nulo; el vínculo anterior queda en la bitácora). Así `anular_factura`, `v_facturas_listado` y `v_factura_lineas` (que cuentan los vinculados «no rechazados») no cambian: un anulado deja de bloquear la anulación de su factura.
- Un anulado no cuenta en ningún cálculo: `v_facturas`, `v_proyectos`, `v_categorias`, `v_resultado_mes`, las 6 `v_reporte_*_mes` y `validar_cierre_proyecto` ya filtran por `aprobado` o `pendiente`. No se aprueba, no se rechaza (`EGRESO_NO_PENDIENTE`) ni se vincula (`EGRESO_ANULADO`).
- Rechazados, históricos y de lote no se eliminan ni se anulan (D41). El trigger `exigir_mes_abierto` es la segunda defensa en un mes cerrado.

**Maestros (D38, D39):**
- «En uso» = alguna FK de negocio lo referencia, **incluidos movimientos rechazados, anulados y borradores**: `clientes` (contratos, proyectos, facturas, egresos, tickets y clientes unificados en él; también el cliente que está unificado en otro), `contratos` (facturas, egresos, tickets, excedentes), `proyectos` (facturas, egresos, tickets), `servicios` (contratos, líneas de factura, tickets), `categorias_gasto` (egresos), `tecnicos` (tickets) y `proveedores` (egresos). Los alias caen en cascada y no bloquean.
- Un maestro con `migrado = true` no se elimina desde la app (`MAESTRO_MIGRADO`): es la base de los controles de `v_cuadre_migracion`. El histórico se deshace entero con `scripts/migracion/revertir.sql`.
- `eliminar_maestro` toma la fila con `for update`, valida y borra; si una FK salta por una carrera, responde `MAESTRO_EN_USO` con `referencia_nueva`.

**Vistas reemplazadas (mismas columnas, salvo lo indicado):**
- `v_egresos_listado`: columnas nuevas al final `motivo_anulacion`, `anulado_en`, `anulado_por` y `anulado_por_nombre`. `v_egresos` **no se toca** (H-P3).
- `v_estado_cierre` y `v_pendientes_inicio`: los «directos sin vínculo» excluyen también los anulados (`estado not in ('rechazado', 'anulado')`). Un pendiente eliminado deja de contar en los bloqueos y en «Por aprobar».

**Desactivar (D43):** sin cambios de esquema. `servicios`, `categorias_gasto`, `tecnicos` y `proveedores` ya tienen `activo`; la UI agrega el campo Estado. Subcategoría inactiva → `SUBCATEGORIA_INACTIVA`; técnico inactivo → `TECNICO_INACTIVO`; el servicio inactivo solo sale de los selectores.

**Hallazgos de la 011:**
- **H-EA1 · Servicio inactivo sin validación en la base.** `emitir_factura`, `guardar_borrador` y los contratos no miran `servicios.activo`; solo el front lo filtra. Cerrarlo exige tocar facturación. Sugerencia: un trigger en `factura_lineas` y `contratos`, en una migración aparte.
- **H-EA2 · El check original de `estado` no tiene nombre declarado** en la 001: se lee de `pg_constraint` y el rollback lo recrea con ese mismo nombre.
- **H-EA3 · Lo eliminado no se recupera** con el rollback ni con la app; solo queda la fila en `datos` de la bitácora (inmutable, D18). La red es el respaldo diario.
- **H-EA4 · `v_movimientos_origen.egresos_n` cuenta los anulados** (informativo). Sugerencia: columna `egresos_anulado_n`.
- **H-EA5 · D44: pendiente.** Los datos de prueba con movimientos (facturas emitidas, egresos decididos, tickets) no se pueden borrar desde la app; hasta limpiarlos por fuera de ella, la carga seguirá chocando (`CHOQUE_DE_MAESTROS`, `CHOQUE_DE_IDS`).
- **H-EA6 · Concurrencia** entre `eliminar_maestro` y un alta que lo referencia: cubierta por `for update` y la FK; se prueba a mano en staging con dos sesiones.

### Migración 012 · Carga de QuickBooks (HU-04.6)

| | |
|---|---|
| **SQL** | [`20261208120000_carga_quickbooks.sql`](../supabase/migrations/20261208120000_carga_quickbooks.sql): 10 columnas y 3 checks nuevos en `lotes`; tablas `notas_credito`, `nota_credito_lineas`, `servicio_alias` y `lote_documentos`; RPC `contabilizar_lote_facturas` y `revertir_lote` (más `interno.escribir_lineas_carga`, `interno.bloqueo_reversion_lote` e `interno.exigir_mes_abierto_nota_linea`); vistas nuevas `v_lotes`, `v_lote_documentos`, `v_notas_credito` y `v_documentos_quickbooks`; reemplazo de 5 vistas con las mismas columnas |
| **Reversible** | **SÍ**, con [`20261208120000_carga_quickbooks.down.sql`](../supabase/rollback/20261208120000_carga_quickbooks.down.sql), con una condición: **aborta con `CARGAS_QUICKBOOKS_EXISTEN`** si hay filas en `notas_credito` o en `lote_documentos` (primero hay que revertir los lotes desde la app). Restaura las 5 vistas idénticas a las de su migración de origen (probado con `pg_get_viewdef` y con `pg_dump -s` contra una base 001 a 011) |
| **Destructiva** | **NO** la migración. El rollback pierde `servicio_alias` y los conteos y montos nuevos de `lotes`; las facturas con `origen = 'carga'` quedan (son válidas sin la 012) pero ya no se pueden revertir desde la app |
| **Dependencias** | Las migraciones 001 a 011 (funcionalmente solo usa hasta la 009: `v_egresos`, `v_tickets`, `v_bolsas_mes`, `v_periodos`) |
| **GATE 1** | **D-QB1 a D-QB10** (aprobados 2026-12-08, incluidos los dos ajustes: sin lote vacío y facturas faltantes) |

**Lotes:** `fuente` (`'quickbooks'` o nulo), `archivo_hash` (SHA-256 en hexadecimal), `periodo_reporte`, `facturas_creadas`, `facturas_actualizadas`, `notas_creadas`, `notas_actualizadas`, `omitidas`, `monto_facturas` y `monto_notas`. `filas` = documentos del archivo; `rechazadas` = documentos con error que no se enviaron; `monto` = `monto_facturas − monto_notas`.

**Notas de crédito:**
- `notas_credito` (`num` único, `fecha`, `mes` generado, `cliente_id`, `factura_id` opcional, `origen` `sistema`/`carga` con el mismo check que facturas, `lote_id`) y `nota_credito_lineas` (misma forma que `factura_lineas`, `cantidad > 0`, `precio >= 0`, `subtotal` generado **en positivo**; las vistas lo restan). Sin estado ni anulación: se corrigen en QuickBooks y se revierten por lote.
- Facturas y notas tienen numeración propia, pero un número que existe con el otro tipo es un error (`CARGA_NUM_EN_OTRO_TIPO`).
- Solo lectura para `authenticated`; las escribe la RPC.

**`servicio_alias`:** Product/Service de QuickBooks → código de SiFi, con `alias_norm` único. Igual que `cliente_alias`: lectura para usuarios activos, escritura directa del rol `maestros` (corregir un alias) y bitácora por trigger («Crear alias de servicio»). La RPC no crea un alias que sea ya un código de servicio.

**`lote_documentos`:** una fila por documento escrito por el lote (`crear` o `actualizar`; lo omitido solo cuenta en `lotes.omitidas`), con `documento_id` polimórfico **sin FK** (R7: si alguien borra un documento por fuera de la RPC, `revertir_lote` responde `LOTE_SUPERADO`) y la foto `antes` de lo actualizado: `{cabecera, lineas}`.

**Reportes y cierre (D-QB5):** `v_resultado_mes.ingresos` = facturas emitidas − notas del mes (un mes con solo notas da ingresos negativos, y es correcto); `v_estado_cierre` y `cerrar_mes` lo heredan. Por servicio, las líneas de las notas restan; por cliente, restan al cliente efectivo de la nota; por segmento, con el segmento de su factura de origen o `a_demanda` si no la tiene; por contrato, solo si su factura de origen tiene contrato. `v_facturas`, `v_facturas_listado`, `v_proyectos` y `v_clientes_listado` **no** cambian (las notas no restan en `v_proyectos.facturado` ni en `v_clientes_listado.facturado`: fuera de alcance, O9).

**Mes cerrado:** `notas_credito` usa el trigger genérico `interno.exigir_mes_abierto()` (cae en su rama por `fecha`); `nota_credito_lineas`, `interno.exigir_mes_abierto_nota_linea()`. `cerrar_mes` no bloquea `notas_credito` (R8); lo cubre el `lock table public.periodos` de las dos RPC.

**Vistas nuevas** (`security_invoker`, solo `select`):
- `v_lotes`: las columnas de `lotes` + `cargado_por_nombre`, `revertido_por_nombre`, `documentos_n`, `bloqueo_reversion` y `bloqueo_detalle`. `bloqueo_reversion` es `null` o `tipo_no_soportado`, `no_contabilizado`, `superado`, `mes_cerrado`, `egresos`, `tickets` o `notas`, en el mismo orden y con el mismo detalle que el error de `revertir_lote` (lo calcula la misma función).
- `v_lote_documentos`: documentos del lote con `fecha`, `cliente_nombre` y `total` actuales, `fecha_antes`, `cliente_antes_nombre` y `total_antes` (de la foto) y `vigente` (el documento sigue en este lote).
- `v_notas_credito`: cabecera + `total`, `cliente_nombre`, `cliente_efectivo_id`, `cliente_efectivo_nombre`, `factura_num` y `lote_codigo`.
- `v_documentos_quickbooks` (D-QB10): facturas y notas con `origen = 'carga'` de lotes de fuente `quickbooks` no revertidos, con `tipo`, `num`, `fecha`, `cliente`, `total` y lote. El front filtra por rango de fechas.

**Hallazgos de la 012:**
- **H-QB1 · Comparación de «idéntico».** Las descripciones se comparan con `btrim(regexp_replace(x, '\s+', ' ', 'g'))` (colapsar y luego recortar): con `regexp_replace(btrim(x), …)` un `\r\n` final dejaba un espacio y daba un falso «cambió». El dominio debe usar la misma regla.
- **H-QB2 · `interno.validar_alias` no detecta nada.** Es un trigger `BEFORE` que lee `new.alias_norm`, y en un `BEFORE` la columna generada aún no está calculada (el mismo caso de H2): un alias igual al nombre de otro cliente entra. No se tocó; la RPC de carga solo valida contra los alias existentes. Sugerencia: calcular `interno.normalizar(new.alias)` dentro del trigger, en una migración aparte.
- **H-QB3 · Los humos de `cierre` y `horas` cuentan los triggers de `interno.exigir_mes_abierto`** (casos 36a y 33c): con la 012 hay 6, porque `notas_credito` lo usa. Pasan sobre su base original (001 a 009); sobre una base con la 012 hay que ajustar esa cuenta.
- **H-QB4 · Las RPC de facturación y las facturas importadas.** `guardar_borrador`, `eliminar_borrador` y `emitir_factura` sobre una factura de carga **emitida** responden `FACTURA_NO_BORRADOR` (revisan el estado antes que el origen); `FACTURA_DE_LOTE` solo sale en `anular_factura` o con un borrador de carga. Como la RPC nunca crea borradores de carga, el efecto para el usuario es el mismo: sin acciones.

### Migración 013 · Limpieza de alcance (X1–X10)

| | |
|---|---|
| **SQL** | [`20261211120000_limpieza_alcance.sql`](../supabase/migrations/20261211120000_limpieza_alcance.sql): quita lo que la especificación dejó fuera de alcance (X1 a X10), migra los datos afectados (X5, X10, X9), recrea las vistas y funciones que dependían de lo borrado, crea `interno.tiene_algun_rol(text[])` y el esquema `respaldo_013`, y cambia las políticas al modelo de roles nuevo |
| **Reversible** | **SÍ**, con [`20261211120000_limpieza_alcance.down.sql`](../supabase/rollback/20261211120000_limpieza_alcance.down.sql), **mientras exista el esquema `respaldo_013`**: aborta con `ROLLBACK_SIN_RESPALDO` si no está. Repone columnas, tablas, vistas, funciones, políticas y datos (roles, vínculos de egresos, costos, controles) y elimina `respaldo_013`. Probado en el humo (L90 a L93): bajada y nueva subida sobre una base con datos. La vía preferida en producción sigue siendo restaurar el respaldo externo |
| **Destructiva** | **SÍ**: elimina columnas con datos (`egresos.factura_linea_id`, `tickets.factura_linea_id/ajuste/horas_cobrar_cierre/tarifa_cierre`, `contratos.tarifa_extra`, `parametros.fraccion/minimo/tarifa`, `tecnicos.pago/cargas_pct/otros`, `clientes.unificado_en`, `facturas.motivo_anulacion/anulada_en`) y dos tablas (`excedentes_facturados`, `migracion_controles`). **Respaldo obligatorio** antes de aplicarla en remoto (lo ejecuta el usuario). Debe salir junto con el front: uno viejo contra la 013 falla, y uno nuevo contra la 012 también |
| **Dependencias** | Las migraciones 001 a 012 |
| **GATE 1** | **Aprobado (2026-12-11), opciones recomendadas:** desviación estructural (esquema `respaldo_013` dentro de la base y borrado de columnas y tablas con datos), mapeo de roles maestros → `admin` y los cambios de segregación de funciones (SoD) del plan |

**Precondiciones (abortan sin escribir nada):** `LIMPIEZA_FACTURAS_NO_EMITIDAS` (hay facturas que no están emitidas), `LIMPIEZA_CLIENTES_UNIFICADOS` (hay clientes con `unificado_en`) y `LIMPIEZA_ROL_DESCONOCIDO` (algún usuario tiene un rol que no se sabe reasignar).

**Datos migrados** (todos con `sifi.migracion = 'on'`: la bitácora queda con origen «Migración»; una entrada «Limpieza de alcance» por ítem):
- **X5 · vínculo de egresos.** El egreso que apuntaba a una línea de factura pasa a tener el `cliente_id`, `contrato_id` y `proyecto_id` de esa factura. El `update` se ejecuta **antes** de reemplazar `interno.exigir_mes_abierto` y cae en la excepción D11 (solo cambian columnas del vínculo), así que funciona en los meses cerrados sin abrirlos y no toca `naturaleza_cierre` ni `grupo_cierre` (P4).
- **X10 · costo hora.** `tecnicos.costo_hora = round((pago × (1 + cargas_pct/100) + otros) / horas_productivas, 2)` para planilla con horas; **0** para subcontratados; **nulo** para planilla sin horas. Con eso `v_tickets.costo` da lo mismo que antes y el estado de resultados no cambia. `horas_productivas` pasa a llamarse `horas_disponibles`.
- **X9 · roles.** analista, aprobador y cierre → `finanzas`; maestros → `admin`; gerencia → `gerencia`; admin → `admin`. Se cambia el check a `usuario_roles_rol_valido` (`admin`, `finanzas`, `operaciones`, `gerencia`, `consulta`).

**Respaldo (`respaldo_013`, P10).** Esquema sin acceso para `public`, `anon` ni `authenticated`, con copia de lo que se borra: `egresos_vinculo`, `tickets_cobro`, `excedentes_facturados`, `contratos_cobro`, `parametros_cobro`, `tecnicos_costo`, `usuario_roles`, `migracion_controles`, `facturas_anulacion` y `clientes_unificado`. Se elimina en una migración posterior, cuando se confirme que no habrá rollback.

**Objetos eliminados** (sin `cascade`):
- *Tablas:* `excedentes_facturados`, `migracion_controles`.
- *Columnas:* las de la fila «Destructiva»; además `contratos.horas_incluidas` se renombra a `horas_referenciales` y `tecnicos.horas_productivas` a `horas_disponibles`. El check de `facturas.estado` se reemplaza por `facturas_estado_valido` (solo `emitida`, default `emitida`) y se borra el índice `facturas_borrador_idx`.
- *Vistas:* `v_clientes`, `v_costo_hora`, `v_horas_a_demanda`, `v_bolsas_mes`, `v_reporte_segmentos_mes`, `v_cuadre_migracion` y `v_movimientos_origen`.
- *Funciones y trigger:* `guardar_borrador`, `eliminar_borrador`, `anular_factura`, `emitir_factura`, `unificar_clientes`, `registrar_horas`, `interno.leer_factura_datos`, `interno.escribir_lineas`, `interno.texto_horas`, `interno.leer_ticket_datos`, `interno.cuadre_migracion`, `interno.verificar_cuadre`, `interno.validar_unificacion` y el trigger `clientes_validar_unificacion`.

**Objetos recreados.**
- *Vistas (21):* `v_tickets`, `v_egresos`, `v_facturas`, `v_clientes_listado`, `v_contratos`, `v_proyectos`, `v_categorias`, `v_facturas_listado`, `v_factura_lineas`, `v_egresos_listado`, `v_tickets_listado`, `v_resultado_mes`, `v_estado_cierre`, `v_pendientes_inicio`, `v_reporte_servicios_mes`, `v_reporte_contratos_mes`, `v_reporte_clientes_mes`, `v_reporte_categorias_mes`, `v_reporte_tecnicos_mes`, `v_notas_credito` y `v_documentos_quickbooks`. Con `*` arrastraban casi todo el árbol, por eso se sueltan todas y se vuelven a crear con las mismas columnas que las que sobreviven (las de `v_egresos` y `v_categorias` se escriben explícitas).
- *Funciones:* `interno.exigir_mes_abierto` (D11 solo para `cliente_id`, `contrato_id`, `proyecto_id`, `mes` y `codigo`; sin ramas de excedentes), `interno.validar_alias`, `interno.validar_cierre_proyecto`, `guardar_cliente`, `interno.texto_vinculo_egreso(contrato, proyecto)`, `interno.leer_vinculo_egreso` (devuelve cliente, contrato y proyecto; modos `referencia` y `ninguno`, y `factura` responde `VINCULO_INVALIDO`), `registrar_egreso`, `aprobar_egreso`, `rechazar_egreso`, `vincular_egreso`, `eliminar_egreso`, `anular_egreso`, `cerrar_mes`, `reabrir_mes`, `interno.claves_uso_maestro`, `interno.uso_maestro`, `eliminar_maestro`, `interno.bloqueo_reversion_lote`, `contabilizar_lote_facturas` y `revertir_lote`.
- *Nueva:* `interno.tiene_algun_rol(text[])` (`stable security definer`, `search_path = ''`, ejecutable solo por `authenticated`). `interno.tiene_rol` no cambia.
- *Políticas:* `admin` en maestros, alias, proveedores y parámetros; `admin` u `operaciones` en contratos y proyectos; `admin` o `finanzas` en `tecnicos`.

**Decisiones del planner (P1 a P12).**

| # | Decisión |
|---|---|
| P1 | X7: se conserva `v_resultado_mes` (la usan `v_estado_cierre`, `cerrar_mes` e Inicio); solo se quita la pestaña Resumen y `v_reporte_segmentos_mes` |
| P2 | X8: se elimina `clientes.unificado_en`, su trigger, sus checks, `v_clientes` y la RPC. Las vistas conservan los nombres `cliente_efectivo_id` y `cliente_efectivo_nombre`, ahora iguales al cliente propio (**deuda anotada**) |
| P3 | X1: `facturas.estado` queda solo `emitida`; se borran `motivo_anulacion`, `anulada_en` y el índice de borradores; la 013 aborta si hay una factura no emitida |
| P4 | X5: la migración del vínculo no deshabilita triggers; usa la excepción D11 y corre antes de reemplazar el trigger |
| P5 | X10: `v_costo_hora` se elimina; `tecnicos.costo_hora numeric(10,2)` nullable con `check >= 0`; subcontratados 0; planilla sin horas nulo |
| P6 | X9: helper `interno.tiene_algun_rol(text[])`; `tiene_rol` se conserva |
| P7 | Matriz de roles nueva (servidor y UI): técnicos `admin` y `finanzas`; contratos y proyectos `admin` y `operaciones`; el resto de maestros, alias y parámetros `admin` |
| P8 | Navegación de `consulta`: Inicio, Horas (listado), Reportes (solo Productividad) y Ayuda; ocultar montos queda para una fase posterior (G2) |
| P9 | Pestañas de Reportes por rol: Productividad para todos; «Por servicio» y «Contratos» para `admin`, `finanzas`, `gerencia` y `operaciones` |
| P10 | Esquema `respaldo_013` con copia de lo que se borra |
| P11 | `scripts/migracion/revertir.sql` pasa a `supabase/tests/fixtures/revertir_migracion.sql` y los dos humos de migración solo cambian la ruta |
| P12 | Las etiquetas de bitácora de columnas borradas se conservan en el front (la bitácora es inmutable, D18) y se agregan `costo_hora`, `horas_disponibles` y `horas_referenciales` |

**Cambios de segregación de funciones (SoD).**

| Decisión | Antes | Después |
|---|---|---|
| D1 (aprobar el propio egreso) | analista registra, aprobador aprueba | Sin cambio de fondo: `finanzas` registra y aprueba; queda la trazabilidad en la bitácora |
| D2 (reabrir un mes) | `cierre` cierra y reabre | `finanzas` y `admin` cierran; **solo `admin` reabre** |
| D37 (crear proveedores) | `maestros` | `admin` |
| D38 (eliminar un maestro) | `maestros` | `admin`; también `operaciones` para contrato y proyecto |
| D40 (eliminar egreso pendiente) | `analista` | `finanzas`, `admin` |
| D42 (anular egreso aprobado) | solo `aprobador` | `finanzas`, `admin`: **se pierde la separación entre registrar y anular** |
| D-QB7 (alias desde la carga) | `analista` | `finanzas`, `admin` |
| D10, D15 | facturar horas y excedentes de un mes cerrado | Desaparecen |
| D11 | vínculo a línea o referencia en mes cerrado | Se mantiene solo para `cliente_id`, `contrato_id` y `proyecto_id` |
| D13, D17, D20 | borradores, bolsas, horas incluidas | Obsoletas |

**Hallazgos y riesgos de la 013.**
- **Deuda de nombres:** `cliente_efectivo_id` y `cliente_efectivo_nombre` siguen en las vistas y en el front aunque ya no hay unificación (P2).
- **Rollback condicionado a `respaldo_013`:** repone los vínculos de egreso a línea solo si el vínculo actual del egreso sigue siendo el de su factura y la línea aún existe; los roles de usuarios nuevos se mapean (finanzas → analista, aprobador y cierre; operaciones → maestros; consulta → gerencia). Tras la subida, quien tenía respaldo recupera exactamente sus roles viejos.
- **La 013 corrige un caso latente de la 012:** `contabilizar_lote_facturas` buscaba la factura de origen de una nota con `coalesce(c.unificado_en, c.id)`; sin la columna usa `c.id`.
- **H-QB2 sigue abierto en la 013 (corregido en la 014, QA-FUN-02):** `interno.validar_alias` conserva su comportamiento anterior (el humo L70c lo compara con la base 012).
- **Los humos de `humo_esquema_inicial.sql` y los anteriores corren sobre su base original** (no sobre la 013), como establece el plan; con la cadena completa 001 a 013 el humo de esquema inicial ya no aplica porque inserta roles y columnas retirados.
- **Cadena probada:** 001 a 013 se aplica sin errores; los 14 humos anteriores siguen al 100 % sobre su base y `humo_limpieza_alcance.sql` da 153 de 153.

### Migración 014 · Correcciones QA de la 013 (QA-FUN-01, 02, 03 y 05)

| | |
|---|---|
| **SQL** | [`20261212120000_correcciones_qa.sql`](../supabase/migrations/20261212120000_correcciones_qa.sql): corrige los hallazgos de [`reporte-qa-limpieza-alcance.md`](qa/reporte-qa-limpieza-alcance.md) que tocan la base. QA-FUN-04 y QA-FUN-06 son solo de front |
| **Reversible** | **SÍ**, con [`20261212120000_correcciones_qa.down.sql`](../supabase/rollback/20261212120000_correcciones_qa.down.sql): deja el esquema idéntico al de la 013 (comparado con `pg_dump --schema-only`). La entrada de bitácora «Correcciones QA» queda, porque la bitácora no se puede modificar |
| **Destructiva** | **NO**: no borra datos, solo recrea funciones, un trigger, políticas y vistas |
| **Dependencias** | Las migraciones 001 a 013 |
| **GATE 1** | **Aprobado, opción A1** para QA-FUN-03 (vistas agregadas con permisos del dueño). Además: se oculta «Últimos movimientos» del Inicio a quien no tenga `bitacora.ver`, y `proveedores`, `categorias_gasto` y `servicio_alias` quedan abiertas |
| **Despliegue** | Sale junto con el front. Un front viejo contra la 014 funciona; solo `consulta` ve vacío el bloque «Últimos movimientos» |

**Precondiciones (abortan sin escribir nada):** `CORRECCIONES_FECHAS_ANTERIORES` (alguna fila de `egresos`, `facturas`, `notas_credito` o `tickets` con fecha anterior a 2025-01-01, también anuladas o rechazadas) y `CORRECCIONES_ALIAS_CRUZADOS` (un alias igual al nombre de otro cliente). Antes de aplicarla en producción: `select min(fecha)` de esas cuatro tablas debe dar 2025-01-01 o más.

**Helpers nuevos** (esquema `interno`, sin permiso para `public`, `anon` ni `authenticated`):

| Helper | Qué hace |
|---|---|
| `interno.fecha_inicio_sistema()` | Devuelve `date '2025-01-01'`: inicio del histórico migrado de QuickBooks. El front lo repite en `FECHA_INICIO_SISTEMA` (`src/dominio/periodos.ts`) y `fechaInicioVsSql.spec.ts` vigila que coincidan |
| `interno.a_id(text)` | Id entero positivo: `'1'`, `'1.0'` dan 1; `'1.5'`, `'0'`, `'-1'`, `'abc'`, `'1e3'` y nulo dan nulo |
| `interno.validar_nombre_cliente()` | Trigger `clientes_validar_nombre` (antes de insertar o cambiar `nombre`): rechaza `CLIENTE_ES_ALIAS_DE_OTRO` |

**Qué cambia, por hallazgo.**
- **QA-FUN-01 (cota de fecha).** `registrar_egreso` rechaza `FECHA_ANTERIOR_A_SISTEMA` (después de `FECHA_INVALIDA` y antes de `MES_CERRADO`) y `contabilizar_lote_facturas` rechaza `CARGA_FECHA_ANTERIOR_A_SISTEMA` (`F:<num>|2025-01`). `v_periodos` arranca en el primer egreso **que no esté anulado ni rechazado**: antes un egreso anulado de un año viejo estiraba la serie y `cerrar_mes` pedía cerrar todos los meses intermedios. Mismas columnas, orden y tipos, así que las vistas que dependen de ella no se recrean.
- **QA-FUN-02 (alias y nombre).** `validar_alias` compara contra `interno.normalizar(new.alias)`: en un trigger BEFORE la columna generada `alias_norm` todavía es nula, y por eso la comparación nunca coincidía. El caso inverso lo cubre el trigger nuevo. Un cliente sí puede tener su propio nombre como alias.
- **QA-FUN-03 (lectura por rol).** Las 8 tablas del grupo A pasan de `usuario_activo()` a `(select interno.tiene_algun_rol(array['admin','finanzas','operaciones','gerencia']))`. Las vistas de detalle (`v_bitacora`, `v_egresos*`, `v_facturas*`, `v_notas_credito`, `v_documentos_quickbooks`, `v_lotes`, `v_lote_documentos`) siguen siendo invoker y quedan vacías para `consulta`. Las 4 vistas agregadas leen con los permisos del dueño. **Ajuste sobre el plan:** una vista `security_invoker` anidada aplica el RLS de quien consulta aunque la de arriba lea como dueño, así que `v_resultado_mes`, `v_pendientes_inicio` y `v_reporte_clientes_mes` se recrean (mismas columnas) con `v_egresos` expandida en línea; `v_egresos` no se toca.
- **QA-FUN-05 (ids enteros).** `leer_vinculo_egreso`, `registrar_egreso` y `contabilizar_lote_facturas` leen los ids con `interno.a_id`; `factura_origen_num`, `filas` y `rechazadas` exigen entero. Un decimal da el error del dato faltante (`PROVEEDOR_REQUERIDO`, `SUBCATEGORIA_NO_EXISTE`, `VINCULO_SIN_CLIENTE`, `VINCULO_SIN_REFERENCIA`, `CARGA_CLIENTE_INVALIDO`, `CARGA_DATOS_INVALIDOS`); en la carga, un `contrato_id`, `proyecto_id` o `factura_origen_num` decimal se lee como nulo (la referencia es opcional), nunca se redondea a otro registro.

**Qué ve `consulta` después de la 014.**

| Objeto | Resultado |
|---|---|
| Grupo A (8 tablas) y sus vistas de detalle | Nada |
| Clientes, contratos, proyectos, técnicos, tickets, periodos, servicios, parámetros, perfiles; `proveedores`, `categorias_gasto` y `servicio_alias` | Todo, sin cambio |
| Inicio: tarjetas (`v_pendientes_inicio`) y KPI (`v_resultado_mes`) | Completos |
| Inicio: «Últimos movimientos» | Sección oculta (el front no pide `v_bitacora`) |
| Horas (`v_tickets_listado`, `v_contratos`, `v_proyectos`, `v_periodos`) | Igual, salvo `lote_codigo` nulo (Origen muestra el texto genérico) y `facturado` y egresos en 0 en `v_proyectos` |
| Reportes › Productividad (`v_reporte_tecnicos_mes`, `v_reporte_clientes_mes`) | Completo |
| Por API: `v_estado_cierre` | Ingresos y utilidad completos; `pendientes` y `directos sin vínculo` en 0 (la pantalla Cierre no es visible para consulta) |
| Por API: `v_categorias`, `v_reporte_servicios_mes`, `v_reporte_contratos_mes`, `v_reporte_categorias_mes` | Parciales: solo la parte que sale de tickets |

**Prueba.** [`humo_correcciones_qa.sql`](../supabase/tests/humo_correcciones_qa.sql), sobre stub + 001 a 014: 175 casos. Cubre cada hallazgo (camino feliz y bordes: la cota exacta, un día antes y 1900; alias con variantes, caso inverso, renombrar al propio alias, atomicidad; decimales en egresos, vínculo y carga), a `consulta` leyendo las 4 vistas agregadas igual que admin (`except` en las dos direcciones) pero 0 filas en las 8 tablas, al inactivo con 0 filas en las 4 vistas, a `anon` con `permission denied`, la lista cerrada de vistas sin `security_invoker`, y la bajada y reaplicación sobre una base con datos (solo cambia lo esperado y los datos no se mueven). También comprueba que la 014 aborta con `CORRECCIONES_FECHAS_ANTERIORES` y `CORRECCIONES_ALIAS_CRUZADOS` sin dejar nada. `humo_roles_013.sql` no se modifica en la 014 (corre sobre 001 a 013; desde la 015, sobre 001 a 015).

**Hallazgos y riesgos de la 014.**
- **Linter de Supabase:** marcará las 4 vistas agregadas como 0010 (`security_definer_view`). Es la excepción aprobada; no hay que «corregirla».
- **Nueva carga de horas (NinjaOne):** debe aplicar la misma cota `interno.fecha_inicio_sistema()` a `tickets`; si no, reabre QA-FUN-01 por otra vía.
- **Tarjetas de pendientes:** enlazan a Egresos, que `consulta` no puede abrir. Conviene revisar los enlaces por rol.

### Migración 015 · Cobro de facturas (F11)

| | |
|---|---|
| **SQL** | [`20261212180000_cobro_facturas.sql`](../supabase/migrations/20261212180000_cobro_facturas.sql): las facturas pueden marcarse como cobradas (en pantalla, «Pagada» / «Pendiente de pago»). Diseño: [`HU-F11-facturas-pagadas-micro-plan.md`](planes/HU-F11-facturas-pagadas-micro-plan.md) |
| **Reversible** | **SÍ**, con [`20261212180000_cobro_facturas.down.sql`](../supabase/rollback/20261212180000_cobro_facturas.down.sql). La entrada de bitácora «Cobro de facturas» queda |
| **Destructiva** | La migración **NO**. **La bajada SÍ: borra las tres columnas de cobro y con ellas todas las marcas de «pagada».** Las entradas de bitácora «Marcar factura como pagada» y «Quitar pagada de factura» son inmutables y permiten reconstruirlas |
| **Dependencias** | Las migraciones 001 a 014 |
| **GATE 1** | **Aprobado** (6 decisiones): colores con tokens del sistema de diseño; textos «Pagada» / «Pendiente de pago» en pantalla y «cobro» en base de datos; revertir un lote con facturas cobradas se permite (la marca se pierde y queda en la bitácora; no existe `LOTE_CON_COBROS`); se pueden marcar todas las facturas (`carga`, `historico` y `sistema`); una sola fecha de cobro por acción masiva, y si es anterior a alguna factura se rechaza todo; la bajada destructiva |
| **Despliegue** | Sale junto con el front. Un front viejo contra la 015 funciona (ignora las columnas nuevas) |

**Columnas nuevas de `facturas`.**

| Columna | Tipo | Regla |
|---|---|---|
| `cobrada_el` | `date null` | Fecha de cobro. Nulo = pendiente de pago |
| `cobro_registrado_por` | `uuid null` → `perfiles` | Quién la marcó |
| `cobro_registrado_en` | `timestamptz null` | Cuándo la marcó |

Restricciones: `facturas_cobro_completo` (`cobrada_el` y `cobro_registrado_en` van juntos) y `facturas_cobro_desde_sistema` (`cobrada_el >= 2025-01-01`, igual que `interno.fecha_inicio_sistema()`). La regla «el cobro no es anterior a la fecha de la factura» vive en la RPC y no en la tabla, para que una recarga que mueva la fecha de la factura no choque con un error de restricción poco claro. Índice parcial `facturas_por_cobrar_idx` sobre `mes` donde `cobrada_el is null`. Precondición: si las columnas ya existen, la migración aborta con `COBRO_YA_APLICADO`.

**Segunda excepción por columnas al candado de mes cerrado (A8).** `interno.exigir_mes_abierto()` se recrea con el texto de la 013 y una rama nueva, calcada de la de egresos (D11): un `UPDATE` de `facturas` que solo cambia `cobrada_el`, `cobro_registrado_por` y `cobro_registrado_en` pasa aunque el mes esté cerrado (se comparan `to_jsonb(new)` y `to_jsonb(old)` sin esas columnas ni las generadas `mes` y `segmento`). Cualquier otro cambio, o el cobro junto con otra columna, sigue dando `MES_CERRADO`. No cambia montos, líneas, `_cierre` ni los reportes del mes. Las tablas siguen sin permiso de escritura para `authenticated`: el cobro solo se escribe por las dos RPC.

**Lo importado de QuickBooks ya no es de solo lectura absoluta:** marcar o quitar el cobro es la **única edición permitida** sobre una factura importada.

**Recarga y reversión de lotes (no se modifican `contabilizar_lote_facturas` ni `revertir_lote`).** Sus `UPDATE` usan una lista explícita de columnas que no incluye las de cobro, así que:

| Caso | Qué pasa |
|---|---|
| Recarga «actualizar» de una factura pagada | La marca de cobro se conserva |
| Recarga idéntica | `CARGA_SIN_CAMBIOS`: no escribe nada |
| Revertir un lote que **actualizó** una factura pagada | La factura vuelve a sus líneas anteriores y conserva la marca |
| Revertir un lote que **creó** una factura ya pagada | Se permite: la factura se borra y **la marca se pierde**; la entrada «Marcar factura como pagada» queda en la bitácora |
| Mes cerrado | La recarga ya lo rechazaba (`CARGA_MES_CERRADO`); marcar y quitar el cobro sí se permiten |

**Las notas de crédito no se cobran:** las RPC solo reciben ids de `facturas` y `notas_credito` no tiene columnas de cobro.

**`v_facturas_listado`** agrega al final (sin tocar `v_facturas`, que se creó con `f.*` antes de las columnas nuevas): `cobrada_el`, `cobrada`, `cobro_registrado_en` y `cobro_registrado_por_nombre`. Sigue siendo `security_invoker`, así que la lectura por rol del grupo A (014) aplica.

**Front.** Permiso `factura.cobro` (`finanzas`, `admin`; `permisosVsSql.spec.ts` lo compara con la guarda de las dos RPC y con las filas de `humo_roles_013.sql`). Facturación pinta cada fila en amarillo tenue (`--color-status-pendiente-bg`) si está pendiente de pago y en celeste tenue (`--color-bg-brand-subtle`) si está pagada, con la columna «Pago» y el filtro «Pago» (el color no es la única señal). Solo `finanzas` y `admin` ven las casillas y las acciones masivas «Marcar como pagada» (una fecha de cobro, hoy por defecto) y «Quitar pagada» (con motivo). `gerencia` y `operaciones` ven colores y estado; `consulta` no abre Facturación.

**Prueba.** [`humo_cobro_facturas.sql`](../supabase/tests/humo_cobro_facturas.sql), sobre stub + 001 a 015: 101 casos. Cubre el camino feliz (marcar en lote, quitar con motivo, mes cerrado sin cambiar líneas ni resultado del mes, la vista del listado por rol), los bordes (permisos de los 4 roles sin acceso y del inactivo, ids vacíos, repetidos y más de 1000, fechas inválidas, futuras y anteriores al sistema o a la factura, motivo corto, todo o nada, el candado de mes cerrado intacto, sin escritura directa y las dos restricciones), la recarga y reversión de lotes, y la bajada y reaplicación sobre una base con datos (solo cambian lo esperado, las marcas se pierden y la bitácora no). También comprueba que reaplicar la 015 sin bajar aborta con `COBRO_YA_APLICADO`. `humo_roles_013.sql` ahora corre sobre 001 a 015 (2 reglas nuevas, 191 casos).

> **Nota (013, X6):** el generador SQL, el cuadre y `scripts/migracion/` se retiraron; los pasos de abajo quedan como referencia histórica. Solo se conserva `revertir_migracion.sql` como fixture de los humos.

### Migración 016 · Catálogos de servicios y de gastos a tres niveles

| | |
|---|---|
| **SQL** | [`20261212190000_catalogos_tres_niveles.sql`](../supabase/migrations/20261212190000_catalogos_tres_niveles.sql). Carga los maestros internos `catalogo_servicios.csv` (56 servicios, 27 subservicios, 6 líneas) y `catalogo_egresos.csv` (10 categorías, 44 subcategorías, 221 conceptos, 63 combinaciones, 305 filas) como `values` dentro de la migración (tablas temporales `_c016_*`); los CSV no están en el repositorio |
| **Reversible** | **SÍ**, con [`20261212190000_catalogos_tres_niveles.down.sql`](../supabase/rollback/20261212190000_catalogos_tres_niveles.down.sql), que usa `interno.catalogo_016_cambios` (altas, inactivados, borrados y textos originales) |
| **Destructiva** | La migración **NO**. **La bajada SÍ para `egresos.concepto_codigo`** y aborta con `ROLLBACK_016_CON_USO` si algún egreso usa una combinación nueva o un servicio nuevo tiene referencias |
| **Dependencias** | Las migraciones 001 a 015. Los fixtures `migracion_muestra*.sql` (usan `on conflict (subcategoria)`) solo corren sobre su versión (hasta la 009/011) |
| **GATE 1** | **Aprobado con las recomendaciones del plan:** DC-1 (B), DC-2, DC-3, DC-4 y DC-5 (tabla de abajo) |
| **Despliegue** | La 016 y el front salen juntos. Un front viejo contra la 016 funciona: el trigger `categorias_gasto_sincronizar` resuelve los códigos por nombre |

**Servicios (Línea → Subservicio → Tipo).** `subservicios (linea, codigo, nombre, activo)`, PK `(linea, codigo)`, código `^[A-Z][A-Za-z]{1,2}$` y unicidad por `(linea, upper(codigo))`. `servicios.subservicio` es columna generada (`split_part(codigo, ':', 2)`) con FK compuesta. El check del código se busca en `pg_constraint` (no se asume su nombre; el de 001 era `servicios_codigo_check`) y se reemplaza por `servicios_codigo_formato`: corrige el hallazgo **A1** (`IN:NSu:LA` ya es válido).

**Gastos (Categoría → Subcategoría → Concepto).** `gasto_categorias` (`^[A-Z][A-Z0-9]{2}$`, legado `L01…`), `gasto_subcategorias` (`SUB001…`, legado `L001…`), `gasto_conceptos` (`C001…`) y `categoria_gasto_conceptos (categoria_gasto_id, concepto_codigo, activo)`. `categorias_gasto` sigue siendo la hoja que lleva naturaleza y grupo (todas las vistas, el cierre y los reportes la leen igual): gana `categoria_codigo` y `subcategoria_codigo` (not null) y su unicidad pasa de `unique(subcategoria)` (`categorias_gasto_subcategoria_key`, buscado por columnas) a **`categorias_gasto_combinacion_unica (categoria_codigo, subcategoria_codigo)`**: la misma subcategoría puede vivir bajo varias categorías con naturaleza distinta (p. ej. SUB020 en GAD general, GPR directo y GPE no operativo). `categoria` y `subcategoria` quedan como **copia** del nombre del maestro: `interno.sincronizar_categoria_gasto()` (before insert/update) resuelve los códigos por nombre si vienen nulos (`CATEGORIA_NO_EXISTE`, `SUBCATEGORIA_MAESTRO_NO_EXISTE`) y pisa los textos; renombrar un nivel actualiza los textos (`interno.propagar_nombre_nivel_gasto()`).

**Egresos.** `egresos.concepto_codigo` (opcional) con FK compuesta `(subcategoria_id, concepto_codigo)` a `categoria_gasto_conceptos` (MATCH SIMPLE: nulo no se valida) e índice parcial. `registrar_egreso` (misma firma, texto de la 014) lee `p_datos ->> 'concepto_codigo'`: `CONCEPTO_NO_VALIDO` si no pertenece a la combinación y `CONCEPTO_INACTIVO` si la combinación o el concepto están inactivos. Cambiar el concepto en un mes cerrado lo bloquea `exigir_mes_abierto` y la API no puede actualizar la columna (sin grant). `v_egresos_listado` agrega al final `concepto_codigo` y `concepto`; `v_categorias` agrega `categoria_codigo`, `subcategoria_codigo` y `conceptos_n`. **`v_egresos` no se toca** (la tienen 6 vistas dependientes; el concepto sale de `egresos` en el listado).

**RLS y bitácora.** Las 5 tablas nuevas: lectura para cualquier usuario activo; alta y modificación solo `admin` (como X9); sin `delete`, salvo `categoria_gasto_conceptos` (la FK de egresos lo impide si hay uso). Los triggers de bitácora de las tablas nuevas se crean **después** de la carga (no se registran ~600 altas una por una); sí se registran las altas de `servicios` y `categorias_gasto`, más la entrada resumen «Cargar catálogos de tres niveles» con conteos. Sin RPC nuevas: `permisosVsSql.spec.ts` y `humo_roles_013.sql` no cambian.

| Decisión | Resultado |
|---|---|
| DC-1 (B) `IN:NU:LA` / `IN:NU:LI` (D29) | Se crean `IN:NSu:*`. El que no tiene ninguna referencia se borra (con su alias, guardado para la bajada); el que sí, queda **inactivo** con la nota «Reemplazado por IN:NSu:LA (016)» y subservicio `IN/NU` «Network Support (código histórico)». No toca meses cerrados |
| DC-2 naturaleza y grupo de lo nuevo | GPR y PAT directos (grupos por subcategoría: SUB020 y SUB023 hardware, SUB006 y SUB021 licencias, SUB022 técnicos, el resto otros directos; PAT técnicos); GAD, GMK, GPL y GRP generales; GFN, GPE, PAO y TAX no operativos. Lo existente conserva lo suyo |
| DC-3 lo que no está en los CSV | **Se inactiva, nunca se borra** (D43). Sus egresos y facturas quedan intactos; una subcategoría inactiva rechaza egresos nuevos. La lista sale en el `notice` y en la bitácora |
| DC-4 concepto del egreso | Opcional |
| DC-5 nombre de los servicios | Los existentes conservan el suyo; los nuevos: `<Subservicio> · <Mano de obra\|Licencias\|Hardware>`, unidad `Hora`, `Licencia` o `Unidad`, sin precio |

**Front.** Servicios: listado con una sección por línea (subservicio → tipo), alta con tres selectores (línea, subservicio o «Nuevo subservicio…», tipo) y `SubservicioPanel`. Categorías: una sección por categoría con código, conceptos y total; panel de subcategoría con selectores desde el maestro (+ «Nueva…»), bloque de conceptos y `NivelGastoPanel` para renombrar o desactivar un nivel. Egresos: tercer selector «Concepto (opcional)». La carga de QuickBooks compara el código sin distinguir mayúsculas (`IN:NSu:LA`).

**Prueba.** [`humo_catalogos_tres_niveles.sql`](../supabase/tests/humo_catalogos_tres_niveles.sql), sobre stub + 001 a 016: 47 casos. Baja la 016, siembra datos de la 015 (categorías `Sueldos` y `Otros (Gastos de Proyectos)`, `IN:NU:*` con y sin uso, un mes cerrado) y la reaplica. Cubre los conteos del CSV (305 / 63 / 221 / 56 / 27), A1, la misma subcategoría bajo tres categorías, lo existente conservado, el egreso con concepto, el renombre, los mismos totales del mes cerrado, los checks, DC-1 y DC-3, los errores de concepto, el candado de mes cerrado, permisos por rol, el front viejo, la bitácora, la bajada con uso (`ROLLBACK_016_CON_USO`), la bajada limpia, la reaplicación y `CATALOGOS_YA_APLICADO`.

### Migración 017 · Vínculo de líneas de factura a proyecto o contrato

| | |
|---|---|
| **SQL** | [`20261215120000_vinculo_lineas_factura.sql`](../supabase/migrations/20261215120000_vinculo_lineas_factura.sql). El destino de una factura (contrato o proyecto) pasa de la cabecera a cada línea. Diseño: [`HU-vinculo-lineas-factura-micro-plan.md`](planes/HU-vinculo-lineas-factura-micro-plan.md) |
| **Reversible** | **SÍ**, con [`20261215120000_vinculo_lineas_factura.down.sql`](../supabase/rollback/20261215120000_vinculo_lineas_factura.down.sql), que aborta con `VINCULO_EN_USO` si alguna factura está repartida (líneas con destinos distintos o solo algunas asignadas). Si todas tienen un único destino (o ninguno) no se pierde nada: la cabecera ya es la derivada |
| **Destructiva** | **NO.** Solo añade columnas, restricciones, triggers y RPC; la cabecera no cambia de valor. La migración verifica que ningún total cambie (`VINCULO_TOTALES_DIFIEREN`) y respalda las cabeceras en `respaldo_017.facturas_destino` (la bajada lo borra) |
| **Dependencias** | Las migraciones 001 a 016 |
| **GATE 1** | **Aprobado.** D1: las notas de crédito por contrato se prorratean por el peso de las líneas del contrato en la factura de origen. D2: una recarga de QuickBooks con referencia no toca las facturas ya repartidas y el resultado informa `repartos_conservados`. D3: permiso `factura.asignar` para `finanzas` y `admin`. D4: se admiten proyectos cerrados y contratos no vigentes del mismo cliente; solo se exige mes abierto. D5: número 017 |
| **Despliegue** | Sale junto con el front. Un front viejo contra la 017 funciona: la cabecera (`facturas.contrato_id`, `proyecto_id`, `segmento`) sigue existiendo y es coherente |

**Reglas.** (1) Una línea va completa a un solo proyecto o contrato (`factura_lineas_un_destino`). (2) Solo se cambian líneas de meses abiertos. (3) Una factura que estaba asignada completa a un destino deja todas sus líneas en ese destino al migrar (también en meses cerrados, sin abrirlos).

**Columnas nuevas de `factura_lineas`.**

| Columna | Tipo | Regla |
|---|---|---|
| `cliente_id` | `bigint not null` | Cliente de la factura, denormalizado: un trigger `BEFORE INSERT` lo rellena y la FK `(factura_id, cliente_id) → facturas (id, cliente_id)` con `on update cascade` lo mantiene |
| `contrato_id` | `bigint null` | FK compuesta `(contrato_id, cliente_id) → contratos (id, cliente_id)`: el contrato es del mismo cliente |
| `proyecto_id` | `bigint null` | FK compuesta `(proyecto_id, cliente_id) → proyectos (id, cliente_id)` |

También: `facturas_id_cliente_uk unique (id, cliente_id)`, el check `factura_lineas_un_destino` e índices parciales por proyecto y por contrato.

**Cabecera derivada.** `facturas.contrato_id` y `proyecto_id` ya no se escriben a mano: tienen destino solo si todas las líneas comparten el mismo; si la factura está repartida, parcialmente asignada o sin asignar quedan nulas (`segmento` = `a_demanda`). `interno.derivar_destino_factura` la recalcula tras cada cambio de línea (trigger `factura_lineas_derivar_destino`) y el trigger `facturas_destino_derivado` rechaza la escritura directa con `FACTURA_DESTINO_DERIVADO` (salvo `sifi.migracion = on`). `v_facturas_listado.destino` vale el código del destino común, `'repartida'` o nulo.

**RPC nuevas** (`finanzas`, `admin`; acción `factura.asignar`; todo o nada, máximo 1000 líneas, bitácora):

| Función | Contrato |
|---|---|
| `asignar_lineas_factura` | `(p_ids bigint[], p_proyecto_id bigint, p_contrato_id bigint) returns integer` (cuántas líneas cambió; las que ya estaban en ese destino se ignoran). Exactamente un destino. Errores, en este orden: `SIN_PERMISO`, `SELECCION_VACIA`, `SELECCION_EXCEDE_TOPE` (detail = cuántas), `DESTINO_INVALIDO`, `DESTINO_NO_EXISTE`, `LINEA_NO_EXISTE` (detail = ids), `CLIENTE_DISTINTO` (detail = números de factura), `MES_CERRADO` (detail = `num/AAAA-MM`), `LINEA_YA_ASIGNADA` (detail = `num-n → CÓDIGO`; para moverla hay que quitarla antes). Bitácora «Asignar líneas de factura» |
| `quitar_lineas_factura` | `(p_ids bigint[], p_motivo text) returns integer`. Errores: `SIN_PERMISO`, `MOTIVO_CORTO`, `SELECCION_VACIA`, `SELECCION_EXCEDE_TOPE`, `LINEA_NO_EXISTE`, `LINEA_SIN_ASIGNAR`, `MES_CERRADO`. Bitácora «Quitar líneas de factura» con el motivo y el destino anterior de cada línea |

**Carga de QuickBooks (`contabilizar_lote_facturas`, `revertir_lote`, `escribir_lineas_carga`).** Una factura nueva nace sin destino; la referencia (`contrato_id` o `proyecto_id`) que llega en el archivo se aplica a todas sus líneas. En una recarga se conserva el vínculo de las líneas que siguen igual (mismo `n` y mismo `servicio_codigo`); las demás quedan libres y el resultado informa `lineas_sin_vinculo` y `facturas_con_vinculo_perdido` (también en la bitácora del lote). Si el cliente cambia, ninguna línea conserva su vínculo. D2: si llega una referencia y la factura ya está repartida (o parcialmente asignada) se conserva el reparto y se cuenta en `repartos_conservados`; si no estaba repartida, la referencia se aplica a todas sus líneas. Revertir restaura el vínculo de cada línea desde la foto del lote; una foto anterior a la 017 aplica el destino de su cabecera a todas las líneas; la bitácora de la reversión suma `vinculos_descartados` (vínculos posteriores a la carga que la reversión deshace).

**Vistas.** `v_proyectos` y `v_reporte_contratos_mes` suman por línea (`n_facturas` cuenta las facturas con alguna línea del proyecto; una factura repartida cuenta en cada destino). D1: la nota de crédito resta a cada contrato `total × peso`, con `peso = subtotal de las líneas del contrato / subtotal de la factura de origen` (peso 1 si todas las líneas van al mismo contrato: nada cambia al migrar). `v_proyectos` no resta notas, como antes. `v_factura_lineas` añade al final `cliente_id, num, fecha, mes, estado, mes_cerrado, contrato_id, proyecto_id, destino_codigo`. `interno.uso_maestro` cuenta las facturas de un contrato o proyecto por sus líneas (un proyecto con líneas asignadas no se elimina).

**Front.** Permiso `factura.asignar` (`finanzas`, `admin`). Rutas hijas `maestros/proyectos/:id/facturacion` y `maestros/contratos/:id/facturacion` (`AsignarLineasPanel`): líneas del cliente en meses abiertos, asignar al destino, quitar con motivo y líneas de otro destino bloqueadas con «Asignada a …». La ficha del proyecto y el contrato (en edición) ofrecen «Registrar egreso» (`/egresos/nuevo?proyecto=…` o `?contrato=…`: vínculo fijo, solo costos directos, vuelve a la ficha) y «Facturación». `FacturaDetallePanel` muestra el destino de cada línea y el listado rotula «Repartida».

**Prueba.** [`humo_vinculo_lineas_factura.sql`](../supabase/tests/humo_vinculo_lineas_factura.sql), sobre stub + 001 a 017: 133 casos. Baja la 017, siembra facturas con el destino en la cabecera (también en un mes cerrado, una nota de crédito) y reaplica: cada línea toma el destino de su cabecera, ningún total cambia y ningún mes se abre. Cubre asignar y quitar (cabecera derivada, listado, vistas, prorrateo de notas D1), las tres reglas y los bordes (otro cliente, mes cerrado, línea ya asignada, ids, permisos por rol, todo o nada, escritura directa de la cabecera, `uso_maestro`), la carga (recarga que conserva, línea nueva, línea eliminada, cambio de servicio, cambio de cliente, referencia R2, D2, reversión y foto anterior a la 017) y la bajada (aborta con `VINCULO_EN_USO` si hay reparto; si no, funciones, vistas y estructura quedan idénticas a la 016) y la reaplicación. `humo_roles_013.sql` corre ahora sobre 001 a 017 (con el catálogo de la 016; 201 casos).

### Orden de carga para la migración del histórico (EP-10)
0. **Comprobaciones previas** (el SQL generado aborta sin escribir nada): `YA_MIGRADO` si `parametros.migrado_hasta` no es nulo o existe algún registro `historico`; `PERIODO_CERRADO_EN_RANGO` si hay un periodo cerrado entre 2025-01 y el cierre pedido; `CHOQUE_DE_IDS` si ya existe un contrato, proyecto o número de factura de la fuente.
1. Aplicar con `psql` (D23), en **una sola transacción**, con `set local sifi.migracion = 'on'`: las entradas de la bitácora quedan con `origen = 'migracion'`.
2. Cargar maestros (**incluidos los proveedores, después de las categorías**, D36), después facturas y líneas, después egresos y tickets, **con todos los meses abiertos**. Requiere la migración 010 aplicada (después de la 009 y antes de la carga): el paso 0 aborta con `FALTA_MIGRACION_010` si no existe `public.proveedores`. Si ya hay un proveedor con ese nombre normalizado (creado en la app o por el relleno de la 010), se reutiliza.
3. **Crear los contratos antes que las facturas.** Las facturas "Recurring" de QuickBooks que no tengan contrato quedarían como `a_demanda`, porque el segmento sale de la referencia.
4. Cargar los valores `_cierre` y los valores de la fuente en `migracion_controles`.
5. **Al final** insertar los periodos de enero 2025 a septiembre 2026 como `cerrado` y fijar `parametros.migrado_hasta`. Así el trigger no necesita ninguna excepción para la migración.
6. **Verificar el cuadre** con `interno.verificar_cuadre()` antes del `commit`: si algún control bloqueante no cuadra, `CUADRE_FALLIDO` deshace toda la carga. El resultado de `interno.cuadre_migracion()` queda en la salida de `psql`.
7. **Reversión de datos** (`scripts/migracion/revertir.sql`): borra periodos del rango, `migrado_hasta`, egresos y facturas `historico` y los maestros `migrado = true` (incluidos los proveedores), y vacía `migracion_controles`. La bitácora no se borra (H-M2); si algo de la app ya depende de lo migrado, la FK aborta todo. En producción la reversión preferida es restaurar el respaldo.

### Pruebas
- **Archivos:** [`supabase/tests/stub_supabase.sql`](../supabase/tests/stub_supabase.sql) simula lo mínimo de Supabase (`auth.users`, `auth.uid()`, roles y permisos por defecto). Con eso se prueba en un Postgres local, sin Docker.
- **Casos:** [`supabase/tests/humo_esquema_inicial.sql`](../supabase/tests/humo_esquema_inicial.sql) tiene 32 casos y todos deben dar ✅.
- **Maestros:** [`supabase/tests/humo_maestros.sql`](../supabase/tests/humo_maestros.sql) prueba la migración 002 (unificar, guardar cliente, vistas, cierre de proyecto, reclasificación D6, parámetros, permisos y `search_path`). La línea del catálogo de `humo_esquema_inicial.sql` usa `on conflict do nothing` para convivir con la migración 002.
- **Facturación:** [`supabase/tests/humo_facturacion.sql`](../supabase/tests/humo_facturacion.sql) prueba la migración 003 (emitir, borradores con líneas completas por D13, actualizar y emitir un borrador, eliminar, anular con tickets y excedentes, atomicidad, vistas, permisos y `search_path`). Se ejecuta sobre stub + 001 + 002 + 003.
- **Egresos:** [`supabase/tests/humo_egresos.sql`](../supabase/tests/humo_egresos.sql) prueba la migración 004 (registrar con umbral, devoluciones y validaciones, vínculos a factura y a referencia, aprobar y rechazar, D1, D6, D11, quitar el vínculo también en un mes cerrado, interacción con `anular_factura`, atomicidad, vista, permisos y `search_path`). Se ejecuta sobre stub + 001 + 002 + 003 + 004, **en una base limpia**. El rollback se prueba aparte.
- **Horas:** [`supabase/tests/humo_horas.sql`](../supabase/tests/humo_horas.sql) prueba la migración 005 (registrar horas y sus validaciones, redondeo, vínculo a línea, facturar horas a demanda con un ticket de mes cerrado, bolsas y excedente, D15, interacción con EP-01, vistas, permisos y `search_path`). Se ejecuta sobre stub + 001 a 005 en una base limpia. Los cuatro humos anteriores también deben pasar sobre una base con la 005. El rollback se prueba aparte.
- **Cierre:** [`supabase/tests/humo_cierre.sql`](../supabase/tests/humo_cierre.sql) prueba la migración 006 (serie de meses, estado de resultados, lista de cierre, errores de `cerrar_mes` y `reabrir_mes` en orden, congelamiento D7 y D6, inmutabilidad con el mes cerrado, D10, D11 y D15 con mes cerrado, reapertura D12, cierre en cadena, permisos, `search_path` y bloqueo de tablas). Usa meses relativos al mes en curso, así que no depende de la fecha. Se ejecuta sobre stub + 001 a 006 en una base limpia. Los cinco humos anteriores también deben pasar sobre una base con la 006. El rollback se prueba aparte.
- **Inicio y bitácora:** [`supabase/tests/humo_inicio.sql`](../supabase/tests/humo_inicio.sql) prueba la migración 007 (conteos de `v_pendientes_inicio` contra sus listados destino, meses abiertos, `v_bitacora` con las acciones de facturas, egresos, horas, clientes, cierre y maestros, orden por `ts desc, id desc`, bitácora inmutable incluso para el dueño, permisos y `search_path`). Usa fechas relativas a hoy (meses y contratos), así que no depende de la fecha. Se ejecuta sobre stub + 001 a 007 en una base limpia. Los seis humos anteriores también deben pasar sobre una base con la 007. El rollback se prueba aparte.
- **Reportes:** [`supabase/tests/humo_reportes.sql`](../supabase/tests/humo_reportes.sql) prueba la migración 008 (valores de cada vista, cuadre de las 6 contra `v_resultado_mes` en tres meses, estados que no cuentan, contratos con y sin bolsa, cliente unificado, D10 y el congelado al cerrar: D7, D6, D17, D11 y la reapertura D12, permisos y `security_invoker`). Usa fechas relativas a hoy, así que no depende de la fecha. Se ejecuta sobre stub + 001 a 008 en una base limpia. Los siete humos anteriores también deben pasar sobre una base con la 008. El rollback se prueba aparte.
- **Proveedores:** [`supabase/tests/humo_proveedores.sql`](../supabase/tests/humo_proveedores.sql) prueba la migración 010 (objetos, alta con código `PRV-0001` y bitácora, largo y unicidad del nombre, grants por columna, roles y RLS, errores `PROVEEDOR_*` de `registrar_egreso`, camino feliz con `proveedor_codigo` en la bitácora, proveedor desactivado, renombrar sin tocar el texto original (D-2), mes cerrado, aprobar y rechazar con el proveedor desactivado, `v_proveedores`, `search_path`, permisos y el código sin truncar desde el id 10,000). Se ejecuta sobre stub + 001 a 010 en una base limpia, desde la raíz del repositorio.
- **Relleno de la 010:** [`supabase/tests/humo_proveedores_relleno.sql`](../supabase/tests/humo_proveedores_relleno.sql) se ejecuta sobre stub + 001 a **009** (la 010 se aplica dentro del propio humo con `\i`, desde la raíz): siembra egresos de texto, incluido uno en un mes cerrado, prueba que un texto inválido aborta la 010 sin dejar nada a medias y comprueba el relleno, el trigger de mes cerrado habilitado y la bitácora con origen «Migración».
- **Eliminar y anular:** `supabase/tests/humo_eliminar_anular.sql` prueba la migración 011 sobre stub + 001 a 011 (eliminar y anular egresos con sus bloqueos, anulado fuera de todos los cálculos, borrado de los 7 maestros, en uso, migrado, permisos, desactivar y el rollback). Además, `humo_proveedores.sql` y `humo_migracion.sql` se corren también sobre la 011.
- **Carga de QuickBooks:** [`supabase/tests/humo_carga_quickbooks.sql`](../supabase/tests/humo_carga_quickbooks.sql) prueba la migración 012 sobre stub + 001 a 012 (objetos y permisos, camino feliz con facturas, notas y alias, actualizar una histórica y un borrador, omitir lo idéntico, `CARGA_SIN_CAMBIOS` sin gastar número de lote, cada error de la RPC en su orden, atomicidad, notas en `v_resultado_mes` y las 4 `v_reporte_*`, cierre de mes, segunda defensa del mes cerrado, `revertir_lote` con `LOTE_SUPERADO`, `LOTE_CON_EGRESOS`, `LOTE_CON_TICKETS`, `LOTE_CON_NOTAS` y `LOTE_MES_CERRADO`, restauración exacta de lo actualizado, `v_lotes.bloqueo_reversion` igual al error de la RPC, y las vistas `v_lote_documentos`, `v_notas_credito` y `v_documentos_quickbooks`). El rollback se prueba aparte (cabecera del humo): aborta con `CARGAS_QUICKBOOKS_EXISTEN` y, sin datos de carga, deja las 5 vistas y todo el esquema idénticos a una base 001 a 011.
- **Los humos 001 a 009 no se corren sobre la 010:** sus semillas insertan egresos sin `proveedor_id` y fallarían por el `not null`. Cada uno sigue corriendo sobre su propia base (stub + migraciones hasta la suya). Los flujos de egresos que toca la 010 se vuelven a probar en `humo_proveedores.sql`. Una corrida de regresión de todos los humos sobre la última migración exigiría agregar `proveedor_id` a esas semillas (sugerencia).
- **Rollback de la 010:** se prueba aparte: aplicar el `.down.sql` sobre una base con datos, comprobar que no existen `proveedores` ni `proveedor_id`, que `egresos` conserva sus filas y su texto, que `registrar_egreso` y `v_egresos_listado` coinciden con los de la 004 (`pg_get_functiondef` y `pg_get_viewdef`) y reaplicar la 010.
- **Más adelante:** cuando exista la CLI de Supabase, pasar estos casos a pgTAP (A18).

---

## Criterios verificables (para Demoleitor y Auditor)

- [ ] Ninguna tabla de `public` tiene RLS desactivada (`select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity` devuelve 0 filas).
- [ ] `anon` no puede leer ninguna tabla ni vista (caso 21).
- [ ] `authenticated` no tiene `insert`, `update` ni `delete` sobre movimientos, periodos, lotes, bitácora ni usuarios (casos 23 y 28).
- [ ] Nadie modifica ni borra la bitácora, ni siquiera el dueño de la tabla ni la service role: `update`, `delete` y `truncate` fallan con `BITACORA_INMUTABLE` (caso 25 de `humo_inicio.sql`).
- [ ] No se puede insertar, modificar, borrar ni mover un registro hacia o desde un mes cerrado por ninguna vía (casos 1 a 4).
- [ ] Las únicas excepciones al mes cerrado son el vínculo de tickets y egresos (casos 5 a 8): el monto y el estado de un egreso de un mes cerrado no cambian.
- [ ] No se puede cerrar un mes con uno anterior abierto (caso 10).
- [ ] No existen dos clientes con el mismo nombre normalizado (caso 11).
- [ ] Una factura, egreso o ticket no puede referir a un contrato o proyecto de otro cliente (caso 12).
- [ ] Un usuario desactivado no ve filas ni escribe, aunque conserve su token (casos 29 y 30).
- [ ] Siempre queda al menos un administrador activo (caso 31).
- [ ] Toda entrada de la bitácora con `origen = 'app'` tiene `usuario_id` (check y caso 32).
- [ ] Todas las funciones `security definer` fijan `search_path`.
- [ ] `authenticated` no tiene `delete` sobre los maestros (salvo los alias): un maestro solo se borra con `eliminar_maestro`, y solo si no tiene ninguna referencia ni es `migrado` (D38 y D39).
- [ ] Solo se elimina un egreso `pendiente` y solo se anula uno `aprobado`, del sistema y de un mes abierto; los rechazados, históricos y de lote no (D40 y D41).
- [ ] Un egreso anulado no cuenta en el resultado, los márgenes, los reportes, el cierre ni el Inicio, y no tiene vínculo.
- [ ] `anular_egreso` solo la ejecuta el rol aprobador, también sobre los aprobados automáticamente (D42).

---

## Decisiones de negocio sobre el modelo (Gianmarco, 2026-12-06)

Las preguntas P1 a P3 se respondieron y quedaron en el OnePage como D10 a D12:

| # | Pregunta | Decisión | Efecto en el esquema |
|---|---|---|---|
| ~~D10 (P1)~~ **(obsoleta desde la 013: X2, ya no hay vínculo ticket→factura)** | ¿Facturar horas de un mes cerrado? | **Sí** | Excepción del trigger para `tickets.factura_linea_id` |
| D11 (P2) | ¿Vincular un egreso de un mes cerrado? | **Sí** | Excepción del trigger para las columnas del vínculo de `egresos`. El estado de resultados del mes no cambia (el egreso ya contaba por su naturaleza), pero sí el margen por cliente o línea de ese mes |
| D12 (P3) | ¿Reabrir recalcula con los parámetros vigentes? | **Sí** | `reabrir_mes` vacía los valores `_cierre` del mes |

Decisión posterior, al construir EP-01 (GATE 1, Gianmarco):

| # | Pregunta | Decisión | Efecto en el esquema |
|---|---|---|---|
| ~~D13~~ **(obsoleta desde la 013: X1, ya no hay borradores)** | ¿Un borrador puede guardar líneas incompletas? | **No.** Las líneas deben estar completas y válidas; solo la cabecera puede quedar pendiente | **Ninguno:** `factura_lineas` conserva sus `NOT NULL`; `guardar_borrador` valida las líneas como `emitir_factura` |
| D14 | ¿Qué hacer con los egresos «NOT approved» de QuickBooks? | **Opción (c):** se revisan antes de migrar y se cargan ya decididos (reemplaza a D9) | **Ninguno:** los históricos siguen de solo lectura (`EGRESO_HISTORICO`) |
| ~~D15~~ **(obsoleta desde la 013: X2, ya no hay excedentes)** | ¿Se puede facturar el excedente de horas de un mes cerrado? (H-F1) | **Opción A:** se permite; el vínculo del excedente cuenta en el mes de la factura (como D10 para tickets) | **`create or replace` de `interno.exigir_mes_abierto`** (misma firma): la rama de `excedentes_facturados` mira `facturas.mes` |
| D16 | ¿Se puede cerrar el mes en curso? (GATE 1 de EP-07) | **No** (opción A). Se cierra desde el día 1 del mes siguiente | **Ninguno:** `cerrar_mes` rechaza con `MES_EN_CURSO` (los meses futuros con `MES_FUTURO`) |
| ~~D17~~ **(obsoleta desde la 013: X2, ya no hay bolsas)** | Bolsas de meses cerrados (H-H1, GATE 1 de EP-07) | **Opción B:** la tarifa del excedente sale de los valores congelados de los tickets; las horas incluidas siguen en vivo | **`create or replace` de `v_bolsas_mes`** (mismas columnas); el rollback restaura la definición de la 005 |
| D18 | Bitácora inmutable también para el administrador de la base (GATE 1 de EP-09) | **Opción A:** solo se permite insertar; `update`, `delete` y `truncate` se rechazan para todos | **Trigger nuevo** `bitacora_inmutable` (por fila) y `bitacora_sin_truncate` sobre `bitacora`, con la función `interno.bitacora_inmutable()` (`BITACORA_INMUTABLE`); el rollback los quita. Sin cambios de columnas ni datos |
| D19 | Qué cuenta la tarjeta «Clientes posiblemente duplicados» (GATE 1 de EP-09) | **Opción B:** clientes con al menos un parecido (no pares), como el chip del listado | **Ninguno:** el algoritmo vive en el front; `v_pendientes_inicio` no lleva ese conteo |
| ~~D20~~ **(obsoleta desde la 013: X2, las horas incluidas son referenciales)** | Contratos con un rango de varios meses en Reportes (GATE 1 de EP-08) | **Opción B:** horas incluidas = horas del contrato × meses del rango dentro de la vigencia; consumo = suma mensual de mín(consumidas, incluidas) | **Ninguno:** `v_reporte_contratos_mes` entrega por mes `horas_incluidas`, `consumo_bolsa` y `en_vigencia`; el front suma |
| D21 | Formato de los números en el CSV de Reportes (GATE 1 de EP-08) | **Opción B:** Excel en inglés de EE. UU.; montos sin formato con punto decimal, porcentajes y «—» como en pantalla | **Ninguno:** se resuelve en el front |
| D22 | Migración 009 de EP-10 (GATE 1 de EP-10, D-1) | **Aprobada:** tabla `migracion_controles` (valores de control del Excel v3), columna `migrado` en `servicios` y `categorias_gasto`, funciones `interno.cuadre_migracion()` e `interno.verificar_cuadre()` y vistas `v_cuadre_migracion` y `v_movimientos_origen` | **Sí:** migración 009 (tabla, 2 columnas, 2 funciones y 2 vistas) |
| D23 | Mecanismo de carga del histórico (GATE 1 de EP-10, D-2; ajusta A14) | **Aprobada:** la carga se aplica con `psql` (cadena de conexión del rol `postgres`) ejecutando un `.sql` generado en **una sola transacción**, con la verificación de cuadre antes del `commit`. No se usa la service role por supabase-js | **Ninguno:** la carga es datos, no esquema; `verificar_cuadre()` hace fallar la transacción si no cuadra |
| D24 | Egresos de oct–dic 2024 (588; GATE 1 de EP-10) | **No se migran:** quedan excluidos por rango y el cuadre los muestra como «excluidos por rango» con su conteo y monto (Excel = migrados + excluidos, diferencia 0). Los «NOT approved» migrados son 191, no 197; los 6 de 2024 se informan en la observación | **Ninguno:** `migracion_controles` guarda el conteo y monto excluidos como controles informativos |
| D25 | Cómo entra la decisión D14 de los «NOT approved» (GATE 1 de EP-10) | **Un CSV de decisiones aparte** de los 191 egresos «NOT approved» en rango (generado por el script; decisión aprobado o rechazado y motivo). El script exige que estén todas, que la identidad de cada fila coincida con el Excel y que cada rechazo traiga motivo. La fuente queda intacta | **Ninguno:** los egresos históricos rechazados ya existen (`estado = 'rechazado'` con `motivo_rechazo`) |
| D26 | Valores de «Aprobación (origen)» distintos de «NOT approved» (GATE 1 de EP-10) | «approved», «José», «josé», «Itusa» y el vacío se migran como **aprobados**; el texto original queda en `qbo_aprobacion` y el cuadre muestra el conteo por cada valor original | **Ninguno:** el texto original queda en `egresos.qbo_aprobacion`; las claves `aprobacion_<valor>_n` del cuadre lo cuentan |
| D27 | Filas de Costos sin naturaleza (9; GATE 1 de EP-10) | Si son filas vacías o de totales se **ignoran** (se informan como «filas no movimiento»); si son egresos reales **bloquean** la generación hasta asignarles una subcategoría | **Ninguno:** la categoría de cada egreso sigue siendo obligatoria |
| D28 | Cierre de los meses migrados (GATE 1 de EP-10) | Se cierran de **Ene 2025 a Sep 2026** (21 meses; `migrado_hasta = 2026-09-01`). **Oct 2026 queda abierto** con lo migrado en **solo lectura**; se completa en el sistema y se cierra con `cerrar_mes` | **Ninguno:** la carga inserta las 21 filas de `periodos` al final; no cambian triggers |
| D29 | **(superada por D45 en la 016)** Servicios `IN:NSu:LA` e `IN:NSu:LI` de QuickBooks (GATE 1 de EP-10) | **No se fusionan** con `IN:NS`. Se migran como servicios propios con código válido **`IN:NU:LA`** e **`IN:NU:LI`** (el check exige `^[A-Z]{2}:[A-Z]{2}:(LA|LI|HW)$`), con el nombre del Excel y en `notas` «Código en QuickBooks: IN:NSu:LA» (o LI) | **Ninguno** en el esquema: son filas de `servicios` (con `migrado = true`) |
| D30 | Líneas con precio negativo (descuentos de QuickBooks; GATE 1 de EP-10) | Se **aceptan** (29 líneas, −8,502.48), **solo en facturas con `origen = 'historico'`**. La app sigue exigiendo precio ≥ 0 (la RPC ya lo valida y un trigger lo respalda) | **Sí:** el check `factura_lineas_precio_check` se reemplaza por el trigger `factura_lineas_validar_precio` (`interno.validar_precio_linea()`, error `PRECIO_NEGATIVO` si la factura no es histórica) |
| D31 | Clientes que solo difieren en la puntuación (GATE 1 de EP-10) | Los dos clientes se **unifican en el que tiene facturas**; el otro nombre queda como **alias** | **Ninguno:** la carga usa `cliente_alias` |
| D32 | Egresos sin proveedor (14; $13,891.77; GATE 1 de EP-10) | Se cargan con proveedor = **«Sin proveedor»** | **Ninguno:** la carga crea el proveedor «Sin proveedor» (desactivado, según D36) |
| D33 | Facturas con líneas de contrato y de proyecto mezcladas (72; GATE 1 de EP-10) | La referencia de la factura es la de la **línea de mayor subtotal** (empate: la primera línea). Los controles `facturado_<segmento>` son **informativos** | **Ninguno:** la regla vive en el script de transformación |
| D34 | Proyectos con fin anterior al inicio (30; GATE 1 de EP-10) | Se migran **con las fechas tal cual**. La base lo permite solo para proyectos `migrado = true` | **Sí:** el check `proyectos_check` se reemplaza por `proyectos_fin_check` = `check (fin is null or fin >= inicio or migrado)` |
| D35 | Código interno del proveedor (GATE 1 de HU-06.4) | Lo **genera el sistema** (`PRV-0001`, sin truncar más allá de `PRV-9999`), no editable | **Sí:** columna generada `codigo` con `proveedores_codigo_unico` y grants por columna (`insert (nombre)`, `update (nombre, activo)`) |
| D36 | Proveedores del histórico de QuickBooks (GATE 1 de HU-06.4) | Un proveedor por cada nombre normalizado distinto, con `migrado = true`; «Sin proveedor» se crea **desactivado** | **Sí:** `proveedores.migrado` y `proveedor_id not null`; el generador de EP-10 inserta los proveedores y `revertir.sql` los borra por `migrado` (D-3) |
| D37 | Quién crea proveedores (GATE 1 de HU-06.4) | Solo el administrador de maestros; el enlace «Crear proveedor» del egreso abre el alta en otra pestaña con el nombre prellenado; el analista ve «Pide al administrador de maestros que lo cree.» | **Sí:** políticas `proveedores_crear` y `proveedores_modificar` con el rol `maestros`; sin alta desde el analista |
| D38 | Eliminar un maestro (GATE 1 de eliminar/anular) | Solo si no tiene ninguna referencia; si la tiene, «Eliminar» se deshabilita con la explicación y la acción equivalente. Rol maestros, sin motivo; la bitácora guarda la fila completa | **Sí:** RPC `eliminar_maestro` y `uso_maestro` (sin abrir `delete` por RLS) |
| D39 | Maestros migrados de QuickBooks (GATE 1 de eliminar/anular) | No se eliminan desde la app (`MAESTRO_MIGRADO`); se pueden desactivar. El histórico se revierte entero con `revertir.sql` | **Ninguno** (lo valida `eliminar_maestro`) |
| D40 | Eliminar y anular egresos (GATE 1 de eliminar/anular) | Eliminar un pendiente del sistema (analista); anular con motivo un aprobado del sistema (aprobador); ambos en mes abierto. El anulado pierde su vínculo y no cuenta en nada | **Sí:** estado `anulado`, 3 columnas y 3 checks en `egresos`; RPC `eliminar_egreso` y `anular_egreso` |
| D41 | Qué egresos no se eliminan ni se anulan (GATE 1 de eliminar/anular) | Rechazados, históricos y de lote; tampoco los de un mes cerrado | **Ninguno** (validaciones de las RPC y trigger de mes cerrado) |
| D42 | Quién anula un egreso aprobado (GATE 1 de eliminar/anular) | Solo el aprobador, también los aprobados automáticamente bajo el umbral | **Ninguno** (`tiene_rol('aprobador')` en `anular_egreso`) |
| D43 | Desactivar servicios, subcategorías y técnicos (GATE 1 de eliminar/anular) | Campo Estado en sus paneles; el servicio inactivo solo sale de los selectores; los contratos se «desactivan» con fecha de fin | **Ninguno** (`activo` ya existe) |
| D44 | Datos de prueba con movimientos (GATE 1 de eliminar/anular) | Fuera de alcance: tarea separada y pendiente, fuera de la app | **Ninguno** |
| D45 | Servicios `IN:NU:*` de D29 (GATE 1 de catálogos a tres niveles, DC-1 B) | **Supera a D29:** con el check nuevo el código del catálogo es `IN:NSu:*`. Los `IN:NU:*` sin uso se borran y los usados quedan inactivos con nota | **Sí:** migración 016 (`servicios_codigo_formato`, `subservicios`) |
| D46 | Naturaleza y grupo de las combinaciones nuevas (DC-2) | Tabla por categoría (GPR y PAT directos, GAD/GMK/GPL/GRP generales, GFN/GPE/PAO/TAX no operativos); reclasificable desde la app (D6) | **Sí:** filas nuevas de `categorias_gasto` |
| D47 | Lo que no está en los CSV (DC-3) | Se inactiva, nunca se borra | **Ninguno** (`activo`) |
| D48 | Concepto del egreso (DC-4) | Opcional | **Sí:** `egresos.concepto_codigo` nullable |
| D49 | Nombre de los servicios existentes (DC-5) | Se conserva; los nuevos llevan `<Subservicio> · <Tipo>` | **Ninguno** |
| D-QB1 | Origen de lo importado de QuickBooks (GATE 1 de la carga de QuickBooks) | **`origen = 'carga'`** (valor existente) y el lote se marca con `lotes.fuente = 'quickbooks'`. Lo importado es de solo lectura en SiFi: se corrige en QuickBooks y se vuelve a importar | **Mínimo:** columna `fuente` en `lotes`. Las 4 RPC de facturación siguen rechazándolo con `FACTURA_DE_LOTE` sin tocarse |
| D-QB2 | Nota de crédito (GATE 1 de la carga de QuickBooks) | **Documento propio** que resta ingresos, con montos guardados en positivo; cliente propio y factura de origen opcional | **Sí:** tablas `notas_credito` y `nota_credito_lineas` |
| D-QB3 | Correspondencia de servicios de QuickBooks (GATE 1 de la carga de QuickBooks) | Se recuerda por alias, igual que los clientes | **Sí:** tabla `servicio_alias` |
| D-QB4 | Revertir un lote que actualizó facturas (GATE 1 de la carga de QuickBooks) | Se guarda la foto «antes» de cada documento actualizado para devolverlo exacto, y se detecta si otra carga lo tocó después | **Sí:** tabla `lote_documentos` y columnas de conteos, hash y periodo en `lotes` |
| D-QB5 | Notas de crédito en reportes y cierre (GATE 1 de la carga de QuickBooks) | Restan donde hoy se suman facturas, **sin cambiar columnas** (el front no cambia) | **Sí:** reemplazo de `v_resultado_mes`, `v_reporte_servicios_mes`, `v_reporte_segmentos_mes`, `v_reporte_clientes_mes` y `v_reporte_contratos_mes` |
| D-QB6 | Mes cerrado en las notas (GATE 1 de la carga de QuickBooks) | `notas_credito` usa el trigger genérico por fecha; sus líneas, una función nueva. No se toca `interno.exigir_mes_abierto` | **Sí:** `interno.exigir_mes_abierto_nota_linea()` |
| D-QB7 | Alias desde la carga (GATE 1 de la carga de QuickBooks) | El analista crea alias de cliente y de servicio solo a través de la RPC de carga, con bitácora | **Ninguno** en permisos directos (la RPC escribe como `security definer`) |
| D-QB8 | Actualizar una factura histórica (GATE 1 de la carga de QuickBooks) | Pasa a `origen = 'carga'` con el lote nuevo; la foto guarda `historico` para la reversión. `v_cuadre_migracion` mostrará diferencias | **Ninguno** (el cuadre fue un control del momento de la carga, D23) |
| D-QB9 | Sin lote vacío (ajuste del GATE 1 de la carga de QuickBooks) | Si tras revalidar en el servidor todo se omite, la RPC falla con `CARGA_SIN_CAMBIOS` y no crea el lote | **Ninguno** (validación de la RPC) |
| D-QB10 | Facturas que ya no vienen en el archivo (ajuste del GATE 1 de la carga de QuickBooks) | El dominio advierte de las facturas y notas importadas de QuickBooks, vigentes y dentro del rango del reporte, que ya no vienen en el archivo. Solo lectura: no se anula nada | **Sí:** vista `v_documentos_quickbooks` |

## Hallazgos abiertos para Data/DBA

Detectados al construir los maestros. No se tocaron: cada uno necesita decisión o una migración propia.

1. **`interno.normalizar` no quita signos.** «S.B.K. Legal» y «SBK LEGAL» son distintos para el `unique` de la base, pero iguales para la interfaz. La UI lo bloquea (CP-05.1.2), pero por la API directa entraría. Cambiarlo exige recalcular `nombre_norm` y `alias_norm` (columnas generadas *stored*): es una migración propia.
2. **Formato del subservicio.** La base exige subservicio de 2 letras (`[A-Z]{2}`) y el prototipo aceptaba de 2 a 4 caracteres alfanuméricos. La interfaz se alineó con la base (2 letras). Hay que confirmar con negocio que no existan códigos de 3 o 4 caracteres que migrar.
3. ~~**D6 depende de EP-07.**~~ **Resuelto en la migración 006:** `cerrar_mes` congela `naturaleza_cierre` y `grupo_cierre` de todos los egresos del mes antes de marcarlo cerrado (caso 17 de `humo_cierre.sql`). Texto original: la reclasificación solo protege los meses cerrados si `cerrar_mes` congela `naturaleza_cierre` y `grupo_cierre`. Mientras exista un mes `cerrado` con egresos sin congelar, reclasificar **sí** los cambiaría. Por eso `v_categorias` cuenta «los que cambian» como `naturaleza_cierre is null`, que es lo verdadero.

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
