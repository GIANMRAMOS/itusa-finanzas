# Micro-plan — Catálogos de servicios y de egresos a tres niveles (migración 016)

> Autor: dev-planner · 2026-12-12
>
> Pedido: que «Servicios» y «Categorías de gasto» reflejen el maestro de **tres niveles** de los CSV internos
> `catalogo_servicios.csv` (Línea → Subservicio → Tipo; 56 filas) y `catalogo_egresos.csv`
> (Categoría → Subcategoría → Concepto; 305 filas), en BD y en UI, sin romper egresos ni facturas existentes.
> Incluye corregir el hallazgo **A1** (el regex del código de servicio rechaza `IN:NSu:LA`).
>
> **Leído:** 001 (tablas `lineas_servicio`, `servicios`, `categorias_gasto`, `interno.registrar`, trigger de mes cerrado,
> triggers de bitácora), 002 (semilla de `lineas_servicio`), 010 (patrón de maestro nuevo con RLS y bitácora),
> 013 (`v_egresos`, `v_egresos_listado`, `v_categorias`, `v_reporte_*`, políticas X9: escritura de maestros solo `admin`),
> 014 (`registrar_egreso` vigente, vistas con `security_invoker = false`), cabecera de 015 y de su humo,
> `03-modelo-datos.md` (D29, D43, H-EA1, H8), el micro-plan de migración de maestros (DP-2) y, del front:
> `dominio/servicio.ts`, `dominio/categoria.ts`, `servicios/servicios.ts`, `servicios/categorias.ts`, `ServiciosView.vue`,
> `CategoriasView.vue`, `SubcategoriaPanel.vue`, las líneas de categoría de `EgresoFormPanel.vue`,
> `dominio/carga/quickbooks/correspondencias.ts`, props de `TablaDatos.vue`, `dominio/reportes/servicio.ts` (claves).
>
> **No leído / no verificable:** el contenido real de producción (no se consulta). Se infiere de las migraciones que en
> producción hay: `categorias_gasto` cargada desde el Excel (modo «solo maestros», `unique(subcategoria)`, nombres como
> `Otros (Gastos de Proyectos)`), y posiblemente `servicios` `IN:NU:LA`/`IN:NU:LI` (D29) si se corrió la carga completa o
> los creó alguien a mano. **No leídos:** `ServicioPanel.vue` completo, los stores `stores/maestros/*.ts`,
> `EgresoDetallePanel.vue`, `dominio/egreso.ts` completo, `RLS de lectura` exacta de `servicios`/`categorias_gasto`
> (se asume `<tabla>_leer using (interno.usuario_activo())` como en 010). El builder los revisa al tocarlos.

---

## Patrón arquitectónico detectado

**BD (Supabase/Postgres):**
- Una migración por HU en `supabase/migrations/2026121xxxxxxx_<nombre>.sql`, numerada en cabecera («Migración 0NN»),
  con bloque de cabecera (Contenido, GATE 1, Reversible, Destructiva, Dependencias, Despliegue), `begin; … commit;`,
  `set local sifi.migracion = 'on'` (bitácora sin sesión = origen «Migración»), y **§1 Precondiciones** que abortan si ya
  se aplicó (`…_YA_APLICADO`). Bajada en `supabase/rollback/<mismo nombre>.down.sql`. Humo en
  `supabase/tests/humo_<nombre>.sql` con cabecera «Se ejecuta sobre base nueva con stub + 001 a 0NN» y `pg_temp.afirmar`.
- Maestros: tabla con `activo` (desactivar en vez de borrar, D43), `migrado`, RLS (`_leer` por `interno.usuario_activo()`,
  `_crear`/`_modificar` por `interno.tiene_rol('admin')` desde X9), grants por columna, trigger
  `interno.bitacora_maestro('<entidad>', '<columna clave>')`.
- Movimientos (egresos) solo se escriben por RPC `security definer` (`registrar_egreso`), con errores `P0001` en
  MAYÚSCULAS que el front traduce en `dominio/errores.ts`.
- Vistas `security_invoker = true`; se amplían con `create or replace view` **agregando columnas al final**.
- Funciones PL/pgSQL se recrean **completas** desde el texto de la última migración que las tocó (014 para
  `registrar_egreso`).
- Semillas de catálogos internos dentro de la migración con `on conflict … do update/do nothing` (precedente:
  `lineas_servicio` en 002).

**Front (Vue 3 + TS + Pinia):** capas `dominio/` (reglas puras, testeadas) → `servicios/` (Supabase) → `stores/maestros/`
→ `views/maestros/<X>View.vue` (listado `TablaDatos` + `BarraFiltros`) con panel hijo en ruta (`…Panel.vue`,
`PanelFormulario` + `Campo`), permiso `puede('maestros.editar')`. `TablaDatos` **no** tiene agrupación: la jerarquía se
muestra con una sección (`itu-card`) por nivel 1 y una tabla por sección.

