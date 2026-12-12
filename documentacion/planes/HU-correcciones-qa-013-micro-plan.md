# Micro-plan — Correcciones QA de la 013 (QA-FUN-01 a QA-FUN-06)

Fuente: `documentacion/qa/reporte-qa-limpieza-alcance.md` (commit `8cbe6f3` + migración 013 aplicada en producción).
El usuario aprobó corregir QA-FUN-01 a QA-FUN-06. Este plan cubre la migración 014, su bajada, su humo y los cambios del front.

---

## Patrón arquitectónico detectado

**Base de datos (Supabase / Postgres 17)**
- Migraciones numeradas en `supabase/migrations/AAAAMMDDhhmmss_nombre.sql`. Cada una lleva:
  - una cabecera con contenido, Gate 1, «Reversible» y «Dependencias»;
  - todo dentro de `begin … commit`, con `set local sifi.migracion = 'on'` si escribe bitácora sin sesión;
  - un bloque de **precondiciones** que aborta con `raise exception 'CODIGO' using errcode = 'P0001', detail = …` antes de escribir nada (ver 013 §1).
- Cada migración tiene su bajada en `supabase/rollback/<mismo nombre>.down.sql` y su humo en `supabase/tests/humo_*.sql`. La cabecera del humo declara el rango de migraciones («… 001 a 0NN»); gate2 la usa para correr cada humo sobre su esquema.
- Las reglas de negocio viven en **RPC `security definer`**:
  - `set search_path = ''`;
  - primero la guarda de rol (`if not interno.tiene_algun_rol(array[...]) then raise 'SIN_PERMISO'`);
  - después se validan las entradas con los helpers `interno.a_fecha`, `interno.a_numero` e `interno.normalizar`;
  - los errores son códigos en `message` con `errcode P0001` y datos en `detail`.
- Los cuerpos PL/pgSQL no registran dependencias. Una función que cambia se recrea **completa** con `create or replace` en la migración nueva, copiando el texto vigente de la 013 y cambiando solo lo necesario.
- Las vistas son todas `with (security_invoker = true)`: aplican la RLS de quien consulta. **No hay ninguna vista security definer.** Varias repiten `where interno.usuario_activo()`.
- Lectura por RLS:
  - las políticas `<tabla>_leer` usan `interno.usuario_activo()` (esquema inicial §RLS, `carga_quickbooks` para notas, alias y `lote_documentos`, `proveedores`);
  - la escritura de maestros va por políticas con `tiene_rol` o `tiene_algun_rol` (013 §9).
- Triggers BEFORE: las columnas generadas (`*_norm`, `mes`) **todavía son NULL** dentro del trigger. Por eso `exigir_mes_abierto` calcula el mes desde `fecha`. QA-FUN-02 es justo este error en `validar_alias`.

**Front (Vue 3 + TS + Pinia + Vitest)**
- Capas:
  - `src/dominio/*`: reglas puras, validaciones con textos en español y `errores.ts`, que traduce códigos P0001;
  - `src/servicios/*`: llamadas a Supabase, que hacen `throw error` crudo;
  - `src/stores/*`: Pinia, que traduce con `traducirError`;
  - `src/views/*`.
- Los permisos de interfaz están en `src/dominio/permisos.ts` (`MATRIZ_PERMISOS`) y `src/dominio/roles.ts` (`ROLES_SIN_CONSULTA`). Las rutas usan `meta.roles`.
- `src/dominio/__tests__/permisosVsSql.spec.ts` lee el SQL de la 013 con `?raw` y lo compara con la matriz del front. Esta corrección sigue el mismo patrón para que la cota de fecha y las políticas de lectura no se desalineen.
- Las pruebas usan `src/__tests__/apoyo/supabaseFalso.ts`. Una tabla tiene **una sola respuesta**, compartida por lectura y escritura. Esto importa en QA-FUN-04.

## Desviación de arquitectura

- **¿Se necesita desviarse? SÍ, solo en QA-FUN-03.** QA-FUN-01, 02, 04, 05 y 06 encajan en el patrón existente.
- **Qué desviación:** se introduce por primera vez **vistas que leen con los permisos de su dueño** (`security_invoker = false`) para cuatro vistas agregadas: `v_periodos`, `v_resultado_mes`, `v_pendientes_inicio` y `v_reporte_clientes_mes`.
- **Por qué el patrón actual no sirve:**
  - QA-FUN-03 pide que consulta no lea por API los egresos, facturas, notas, lotes ni la bitácora. Eso se resuelve restringiendo las políticas `*_leer` de esas tablas.
  - Pero consulta **sí** tiene pantallas que muestran agregados de esas tablas:
    - **Inicio:** tarjetas de pendientes (`v_pendientes_inicio` cuenta egresos) y KPI del año (`v_resultado_mes` suma facturas, notas y egresos);
    - **Reportes › Productividad:** la tabla «Rentabilidad por cliente» sale de `v_reporte_clientes_mes`, con ingresos y costos directos (`src/stores/reportes.ts:55`, `src/dominio/reportes/productividad.ts:215-271`).
  - Con vistas `security_invoker = true`, esas pantallas se le quedarían en $0 o vacías.
  - Solo hay dos formas de mostrar el agregado sin exponer el detalle:
    - leer con los permisos del dueño;
    - cambiar la regla para que consulta no vea esos agregados, lo que cambia la HU de Inicio y Productividad.
- **Es estructural:**
  - afecta más de un módulo (Inicio, Reportes, Cierre a través de `v_estado_cierre`, Horas a través de `v_periodos`);
  - cambia el modelo de seguridad, porque introduce un patrón nuevo.
  - **DISPARA GATE 1.**
- **Riesgo conocido:** el asesor de seguridad de Supabase marca como ERROR (lint 0010 «security_definer_view») toda vista sin `security_invoker`. La mitigación:
  - cada vista conserva o recibe `where interno.usuario_activo()`, que filtra por `auth.uid()` y no por `current_user`, así que sigue funcionando en una vista que lee con los permisos del dueño;
  - `anon` sigue sin `grant`;
  - se documenta como excepción aceptada.
