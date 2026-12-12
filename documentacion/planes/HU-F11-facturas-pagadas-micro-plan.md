# Micro-plan — F11 · Facturas pagadas en Facturación (colores, acción masiva y deshacer)

Fuentes: pedido textual del usuario (2026-12-12) y `documentacion/analisis-cobertura-especificacion.md`, F10, F11 y decisión N1.
Reglas acordadas para F11:
- la fecha de cobro es obligatoria;
- deshacer pide motivo;
- hay acción masiva y queda en bitácora;
- es la **única** edición permitida sobre una factura importada;
- una recarga del CSV de QuickBooks no la pisa;
- se permite aunque el mes de la factura esté cerrado;
- las notas de crédito no se cobran.

Migración nueva: **015** · `supabase/migrations/20261212180000_cobro_facturas.sql`. Va con su bajada y su humo. No se aplica a producción: el usuario corre `supabase db push`.

---

## Patrón arquitectónico detectado

**Base de datos (Supabase / Postgres 17)**
- Migraciones numeradas con cabecera:
  - contenido, Gate 1, «Reversible», «Destructiva», «Dependencias» y «Despliegue»;
  - cuerpo entre `begin … commit`, con `set local sifi.migracion = 'on'`;
  - precondiciones en un `do $$` que aborta con `raise exception 'CODIGO' using errcode = 'P0001'`;
  - al final, una entrada de bitácora de esquema (`interno.registrar('…', 'esquema', '<timestamp>', …)`), como en la 014 §7.
- Las tablas de movimientos (`facturas` incluida) **no tienen** `insert/update/delete` para `authenticated`. Se escriben solo por **RPC `security definer`** con:
  - `set search_path = ''`;
  - primero la guarda de rol: `if not interno.tiene_algun_rol(array['finanzas', 'admin']) then raise 'SIN_PERMISO'`;
  - después la lectura de entradas con `interno.a_fecha`, `interno.a_id` y `interno.a_numero`;
  - errores como código en `message` y datos en `detail`;
  - bitácora con `interno.registrar(accion, entidad, registro, detalle, datos)`.
- Lectura:
  - la RLS de `facturas` es del grupo A (014): solo la leen `admin`, `finanzas`, `operaciones` y `gerencia`;
  - las vistas nuevas o recreadas son `security_invoker = true`. La lista de vistas que leen como dueño está cerrada, y `humo_correcciones_qa` falla si aparece otra.
- Candado de mes cerrado:
  - el trigger `interno.exigir_mes_abierto()` está en `facturas`, `factura_lineas`, `egresos`, `tickets` y `notas_credito`. Su versión vigente es la de la **013** (`20261211120000_limpieza_alcance.sql` §7, línea ~304); la 014 no lo tocó;
  - **ya tiene un precedente de excepción por columnas** (D11): un `UPDATE` de `egresos` que solo cambia `cliente_id/contrato_id/proyecto_id` pasa aunque el mes esté cerrado. Compara `to_jsonb(new) - cols` con `to_jsonb(old) - cols`;
  - excluye `mes` y `codigo` porque las columnas generadas siguen en NULL dentro de un trigger BEFORE. En `facturas` las generadas son `mes` y `segmento`.
- Recarga de QuickBooks (`contabilizar_lote_facturas`, recreada en la 014):
  - al «actualizar» hace `update public.facturas set fecha, cliente_id, contrato_id, proyecto_id, desde, hasta, estado, origen, lote_id, emitida_en` con **lista explícita de columnas**, y además rechaza un mes cerrado (`CARGA_MES_CERRADO`);
  - `revertir_lote` (013) restaura «actualizadas» también con lista explícita y **borra** las «creadas».
  - Conclusión: con columnas nuevas de cobro, **ni la recarga ni la reversión de una actualización las pisan, sin tocar esas funciones**. El humo debe probarlo.
- Una función que cambia se recrea **completa** en la migración nueva con el texto vigente. La bajada restaura el texto anterior.
- `v_facturas` se creó con `f.*` (013). Si se agregan columnas a `facturas`, la vista **no** las ve, y `create or replace` no puede insertar columnas en medio. `v_facturas_listado` solo admite **columnas nuevas al final**.

**Front (Vue 3 + TS + Pinia + Vitest)**
- Capas:
  - `dominio/`: TS puro. Reglas, textos y `errores.ts`, que traduce códigos P0001;
  - `servicios/`: el único lugar con supabase-js. Hace `throw error` crudo;
  - `stores/`: Pinia, traduce con `traducirError`;
  - `views/`.
- Permisos de interfaz:
  - `dominio/permisos.ts` (`MATRIZ_PERMISOS`) y `usePermisos().puede(...)`;
  - `permisosVsSql.spec.ts` lee el SQL con `?raw` y obliga a que la matriz coincida con la guarda de cada RPC y con la tabla `reglas` de `humo_roles_013.sql`.