**Qué se sigue aquí:** el mismo patrón. Niveles 1–2 como maestros nuevos con `codigo` natural (como `servicios.codigo` y
`lineas_servicio.codigo`, excepción H8 a la clave identity), la combinación válida como tabla puente, y
`categorias_gasto` se conserva como **la hoja que lleva naturaleza y grupo** (todas las vistas, el cierre y los reportes
siguen leyéndola igual).

---

## Desviación de arquitectura

- **¿Se necesita desviarse? SÍ — estructural. DISPARA GATE 1.**
- Qué cambia y por qué el modelo actual no sirve:
  1. **Servicios:** hoy el nivel 2 (subservicio) no existe como dato: es solo el segmento central del código, sin
     nombre. El CSV le da nombre («Network Support») y además usa un segmento de **3 caracteres con minúscula** (`NSu`)
     que el check `^[A-Z]{2}:[A-Z]{2}:(LA|LI|HW)$` rechaza (A1; D29 lo esquivó con `IN:NU`). Se agrega la tabla
     `subservicios` y se relaja el check.
  2. **Egresos:** hoy `categorias_gasto` tiene `unique(subcategoria)`: una subcategoría pertenece a **una sola**
     categoría. El CSV tiene la misma subcategoría (mismo `Sub ID`) bajo varias categorías (p. ej. SUB020
     «Compras hardware» en GAD, GPR y GPE) y, lógicamente, con **naturaleza distinta** (GPR directo, GAD general). Además
     no existe el nivel 3 (concepto). Se cambia la unicidad a la **combinación** y se agregan maestros de nivel 1, 2, 3 y
     la combinación subcategoría-concepto.
  3. `egresos` gana una columna opcional `concepto_codigo` (FK compuesta a la combinación válida).
- Afecta >1 módulo (maestros, egresos, carga de QuickBooks en el front, reportes de lectura) y cambia el modelo de
  datos. No introduce un patrón nuevo de arquitectura (son maestros + tabla puente, como `cliente_alias`/`servicio_alias`).
- Lo que **no** cambia: `egresos.subcategoria_id` sigue apuntando a `categorias_gasto.id`; `naturaleza`/`grupo` siguen
  en `categorias_gasto`; `servicios.codigo` sigue siendo la PK y lo siguen referenciando contratos, líneas de factura,
  notas de crédito, tickets y alias; columnas de `v_egresos`, `v_categorias`, `v_reporte_categorias_mes` y
  `v_reporte_servicios_mes` se conservan (solo se agregan al final).

---

## Decisiones que necesitan al usuario (GATE 1)

| # | Decisión | Opciones | Recomendación |
|---|---|---|---|
| **DC-1** | `IN:NU:LA` / `IN:NU:LI` que existan en producción (D29) | **A)** «Renombrar» a `IN:NSu:*` reapuntando contratos, líneas de factura, notas, tickets y alias (toca meses cerrados: lo bloquea el candado A8 y cambia reportes cerrados). **B)** Crear `IN:NSu:*` nuevos; si `IN:NU:*` **no tiene ningún uso** se borra; si tiene uso, queda **inactivo** como histórico, con nota «Reemplazado por IN:NSu:LA (016)» y subservicio `IN/NU` «Network Support (código histórico)». | **B.** No toca meses cerrados y es reversible. Efecto: en el reporte por servicio, Network Support puede salir en dos códigos (histórico y nuevo); por línea no cambia nada. |
| **DC-2** | Naturaleza y grupo de las combinaciones **nuevas** (las que no existen hoy) | Tabla por categoría de abajo, o que el usuario la entregue | La tabla de abajo; se puede reclasificar luego desde la app (D6, solo meses abiertos). |
| **DC-3** | Filas de BD que **no** están en el CSV (subcategorías y servicios) | Borrar / inactivar / dejar igual | **Inactivar, nunca borrar** (D43). Siguen visibles y los egresos/facturas históricos intactos. La migración lista cuáles en `raise notice` y en `datos` de la bitácora. Ojo: una subcategoría inactiva rechaza egresos nuevos (`SUBCATEGORIA_INACTIVA`), que es el efecto buscado. |
| **DC-4** | ¿El concepto (nivel 3) es obligatorio al registrar un egreso? | Opcional / obligatorio si la subcategoría tiene conceptos | **Opcional** (ajuste mínimo; muchos conceptos repiten al proveedor, p. ej. Amazon, Dell). El histórico queda sin concepto. |
| **DC-5** | Nombre de los servicios que ya existen | Conservar / pisar con el del CSV | **Conservar** (DP-2). El CSV no trae nombre comercial; solo se rellena en los **nuevos**: `<SubCategoria> · <Mano de obra|Licencias|Hardware>`, unidad `Hora` (LA), `Licencia` (LI), `Unidad` (HW), precio nulo. |

**DC-2 — naturaleza/grupo propuestos para combinaciones nuevas** (las existentes conservan lo suyo):