- **Opciones para el Gate 1 (elige el usuario):**
  - **A1 (recomendada, mínima):**
    - `alter view … set (security_invoker = false)` en las 4 vistas;
    - en `v_periodos`, `create or replace` porque ya se recrea por QA-FUN-01;
    - no cambian columnas ni dependientes.
  - **A2 (sin el aviso del linter):**
    - mover cada agregado a una función `interno.*()` `security definer` que devuelve una tabla, con `grant execute` a `authenticated`;
    - dejar la vista `security_invoker = true` como `select * from interno.f()`;
    - más código y más difícil de revisar; las columnas deben coincidir exactamente, y `create or replace view` lo exige.
  - **B (sin desviación):**
    - restringir solo `bitacora`, `lotes` y `lote_documentos`;
    - dejar `egresos`, `facturas` y notas legibles para consulta, y documentar que es intencional (lo admite el «Fix sugerido» del reporte).
    - No corrige el caso que cita QA (consulta lee egresos por API).
- **Decisión funcional asociada (también al Gate 1):**
  - Inicio muestra a consulta «Últimos movimientos», que son las 8 últimas entradas de `v_bitacora` (`src/views/InicioView.vue:80-86`), y un enlace a la bitácora, que consulta no puede abrir.
  - Con la bitácora restringida, esa tabla queda vacía.
  - **Propuesta:** ocultar la sección para quien no tenga `bitacora.ver`, y no pedir los movimientos en ese caso. Es coherente con `bitacora.ver = ROLES_SIN_CONSULTA`.
- **Grupo B de tablas (decisión del usuario, opcional):**
  - Tablas: `proveedores`, `categorias_gasto` y `servicio_alias`.
  - Solo las usan pantallas que consulta no ve (Egresos, Carga y Maestros), y ninguna vista de consulta las necesita en su detalle. Por eso se pueden restringir igual que el grupo A.
  - Este plan las deja **fuera** por defecto: son maestros de referencia, no son datos financieros y no los cita QA. Si el usuario las quiere dentro, se agregan al mismo bucle de políticas.

---

## Archivos a crear/modificar

### Chunk A1 — Migración 014 y bajada (SQL; un solo builder, secuencial)