- Las acciones con motivo se hacen como **sección en línea dentro de una tarjeta**, no con un modal. Se usa `Campo` (`tipo="area"`/`"fecha"`), `validarMotivo` (mínimo 5) y los botones «Confirmar…»/«Cancelar». Ejemplo: `EgresoDetallePanel.vue`.
- `TablaDatos.vue`:
  - ya soporta `claseFila` (clases `rerr`, `rwarn` y `hl` en `app.css`) y ranuras `celda-<clave>`;
  - la primera columna **sin** ranura se vuelve el enlace que abre la fila;
  - no tiene selección múltiple.
- Etiquetas: `EtiquetaEstado.vue` elige el color por texto (listas VERDES, AMARILLOS y ROJOS) o por `tono` (`ink` = info celeste).
- La ruta `/facturacion` exige `ROLES_SIN_CONSULTA`. **`consulta` no abre Facturación** (ni lee `facturas` por RLS), así que «consulta solo ve colores» no aplica: no ve la pantalla.
- Colores disponibles en el DS (`itusa-ds.css`, que no se modifica, A16):
  - celeste tenue: `--color-bg-brand-subtle` (= `--cyan-100` #E5F6FD). Distinto del hover (`--color-bg-subtle` = cyan-50) y de `.hl`;
  - amarillo tenue: **no existe un amarillo puro**. El más cercano es `--color-status-pendiente-bg` (= `--estado-pendiente-100` #FCEFE0, ámbar/durazno muy tenue), que ya usa `.rwarn`. Ver la decisión D1.

## Desviación de arquitectura

- **¿Se necesita desviarse del patrón? NO.** Todo encaja en piezas existentes:
  - 3 columnas en `facturas`;
  - 2 RPC `security definer` con guarda de rol y bitácora;
  - una rama nueva en `exigir_mes_abierto`, calcada de la excepción D11 de egresos;
  - `v_facturas_listado` con columnas al final;
  - `claseFila` y ranuras de `TablaDatos`;
  - sección en línea con motivo.
- **Pero hay cambios estructurales que, por regla, pasan por GATE 1.** Ya están respaldados por la decisión N1 y por las reglas de F11; el orquestador decide si esa aprobación basta:
  1. **Modelo de datos:** `facturas` gana `cobrada_el`, `cobro_registrado_por` y `cobro_registrado_en`.
  2. **Excepción al candado de mes cerrado (A8)** para `facturas`: un `UPDATE` que solo cambia esas 3 columnas pasa en un mes cerrado. Es la segunda excepción por columnas (la primera es D11). No cambia montos, `_cierre` ni reportes del mes.
  3. **Fin de «facturas de solo lectura»:** el subtítulo y la arquitectura dicen que lo importado es de solo lectura. El cobro pasa a ser la única edición permitida. Hay que actualizar `03-modelo-datos.md` (sección de la 015) y el subtítulo de la vista.
- No se toca `contabilizar_lote_facturas`, `revertir_lote` ni `v_facturas`.

---

## Diseño SQL (migración 015)

### Columnas (en `public.facturas`)

| Columna | Tipo | Regla |
|---|---|---|
| `cobrada_el` | `date null` | Fecha de cobro. NULL = pendiente de pago |
| `cobro_registrado_por` | `uuid null references public.perfiles (id)` | Quién marcó |
| `cobro_registrado_en` | `timestamptz null` | Cuándo marcó |

- `check facturas_cobro_completo (num_nulls(cobrada_el, cobro_registrado_en) in (0, 2))`.
- `check facturas_cobro_desde_sistema (cobrada_el is null or cobrada_el >= date '2025-01-01')`. Va literal, igual que `interno.fecha_inicio_sistema()`.
- **No** poner en la tabla un check `cobrada_el >= fecha`: una recarga que mueva la fecha de la factura chocaría con un error de constraint poco claro. Esa regla vive en la RPC (ver el borde B6).
- Índice opcional, barato y útil para F10: `facturas_por_cobrar_idx on facturas (mes) where cobrada_el is null`.
- Precondición (§1): las 3 columnas no existen todavía. Así, reaplicar sin bajar aborta con `COBRO_YA_APLICADO`.

### Trigger de mes cerrado

`create or replace function interno.exigir_mes_abierto()` se recrea con el **texto completo de la 013** y una sola rama nueva, junto a la de egresos:

```sql
if tg_table_name = 'facturas' and tg_op = 'UPDATE'
   and (to_jsonb(new) - array['cobrada_el', 'cobro_registrado_por', 'cobro_registrado_en', 'mes', 'segmento'])
     = (to_jsonb(old) - array['cobrada_el', 'cobro_registrado_por', 'cobro_registrado_en', 'mes', 'segmento']) then
  return new;
end if;
```

- `mes` y `segmento` se excluyen porque son generadas: en un trigger BEFORE vienen NULL en `new`.
- `segmento` depende de `contrato_id/proyecto_id`, y esos **sí** se comparan: si cambian, el candado aplica.
- Cualquier otro cambio en un mes cerrado sigue dando `MES_CERRADO`.

### RPC

**1. `public.marcar_facturas_cobradas(p_ids bigint[], p_fecha text) returns integer`**. Devuelve cuántas marcó.
1. Guarda: `if not interno.tiene_algun_rol(array['finanzas', 'admin']) then raise 'SIN_PERMISO'`. Debe ser la **primera** sentencia `if not`: `permisosVsSql` lee esa guarda.
2. `p_ids` vacío o nulo → `COBRO_SIN_FACTURAS`. Más de 1000 ids distintos → `COBRO_DEMASIADAS` (detail = n). Los ids repetidos se deduplican.
3. Fecha:
   - `interno.a_fecha(p_fecha)`; si es nula → `FECHA_INVALIDA`;
   - `< interno.fecha_inicio_sistema()` → `FECHA_ANTERIOR_A_SISTEMA`;
   - `> interno.hoy()` → `FECHA_FUTURA`.
4. `select … from public.facturas where id = any(ids) order by id for update`. El orden fijo evita interbloqueos.
   - Algún id no existe → `FACTURA_NO_EXISTE` (detail = ids que faltan).
   - Alguna ya está cobrada → `FACTURA_YA_COBRADA` (detail = nums separados por coma). **Todo o nada.**
   - Alguna tiene `fecha > fecha de cobro` → `COBRO_ANTES_DE_FACTURA` (detail = nums).
5. `update public.facturas set cobrada_el = v_fecha, cobro_registrado_por = auth.uid(), cobro_registrado_en = now() where id = any(ids)`. El trigger deja pasar el cambio aunque el mes esté cerrado.
6. Bitácora: **una entrada por factura**, para que el historial de cada registro (`bitacora (entidad, registro)`) la muestre:
   - `interno.registrar('Marcar factura como pagada', 'facturas', 'Factura ' || num, 'Pagada el ' || fecha || case when n > 1 then ' · acción masiva (' || n || ' facturas)' end, jsonb_build_object('num', num, 'antes', jsonb_build_object('cobrada_el', null), 'despues', jsonb_build_object('cobrada_el', v_fecha), 'masiva', n))`.

**2. `public.quitar_cobro_facturas(p_ids bigint[], p_motivo text) returns integer`**
1. La misma guarda (finanzas o admin).
2. `btrim(p_motivo)` con menos de 5 caracteres → `MOTIVO_CORTO`, que ya existe y ya está traducido.
3. Valida ids vacíos o demasiados igual que la RPC 1 y aplica `for update` ordenado.
   - No existe → `FACTURA_NO_EXISTE`.
   - Alguna no está cobrada → `FACTURA_NO_COBRADA` (detail = nums). Todo o nada.
4. `update … set cobrada_el = null, cobro_registrado_por = null, cobro_registrado_en = null`.
5. Bitácora por factura:
   - `'Quitar pagada de factura'`, registro `'Factura ' || num`, detalle = motivo;
   - datos: `{num, antes: {cobrada_el, registrado_por}, despues: {cobrada_el: null}, motivo, masiva: n}`.
   - El motivo queda **solo en la bitácora**: no se agrega columna, igual que `revertir_lote`.

En las dos RPC:
- `revoke all … from public, anon; grant execute … to authenticated`, como las demás RPC públicas;
- no se bloquea `periodos`, porque el cobro no depende del estado del mes. Si `cerrar_mes` corre a la vez, su `share row exclusive` sobre `facturas` solo hace esperar;
- **notas de crédito:** las RPC solo reciben ids de `facturas`, y el listado de Facturación no muestra notas. No hay forma de cobrar una nota y no hace falta otra regla.

### Vista `v_facturas_listado`

`create or replace view … with (security_invoker = true)` copia el texto de la 013 y **agrega al final**:
- `fx.cobrada_el`;
- `(fx.cobrada_el is not null) as cobrada`;
- `fx.cobro_registrado_en`;
- `pr.nombre as cobro_registrado_por_nombre`.

Lo logra con `join public.facturas fx on fx.id = f.id` (v_facturas no expone las columnas nuevas) y `left join public.perfiles pr on pr.id = fx.cobro_registrado_por`.
- Al ser invoker, la RLS del grupo A sigue aplicando.
- No se toca `v_facturas`.

### Interacción con la recarga y la reversión (no se modifican)

| Caso | Qué pasa | Se prueba en el humo |
|---|---|---|
| Recarga «actualizar» de una factura pagada (mes abierto) | El `update` de la carga no nombra las columnas de cobro: `cobrada_el` se conserva. `lote_documentos.antes` guarda la cabecera con el cobro, sin efecto | ✅ |
| Recarga «omitir» (idéntica) | No escribe nada | ✅ |
| Revertir un lote que **actualizó** una factura pagada | `revertir_lote` restaura una lista explícita de columnas: el cobro se conserva | ✅ |
| Revertir un lote que **creó** una factura después pagada | La factura se borra y la marca se pierde; queda la entrada de bitácora del cobro. **Ver la decisión D3** | ✅ (documenta el comportamiento) |
| Mes cerrado | La recarga ya lo rechaza (`CARGA_MES_CERRADO`). Marcar o quitar el cobro sí se permite | ✅ |

### Bitácora de esquema

`interno.registrar('Cobro de facturas', 'esquema', '20261212180000', 'F11: marcar y quitar pagada en Facturación', …)`.

### Bajada `supabase/rollback/20261212180000_cobro_facturas.down.sql`

1. `drop function public.marcar_facturas_cobradas(bigint[], text), public.quitar_cobro_facturas(bigint[], text)`.
2. `drop view public.v_facturas_listado` y recrearla con el texto exacto de la 013, más su `revoke`/`grant` (013 líneas ~2581–2604). Hay que hacer `drop` porque `create or replace` no quita columnas. Antes, verificar que ninguna vista dependa de ella (hoy ninguna).
3. `create or replace interno.exigir_mes_abierto()` con el texto de la 013, sin la rama de facturas.
4. `drop index facturas_por_cobrar_idx`, quitar los dos checks y `alter table facturas drop column cobrada_el, cobro_registrado_por, cobro_registrado_en`.
5. **Destructiva:** pierde las marcas de cobro. Las entradas de bitácora quedan (son inmutables) y permiten reconstruirlas. Hay que declararlo en la cabecera de la migración y de la bajada.

---

## Diseño del front

### UX propuesta (mínima fricción)

- **Colores de fila** (todas las filas, todos los roles que abren Facturación):
  - pendiente de pago → clase `rporcobrar` (amarillo tenue);
  - pagada → clase `rpagada` (celeste tenue, `--color-bg-brand-subtle`).
- **El color no es la única señal:** columna nueva **«Pago»** con `EtiquetaEstado`:
  - «Pendiente de pago» (warning);
  - «Pagada» (`tono="ink"`, info celeste), con la fecha debajo (`sub`: «el 2026-12-10»).
- **Filtro F10 (barato, se incluye):** select «Pago: Todas / Pendientes de pago / Pagadas» en `BarraFiltros`, junto a Año. El resumen pasa a «120 facturas · 80 pendientes de pago · 40 pagadas».
- **Selección** (solo `finanzas` y `admin`):
  - primera columna `sel` sin etiqueta, con ranura `celda-sel`: un `itu-check` con `aria-label="Seleccionar factura 3884"` y `@click.stop`, para que no abra el detalle;
  - como `sel` tiene ranura, `num` sigue siendo el enlace;
  - encima de la tabla, botón «Seleccionar las N filtradas». Se desactiva si N > 1000 (el tope de la RPC);
  - **al cambiar Año, Búsqueda o Pago se limpia la selección**, para no actuar sobre filas ocultas.
- **Barra de acciones** (`app-acts`, visible con selección > 0): «N seleccionadas», «**Marcar como pagada (k)**», «**Quitar pagada (m)**» y «Limpiar selección».
  - k = seleccionadas pendientes y m = seleccionadas pagadas. Con una selección mixta, cada botón actúa **solo sobre su subconjunto** y lo dice («2 ya estaban pagadas y no cambian»). Un botón con 0 se desactiva.
- **Marcar como pagada** abre una sección en línea (tarjeta) con:
  - «Fecha de cobro», con `Campo tipo="fecha"`, **por defecto el hoy del servidor** (`parametros.hoy`) y `max` = hoy;
  - texto «Se marcarán k facturas como pagadas. Se permite aunque el mes esté cerrado; no cambia montos.»;
  - «Confirmar» / «Cancelar».
  - Validación en vivo: fecha vacía, futura o anterior a la fecha de alguna factura seleccionada. En ese caso lista los números, por ejemplo «La factura 3889 es del 2026-11-25».
- **Quitar pagada** abre una sección en línea con «Motivo» (`Campo tipo="area"`, `validarMotivo`, mínimo 5) y «Confirmar quitar pagada» / «Cancelar».
- Al confirmar:
  - aviso (`useAvisosStore`): «3 facturas marcadas como pagadas.» o «2 facturas vuelven a pendiente de pago.»;
  - recarga del listado (`store.cargar(true)`) y selección limpia;
  - si hay error, se muestra traducido en la tarjeta y la selección se conserva.
- **Detalle (`FacturaDetallePanel`):** etiqueta «Pagada»/«Pendiente de pago» junto a las existentes, y filas de atributo «Pago» («Pagada el X · por Nombre» o «Pendiente de pago»). Sin acciones en el panel, para mantener el alcance acotado.
- **gerencia y operaciones:** ven colores, columna «Pago», filtro y detalle. **No ven** checkboxes, «Seleccionar…» ni botones. **consulta:** no abre la ruta (sin cambio).
- Subtítulo nuevo: «Las facturas llegan por la carga de QuickBooks; solo se puede marcar si están pagadas.»

## Archivos a crear/modificar

**Chunk A · SQL (independiente)**
- `supabase/migrations/20261212180000_cobro_facturas.sql` — crear — cabecera (Gate 1, Reversible SÍ, **Destructiva: NO la migración; SÍ la bajada, por las marcas de cobro**, Dependencias 001–014). Contiene:
  - §1 precondiciones;
  - §2 columnas, checks e índice;
  - §3 `exigir_mes_abierto` recreada;
  - §4 las 2 RPC con revoke/grant;
  - §5 `v_facturas_listado`;
  - §6 bitácora de esquema.
- `supabase/rollback/20261212180000_cobro_facturas.down.sql` — crear — según «Bajada».
- `supabase/tests/humo_cobro_facturas.sql` — crear — cabecera «Se ejecuta sobre base nueva con stub + 001 a 015 (aplicadas)…». Usa las ayudas de `humo_correcciones_qa.sql` (`pg_temp.hace`, `pg_temp.espera`, `pg_temp.prueba`, meses relativos M0/M1…). Casos en el «Plan de pruebas».
- `supabase/tests/humo_roles_013.sql` — modificar:
  - agregar 2 filas a `reglas`:
    - `('factura.cobro', 'marcar_facturas_cobradas', $$select public.marcar_facturas_cobradas(array[1]::bigint[], '2026-01-01')$$, '{finanzas,admin}')`;
    - `('factura.cobro', 'quitar_cobro_facturas', $$select public.quitar_cobro_facturas(array[1]::bigint[], 'Motivo de prueba')$$, '{finanzas,admin}')`;
  - actualizar la cabecera a «001 a 015». Si no, R2 («toda función pública con regla de rol figura en reglas») falla sobre una base con la 015.
  - **Ojo:** desde ahora este humo ya no corre sobre una base a 013. Revisar si gate2 lo ejecuta por rango de cabecera.

**Chunk B · dominio y permisos (independiente de A, salvo el spec de permisos)**
- `src/dominio/permisos.ts` — modificar — nueva acción `'factura.cobro': ['finanzas', 'admin']` en `Accion` y en `MATRIZ_PERMISOS`.
- `src/dominio/factura.ts` — modificar:
  - agregar `cobrada_el: string | null` a `FacturaListada`;
  - `estadoCobro(f)` → `'pagada' | 'pendiente'`;
  - `ETIQUETA_COBRO = { pagada: 'Pagada', pendiente: 'Pendiente de pago' }`;
  - `claseFilaCobro(f)` → `'rpagada' | 'rporcobrar'`;
  - `FILTRO_COBRO` (`'todas' | 'pendientes' | 'pagadas'`);
  - extender `filtrarFacturas(filas, anio, busqueda, cobro = 'todas')`, compatible hacia atrás;
  - `totalesListado` suma `pendientes` y `pagadas` (n);
  - `dividirSeleccion(filas, ids)` → `{ marcables: FacturaListada[], quitables: FacturaListada[] }`;
  - `validarFechaCobro(fecha, hoy, facturas)` → `{ valido, error }`, con los textos «Elige la fecha de cobro», «La fecha de cobro no puede ser futura» y «La factura N es del AAAA-MM-DD: la fecha de cobro no puede ser anterior»;
  - `textoCobro(f)` → «Pagada el X» / «Pendiente de pago»;
  - `MAX_SELECCION_COBRO = 1000`.
- `src/dominio/errores.ts` — modificar — códigos y textos nuevos:
  - `COBRO_SIN_FACTURAS`: «Selecciona al menos una factura.»;
  - `COBRO_DEMASIADAS`: «Selecciona como máximo 1000 facturas por vez.»;
  - `FACTURA_NO_EXISTE`: «Una factura seleccionada ya no existe. Recarga la lista.»;
  - `FACTURA_YA_COBRADA`: «Alguna factura ya estaba pagada (N). Recarga la lista.», con el detalle;
  - `FACTURA_NO_COBRADA`;
  - `COBRO_ANTES_DE_FACTURA`.
  - Revisar si `FECHA_INVALIDA`, `FECHA_FUTURA` y `FECHA_ANTERIOR_A_SISTEMA` ya existen (los usa `registrar_egreso`) y reutilizarlos.
- `src/components/datos/EtiquetaEstado.vue` — modificar — agregar `'Pendiente de pago'` a AMARILLOS. «Pagada» se pinta con `tono="ink"` desde la vista; no se agrega a VERDES, para no chocar con la fila celeste.
- `src/styles/app.css` — modificar:
  - `.itu-table tr.rporcobrar td { background: var(--color-status-pendiente-bg); }`;
  - `.itu-table tr.rpagada td { background: var(--color-bg-brand-subtle); }`;
  - sus equivalentes en modo tarjetas, en el bloque móvil junto a las líneas ~277–279;
  - el hover existente (`tr.click:hover td`) sigue mandando, así que es aceptable.
  - **No se toca `itusa-ds.css`.**

**Chunk C · servicio y store (depende de B)**
- `src/servicios/facturas.ts` — modificar:
  - agregar a `FilaFactura`: `cobrada_el`, `cobrada`, `cobro_registrado_en` y `cobro_registrado_por_nombre`;
  - `marcarFacturasPagadas(ids: number[], fecha: string): Promise<number>` → `supabase.rpc('marcar_facturas_cobradas', { p_ids, p_fecha })`;
  - `quitarPagoFacturas(ids: number[], motivo: string): Promise<number>` → `rpc('quitar_cobro_facturas', { p_ids, p_motivo })`;
  - las dos hacen `throw error` crudo.
- `src/stores/facturacion.ts` — modificar:
  - `filtroCobro` (ref, `'todas'`) y `visibles` que lo aplica;
  - `seleccion` (ref de `Set<number>`), con `alternar(id)`, `seleccionarFiltradas()` y `limpiarSeleccion()`;
  - `watch` sobre `anio`, `busqueda` y `filtroCobro` → limpiar;
  - `seleccionadas` (computed sobre `visibles`) y `division` (`dividirSeleccion`);
  - `marcarPagadas(fecha)` y `quitarPagada(motivo)`: llaman al servicio con los ids del subconjunto, luego `cargar(true)` y limpiar. Si fallan, relanzan, porque la vista traduce, igual que en egresos.

**Chunk D · vista (depende de C)**
- `src/views/facturacion/AccionesCobro.vue` — crear:
  - barra de selección y las dos secciones en línea (fecha / motivo), con `Campo`, `validarFechaCobro`, `validarMotivo`, `usePermisos`, `useAvisosStore` y `traducirError`;
  - props: ninguna, usa el store; emite nada.
  - Se monta en `FacturacionView` encima de `TablaDatos`, solo si `puede('factura.cobro')`.
- `src/views/facturacion/FacturacionView.vue` — modificar:
  - columnas: `sel` (solo con permiso, ranura con checkbox) y `cobro` («Pago», ranura con `EtiquetaEstado` + `sub` fecha, orden por `cobrada_el`);
  - `:clase-fila="claseFilaCobro"`;
  - select «Pago» en `BarraFiltros`;
  - `pie` alineado con las columnas nuevas;
  - resumen con los conteos;
  - subtítulo nuevo.
- `src/views/facturacion/FacturaDetallePanel.vue` — modificar — etiqueta y atributo «Pago» (solo lectura).
- `documentacion/03-modelo-datos.md` — modificar — sección «Migración 015 · Cobro de facturas», con las columnas, las RPC, la excepción al trigger (junto a D11), la bajada destructiva y el comportamiento ante recarga y reversión.
- `documentacion/02-arquitectura.md` — modificar — una línea en A8 sobre las excepciones por columnas (D11 egresos y F11 cobro).

**Pruebas (cada chunk lleva las suyas)**
- A: `supabase/tests/humo_cobro_facturas.sql`, `humo_roles_013.sql`.
- B:
  - `src/dominio/__tests__/factura.spec.ts`;
  - `src/dominio/__tests__/permisosVsSql.spec.ts`: importar `sql015` con `?raw`, incluirlo en `FUNCIONES`, agregar `'factura.cobro': ['marcar_facturas_cobradas', 'quitar_cobro_facturas']` a `ACCION_A_RPC` y un bloque «la 015 no cambia guardas de RPC anteriores». Necesita el archivo de A.
  - `errores.spec.ts`, si cubre la tabla de códigos.
- C: `src/servicios/__tests__/facturas.spec.ts`, `src/stores/__tests__/facturacion.spec.ts`.
- D:
  - `src/__tests__/apoyo/montarFacturacion.ts`: fixtures sintéticos con `cobrada_el` (3884 pagada el 2026-11-28; 3870 pagada en mes cerrado; 3888 y 3889 pendientes) y `responderRpc` de las 2 RPC;
  - `src/views/__tests__/FacturacionView.spec.ts` (encabezados y subtítulo nuevos);
  - `FacturacionListadoReglas.spec.ts`;
  - nuevo `src/views/__tests__/FacturacionCobro.spec.ts`;
  - `FacturaDetallePanel.spec.ts`.

Paralelización: A y B (sin el spec de permisos) pueden ir a la vez. C va después de B y D después de C. `permisosVsSql.spec.ts` va después de A.

---

## Plan de pruebas

### Humo SQL (`humo_cobro_facturas.sql`, sobre 001–015)

Semilla sintética: 5 usuarios por rol y uno inactivo, 2 clientes y estas facturas:
- 4001 y 4002 en M1 (abierto);
- 4003 en M3 (se cierra con `cerrar_mes` como finanzas);
- 4004, creada por un lote de carga.

Más una nota de crédito sobre 4001.

- **Camino feliz:**
  - C1. finanzas marca [4001, 4002] con fecha = hoy → devuelve 2; las dos quedan con `cobrada_el`, `cobro_registrado_por` y `cobro_registrado_en`; hay 2 entradas «Marcar factura como pagada» con registro «Factura 4001/4002» y `masiva = 2`.
  - C2. admin quita el cobro de 4002 con motivo «Pago rechazado por el banco» → 4002 queda en NULL; la bitácora guarda el motivo y el `antes`.
  - C3. Mes cerrado: marcar 4003 (mes M3 cerrado) → OK, sin cambios en líneas ni en `v_resultado_mes`. Después quitarlo con motivo → OK.
  - C4. `v_facturas_listado` expone `cobrada_el`, `cobrada` y `cobro_registrado_por_nombre` al final; sigue siendo `security_invoker = true`.
- **Bordes y errores:**
  - B1. operaciones, gerencia, consulta e inactivo → `SIN_PERMISO` en las dos RPC, sin cambios en filas ni bitácora.
  - B2. `p_ids` vacío → `COBRO_SIN_FACTURAS`; 1001 ids → `COBRO_DEMASIADAS`; id inexistente → `FACTURA_NO_EXISTE`.
  - B3. Fecha `'abc'` → `FECHA_INVALIDA`; mañana → `FECHA_FUTURA`; `2024-12-31` → `FECHA_ANTERIOR_A_SISTEMA`.
  - B4. Marcar [4001 (ya pagada), 4002] → `FACTURA_YA_COBRADA` con detail «4001» y **4002 no cambia** (todo o nada).
  - B5. Quitar el cobro de una no pagada → `FACTURA_NO_COBRADA`; motivo «abc» → `MOTIVO_CORTO`.
  - B6. Fecha de cobro anterior a la fecha de la factura → `COBRO_ANTES_DE_FACTURA`.
  - B7. **El candado sigue intacto:** como dueño, `update facturas set fecha = …` o `contrato_id = …` sobre 4003 (mes cerrado) → `MES_CERRADO`. Un update que cambia `cobrada_el` **y** otra columna → `MES_CERRADO`.
  - B8. `authenticated` no puede hacer `update facturas set cobrada_el = …` directo (sin grant).
  - B9. Check: `cobrada_el` sin `cobro_registrado_en` → violación de `facturas_cobro_completo`.
  - B10. Ids repetidos `[4001, 4001]` → marca 1 y escribe 1 entrada de bitácora.
- **Recarga y reversión:**
  - R1. Marcar 4004 (de un lote, mes abierto) → `contabilizar_lote_facturas` con 4004 «actualizar» y líneas distintas → `cobrada_el` se conserva.
  - R2. Recarga idéntica → `CARGA_SIN_CAMBIOS`, y el cobro sigue igual.
  - R3. `revertir_lote` del lote de R1 (actualizó 4004) → 4004 vuelve a sus líneas y **conserva** `cobrada_el`.
  - R4. Revertir el lote que **creó** una factura pagada → la factura desaparece. La entrada de cobro sigue en la bitácora. Comportamiento documentado (D3).
  - R5. La nota de crédito no tiene columnas de cobro. Pasar el id de la nota como id de factura → `FACTURA_NO_EXISTE` (o marca otra factura si el id coincide: se usa un id que no exista en facturas).
- **Bajada:**
  - foto → bajada → las columnas, las RPC, el índice y los checks ya no existen;
  - `v_facturas_listado` tiene exactamente las columnas de la 013;
  - `exigir_mes_abierto` vuelve a la 013: actualizar `cobrada_el`… ya no existe, y un update cualquiera sobre 4003 → `MES_CERRADO`;
  - conteos de facturas, líneas y bitácora iguales (la bitácora crece solo si la bajada registra);
  - se reaplica la 015 → precondiciones OK y estructura igual a la foto;
  - reaplicar la 015 sin bajar → `COBRO_YA_APLICADO`.
- `humo_roles_013.sql` (ahora a 015): R1 con las 2 filas nuevas (2 × 5 roles) y R2 verde.
- Seguir corriendo `humo_correcciones_qa.sql` y `humo_carga_quickbooks.sql` sobre una base a 015, como regresión de la lista de vistas invoker y de la carga.

### Vitest

- `factura.spec.ts`:
  - `estadoCobro`, `claseFilaCobro` y `textoCobro`;
  - `filtrarFacturas` con cobro `todas`, `pendientes` y `pagadas`, combinado con año y búsqueda;
  - `totalesListado` con conteos;
  - `dividirSeleccion` con selección mixta;
  - `validarFechaCobro`: vacía, futura, igual a hoy, anterior a la fecha de una factura (lista el num) y válida.
- `permisosVsSql.spec.ts`:
  - `factura.cobro` = la guarda de las 2 RPC de la 015 = las filas del humo de roles;
  - la 015 no redefine las guardas de RPC anteriores.
- `facturas.spec.ts` (servicio): nombre de la RPC, parámetros `p_ids/p_fecha` y `p_ids/p_motivo`, y propagación del error.
- `facturacion.spec.ts` (store):
  - alternar y limpiar la selección;
  - cambiar el filtro limpia la selección;
  - `marcarPagadas` envía **solo** los ids pendientes de la selección, recarga y limpia;
  - si el servicio falla, la selección se conserva;
  - `seleccionarFiltradas` respeta el tope.
- `FacturacionCobro.spec.ts` (vista, con `montarFacturacion`):
  - colores: la fila de 3884 tiene `rpagada` y la de 3889 tiene `rporcobrar`, y cada una muestra el texto «Pagada» / «Pendiente de pago» (la señal no depende solo del color);
  - por rol: finanzas y admin ven los checkboxes y la barra; gerencia y operaciones ven los colores y la columna «Pago», pero **no** checkboxes ni «Marcar como pagada»;
  - clic en el checkbox **no** abre el detalle;
  - flujo marcar: seleccionar 3888 y 3889 → «Marcar como pagada (2)» → la fecha viene en `2026-12-05` (hoy del falso) → Confirmar → RPC llamada con `[3, 5]` y `'2026-12-05'` → aviso → recarga;
  - fecha futura o anterior a la factura deja «Confirmar» desactivado y muestra el texto;
  - selección mixta (3884 pagada + 3889 pendiente) → «Marcar como pagada (1)» y «Quitar pagada (1)»;
  - flujo quitar: motivo corto → «Mínimo 5 caracteres» y Confirmar desactivado; motivo válido → RPC con `p_motivo`;
  - mes cerrado: 3870 (mes cerrado, pagada) permite «Quitar pagada»;
  - error del servidor (`FACTURA_YA_COBRADA`) → texto traducido en la tarjeta.
- `FacturacionView.spec.ts` / `FacturacionListadoReglas.spec.ts`: actualizar encabezados (+ «Pago»), subtítulo y pie; filtro «Pago» combinado con año y búsqueda.
- `FacturaDetallePanel.spec.ts`: el atributo «Pago» muestra «Pagada el 2026-11-28 · por …» o «Pendiente de pago».

### Criterios de aceptación (pedido del usuario como escenarios)

- **Dado** que abro Facturación, **entonces** las facturas no pagadas se ven en amarillo tenue con la etiqueta «Pendiente de pago», y las pagadas en celeste tenue con «Pagada» y su fecha.
- **Dado** que soy Finanzas o Administrador y selecciono varias facturas pendientes, **cuando** presiono «Marcar como pagada», confirmo la fecha (hoy por defecto) y confirmo, **entonces** esas filas pasan a celeste con «Pagada» y queda una entrada en la bitácora por factura.
- **Dado** que selecciono facturas pagadas, **cuando** presiono «Quitar pagada» y escribo un motivo, **entonces** vuelven a amarillo con «Pendiente de pago» y el motivo queda en la bitácora.
- **Dado** que una factura es de un mes cerrado, **cuando** la marco o le quito la marca, **entonces** se permite y sus montos y el resultado del mes no cambian.
- **Dado** que recargo el CSV de QuickBooks con una factura pagada, **entonces** la marca de pagada se conserva.
- **Dado** que soy Gerencia u Operaciones, **entonces** veo los colores y el estado de pago, pero no puedo seleccionar ni marcar.

---

## Decisiones que requieren al usuario

- **D1 · Tono del «amarillo tenue».** El DS no tiene amarillo puro.
  - Recomendado: `--color-status-pendiente-bg` (#FCEFE0, ámbar muy tenue). Es del DS y ya es el «pendiente» del sistema.
  - Alternativa: un amarillo propio (p. ej. #FFF8DB) definido en `app.css`, fuera del DS.
- **D2 · Vocabulario.** Propuesta: en pantalla «Pagada» / «Pendiente de pago», con los botones «Marcar como pagada» / «Quitar pagada»; en base de datos y documentación técnica, «cobro» (como F10/F11). ¿Conforme?
- **D3 · Revertir un lote cuyas facturas creadas ya están pagadas.** Hoy la factura se borra y la marca se pierde (queda en la bitácora).
  - Recomendado: permitirlo sin tocar `revertir_lote`.
  - Alternativa: bloquear la reversión con `LOTE_CON_COBROS`. Exige recrear `interno.bloqueo_reversion_lote` y `revertir_lote`, y su texto en `errores.ts`.
- **D4 · Alcance.** ¿Se marcan todas las facturas (`carga`, `historico` y `sistema`) o solo las importadas por carga? Recomendado: todas, porque todas son «emitidas» de QuickBooks.
- **D5 · Una sola fecha de cobro por acción masiva**, con hoy por defecto. Una fecha anterior a la de alguna factura se rechaza en lugar de ajustarse.
- **D6 · Bajada destructiva:** pierde las marcas de cobro (recuperables desde la bitácora). ¿Aceptable?

## Fuera de alcance (sugerencias aparte)

- Las columnas de cobrado y por cobrar del reporte 1 (F10 en Reportes) y la antigüedad de saldos.
- Marcar o quitar desde el panel de detalle de una sola factura (hoy solo desde el listado).
- La selección en `TablaDatos` como capacidad genérica (encabezado «seleccionar página»), si otra pantalla la necesita.