| Categoría (Cat ID) | Naturaleza | Grupo (solo directo) |
|---|---|---|
| Gastos de Proyectos (GPR) | `directo` | SUB020 Compras hardware y SUB023 Envios Hardware → `hardware_materiales`; SUB006 Licencias empresa y SUB021 Licencias proyectos → `licencias`; SUB022 Pago a Tecnicos → `tecnicos_subcontratistas`; resto (Bank account, Campañas, Comisión a Terceros, Consultoría, Movilidad, Otros, TRAN FEE, Viáticos) → `otros_directos` |
| Pagos a Terceros (PAT) | `directo` | `tecnicos_subcontratistas` |
| Gastos Administrativos (GAD), de Marketing (GMK), de Planilla (GPL), de Representación (GRP) | `general` | — |
| Gastos Financieros (GFN), Personales (GPE), Préstamos Otorgados (PAO), Taxes (TAX) | `no_operativo` | — |

---

## Diseño de datos (migración 016)

Archivo: `supabase/migrations/20261212190000_catalogos_tres_niveles.sql` (Migración 016; dependencias 001 a 015).

### §1 Precondiciones (no escribe nada antes)
- `CATALOGOS_YA_APLICADO` si existe `public.subservicios`.
- Abortar si hay códigos de servicio que, con mayúsculas, chocarían con uno del CSV (`upper(codigo)` igual y texto
  distinto, p. ej. un `IN:NSU:LA` creado a mano) → `CATALOGO_CODIGO_AMBIGUO` con `detail` de la lista.

### §2 Servicios: nivel 2 y A1
```sql
create table public.subservicios (
  linea   char(2) not null references public.lineas_servicio (codigo),
  codigo  text    not null check (codigo ~ '^[A-Z][A-Za-z]{1,2}$'),
  nombre  text    not null check (length(btrim(nombre)) > 0),
  activo  boolean not null default true,
  primary key (linea, codigo)
);
create unique index subservicios_codigo_ci on public.subservicios (linea, upper(codigo));
-- RLS: subservicios_leer (usuario_activo), _crear/_modificar (tiene_rol('admin')); sin delete.
-- grants: select; insert (linea, codigo, nombre); update (nombre, activo). Trigger bitacora_maestro('subservicio', 'codigo').

alter table public.servicios drop constraint servicios_codigo_check;           -- nombre autogenerado en 001; el builder lo confirma con \d
alter table public.servicios add constraint servicios_codigo_formato
  check (codigo ~ '^[A-Z]{2}:[A-Z][A-Za-z]{1,2}:(LA|LI|HW)$');                -- A1
alter table public.servicios add column subservicio text
  generated always as (split_part(codigo, ':', 2)) stored;
create unique index servicios_codigo_ci on public.servicios (upper(codigo));   -- evita IN:NSu:LA e IN:NSU:LA a la vez
```
Orden de carga (todo idempotente):
1. `insert into subservicios` las 27 parejas del CSV (`on conflict (linea, codigo) do update set nombre = excluded.nombre`
   — es maestro interno nuevo, el CSV manda).
2. Parejas `(linea, subservicio)` de servicios existentes que no estén en el CSV (p. ej. `IN/NU`, `MI/ST`):
   `insert … select distinct …, nombre = 'Subservicio ' || codigo` (para `IN/NU`: «Network Support (código histórico)»),
   `on conflict do nothing`.
3. Recién ahora: `alter table servicios add constraint servicios_subservicio_fk foreign key (linea, subservicio)
   references subservicios (linea, codigo)` (`linea` es `char(2)` en ambas).
4. `insert into servicios (codigo, nombre, unidad, notas)` las 56 filas del CSV con `on conflict (codigo) do nothing`
   (DC-5). Notas de los nuevos: `'Catálogo 016'`. `migrado` = false.
5. DC-1 (opción B): si `IN:NU:LA`/`LI` existe y `uso = 0` en contratos, factura_lineas, líneas de notas de crédito
   (tabla de 012, línea 99), tickets → `delete` (cae `servicio_alias` por cascade); si tiene uso → `activo = false` y
   `notas = coalesce(notas || ' · ', '') || 'Reemplazado por IN:NSu:LA (016)'`.
6. DC-3: los demás servicios fuera del CSV → `activo = false` (no se borran).
7. Registro de lo hecho para la bajada: `interno.catalogo_016_cambios (tabla text, clave text, accion text
   ('alta'|'inactivado'|'borrado'), antes jsonb)`; sin grants a `anon`/`authenticated`.