- **`supabase/migrations/20261212120000_correcciones_qa.sql` — crear**
  - **Cabecera:** al estilo de la 013 con:
    - **Contenido:** QA-FUN-01, 02, 03 y 05.
    - **Gate 1:** la desviación de QA-FUN-03, con la opción aprobada.
    - **Reversible:** SÍ, con la bajada.
    - **Destructiva:** NO; no borra datos, solo funciones, vista y políticas.
    - **Dependencias:** 001 a 013.
    - **Despliegue:** sale junto con el front de este plan. Un front viejo contra la 014 funciona, solo que consulta ve vacío el bloque «Últimos movimientos».
  - **§1 Precondiciones:** abortar antes de escribir.
    - `CORRECCIONES_FECHAS_ANTERIORES`: existe alguna fila con `fecha < date '2025-01-01'` en `egresos`, `facturas`, `notas_credito` o `tickets`, incluidos anulados y rechazados. En `detail` va la tabla y la fecha mínima.
      - Producción: QA verificó que «no hay movimientos anteriores a 2025-01».
    - `CORRECCIONES_ALIAS_CRUZADOS`: existe un `cliente_alias` cuyo `alias_norm` es igual al `nombre_norm` de **otro** cliente. En `detail` va la lista.
      - Las dos direcciones de QA-FUN-02 son la misma relación vista desde dos escrituras distintas.
      - Producción: QA verificó «no hay alias cruzados».
  - **§2 QA-FUN-01 · Cota de fecha.**
    - **Helper nuevo:** `interno.fecha_inicio_sistema()`, `language sql immutable`, `set search_path = ''`, que devuelve `date '2025-01-01'`. Hacer `revoke all` de `public`, `anon` y `authenticated`.
      - Comentario: «Primer mes del sistema: inicio del histórico migrado de QuickBooks (`20261206200000_migracion.sql`, `p.mes >= date '2025-01-01'`)».
    - **De dónde sale la cota (análisis):**
      - `parametros.migrado_hasta` **no sirve**. Es el último mes migrado, una cota **superior* (en la fixture es `2026-09-01`, y `revertir_migracion` la deja en nulo).
      - `min(periodos.mes)` **no sirve sola**. En una base nueva no hay periodos, y los humos registran en meses pasados sin cerrar ninguno; además dependería de datos mutables.
      - La constante 2025-01 ya existe en la 008 (`migracion.sql:120`) y coincide con producción: primer periodo y primer movimiento en 2025-01.
    - **`public.registrar_egreso`:** `create or replace` con el texto **exacto** de la 013 (líneas 563-676) más tres cambios.
      1. Después de `FECHA_INVALIDA` y **antes** de `MES_CERRADO`: `if v_fecha < interno.fecha_inicio_sistema() then raise exception 'FECHA_ANTERIOR_A_SISTEMA' using errcode = 'P0001', detail = to_char(interno.fecha_inicio_sistema(), 'YYYY-MM');`.
      2. QA-FUN-05: proveedor y subcategoría se leen con `interno.a_id(...)`; ver §4.
      3. Ningún otro cambio. La guarda de rol queda igual, y `permisosVsSql` lo comprueba.
    - **`public.contabilizar_lote_facturas`:** `create or replace` con el texto exacto de la 013 (líneas 1356-1897) más dos cambios.
      1. En «4b. Fecha y mes», después de `CARGA_FECHA_INVALIDA`: `if v_fecha < interno.fecha_inicio_sistema() then raise exception 'CARGA_FECHA_ANTERIOR_A_SISTEMA' using errcode = 'P0001', detail = v_etq || '|' || to_char(interno.fecha_inicio_sistema(), 'YYYY-MM');`. Este `detail` sigue el formato `F:<num>|…` que ya interpreta `detalleError.ts`.
      2. QA-FUN-05; ver §4.
    - **`public.v_periodos`:** `create or replace view public.v_periodos with (security_invoker = …) as …` con el texto de `20261206170000_cierre.sql:104-137`. Ninguna migración posterior la recreó.
      - Único cambio: `(select min(e.mes) from public.egresos e where e.estado not in ('anulado', 'rechazado'))`.
      - **Mismas columnas, en el mismo orden y con los mismos tipos**, para que `create or replace` conserve los dependientes (`v_resultado_mes`, `v_estado_cierre`, `v_pendientes_inicio`, `cerrar_mes`, `contabilizar_lote_facturas`) y los permisos.
      - El valor de `security_invoker` lo define el Gate 1: `false` con A1, `true` con A2 o B.
      - **No** se suelta con `drop`, porque arrastraría todo el árbol de vistas.
    - **Efecto en datos:**
      - producción: `min(v_periodos.mes)` sigue siendo 2025-01 (es el primer periodo, y `least` incluye `periodos`);
      - la serie solo se acorta si el mes más antiguo venía de un egreso anulado o rechazado, que es justo el caso del bug.
  - **§3 QA-FUN-02 · Alias contra nombre de otro cliente.**
    - **`interno.validar_alias()`:** `create or replace` comparando `c.nombre_norm = interno.normalizar(new.alias)`; el resto queda igual que en la 013 (líneas 340-355). El trigger `cliente_alias_validar` no cambia.
    - **Caso inverso, función nueva:** `interno.validar_nombre_cliente()`, `language plpgsql`, `set search_path = ''`, sin definer, igual que `validar_alias`.
      - Si existe `cliente_alias ca` con `ca.alias_norm = interno.normalizar(new.nombre)` y `ca.cliente_id <> new.id`, lanza `raise exception 'CLIENTE_ES_ALIAS_DE_OTRO' using errcode = 'P0001', detail = 'El nombre coincide con un alias de otro cliente.'`.
      - `new.id` ya tiene valor en un BEFORE INSERT, porque el default se evalúa antes de los triggers.
      - Hacer `revoke all` de `public`, `anon` y `authenticated`.
    - **Trigger nuevo:** `create trigger clientes_validar_nombre before insert or update of nombre on public.clientes for each row execute function interno.validar_nombre_cliente();`.
    - **Uso actual verificado:**
      - `guardar_cliente` (013:383-472) inserta o actualiza `clientes` y después `cliente_alias`. Los errores P0001 de los triggers se propagan, porque el bloque solo atrapa `unique_violation`.
      - `contabilizar_lote_facturas` (013:1480-1497) inserta alias nuevos y confía en el trigger.
      - Ninguna de las dos necesita cambios por QA-FUN-02.
      - Un cliente puede tener como alias su propio nombre; eso se permite porque se excluye `cliente_id = id`.
  - **§4 QA-FUN-05 · Enteros en los ids.**
    - **Helper nuevo:** `interno.a_id(t text) returns bigint`, `language sql immutable`, `set search_path = ''`.
      - Devuelve `case when interno.a_numero(t) = trunc(interno.a_numero(t)) and interno.a_numero(t) between 1 and 999999999999999 then interno.a_numero(t)::bigint end`.
      - Hacer `revoke all` de `public`, `anon` y `authenticated`.
    - **`interno.leer_vinculo_egreso(jsonb, boolean)`:** `create or replace` con el texto de la 013 (líneas 489-554). `cliente_id`, `contrato_id` y `proyecto_id` pasan a leerse con `interno.a_id`.
      - Firma y tipo de retorno idénticos (`returns table (o_cliente_id, o_contrato_id, o_proyecto_id)`).
      - Volver a hacer el `revoke` de la 013 (líneas 557-559).
      - Efecto: `cliente_id: 1.5` da `VINCULO_SIN_CLIENTE`; `contrato_id: 1.5` sin proyecto da `VINCULO_SIN_REFERENCIA`.
    - **`registrar_egreso`:** `proveedor_id` y `subcategoria_id` pasan a `interno.a_id`. Efecto: con 1.5 da `PROVEEDOR_REQUERIDO` o `SUBCATEGORIA_NO_EXISTE`.
    - **`contabilizar_lote_facturas` (mismo patrón):**
      - `cliente_id` del alias (línea 1482), del documento (1610) y de la escritura (1767, hoy es un cast directo sin validar);
      - `contrato_id` y `proyecto_id` (1622-1625 y 1768-1771);
      - `factura_origen_num` (1654, 1663 y 1818), con su cota de 999999999 y un `trunc` equivalente;
      - `filas` y `rechazadas` (1453-1458), con `trunc`.
      - Ojo: en la carga, la referencia es opcional, así que hoy un `contrato_id` basura ya se lee como nulo. Con el cambio, un decimal se trata igual que la basura (factura sin referencia) en vez de redondear a otro contrato.
    - **Otros RPC con el patrón:** revisé `aprobar_egreso`, `rechazar_egreso`, `vincular_egreso`, `eliminar_egreso`, `anular_egreso`, `cerrar_mes`, `reabrir_mes`, `revertir_lote`, `eliminar_maestro` y `uso_maestro`.
      - Todos reciben `bigint` tipado o validan con regex `^[0-9]{1,18}$`. No tienen el problema.
      - Las apariciones en las migraciones 003, 004, 005, 009 y 010 son de funciones ya reemplazadas o borradas por la 013.
  - **§5 QA-FUN-03 · Lectura restringida para consulta.**
    - **Grupo A:** en un bucle `do $$ … foreach t in array[…]`, igual que la 013 §9.
      - Tablas: `bitacora`, `egresos`, `facturas`, `factura_lineas`, `notas_credito`, `nota_credito_lineas`, `lotes` y `lote_documentos`.
      - Para cada una: `drop policy <t>_leer` y `create policy <t>_leer on public.<t> for select to authenticated using ((select interno.tiene_algun_rol(array['admin', 'finanzas', 'operaciones', 'gerencia'])))`.
      - El `(select …)` hace que Postgres evalúe la función una sola vez por consulta y no una vez por fila; `egresos` tiene más de 2000 filas.
      - `tiene_algun_rol` ya exige `perfiles.activo`, así que reemplaza a `usuario_activo()`.
    - **Vistas agregadas (según la opción del Gate 1):**
      - Con A1: `alter view public.v_resultado_mes set (security_invoker = false)`, y lo mismo en `v_pendientes_inicio` y `v_reporte_clientes_mes`. `v_periodos` ya se recrea en §2 con `false`.
        - `v_resultado_mes` no tiene `where usuario_activo()` propio, pero hace `from public.v_periodos p`, que sí lo tiene. Un inactivo recibe 0 filas. Lo comprueba el humo.
      - Con A2: funciones `interno.*` security definer y vistas envoltorio.
    - **No cambian:**
      - `v_reporte_tecnicos_mes` y `v_tickets_listado`: leen `tickets`, `tecnicos`, `clientes`, `contratos` y `proyectos`, que siguen legibles.
      - `v_bitacora`, `v_egresos*`, `v_facturas*`, `v_notas_credito`, `v_documentos_quickbooks`, `v_lotes` y `v_lote_documentos`: siguen siendo invoker, y por eso quedan vacías para consulta.
    - **Grants:** no cambian. `anon` sigue sin `select` en las vistas.
  - **§6 Bitácora:** una entrada `interno.registrar('Correcciones QA', 'esquema', '20261212120000', …)` con `jsonb` `{items: ['QA-FUN-01', 'QA-FUN-02', 'QA-FUN-03', 'QA-FUN-05']}`, igual que la 013 §10. Es opcional pero recomendada.