### §3 Egresos: niveles 1, 2 y 3
```sql
create table public.gasto_categorias (       -- nivel 1 (Cat ID)
  codigo text primary key check (codigo ~ '^[A-Z][A-Z0-9]{2}$'),   -- GAD, GMK… ; legado: L01, L02…
  nombre text not null check (length(btrim(nombre)) > 0),
  nombre_norm text generated always as (interno.normalizar(nombre)) stored unique,
  activo boolean not null default true
);
create table public.gasto_subcategorias (    -- nivel 2 (Sub ID); una subcategoría vive bajo varias categorías
  codigo text primary key check (codigo ~ '^(SUB\d{3,}|L\d{3,})$'), -- SUB001… ; legado: L001…
  nombre text not null check (length(btrim(nombre)) > 0),
  nombre_norm text generated always as (interno.normalizar(nombre)) stored unique,
  activo boolean not null default true
);
create table public.gasto_conceptos (        -- nivel 3 (Subsub ID); un concepto vive bajo varias subcategorías
  codigo text primary key check (codigo ~ '^C\d{3,}$'),
  nombre text not null check (length(btrim(nombre)) > 0),
  activo boolean not null default true
);                                           -- sin unique de nombre: el builder verifica en el CSV y lo agrega solo si no hay repetidos

alter table public.categorias_gasto
  add column categoria_codigo    text references public.gasto_categorias (codigo),
  add column subcategoria_codigo text references public.gasto_subcategorias (codigo);
-- tras el relleno: set not null en ambas
alter table public.categorias_gasto drop constraint categorias_gasto_subcategoria_key;   -- unique(subcategoria) de 001
alter table public.categorias_gasto add constraint categorias_gasto_combinacion_unica
  unique (categoria_codigo, subcategoria_codigo);

create table public.categoria_gasto_conceptos (   -- combinación válida (fila del CSV)
  categoria_gasto_id bigint not null references public.categorias_gasto (id) on delete cascade,
  concepto_codigo    text   not null references public.gasto_conceptos (codigo),
  activo             boolean not null default true,
  primary key (categoria_gasto_id, concepto_codigo)
);

alter table public.egresos add column concepto_codigo text;
alter table public.egresos add constraint egresos_concepto_fk
  foreign key (subcategoria_id, concepto_codigo)
  references public.categoria_gasto_conceptos (categoria_gasto_id, concepto_codigo);   -- MATCH SIMPLE: nulo no se valida
create index egresos_concepto_idx on public.egresos (concepto_codigo) where concepto_codigo is not null;
```
- **Textos sincronizados:** `categorias_gasto.categoria` y `.subcategoria` se conservan (los usan `v_egresos`, las vistas
  de 014 expandidas, `registrar_egreso`, reportes y el front) como **copia** del nombre del maestro:
  - Trigger `before insert or update` en `categorias_gasto` (`interno.sincronizar_categoria_gasto`): si los códigos
    vienen nulos los resuelve por `nombre_norm` (compatibilidad con un front viejo; si no encuentra →
    `CATEGORIA_NO_EXISTE` / `SUBCATEGORIA_MAESTRO_NO_EXISTE`); luego pisa los textos con el nombre del maestro.
  - Trigger `after update of nombre` en `gasto_categorias` y `gasto_subcategorias` que actualiza los textos de
    `categorias_gasto` (dispara su bitácora «Modificar subcategoría»; aceptable).
- RLS/grants/bitácora de las 4 tablas nuevas: igual que 010 con escritura `admin`; sin `delete` (se desactivan), salvo
  `categoria_gasto_conceptos` que admite `delete` por `admin` (la FK de egresos lo impide si hay uso; el front muestra
  `FK_EN_USO` traducido). Entidades de bitácora: «categoría de gasto», «subcategoría de gasto», «concepto»,
  «concepto de subcategoría».

Orden de carga (idempotente):
1. `gasto_categorias` ← 10 filas del CSV, `on conflict (codigo) do update set nombre`.
2. `gasto_subcategorias` ← 44 Sub ID, ídem. `gasto_conceptos` ← C-ids distintos, ídem.
3. **Reconciliación de lo existente** (antes de crear combinaciones):
   - Categorías existentes cuyo nombre normalizado no esté en el CSV → alta en `gasto_categorias` con código `L01…`.
   - Subcategorías existentes cuyo nombre no esté en el CSV → alta en `gasto_subcategorias` con `L001…`.
   - Relleno de `categoria_codigo`/`subcategoria_codigo` en todas las filas por nombre normalizado; luego `set not null`.
4. Combinaciones del CSV (63 parejas categoría-subcategoría): `insert into categorias_gasto (categoria_codigo,
   subcategoria_codigo, naturaleza, grupo)` con la tabla DC-2, `on conflict on constraint
   categorias_gasto_combinacion_unica do nothing` (**no** pisa naturaleza/grupo/activo de las existentes, DP-2).
5. `categoria_gasto_conceptos` ← las 305 filas (dedup), `on conflict do nothing`.
6. DC-3: filas de `categorias_gasto` cuya pareja de códigos no está en el CSV → `activo = false`.
7. Todo lo dado de alta, inactivado o borrado va a `interno.catalogo_016_cambios`.