- **`supabase/rollback/20261212120000_correcciones_qa.down.sql` — crear**
  - Cabecera: qué se pierde. Nada de datos; la entrada de bitácora queda, porque la bitácora no se puede modificar.
  - Pasos, en un solo `begin … commit`:
    1. Volver las políticas del grupo A a `using (interno.usuario_activo())`.
    2. Con A1, hacer `alter view … set (security_invoker = true)` en las 3 vistas.
    3. Recrear `v_periodos` con el texto **exacto** de la 006 (`security_invoker = true`, sin el filtro de estado).
    4. Recrear `registrar_egreso`, `contabilizar_lote_facturas`, `leer_vinculo_egreso` (con su `revoke`) y `validar_alias` con el texto **exacto** de la 013.
    5. `drop trigger clientes_validar_nombre`, y `drop function interno.validar_nombre_cliente()`, `interno.a_id(text)` y `interno.fecha_inicio_sistema()`.
  - El orden importa: primero las funciones que usan los helpers, después los helpers.

### Chunk A2 — Humo de la 014 (SQL; después de A1)

- **`supabase/tests/humo_correcciones_qa.sql` — crear**
  - Primera línea de la cabecera, exacta: `-- Prueba de la migración 014 (correcciones QA de la 013). Se ejecuta sobre base nueva con stub + 001 a 014`, seguida del uso (`psql -d <base> -f supabase/tests/humo_correcciones_qa.sql`).
  - Reutilizar las ayudas de `humo_roles_013.sql`: `pg_temp.hoy`, `mes`, `dia`, `uid`, `como`, `puerta`, la tabla `resultados` y un usuario por rol nuevo más uno inactivo.
  - Meses relativos a M0, como los demás humos.
  - Al final:
    1. Tomar una foto de `v_periodos`, `v_resultado_mes`, `v_estado_cierre` y `v_pendientes_inicio` (con un admin), y de las definiciones (`pg_get_functiondef`, `pg_get_viewdef`, `reloptions` y las políticas).
    2. Aplicar la bajada con `\i`.
    3. Comprobar que las definiciones vuelven a las de la 013 y que los datos de la foto no cambian (la semilla no tiene egresos anulados en el mes más antiguo).
    4. Reaplicar la 014 con `\i`.
  - Ver el plan de pruebas para los casos.

### Chunk B — Cota de fecha en el front (QA-FUN-01)

- **`src/dominio/periodos.ts` — modificar**
  - Exportar `FECHA_INICIO_SISTEMA = '2025-01-01'`, con un comentario que apunte a `interno.fecha_inicio_sistema()` de la 014.
  - Exportar `antesDelInicio(fecha: string): boolean`.
  - **De dónde sale la cota en el front:** de esta constante y no de `v_periodos`.
    - `v_periodos` arranca en el primer movimiento, que puede ser posterior a 2025-01 en bases nuevas, y el SQL no usa ese valor.
    - Una prueba lee el SQL con `?raw` para que las dos constantes no se desalineen.
- **`src/dominio/egreso.ts` — modificar `validarEgreso` (líneas 164-171)**
  - Nueva rama después de `!fechaValida` y antes de `mesCerrado`: `else if (antesDelInicio(form.fecha)) agregar('err', \`La fecha de pago es anterior al inicio del sistema (${nombreMes('2025-01')}).\`)`.
  - Usar `nombreMes(FECHA_INICIO_SISTEMA.slice(0, 7))`.
- **`src/dominio/carga/quickbooks/validacion.ts` — modificar (línea 193)**
  - Junto a «La fecha no puede ser futura» agregar `error('La fecha es anterior al inicio del sistema (Ene 2025)')`, construido con la constante. El documento queda en estado de error y no llega a la RPC.
- **`src/components/…/EgresoFormPanel.vue` — opcional**
  - Agregar `:min="FECHA_INICIO_SISTEMA"` en el input de fecha. No es necesario para cerrar el hallazgo.
- **Pruebas:**
  - `src/dominio/__tests__/egreso.bordes.spec.ts` (o `egreso.spec.ts`) — modificar.
  - `src/dominio/carga/__tests__/validacion.spec.ts` — modificar.
  - `src/dominio/__tests__/fechaInicioVsSql.spec.ts` — crear. Lee `20261212120000_correcciones_qa.sql?raw` y exige que el cuerpo de `interno.fecha_inicio_sistema` contenga `date '${FECHA_INICIO_SISTEMA}'`. Depende de que exista A1.

### Chunk C — Ediciones de maestros rechazadas por RLS (QA-FUN-04)

- **`src/servicios/escritura.ts` — crear**
  - `errorNegocio(codigo: string, detalle = '')`, que devuelve `{ code: 'P0001', message: codigo, details: detalle }`. Es la misma forma que espera `traducirError`.
  - `exigirFilas(data: unknown): void`, que lanza `errorNegocio('SIN_PERMISO')` si `data` no es un array o está vacío.
  - No hay precedente en `src/` de un error de negocio creado en el front (se buscó `P0001`/`SIN_PERMISO`). Este helper es el único lugar donde se hace.
- **Servicios: patrón** `const { data, error } = await supabase.from(t).update(…).eq(…).select('id'); if (error) throw error; exigirFilas(data)`.
  - `src/servicios/contratos.ts:45` — modificar.
  - `src/servicios/proyectos.ts:56` — modificar.
  - `src/servicios/tecnicos.ts:43` — modificar.
  - `src/servicios/parametros.ts:22-27` — modificar. La tabla tiene `id` (`.eq('id', 1)`).
  - `src/servicios/proveedores.ts:36` — modificar.
  - `src/servicios/servicios.ts:36` — modificar. La clave es `codigo`, así que se usa `.select('codigo')`.
  - `src/servicios/categorias.ts:43` — modificar.
- **`src/__tests__/apoyo/supabaseFalso.ts` — modificar**
  - Agregar `responderEscritura(tabla, data, error = null)`.
  - Cuando un constructor registró `insert` o `update`, responde según este orden:
    1. lo configurado con `responderEscritura(tabla)`, si existe;
    2. si no, la respuesta de lectura **solo si trae error**, para que las pruebas actuales de error sigan pasando;
    3. si no, `{ data: [{ id: 1 }], error: null }`, que simula 1 fila afectada.
  - Limpiar en `reiniciarSupabaseFalso`.
  - Sin esto, las pruebas que hoy responden la tabla con un objeto (`parametros`, `PARAMETROS` en `montarMaestros.ts:58`) fallarían, porque `exigirFilas` pide un array.
- **Pruebas:**
  - `src/servicios/__tests__/maestros.spec.ts` — modificar.
  - `src/servicios/__tests__/proveedores.spec.ts` — modificar.
  - `src/servicios/__tests__/escritura.spec.ts` — crear.

### Chunk D — Mensajes de error (QA-FUN-06 y códigos nuevos)

- **`src/dominio/errores.ts` — modificar `CodigoNegocio` y `MENSAJES_NEGOCIO`**
  - `PRECIO_NEGATIVO`: «Solo las facturas históricas admiten líneas con precio negativo.»
  - `BITACORA_INMUTABLE`: «La bitácora no se puede modificar ni borrar.»
  - `FECHA_ANTERIOR_A_SISTEMA`: «La fecha es anterior al inicio del sistema.» En `enriquecerMensaje` se agrega un `case` que, con detalle `YYYY-MM`, devuelve «La fecha es anterior al inicio del sistema (Ene 2025).».
  - `CARGA_FECHA_ANTERIOR_A_SISTEMA`: «Un documento tiene una fecha anterior al inicio del sistema.»
  - `CLIENTE_ES_ALIAS_DE_OTRO`: «El nombre coincide con un alias de otro cliente.»
- **`src/dominio/carga/detalleError.ts` — modificar**
  - Agregar `case 'CARGA_FECHA_ANTERIOR_A_SISTEMA'`: con `extra` `YYYY-MM`, devuelve «Factura 123: la fecha es anterior al inicio del sistema (Ene 2025).».
- **Pruebas:**
  - `src/dominio/__tests__/errores.spec.ts` — modificar.
  - La spec de `detalleError` (está dentro de `src/dominio/carga/__tests__/`; ubicar el archivo exacto) — modificar.

### Chunk E — Front de QA-FUN-03 y matriz contra el SQL (después de A1)

- **`src/views/InicioView.vue` — modificar**
  - Agregar `v-if="puede('bitacora.ver')"` a la sección `#ini-movimientos` (líneas 80-86).
  - Pasar `puede('bitacora.ver')` a `inicio.cargar(...)` en `onMounted`.
  - **Depende de la decisión del Gate 1.**
- **`src/stores/inicio.ts` — modificar**
  - `cargar(conMovimientos = true)`: si es `false`, no llama a `ultimosMovimientos()` y deja `movimientos = []`.
  - Mantener el `Promise.allSettled` y la semántica de errores.
- **`src/dominio/__tests__/permisosVsSql.spec.ts` — modificar**
  - Leer también `20261212120000_correcciones_qa.sql?raw`, construir `FUNCIONES` con 013 y luego 014, de modo que **la última definición gana**, y verificar que la guarda de `registrar_egreso` y de `contabilizar_lote_facturas` en la 014 sigue igual a la matriz.
  - Describe nuevo, «políticas de lectura (014)»:
    - para cada tabla del grupo A, la política `<t>_leer` existe en la 014;
    - `rolesEn(bloque)` es igual a `ordenados(ROLES_SIN_CONSULTA)` y a `MATRIZ_PERMISOS['bitacora.ver']`.
  - Actualizar el comentario de cabecera: «013 y 014».