### §4 RPC y vistas
- `public.registrar_egreso`: recrear **completo** desde 014 + leer `p_datos ->> 'concepto_codigo'` (opcional). Si viene:
  debe existir en `categoria_gasto_conceptos` para `v_cat.id` → si no, `CONCEPTO_NO_VALIDO`; si la combinación o el
  concepto están inactivos → `CONCEPTO_INACTIVO`. Se inserta en `egresos.concepto_codigo`; `datos` de bitácora suma
  `concepto_codigo`. Misma firma (no cambia el grant).
- `v_egresos`: `create or replace` agregando `e.concepto_codigo` **al final**.
- `v_egresos_listado`: agregar al final `v.concepto_codigo, gc.nombre as concepto` (`left join gasto_conceptos gc`).
- `v_categorias`: agregar al final `cg.categoria_codigo, cg.subcategoria_codigo, conceptos_n` (conceptos activos de la
  combinación; subconsulta para no alterar el `group by`).
- **Sin cambios:** `v_reporte_categorias_mes` (ya agrupa por categoría + subcategoría: dos filas con el mismo nombre de
  subcategoría bajo categorías distintas salen separadas, que es lo correcto), `v_reporte_servicios_mes` (`left(codigo,2)`
  sigue valiendo), vistas de 014 con `security_invoker = false`, `interno.exigir_mes_abierto` (cambiar `concepto_codigo`
  en mes cerrado queda bloqueado como cualquier clasificación), `eliminar_maestro`/`uso_maestro` (borrar una
  subcategoría arrastra sus combinaciones por cascade; con egresos ya se impide).
- Bitácora resumen: `interno.registrar('Cargar catálogos de tres niveles', 'migracion', '016', <texto>, <jsonb con
  conteos de altas, inactivados, borrados y la lista de inactivados>)`.

### §5 Bajada `supabase/rollback/20261212190000_catalogos_tres_niveles.down.sql`
- Precondición: abortar con `ROLLBACK_016_CON_USO` si alguna fila **dada de alta por la 016** (según
  `catalogo_016_cambios`) tiene uso: `categorias_gasto` con egresos, `servicios` con referencias (en especial los `NSu`,
  que violarían el check viejo). Con uso, la bajada exige limpiar a mano: es **destructiva** para `egresos.concepto_codigo`.
- Pasos: recrear `registrar_egreso` (texto de 014), `v_egresos_listado`/`v_categorias`/`v_egresos` con su definición de
  013 (las dos primeras dependen de la tercera: drop en orden inverso y recrear con sus grants), quitar FK/columna
  `egresos.concepto_codigo`, borrar altas de `categorias_gasto` y `servicios` registradas, restaurar `activo`/`notas`
  inactivados y reinsertar los `IN:NU:*` borrados (desde `antes`), quitar triggers, columnas de código, tablas nuevas,
  restaurar `unique(subcategoria)` y el check viejo de servicios, quitar `subservicio` e índices. La bitácora queda.

---

## Archivos a crear/modificar

### Chunk A — BD (independiente del front; va primero)
- `supabase/migrations/20261212190000_catalogos_tres_niveles.sql` — crear — §1–§4 con los datos de los dos CSV embebidos
  como `values` (son maestros internos). Generar los `values` con un script **fuera del repo** (scratchpad) leyendo el CSV
  en UTF-8; respetar tildes y mayúsculas tal cual (`préstamo intercompany`, `Xoom=Perú`).
- `supabase/rollback/20261212190000_catalogos_tres_niveles.down.sql` — crear — §5.
- `supabase/tests/humo_catalogos_tres_niveles.sql` — crear — «Se ejecuta sobre base nueva con stub + 001 a 016».
- `documentacion/03-modelo-datos.md` — modificar — sección de la 016, D-nuevas (DC-1..DC-5), actualizar la fila de H8 y el
  check de código (línea 87), y anotar que D29 queda superada.

### Chunk B — Front servicios (solo depende del contrato de BD)
- `src/dominio/servicio.ts` — modificar — `REGEX_CODIGO = /^([A-Z]{2}):([A-Z][A-Za-z]{1,2}):(LA|LI|HW)$/`;
  `normalizarCodigo` pone en mayúsculas solo línea y tipo y conserva el segmento central (trim); duplicados
  comparando en mayúsculas; `componerCodigo(linea, sub, tipo)`; `deducirLineaTipo` suma el nombre del subservicio si se
  le pasa la lista; `validarSubservicio` (código `^[A-Z][A-Za-z]{1,2}$`, nombre ≥ 2, único por línea sin distinguir
  mayúsculas); `agruparPorLinea(filas, subservicios)` para el listado.
- `src/dominio/carga/quickbooks/correspondencias.ts` — modificar — `porCodigo` compara `s.codigo.toUpperCase() ===
  texto.toUpperCase()` (hoy `IN:NSu:LA` nunca casaría) y `REGEX_CODIGO.test` sobre el texto con `normalizarCodigo`.
- `src/servicios/servicios.ts` — modificar — `FilaServicio.subservicio`; `listarSubservicios`, `crearSubservicio`,
  `actualizarSubservicio` (tabla `subservicios`).