- **`supabase/tests/humo_roles_013.sql` — NO se modifica**
  - Corre sobre 001 a 013; gate2 lo asigna por su cabecera.
  - Usa `fecha "2000-01-01"` en la fila de `registrar_egreso`. Sobre la 014 los roles permitidos darían `FECHA_ANTERIOR_A_SISTEMA` en vez de `MES_*`, y el humo lo seguiría contando como «permitido», pero no corre sobre la 014.
  - La matriz de lectura por rol se prueba en el humo nuevo.
- **Pruebas:**
  - `src/views/__tests__/InicioView.spec.ts` (o `InicioBordes.spec.ts`) — modificar.
  - `src/stores/__tests__/inicio.spec.ts` — modificar.

### Chunk F — Documentación (al final)

- **`documentacion/03-modelo-datos.md` — modificar**
  - Agregar la fila de la 014.
  - Explicar la nota de `v_periodos`: la serie excluye egresos anulados y rechazados.
  - Documentar los helpers nuevos, la regla de lectura por rol y las vistas que leen con los permisos del dueño (excepción aprobada en el Gate 1).
- **`documentacion/02-arquitectura.md` — modificar**
  - Registrar la excepción al patrón «todas las vistas son `security_invoker`», con la lista cerrada de las 4 vistas y la razón.
- **`documentacion/qa/reporte-qa-limpieza-alcance.md` — modificar**
  - Marcar `[x]` QA-FUN-01 a QA-FUN-06 con una referencia a la 014. Hacerlo solo después de que gate2 pase.

### Chunks paralelizables (sin solapar archivos)

| Ola | Chunk | Archivos | Depende de |
|---|---|---|---|
| 1 | A1 migración + bajada | `supabase/migrations/2026121212…`, `supabase/rollback/2026121212…` | — |
| 1 | C maestros | `src/servicios/escritura.ts`, 7 servicios, `supabaseFalso.ts`, specs de servicios | — |
| 1 | D mensajes | `errores.ts`, `detalleError.ts`, sus specs | — (los códigos están definidos en este plan) |
| 1 | B cota front | `periodos.ts`, `egreso.ts`, `carga/quickbooks/validacion.ts`, specs de dominio y egreso | `fechaInicioVsSql.spec.ts` necesita A1 |
| 2 | A2 humo | `supabase/tests/humo_correcciones_qa.sql` | A1 |
| 2 | E QA-FUN-03 front | `InicioView.vue`, `stores/inicio.ts`, `permisosVsSql.spec.ts`, specs de inicio | A1 y Gate 1 |
| 3 | F documentación | `documentacion/*` | todo |

- B, C y D no comparten archivos.
- `supabaseFalso.ts` es solo de C. Si B o E necesitan algo del falso, lo piden a C; no se espera que lo necesiten.

---

## Plan de pruebas

### QA-FUN-01 · Cota de fecha y `v_periodos`

**Humo SQL (`humo_correcciones_qa.sql`)**
- **Camino feliz:**
  - finanzas registra un egreso con fecha `2025-01-01` o en M1: OK;
  - la carga contabiliza una factura con fecha en M1: OK.
- **Borde:**
  - `registrar_egreso` con `1900-01-01` da `FECHA_ANTERIOR_A_SISTEMA` con `detail = '2025-01'`;
  - con `2024-12-31` da el mismo error (justo debajo de la cota);
  - con `2025-01-01` pasa la cota (justo en la cota).
- **Carga:** una factura `1900-01-01` en el lote da `CARGA_FECHA_ANTERIOR_A_SISTEMA` con `detail = 'F:<num>|2025-01'`, y no se crea el lote (0 filas nuevas en `lotes`).
- **Orden de errores:** una fecha inválida da `FECHA_INVALIDA` y no el error nuevo.
- **`v_periodos`:**
  - Se siembra (con `sifi.migracion`, por inserción directa como hacen los humos) un egreso **anulado** y otro **rechazado** en M8, sin otros movimientos antes de M2. `min(v_periodos.mes)` es M2, no M8.
  - `cerrar_mes(M2)` no responde `MES_ANTERIOR_ABIERTO`.
  - Un egreso **pendiente** o **aprobado** en M8 sí extiende la serie, porque el filtro solo excluye anulados y rechazados.
- **No regresión:**
  - las columnas de `v_periodos` (nombre, tipo y orden en `pg_attribute`) son iguales antes y después;
  - `v_resultado_mes`, `v_estado_cierre` y `v_pendientes_inicio` siguen existiendo, y un usuario inactivo ve 0 filas;
  - `select count(*) from v_periodos` y `min(mes)` dan lo mismo antes y después de la bajada con la semilla normal.
- **Precondición:**
  - en una transacción con `rollback`, se inserta un egreso de 2024 y se aplica la 014 con `\i`; aborta con `CORRECCIONES_FECHAS_ANTERIORES` y no deja nada (el helper `fecha_inicio_sistema` no existe);
  - en producción, antes del `db push`, el usuario corre solo lecturas: `select min(fecha)` de `egresos`, `facturas`, `notas_credito` y `tickets`. Todas deben ser ≥ 2025-01-01.

**Vitest**
- `validarEgreso`:
  - `fecha: '2024-12-31'` da el error «…anterior al inicio del sistema (Ene 2025).» y `errores = 1`;
  - `2025-01-01` no da ese error;
  - una fecha inválida sigue dando «Fecha de pago inválida.» y no el error nuevo.
- Carga QuickBooks: un documento con `01/15/2024` queda en estado de error con el texto nuevo; uno con `01/15/2025` no lo tiene.
- `fechaInicioVsSql.spec.ts`: la constante del front es igual a la del SQL de la 014.

### QA-FUN-02 · Alias y nombre de cliente

**Humo SQL**
- **Camino feliz:**
  - `guardar_cliente(null, {nombre: 'Cliente Tres'}, array['C3 Alias'])` funciona;
  - un alias igual al propio nombre del cliente se acepta.
- **Error, dirección alias:**
  - `guardar_cliente(<id de Cliente Dos>, {...}, array['Cliente Uno SA'])` da `ALIAS_ES_OTRO_CLIENTE`;
  - con variantes de mayúsculas, tildes y espacios (`'  cliente   UNO sa '`) da el mismo error.
- **Error, dirección inversa:**
  - Cliente Uno tiene el alias «Uno Corp».
  - `guardar_cliente(null, {nombre: 'Uno Corp'})` da `CLIENTE_ES_ALIAS_DE_OTRO`.
  - Renombrar Cliente Dos a «uno corp» da el mismo error.
  - Renombrar Cliente Uno a «Uno Corp», que es su propio alias, funciona.
- **Carga:** `contabilizar_lote_facturas` con `p_alias = {clientes: [{alias: 'Cliente Uno SA', cliente_id: 2}]}` da `ALIAS_ES_OTRO_CLIENTE` y no crea el lote.
- **Atomicidad:** después de cada rechazo, `cliente_alias` y `clientes` no cambian.
- **Precondición:** una base con un alias cruzado sembrado (en una transacción con `rollback`) aborta la 014 con `CORRECCIONES_ALIAS_CRUZADOS`.

**Vitest**
- `traducirError({code:'P0001', message:'CLIENTE_ES_ALIAS_DE_OTRO'})` devuelve el texto nuevo.

### QA-FUN-03 · Lectura por rol

**Humo SQL: matriz de lectura**
- Hay 5 roles y un inactivo. En cada tabla del grupo A se siembra al menos una fila: una factura con línea, una nota con línea, un lote con su documento, un egreso y la bitácora (que la semilla ya genera).
- Para cada tabla del grupo A:
  - admin, finanzas, operaciones y gerencia ven `count(*) > 0`;
  - consulta e inactivo ven `count(*) = 0`.
- **Consulta, en las vistas invoker de pantallas que no ve:** `v_bitacora`, `v_egresos_listado`, `v_facturas_listado`, `v_notas_credito`, `v_documentos_quickbooks`, `v_lotes` y `v_lote_documentos` devuelven 0 filas.
- **Consulta, en las pantallas permitidas (con A1), debe ver lo mismo que admin:**
  - `v_resultado_mes`: comparar fila a fila con `except` en las dos direcciones;
  - `v_pendientes_inicio` (la fila completa);
  - `v_reporte_clientes_mes`;
  - `v_periodos`;
  - `v_reporte_tecnicos_mes` y `v_tickets_listado` en número de filas. Excepción: `lote_codigo` es nulo para consulta; se documenta.
- **Inactivo:** `v_resultado_mes`, `v_pendientes_inicio`, `v_reporte_clientes_mes` y `v_periodos` le devuelven 0 filas.
- **Anon:** `select` en esas 4 vistas da `permission denied`.
- **Definiciones:**
  - `reloptions` de las 4 vistas contiene `security_invoker=false` con A1;
  - el resto de las vistas de `public` sigue con `security_invoker=true`; se listan y no debe aparecer ninguna nueva sin `security_invoker`.
- **Bajada:** consulta vuelve a ver las tablas del grupo A, que es el estado de la 013.

**Lista de qué ve consulta, antes y después**

| Objeto | Antes (013) | Después (014, A1) |
|---|---|---|
| Tablas `bitacora`, `egresos`, `facturas`, `factura_lineas`, `notas_credito`, `nota_credito_lineas`, `lotes`, `lote_documentos` | Todo | Nada |
| Tablas `perfiles`, `usuario_roles` (las propias), `parametros`, `periodos`, `lineas_servicio`, `servicios`, `clientes`, `cliente_alias`, `contratos`, `proyectos`, `tecnicos`, `tickets` | Todo | Todo, sin cambio (las usan Horas y Productividad) |
| Tablas `proveedores`, `categorias_gasto`, `servicio_alias` | Todo | Todo; restringirlas es una opción del grupo B en el Gate 1 |
| Inicio: tarjetas (`v_pendientes_inicio`) y KPI (`v_resultado_mes`) | Completos | Completos (vista con permisos del dueño) |
| Inicio: «Últimos movimientos» (`v_bitacora`) | 8 entradas | Sección oculta |
| Inicio: duplicados de clientes (`v_clientes_listado`) | Completo | Nombres y alias iguales; `facturas` y `facturado` en 0, que el Inicio no usa |
| Horas (`v_tickets_listado`, `v_contratos`, `v_proyectos`, `v_periodos`, `parametros`) | Completo | Igual, salvo «Origen»: el texto genérico de `ORIGEN_TICKET` en vez del código de lote. `v_proyectos` muestra `facturado` y egresos en 0, que Horas no muestra |
| Reportes › Productividad (`v_reporte_tecnicos_mes`, `v_reporte_clientes_mes`, `tecnicos`) | Completo | Completo |
| Por API: `v_estado_cierre` | Completo | Ingresos y utilidad completos; `pendientes` y `directos sin vínculo` en 0 (la pantalla Cierre no la ve) |
| Por API: `v_categorias`, `v_reporte_servicios_mes`, `v_reporte_contratos_mes`, `v_reporte_categorias_mes` | Completo | Parciales: solo la parte que sale de tickets. Las pantallas no son visibles para consulta |

**Vitest**
- InicioView con roles `['consulta']`:
  - no se renderiza `#ini-movimientos`;
  - no se pide `v_bitacora` (`pedidos('v_bitacora') === 0` o un espía de `ultimosMovimientos`);
  - las tarjetas y los KPI se siguen mostrando.