- `src/stores/maestros/servicios.ts` — modificar — cargar subservicios junto a servicios; `visibles` agrupados.
- `src/views/maestros/ServiciosView.vue` — modificar — una sección por línea (nivel 1, título «IT Networking Services
  (IN)») y dentro una tabla ordenada por subservicio → tipo con columnas Subservicio («Network Support · NSu»), Tipo,
  Código, Nombre, Unidad, Precio, Estado. El chip de línea muestra solo esa sección; la búsqueda filtra en todas y oculta
  secciones vacías. Subtítulo: «LÍNEA:SUBSERVICIO:TIPO».
- `src/views/maestros/servicios/ServicioPanel.vue` — modificar — en alta, el código se **compone** con tres selects:
  Línea, Subservicio (de esa línea + «Nuevo subservicio…» con Código y Nombre) y Tipo; muestra el código resultante en
  lectura. En edición el código sigue sin editarse. Guardar: si hay subservicio nuevo, `crearSubservicio` y luego
  `crearServicio`.
- `src/views/maestros/servicios/SubservicioPanel.vue` — crear — editar nombre y estado de un subservicio (ruta
  `servicios-subservicio`, params `linea`, `codigo`); enlace desde el encabezado de cada grupo.
- `src/router/rutas.ts` — modificar — rutas `servicios-subservicio` (permiso `maestros.editar` para editar; lectura para
  todos como los demás paneles) y las de categorías del chunk C.

### Chunk C — Front categorías y egresos
- `src/dominio/categoria.ts` — modificar — `FormSubcategoria` pasa a `categoriaCodigo` (+ `categoriaNuevaCodigo`,
  `categoriaNuevaNombre`) y `subcategoriaCodigo` (+ nuevos código/nombre); la regla de duplicado pasa a la **pareja**
  categoría-subcategoría (hoy compara solo `subcategoria`); `siguienteCodigo(prefijo, existentes)` propone SUB050,
  C248…; `validarConcepto`; `agruparPorCategoria`.
- `src/servicios/categorias.ts` — modificar — `FilaCategoria` suma `categoria_codigo`, `subcategoria_codigo`,
  `conceptos_n`; `DatosSubcategoria` envía códigos (no textos); CRUD de `gasto_categorias`, `gasto_subcategorias`,
  `gasto_conceptos`, `categoria_gasto_conceptos` (`listarConceptosDe(id)`, `agregarConcepto`, `cambiarEstadoConcepto`,
  `quitarConcepto`).
- `src/stores/maestros/categorias.ts` — modificar — cargar maestros de niveles 1–3 y combinaciones (las usa también el
  formulario de egreso).
- `src/views/maestros/CategoriasView.vue` — modificar — sección por categoría («Gastos de Proyectos · GPR») con tabla
  de sus subcategorías: Código, Subcategoría, Naturaleza, Grupo, Conceptos (n), Estado, Registros, Monto; pie por sección
  y total general; chips de estado se mantienen; botón «Nueva subcategoría».
- `src/views/maestros/categorias/SubcategoriaPanel.vue` — modificar — selects de Categoría y Subcategoría desde los
  maestros (+ «Nueva…» con código y nombre); naturaleza/grupo igual que hoy; **bloque Conceptos** (nivel 3): lista con
  estado, agregar uno existente (buscador) o nuevo (código propuesto + nombre), activar/desactivar, quitar si no tiene uso.
- `src/views/maestros/categorias/NivelGastoPanel.vue` — crear — renombrar/desactivar una categoría o subcategoría del
  maestro (afecta a todas sus combinaciones; aviso con cuántas).
- `src/dominio/egreso.ts` — modificar — `FormEgreso.conceptoCodigo` (opcional, DC-4); al cambiar subcategoría se limpia;
  validación: si viene, debe estar entre las combinaciones activas de la subcategoría; payload `concepto_codigo`;
  búsqueda del listado incluye `concepto`.
- `src/servicios/egresos.ts` — modificar — tipos `concepto_codigo`/`concepto` en la fila del listado y en `p_datos`.
- `src/views/egresos/EgresoFormPanel.vue` — modificar — tercer select «Concepto (opcional)» filtrado por la
  subcategoría elegida (solo activos), deshabilitado si no hay conceptos.
- `src/views/egresos/EgresoDetallePanel.vue` y `src/views/egresos/EgresosView.vue` — modificar — mostrar concepto (detalle;
  en el listado como texto secundario o columna opcional).
- `src/dominio/errores.ts` — modificar — `CONCEPTO_NO_VALIDO`, `CONCEPTO_INACTIVO`, `CATEGORIA_NO_EXISTE`,
  `SUBCATEGORIA_MAESTRO_NO_EXISTE`, violación de `categorias_gasto_combinacion_unica`, `servicios_codigo_ci`,
  `subservicios_codigo_ci`.