- Con `['gerencia']`, la sección se muestra igual que hoy.
- Store `inicio.cargar(false)`: `movimientos = []`, `estado = 'lista'`, sin error.
- `permisosVsSql.spec.ts`: las políticas `_leer` de la 014 usan exactamente `ROLES_SIN_CONSULTA`, y las guardas de las RPC recreadas en la 014 coinciden con la matriz.
- **Prueba de mutación manual:** si se quita `'gerencia'` de una política en la 014, la spec debe fallar.

### QA-FUN-04 · Ediciones de maestros

**Vitest (`maestros.spec.ts`, `proveedores.spec.ts` y `escritura.spec.ts`)**
- **Camino feliz:** para cada uno de los 7 servicios, `update` con `responderEscritura(t, [{id: 1}])` termina sin error, y `ultimaEscritura(t)` conserva el payload y los filtros de hoy.
- **Borde (0 filas):** `responderEscritura(t, [])` hace que la promesa se rechace con `{code: 'P0001', message: 'SIN_PERMISO'}`, y `traducirError` da «No tienes permiso para esta acción.».
- **Borde (null):** `data: null` da el mismo resultado.
- **Error real:** `responderEscritura(t, null, {code: '23505', …})` propaga el error original, no `SIN_PERMISO`.
- **Vista:** en una pantalla de maestros (por ejemplo, Parámetros o Contratos) con 0 filas se muestra el error y **no** el aviso «guardado».
- **Suite completa:** las pruebas de vistas que ya existen siguen pasando gracias al valor por defecto del falso (1 fila afectada).

### QA-FUN-05 · Ids enteros

**Humo SQL**
- **Camino feliz:**
  - `registrar_egreso` con `proveedor_id: 1`, `"1"` y `1.0` funciona (1.0 es entero);
  - `vincular_egreso` con `cliente_id: 1, contrato_id: 1` funciona.
- **Error:**
  - `proveedor_id: 1.5` da `PROVEEDOR_REQUERIDO` y **no** registra con el proveedor 2;
  - `subcategoria_id: 1.5` da `SUBCATEGORIA_NO_EXISTE`;
  - en `p_vinculo`, `cliente_id: 1.5` da `VINCULO_SIN_CLIENTE`;
  - `contrato_id: 1.5` sin proyecto da `VINCULO_SIN_REFERENCIA`.
- **Carga:**
  - `cliente_id: 1.5` da `CARGA_CLIENTE_INVALIDO` con `F:<num>|no_existe`;
  - `factura_origen_num: 3001.5` da `CARGA_FACTURA_ORIGEN_INVALIDA` o la toma como nula; documentar cuál, sin redondear a 3002;
  - `contrato_id: 1.5` crea la factura sin contrato y no la asocia al contrato 2.
- **Helper:** `interno.a_id` con los valores `'1'`, `'1.0'`, `'1.5'`, `'0'`, `'-1'`, `'abc'`, `null` y `'1e3'` da `1`, `1`, null, null, null, null, null y null (`a_numero` no acepta exponentes).

### QA-FUN-06 · Mensajes

**Vitest (`errores.spec.ts`)**
- `PRECIO_NEGATIVO`, `BITACORA_INMUTABLE`, `FECHA_ANTERIOR_A_SISTEMA` (con y sin detalle), `CARGA_FECHA_ANTERIOR_A_SISTEMA` (con `F:9001|2025-01` y con un detalle mal formado) y `CLIENTE_ES_ALIAS_DE_OTRO`: cada uno da su texto en español y nunca el código.
- **Invariante:** todo código `raise exception '<X>'` de la 014 que pueda llegar al front tiene entrada en `MENSAJES_NEGOCIO`. Los de precondición (`CORRECCIONES_*`) quedan excluidos. Se puede comprobar en `fechaInicioVsSql.spec.ts` o en una spec nueva que lea la 014 con `?raw`.

### Suite final (gate2)

- `npm run typecheck`, Vitest completo (hoy 2299 de 2299) y los 16 humos existentes más el nuevo:
  - cada humo corre en su rango;
  - el nuevo corre sobre 001 a 014;
  - `humo_roles_013` y `humo_limpieza_alcance` siguen en sus rangos.

---

## Información faltante o supuestos (para confirmar)

1. **Gate 1:** elegir A1, A2 o B para QA-FUN-03; confirmar si se oculta «Últimos movimientos» para consulta; y decidir si el grupo B (`proveedores`, `categorias_gasto`, `servicio_alias`) entra en la restricción.
2. **Cota fija 2025-01-01:** si el negocio prefiere una cota configurable (por ejemplo, una columna en `parametros`), eso cambia el modelo de datos y sería otra desviación. Este plan la descarta: no hay caso de uso y el histórico empieza en 2025-01.
3. **`parametros.migrado_hasta` en producción:** no lo leí. No afecta, porque no se usa como cota.
4. **Usuarios con rol consulta en producción:** según QA hay 1 usuario, con admin y finanzas. El cambio de QA-FUN-03 no afecta hoy a nadie en producción, pero conviene comprobarlo antes del `db push` con una consulta de solo lectura de `usuario_roles`.
5. **Ruta exacta de la spec de `detalleError` y de `EgresoFormPanel.vue`:** no la verifiqué; el builder la ubica.

## Sugerencias fuera de alcance (no van en este plan)

- La futura carga de horas de NinjaOne (que reemplaza a X4) debe aplicar la misma cota `interno.fecha_inicio_sistema()` a `tickets`. Si no, reabre QA-FUN-01 por otra vía.
- Las tarjetas de pendientes del Inicio enlazan a Egresos, que consulta no puede abrir. Conviene revisar los enlaces por rol.
- Las pruebas obsoletas que menciona QA (`borradores_n`, «Facturas en borrador», «Borrador» en `EtiquetaEstado.vue`).
- En la carga, un alias de cliente igual al nombre de otro cliente da el mensaje general `ALIAS_ES_OTRO_CLIENTE`, sin decir qué alias es. Se podría pasar a `CARGA_ALIAS_OTRO_CLIENTE` con `detail`.