- Specs y apoyos: `src/__tests__/apoyo/montarMaestros.ts`, `montarEgresos.ts` (filas con códigos y conceptos),
  `dominio/__tests__/servicio.spec.ts` (el caso `normalizarCodigo('  ci:bk:la ')` sigue dando `CI:BK:LA`; nuevo caso
  `in:NSu:la` → `IN:NSu:LA`), `categoria.spec.ts`, `egreso*.spec.ts`, `MaestrosFlujos.spec.ts`,
  `EgresoFormPanel.spec.ts`, `router/__tests__/guardiaMatriz.spec.ts` (rutas nuevas),
  `dominio/carga/quickbooks/__tests__/*correspondencias*` (caso `IN:NSu:LA`).

**Paralelizable:** B y C no se solapan salvo `src/router/rutas.ts` y `src/dominio/errores.ts` (los toca un solo builder o
se integran al final). A va antes que ambos (contrato de BD).

**Despliegue:** 016 + front juntos. Un front viejo contra la 016 sigue funcionando: el trigger resuelve códigos por nombre
y `registrar_egreso` acepta `p_datos` sin concepto; solo fallaría al crear una subcategoría con nombre de categoría
inexistente (antes «Nueva categoría…»).

---

## Plan de pruebas

### Humo `supabase/tests/humo_catalogos_tres_niveles.sql` (stub + 001 a 016)
Semilla previa a la 016 en el humo (o aplicar 001–015, sembrar y luego `\i` la 016): categorías como las de producción
(`Gastos de Proyectos/Compras hardware` directo-HW, `Gastos de Proyectos/Otros (Gastos de Proyectos)`,
`Gastos de Planilla/Sueldos` con egresos en un mes **cerrado** y uno abierto), servicios `IN:NU:LA` (con una línea de
factura en mes cerrado), `IN:NU:LI` (sin uso), `MI:ST:LA` (fuera del CSV, con contrato).

**Camino feliz**
- C1 Conteos: 6 líneas, 27 subservicios del CSV (+ legado), ≥ 56 servicios; 10 categorías, 44 subcategorías,
  N conceptos distintos y 305 combinaciones concepto (el builder fija N contando el CSV); 63 combinaciones
  categoría-subcategoría del CSV presentes.
- C2 A1: `insert into servicios ('IN:NSu:LA', …)` existe y es válido; `split_part` → `subservicio = 'NSu'`, FK a
  `subservicios ('IN','NSu','Network Support')`.
- C3 La misma subcategoría bajo tres categorías: SUB020 en GAD (`general`), GPR (`directo`, `hardware_materiales`) y GPE
  (`no_operativo`), tres filas distintas de `categorias_gasto`.
- C4 Existente conservado: `Gastos de Proyectos/Compras hardware` mantiene su `id`, naturaleza, grupo y egresos; ganó
  `GPR`/`SUB020`.
- C5 `registrar_egreso` con `subcategoria_id` de GPR/SUB020 y `concepto_codigo = 'C057'` (Amazon) → ok; aparece en
  `v_egresos_listado.concepto = 'Amazon'`. Sin concepto → ok (DC-4).
- C6 Renombrar `gasto_subcategorias SUB020` → los textos de sus 3 filas de `categorias_gasto` cambian; `v_reporte_categorias_mes`
  devuelve el nombre nuevo y los mismos montos.
- C7 Reportes intactos: `v_reporte_categorias_mes`, `v_resultado_mes` y `v_reporte_servicios_mes` de los meses sembrados
  dan **los mismos totales** antes y después de la 016 (capturados en `pg_temp` antes del `\i`).

**Bordes / errores**
- B1 Check: `IN:NSUX:LA`, `in:NS:LA`, `IN:N:LA`, `IN:NS:XX` rechazados; `IN:NSU:LA` rechazado por `servicios_codigo_ci`
  (ya existe `IN:NSu:LA`).
- B2 DC-1: `IN:NU:LA` (con uso en mes cerrado) sigue existiendo, `activo = false`, nota «Reemplazado…», su línea de factura
  intacta; `IN:NU:LI` (sin uso) borrado.
- B3 DC-3: `Otros (Gastos de Proyectos)` y `Sueldos` inactivas, sus egresos intactos (mismo `subcategoria_id`,
  `naturaleza_cierre` igual); `registrar_egreso` con ellas → `SUBCATEGORIA_INACTIVA`. `MI:ST:LA` inactivo, contrato intacto.
- B4 `registrar_egreso` con concepto que no pertenece a la combinación (C057 en GPL/SUB016) → `CONCEPTO_NO_VALIDO`;
  combinación inactiva → `CONCEPTO_INACTIVO`; `update egresos set concepto_codigo` directo por la API → sin grant.
- B5 Mes cerrado: cambiar `concepto_codigo` de un egreso de mes cerrado (como dueño) → lo bloquea `exigir_mes_abierto`.
- B6 Duplicado de pareja: insertar otra vez GPR/SUB020 → `categorias_gasto_combinacion_unica`.
- B7 Permisos: `finanzas`/`operaciones`/`consulta` no insertan ni modifican en las 5 tablas nuevas; `admin` sí; todos los
  activos leen; inactivo no lee.
- B8 Front viejo: `insert into categorias_gasto (categoria, subcategoria, naturaleza, grupo)` con textos existentes y sin
  códigos → el trigger rellena códigos; con categoría inexistente → `CATEGORIA_NO_EXISTE`.
- B9 Bitácora: altas con origen «Migración» y la entrada resumen «Cargar catálogos de tres niveles» con conteos.
- D1 Bajada con uso (egreso en una combinación nueva) → `ROLLBACK_016_CON_USO`. D2 Bajada limpia → esquema y datos de 015
  (vuelve `unique(subcategoria)`, check viejo, `IN:NU:LI` reinsertado, activos restaurados). D3 Reaplicar 016 → ok;
  aplicar dos veces → `CATALOGOS_YA_APLICADO`.

### Vitest
- `servicio.spec.ts`: regex acepta `IN:NSu:LA`, `AD:BM:LI`; rechaza los de B1; `normalizarCodigo('in:NSu:la')` →
  `IN:NSu:LA`; duplicado insensible a mayúsculas; `componerCodigo`; `agruparPorLinea` ordena línea → subservicio → tipo.
- `correspondencias` (QuickBooks): `IN:NSu:LA` del CSV de QuickBooks casa por código con el servicio `IN:NSu:LA`; texto con
  formato de código inexistente → `inexistente`; alias viejo `IN:NSu:LA → IN:NU:LA` queda tapado por el código (prioridad
  código > alias, comportamiento actual).
- `categoria.spec.ts`: duplicado por **pareja** (misma subcategoría en otra categoría es válida); `siguienteCodigo`;
  `validarConcepto`.
- `egreso.spec.ts` / `EgresoFormPanel.spec.ts`: el select de concepto se llena según la subcategoría, se limpia al cambiarla,
  es opcional, y el payload lleva `concepto_codigo`.
- `MaestrosFlujos.spec.ts`: alta de servicio componiendo línea/subservicio nuevo/tipo; alta de subcategoría con categoría
  existente y subcategoría existente del maestro; agregar/desactivar concepto; usuario sin `maestros.editar` ve todo en
  lectura.
- Vistas: `ServiciosView` y `CategoriasView` muestran una sección por nivel 1, filtran por chip y por estado.

### Criterios de aceptación (no vinieron HU en Gherkin; se proponen)
- Dado el maestro cargado, cuando abro Servicios, entonces veo los servicios agrupados por línea y subservicio con
  nombre, incluido `IN:NSu:LA` «Network Support · Mano de obra».
- Dado el maestro cargado, cuando abro Categorías de gasto, entonces veo cada categoría con sus subcategorías y el número
  de conceptos, y «Compras hardware» aparece bajo GAD, GPR y GPE.
- Dado un egreso nuevo, cuando elijo Gastos de Proyectos → Compras hardware, entonces puedo elegir (opcionalmente) un
  concepto de esa subcategoría y solo de esa.
- Dado un egreso de un mes cerrado, cuando se aplica la 016, entonces su clasificación y los reportes de ese mes no cambian.

---

## Riesgos

| Riesgo | Mitigación |
|---|---|
| Nombre real del check/unique en producción distinto del autogenerado (`servicios_codigo_check`, `categorias_gasto_subcategoria_key`) | Buscarlo en `pg_constraint` dentro de un `do $$` y hacer `drop` dinámico; abortar si no se encuentra exactamente uno |
| Nombres de producción que difieren del CSV solo en tildes/mayúsculas | Emparejar por `interno.normalizar`; lo que no empareje cae en DC-3 (inactivo) y se lista en el `notice` para revisión |
| Volumen de bitácora (≈ 400 altas con origen «Migración») | Aceptado (precedente: relleno de proveedores en 010); más la entrada resumen |
| Fixtures viejos (`migracion_muestra*.sql`) usan `on conflict (subcategoria)` | Solo corren sobre su versión (cabecera «a 009/011»); no se tocan. Anotarlo en la cabecera de la 016 |
| Conceptos que repiten proveedores (Amazon, Dell…) | Fuera de alcance; ver sugerencias |
| `IN:NU:*` + `IN:NSu:*` reparten Network Support en el reporte por servicio (DC-1 B) | Documentado; por línea no cambia |
| Un front viejo con caché crea «Nueva categoría…» | Falla con `CATEGORIA_NO_EXISTE` traducido; desplegar front y 016 juntos |

## Sugerencias fuera de alcance
- Desglose por concepto en Reportes (`v_reporte_conceptos_mes`) cuando haya egresos con concepto.
- Relacionar concepto ↔ proveedor (sugerir el concepto a partir del proveedor elegido).
- Trigger que valide `servicios.activo` en facturación y contratos (H-EA1 sigue abierto).
- Editor de `lineas_servicio` (hoy solo por migración).
