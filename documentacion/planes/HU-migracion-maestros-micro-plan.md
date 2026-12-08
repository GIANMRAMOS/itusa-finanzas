# Micro-plan — Migración en modo «solo maestros» (`generar-maestros`)

> Autor: dev-planner · 2026-12-08
>
> Pedido: cargar AHORA solo clientes (+ `cliente_alias`, D31), categorías/subcategorías (`public.categorias_gasto`) y proveedores (`public.proveedores`, 010), sin decisiones D14. Más adelante, la carga completa (`generar`) debe reutilizar esos maestros en vez de abortar con `CHOQUE_DE_MAESTROS`.
>
> Leído completo: `scripts/migracion/sql.ts`, `migrar.ts`, `transformar.ts`, `muestra.ts`, `proveedores.ts`, `controles.ts`, `hallazgos.ts`, `revertir.sql`, `README.md`, `__tests__/sql.spec.ts`, `__tests__/migrar.spec.ts`, `__tests__/apoyo/ayudas.ts`, `supabase/tests/humo_migracion.sql`, cabecera y pasos 0–3 de `supabase/tests/fixtures/migracion_muestra.sql`. Leído en parte: `validar.ts` (tipos, clientes, proveedores, D14, líneas 100–260 y 595–660), migración 001 (tablas `clientes`, `cliente_alias`, `categorias_gasto`, `servicios`, `interno.registrar`, triggers de bitácora), 002 (`bitacora_maestro`), 009 (`cuadre_migracion`, `verificar_cuadre`), 010 (tabla `proveedores` y restricciones), 011 (`uso_maestro`, `eliminar_maestro`, D39).
>
> **No leído** (el builder lo revisa si lo toca): `decisiones.ts` (solo se usa por su API, no cambia), `clientes.ts`, `mapeos.ts`, `fuente.ts`, `reporte.ts`, el resto de specs, `datos-sinteticos.ts` (solo se conocen sus conteos por el humo: 5 clientes, 1 alias, 6 subcategorías, 11 proveedores, 2 «NOT approved»), `stub_supabase.sql` y el procedimiento exacto con que se corren los humos (no hay script en `package.json`: se corren a mano con `psql`).

---

## Patrón arquitectónico detectado

Script CLI local en TypeScript puro (Node ≥ 22.18, sin dependencias), en capas que no se mezclan:

| Capa | Archivo | Rol | Cómo se aplica aquí |
|---|---|---|---|
| Lectura | `fuente.ts`, `xlsx.ts` | Excel → `Fuente` | Sin cambios |
| Validación | `validar.ts` | `Fuente` → `ResultadoValidacion` (hallazgos con código estable, `clientesResueltos`, `proveedores`, `notApprovedEnRango`). Con `decisionesD14: null` agrega **un solo** error D14: `E-D14-PENDIENTE` | Sin lógica nueva; solo se exporta la constante del código D14 |
| Transformación | `transformar.ts` | Validado + D14 → `Destino` (registros de destino). Puro, sin SQL ni disco | Se extraen los constructores de clientes y categorías a funciones internas y se exporta `transformarMaestros` (sin D14) |
| SQL | `sql.ts` | `Destino` → texto SQL determinista, un `pasoX()` por tabla, todo escapado con `literal/numero/entero`, una transacción `begin … commit|rollback`, variantes `carga`/`ensayo` | Los 3 pasos de maestros pasan a ser tolerantes (`on conflict do nothing`) y se comparten entre `generarSql` y el nuevo `generarSqlMaestros` |
| CLI | `migrar.ts` | `parseArgs`, un `ejecutarX()` por comando, `ErrorDeUso` (código 2), salida obligatoria **fuera del repo** (`estaDentroDelRepo`), nombres `prefijo-AAAAMMDD-HHMM.sql` | Comando nuevo `generar-maestros` con su `ejecutarGenerarMaestros()` |
| Muestra | `muestra.ts` | SQL generado desde el libro sintético y versionado en `supabase/tests/fixtures/` (un spec exige que coincida) | Se agrega la muestra de maestros |
| Humos | `supabase/tests/humo_*.sql` | `pg_temp.probar/afirmar`, `\i` de la muestra, ensayo con `sed 's/^commit;$/rollback;/'`, psql hijo para comprobar abortos | Humo nuevo `humo_migracion_maestros.sql` |

Resolución de claves foráneas en la carga completa (verificado, ningún paso asume ids secuenciales ni posiciones de maestros):

| Paso | Cómo resuelve el maestro | ¿Sirve con maestros preexistentes? |
|---|---|---|
| `cliente_alias` | `join clientes c on c.nombre_norm = interno.normalizar(v.nombre)` | Sí |
| `contratos`, `proyectos`, `facturas` | `cliente_id` por `nombre_norm`; `id` de contrato/proyecto y `num` de factura vienen del Excel (no son maestros de este alcance) | Sí |
| `factura_lineas` | `join facturas f on f.num = v.num` | Sí (no depende de maestros) |
| `egresos` | `categorias_gasto.subcategoria = v.subcategoria` (texto exacto), `proveedores.nombre_norm`, `clientes.nombre_norm` | Sí |
| Bitácora D14 | `row_number() over (order by id)` **solo sobre egresos históricos** | Sí (no depende de maestros) |
| `setval` de contratos/proyectos | `max(id)` | Sí |

Conclusión: **no hay que arreglar ninguna FK**; solo los `insert` de las 3 tablas y la comprobación de choque.

## Desviación de arquitectura

- ¿Se necesita desviarse? **NO.**
- Todo cabe en las capas existentes: una función pura más en `transformar.ts`, pasos SQL compartidos en `sql.ts`, un comando más en `migrar.ts`, una muestra más y un humo más. **No hay migración nueva** ni cambio del modelo de datos (las restricciones únicas que hacen falta ya existen). Los objetos temporales (`create temp table … on commit drop`) viven solo dentro de la transacción del archivo SQL; no son esquema.
- No dispara GATE 1.

---

## Restricciones únicas reales (fuente de la idempotencia)

| Tabla | Restricción | Columna | Cláusula a usar |
|---|---|---|---|
| `public.clientes` | `clientes_nombre_unico` | `nombre_norm` (generada con `interno.normalizar(nombre)`) | `on conflict on constraint clientes_nombre_unico do nothing` |
| `public.cliente_alias` | `cliente_alias_unico` | `alias_norm` (generada) | `on conflict on constraint cliente_alias_unico do nothing` |
| `public.categorias_gasto` | `unique` sin nombre en `subcategoria` (**texto exacto, sin normalizar**) → nombre por defecto `categorias_gasto_subcategoria_key` | `subcategoria` | `on conflict (subcategoria) do nothing` (no depender del nombre autogenerado) |
| `public.proveedores` | `proveedores_nombre_unico` | `nombre_norm` | `on conflict on constraint proveedores_nombre_unico do nothing` (ya existe hoy) |

Notas verificadas:
- `on conflict do nothing` **no dispara** `bitacora_maestro` (no hay fila insertada): la segunda corrida no duplica «Crear cliente/subcategoría/proveedor/alias».
- El trigger `before insert` `cliente_alias_validar` sí corre antes de la detección de conflicto; en la segunda corrida el alias apunta al mismo cliente y pasa. Si el alias coincide con el nombre de **otro** cliente vigente sigue fallando con `ALIAS_ES_OTRO_CLIENTE` (igual que hoy).
- `proveedores_nombre_largo` admite > 100 caracteres solo con `migrado`: el modo maestros **debe** insertar con `migrado = true`.

---

## Decisiones tomadas en el plan

| # | Decisión | Motivo |
|---|---|---|
| DP-1 | Los maestros que crea `generar-maestros` se insertan con **`migrado = true`** (igual que la carga completa). | Lo exige `proveedores_nombre_largo`; el cuadre de la carga completa cuenta `clientes_n` y `categorias_n` como `where migrado` (009) y así cuadra al reutilizarlos; D39 (`MAESTRO_MIGRADO`) los protege de «Eliminar» en la app; `revertir.sql` los quita. |
| DP-2 | Un maestro que **ya existe** (por clave única) **se conserva tal cual**: no se actualizan `tipo`, `industria`, `contacto`, `notas`, `categoria`, `naturaleza`, `grupo`, la grafía del nombre ni `activo`, ni se cambia su `migrado`. Las diferencias se **anotan**: se listan en la salida de psql y van en `datos` de la bitácora («Migrar maestros» o «Migrar histórico»). | Pedido del usuario; no pisar datos que el usuario pudo editar en la app. |
| DP-3 | `generar-maestros` valida con `decisionesD14: null` e **ignora solo** `E-D14-PENDIENTE`; cualquier otro error (clientes, categorías, costos, correcciones) **bloquea** y no genera SQL. Rechaza `--d14`, `--d14-todos` y `--cerrar-hasta` con `ErrorDeUso` (código 2). No usa `revision-d14.csv` aunque exista. | Mismo criterio conservador que `generar` (no cargar a medias). Ver decisión pendiente DU-3. |
| DP-4 | Los proveedores del modo maestros salen de `validacion.proveedores` (ya calculado sin D14: egresos migrables del rango, orden fecha+fila, `agruparProveedores`). Una prueba unitaria garantiza que es igual a `transformar(...).proveedores`. | Evita duplicar la regla de agrupación y garantiza que la carga completa reconozca los mismos nombres. Los proveedores de egresos que luego se rechacen por D14 también se crean (igual que hoy en la carga completa). |
| DP-5 | `generar-maestros` **no** escribe `informe-validacion.*` (no pisa el informe de `validar`, que sí lleva D14). Si hay errores bloqueantes, los imprime en consola (código, hoja, fila, mensaje; máximo 20 y el total) y sugiere correr `validar`. | Evita confundir dos informes con el mismo nombre. |
| DP-6 | Archivos: `ensayo-maestros-AAAAMMDD-HHMM.sql` (rollback), `carga-maestros-AAAAMMDD-HHMM.sql` (commit) y `sha256-maestros-AAAAMMDD-HHMM.txt`. | Distinguibles de `carga-*`/`ensayo-*`/`sha256-*` aunque se generen en el mismo minuto. |
| DP-7 | El modo maestros **no** comprueba `YA_MIGRADO`, `PERIODO_CERRADO_EN_RANGO`, `CHOQUE_DE_IDS` ni `CHOQUE_DE_MAESTROS`; **sí** la 0a `FALTA_MIGRACION_010` (misma función que la carga completa). Corre después de la carga completa sin fallar (0 insertados). | Pedido del usuario; idempotencia. |
| DP-8 | En la carga completa, `CHOQUE_DE_MAESTROS` queda para **servicios** (como hoy) y, para clientes y subcategorías, **solo** si el existente es `migrado = false` (creado en la app). Ver DU-1. | Con un cliente/subcategoría de la app reutilizado, `clientes_n`/`categorias_n` (bloqueantes, `where migrado`) dan diferencia y la carga muere al final con `CUADRE_FALLIDO`; es mejor abortar al principio con un mensaje que diga qué nombre choca. |
| DP-9 | La carga completa agrega la comprobación **`MAESTROS_MIGRADOS_FUERA_DEL_EXCEL`**: aborta si hay clientes o subcategorías `migrado = true` cuya clave no está en el Excel actual (renombrados en la app o quitados del Excel), con los nombres en `DETAIL` (máx. 20). Para proveedores solo se informa (no hay control de cuadre de proveedores). | Hoy también terminaría en `CUADRE_FALLIDO clientes_n/categorias_n`, pero sin decir por qué. Es el caso esperable al pasar meses entre la carga de maestros y la completa. |
| DP-10 | `revertir.sql` **no cambia de lógica** (sigue siendo «todo o nada»): ya borra clientes+alias, subcategorías y proveedores `migrado`, y con `migrado_hasta` nulo el paso 1 no borra periodos (`mes <= null` es falso). Solo se actualiza el comentario de cabecera para documentar el caso «solo maestros». Ver DU-2 por la consecuencia. | Coherente sin tocar lógica. |
| DP-11 | La bitácora del modo maestros es **una** entrada `interno.registrar('Migrar maestros', 'migracion', 'EP-10', <detalle>, <datos>)` por corrida (la segunda corrida deja otra entrada con 0 insertados). | Rastro de cada aplicación; la bitácora es de solo inserción. |

---

## Archivos a crear/modificar

### Chunk A — núcleo TypeScript + SQL generado (un solo builder, en este orden)

1. `scripts/migracion/validar.ts` — **modificar (mínimo)**
   - Exportar `export const CODIGO_D14_PENDIENTE = 'E-D14-PENDIENTE'` y usarla en la línea que hoy escribe el literal (≈ 644). Nada más.

2. `scripts/migracion/transformar.ts` — **modificar**
   - Extraer, sin cambiar el resultado, dos funciones internas desde `transformar()`:
     - `construirClientes(validacion)` → `{ clientes: ClienteDestino[], nombrePorNorma: Map<string,string> }` (código actual de las líneas 201–214).
     - `construirCategorias(fuente)` → `{ categorias: CategoriaDestino[], categoriaPorPar: Map<string, CategoriaDestino> }` (líneas 228–248, con el renombrado «Subcategoría (Categoría)»).
   - `transformar()` las llama; su salida debe quedar **idéntica** (lo garantizan `transformar.spec.ts` y el spec de la muestra versionada).
   - Nuevo tipo exportado:
     ```ts
     export interface DestinoMaestros {
       clientes: ClienteDestino[]
       categorias: CategoriaDestino[]
       proveedores: ProveedorDestino[]
       meta: { nombreArchivo: string; sha256: string }
     }
     ```
     (`Destino` ya tiene esos campos con `meta` más amplio: los pasos SQL compartidos reciben `Pick<Destino, 'clientes' | 'categorias' | 'proveedores'>`).
   - Nueva función exportada `transformarMaestros({ fuente, validacion, nombreArchivo, sha256 }): DestinoMaestros`:
     - Lanza si hay errores en `validacion.hallazgos` **distintos** de `CODIGO_D14_PENDIENTE` (mismo estilo de mensaje que `transformar`).
     - `clientes` y `categorias` con las funciones extraídas; `proveedores = validacion.proveedores` (DP-4).

3. `scripts/migracion/sql.ts` — **modificar** (pieza central)
   - **Extraer** la 0a a `pasoComprobacionMigracion010()` (texto idéntico al actual) y usarla en ambos generadores.
   - **`pasoCategorias`**: agregar `on conflict (subcategoria) do nothing;` a cada bloque.
   - **`pasoClientes`**: `on conflict on constraint clientes_nombre_unico do nothing;` en los inserts de clientes y `on conflict on constraint cliente_alias_unico do nothing;` en los de alias.
   - **`pasoProveedores`**: sin cambio de SQL; actualizar el comentario (los existentes se reutilizan y no se marcan; los creados aquí van con `migrado`).
   - Cambiar la firma de esos 3 pasos a `Pick<Destino, ...>` para reutilizarlos con `DestinoMaestros`.
   - **Nuevo `pasoMaestrosExistentes(m)`** (va después de las comprobaciones y **antes** de cualquier insert; lo usan los dos generadores). Crea dos tablas temporales `on commit drop` con prefijo `mig_` (no chocan con `resultados`/`memo` de los humos):
     - `pg_temp.mig_maestros_conteo (orden int, tabla text primary key, esperado int, existian int, existian_no_migrados int)` con 4 filas: `categorias_gasto`, `proveedores`, `clientes`, `cliente_alias`.
       - `esperado`: `m.categorias.length`, `m.proveedores.length`, `m.clientes.length`, nº de clientes con `alias !== null`.
       - `existian`: cuántas claves del Excel ya están en la base antes de insertar (subcategoría exacta; `nombre_norm = any(array(select interno.normalizar(n) from unnest(<arregloTexto>)))` como hace hoy `CHOQUE_DE_MAESTROS`; alias por `alias_norm` unido al cliente correcto por `nombre_norm`).
       - `existian_no_migrados`: de esas, cuántas tienen `migrado = false` (0 para alias).
     - `pg_temp.mig_maestros_diferencias (tabla text, clave text, campo text, existente text, excel text)`: una fila por campo distinto entre el registro existente y el Excel, con `from (values …) v join … where … is distinct from …`:
       - clientes (por `nombre_norm`): `nombre` (grafía), `tipo`, `industria`, `contacto`, `notas`, y `migrado` si el existente es de la app.
       - categorias_gasto (por `subcategoria`): `categoria`, `naturaleza`, `grupo`, `migrado`.
       - proveedores (por `nombre_norm`): `nombre` (grafía), `activo`, `migrado`.
     - Todo valor del Excel va por `literal()`; los bloques de `values` usan `listaDe` (500 filas).
   - **Nuevo `pasoResumenMaestros(conVerificacion: boolean)`**:
     - `select` visible en psql: `tabla, esperado, existian, insertados, presentes, existian_no_migrados, estado` donde `presentes` se recalcula después de insertar con las mismas condiciones que `existian`, `insertados = presentes - existian`, `estado = case when presentes = esperado then 'completo' else 'FALTAN' end`, `order by orden`.
     - `select tabla, clave, campo, existente, excel from pg_temp.mig_maestros_diferencias order by tabla, clave, campo` (título en comentario: «conservados con datos distintos del Excel; se conserva lo existente»).
     - Si `conVerificacion`: un `do $mig$ … $mig$` que lanza `MAESTROS_INCOMPLETOS` (`errcode P0001`, `detail` con las tablas en `FALTAN`) **después** de los dos `select` (así el usuario ve el conteo antes del error y el rollback).
     - Para que `presentes` sea calculable en el `select` final sin repetir los arrays, guardar en `mig_maestros_conteo` también las claves esperadas: columna `claves text[]` (normalizadas para clientes/proveedores/alias; exactas para subcategorías). Detalle de implementación libre para el builder, mientras el SQL siga siendo determinista.
   - **Nuevo `pasoBitacoraMaestros(m)`**: `select interno.registrar('Migrar maestros', 'migracion', 'EP-10', <detalle>, <datos>);` donde
     - `detalle` = `literal('Archivo <nombre> (sha256 <hash>): solo maestros')` concatenado en SQL con los insertados (`format('… %s clientes, %s subcategorías, %s proveedores y %s alias nuevos', …)` leídos de la tabla temporal).
     - `datos` = `literal(JSON.stringify({ archivo, sha256, modo: 'maestros' }))::jsonb || jsonb_build_object('conteo', (select jsonb_object_agg(tabla, jsonb_build_object('esperado', …, 'existian', …, 'insertados', …)) …), 'conservados_con_diferencias', (select coalesce(jsonb_agg(to_jsonb(d)), '[]'::jsonb) from pg_temp.mig_maestros_diferencias d))`.
   - **Nuevo `export function generarSqlMaestros(m: DestinoMaestros, variante: VarianteSql): string`** con secciones, en este orden y con estos comentarios-marca (los specs los buscan):
     1. Cabecera `-- Migración de maestros (EP-10, solo maestros) · CARGA|ENSAYO (termina en rollback)`, archivo, sha256, contenido (`N clientes, N alias, N subcategorías, N proveedores`), la línea de psql, «idempotente: se puede aplicar más de una vez».
     2. `\set ON_ERROR_STOP on`, `set standard_conforming_strings = on;`, `begin;`, `set local statement_timeout = 0;`, `set local sifi.migracion = 'on';`
     3. `-- 0. Comprobaciones previas` → solo `pasoComprobacionMigracion010()`.
     4. `-- 0b. Maestros existentes` → `pasoMaestrosExistentes`.
     5. `-- 1. categorias_gasto` → `pasoCategorias`.
     6. `-- 2. proveedores` → `pasoProveedores`.
     7. `-- 3. clientes (y alias, D31)` → `pasoClientes`.
     8. `-- 4. bitácora` → `pasoBitacoraMaestros`.
     9. `-- 5. conteo` → `pasoResumenMaestros(true)`.
     10. `commit;` o `rollback;`.
     - No contiene: servicios, técnicos, contratos, proyectos, facturas, líneas, egresos, `migracion_controles`, periodos, `migrado_hasta`, `verificar_cuadre`, `cuadre_migracion`, «Decidir egreso migrado (D14)», «Cerrar mes», `YA_MIGRADO`, `CHOQUE_DE_*`.
   - **`generarSql` (carga completa)**:
     - Paso 0: `pasoComprobacionMigracion010()` + la 0b actual, con `CHOQUE_DE_MAESTROS` reducido a: `servicios where codigo = any(...)` **o** `categorias_gasto where not migrado and subcategoria = any(...)` **o** `clientes where not migrado and nombre_norm = any(...)` (DP-8; `detail` nuevo: «Ya existen servicios con los mismos códigos, o clientes/subcategorías creados en la app con los mismos nombres: …»). Si se puede sin complicar, poner en `detail` los primeros nombres que chocan (`string_agg … limit 20`).
     - Nueva 0c `MAESTROS_MIGRADOS_FUERA_DEL_EXCEL` (DP-9): `exists (select 1 from clientes where migrado and nombre_norm <> all(<normas del Excel>))` o lo mismo en `categorias_gasto` por `subcategoria`; `detail` con hasta 20 nombres.
     - Después de las comprobaciones: `pasoMaestrosExistentes(destino)` (comentario `-- 0d. Maestros existentes`, antes de `-- 1. servicios`).
     - Paso 10 (bitácora «Migrar histórico»): el `datos` actual (`literal(JSON)::jsonb`) se concatena en SQL con `|| jsonb_build_object('maestros_existentes', …, 'conservados_con_diferencias', …)` leídos de las tablas temporales. El JSON literal no cambia (el spec que busca `"proveedores":N` sigue pasando).
     - Después del paso 14 (cuadre): `-- 15. maestros reutilizados` → `pasoResumenMaestros(false)` (solo informativo; el cuadre ya verifica).
     - Variante ensayo: sigue siendo idéntica salvo título y `rollback`.

4. `scripts/migracion/muestra.ts` — **modificar**
   - `export const RUTA_MUESTRA_MAESTROS_EN_REPO = 'supabase/tests/fixtures/migracion_maestros_muestra.sql'`.
   - `export function generarSqlMuestraMaestros(): string`: mismo libro sintético (`construirLibro(datosSinteticos(), { metodo: 0 })`), `validarFuente` con `decisionesD14: null` (demuestra que no necesita D14), `transformarMaestros`, `generarSqlMaestros(…, 'carga')`, `nombreArchivo = NOMBRE_ARCHIVO_MUESTRA`.

5. `scripts/migracion/migrar.ts` — **modificar**
   - Cabecera de uso: `generar-maestros --excel <ruta> [--salida <dir>] [--correcciones <csv>]`.
   - `COMANDOS = 'validar, plantilla-d14, generar, generar-maestros o generar-muestra'`.
   - `leerArgumentos`: para `generar-maestros`, si vienen `--d14`, `--d14-todos` o `--cerrar-hasta` → `ErrorDeUso('generar-maestros no usa decisiones D14 ni --cerrar-hasta: …')`. Mantiene la negativa a escribir dentro del repo.
   - `ejecutarGenerarMaestros(args)`:
     1. `cargarFuente(args)` (aplica `--correcciones`).
     2. `validarFuente(fuente, { rangoDesde: OPCIONES_POR_DEFECTO.rangoDesde, cerrarHasta: OPCIONES_POR_DEFECTO.cerrarHasta, decisionesD14: null })` y `unshift` de `hallazgosPrevios` (como `validarTodo`). **No** llama a `rutaD14` ni a `informar` (DP-5).
     3. Errores = `separarHallazgos(...).errores` sin `CODIGO_D14_PENDIENTE`. Si hay: imprimir hasta 20 (`codigo · hoja · fila · mensaje`) y el total en `stderr`, «No se generó ningún SQL: corra `validar` para ver el informe completo», `return 1`.
     4. `transformarMaestros(...)`, `mkdirSync(salida)`, escribir `carga-maestros-<marca>.sql`, `ensayo-maestros-<marca>.sql`, `sha256-maestros-<marca>.txt`.
     5. Consola: conteo (`N clientes (N alias), N subcategorías, N proveedores`), rutas de ensayo y carga, «Aplíquelos con psql en ese orden; se pueden volver a aplicar sin duplicar», y si `validacion.notApprovedEnRango.length > 0` una línea informativa «Quedan N decisiones D14 pendientes: no afectan a esta carga».
   - `ejecutarGenerarMuestra`: escribe **las dos** muestras (`RUTA_MUESTRA_EN_REPO` y `RUTA_MUESTRA_MAESTROS_EN_REPO`).
   - `principal`: despachar `generar-maestros`.

6. **Regenerar fixtures** (no editar a mano): `npm run migracion -- generar-muestra` → actualiza `supabase/tests/fixtures/migracion_muestra.sql` (cambian el paso 0, los `on conflict`, el 0d, la bitácora y el paso 15) y crea `supabase/tests/fixtures/migracion_maestros_muestra.sql`.

7. Pruebas Vitest (ver «Plan de pruebas»):
   - `scripts/migracion/__tests__/sql.maestros.spec.ts` — **crear**.
   - `scripts/migracion/__tests__/transformar.maestros.spec.ts` — **crear**.
   - `scripts/migracion/__tests__/sql.spec.ts` — **modificar** (paso 0 nuevo, `on conflict`, marcas 0d y 15, muestra de maestros versionada).
   - `scripts/migracion/__tests__/migrar.spec.ts` — **modificar** (casos de `generar-maestros`).
   - `scripts/migracion/__tests__/apoyo/ayudas.ts` — **modificar**: agregar `destinoMaestrosDe(datos)` (valida sin D14 y llama `transformarMaestros` con `nombreArchivo: 'prueba.xlsx'`, `sha256: 'abc123'`).

### Chunk B — humo SQL (builder paralelo; se escribe contra este plan y se ejecuta cuando A haya regenerado las muestras)

8. `supabase/tests/humo_migracion_maestros.sql` — **crear**. Mismas ayudas que `humo_migracion.sql` (`resultados`, `pg_temp.probar`, `pg_temp.afirmar`, `memo`), base **nueva** con `stub_supabase.sql` + migraciones 001 a 011, ejecutado desde la raíz del repo. Casos en el «Plan de pruebas».

### Chunk C — documentación (builder paralelo; no toca archivos de A ni B)

9. `scripts/migracion/README.md` — **modificar**
   - Tabla de comandos: fila `generar-maestros`.
   - Sección nueva **«Cargar solo maestros»** con los 3 comandos:
     ```bash
     npm run migracion -- generar-maestros --excel <ruta> [--salida <dir>] [--correcciones <csv>]
     psql "$SIFI_DB_URL" -v ON_ERROR_STOP=1 -f <carpeta-de-salida>/ensayo-maestros-AAAAMMDD-HHMM.sql
     psql "$SIFI_DB_URL" -v ON_ERROR_STOP=1 -f <carpeta-de-salida>/carga-maestros-AAAAMMDD-HHMM.sql
     ```
     y 5–6 líneas: qué carga y qué no; no pide D14; idempotente; requiere la 010; deja `migrado = true` (D39 impide eliminarlos en la app; `revertir.sql` los quita); usar **el mismo `--correcciones`** que se usará en la carga completa; **no renombrar** en la app clientes ni subcategorías migrados antes de la carga completa (o renombrarlos al nombre que trae el Excel); cómo leer el conteo y la lista de diferencias.
   - Tabla de errores: `CHOQUE_DE_MAESTROS` (nuevo significado: servicios, o clientes/subcategorías creados en la app), `MAESTROS_MIGRADOS_FUERA_DEL_EXCEL`, `MAESTROS_INCOMPLETOS`.
   - Fila D35/D36: aclarar que `generar-maestros` también crea proveedores con `migrado = true`.
   - Sección «Reversión de datos»: `revertir.sql` también quita lo cargado por `generar-maestros`; es todo o nada (ver DU-2).
   - Runbook: paso opcional «Cargar solo maestros» antes del punto 1 de producción, y el humo nuevo en «Pruebas».

10. `scripts/migracion/revertir.sql` — **modificar solo comentarios** (DP-10): en la cabecera, indicar que también revierte una carga «solo maestros» (con `migrado_hasta` nulo el paso 1 no borra periodos) y que si la app ya usa algún maestro migrado (un egreso del sistema con una subcategoría o proveedor migrado, una factura de un cliente migrado) la reversión aborta entera por clave foránea.

**Chunks independientes:** A (archivos 1–7), B (8) y C (9–10) no comparten archivos. B depende de los fixtures que regenera A solo para **ejecutarse**, no para escribirse. A es secuencial internamente (validar → transformar → sql → muestra → migrar → fixtures → specs).

---

## Plan de pruebas

### Vitest — `sql.maestros.spec.ts` (nuevo)

Con `destinoMaestrosDe(datosSinteticos())`:
- **Camino feliz / estructura**: empieza con `-- ====`; contiene `\set ON_ERROR_STOP on`, `set standard_conforming_strings = on;`, un solo `begin;`, `set local sifi.migracion = 'on';`; carga termina en `commit;`, ensayo en `rollback;`; el ensayo es idéntico a la carga salvo título y cierre; determinista (dos generaciones, mismo texto).
- Orden de marcas: `-- 0.` < `-- 0b.` < `-- 1. categorias_gasto` < `-- 2. proveedores` < `-- 3. clientes` < `-- 4. bitácora` < `-- 5. conteo` < `commit;`.
- Contiene `FALTA_MIGRACION_010` y `to_regclass('public.proveedores') is null` antes de cualquier `insert`.
- Idempotencia en texto: cada `insert into public.categorias_gasto` termina en `on conflict (subcategoria) do nothing;`; cada `insert into public.clientes` en `on conflict on constraint clientes_nombre_unico do nothing;`; cada alias en `on conflict on constraint cliente_alias_unico do nothing;`; cada proveedor en `on conflict on constraint proveedores_nombre_unico do nothing;`. Todos con `migrado` = `true`.
- **Ausencias** (sobre `sinTextos(sql)`): no aparece `insert into public.(servicios|tecnicos|contratos|proyectos|facturas|factura_lineas|egresos|periodos|migracion_controles)`, ni `migrado_hasta`, `verificar_cuadre`, `cuadre_migracion`, `YA_MIGRADO`, `PERIODO_CERRADO_EN_RANGO`, `CHOQUE_DE_IDS`, `CHOQUE_DE_MAESTROS`; sobre el texto completo, no aparece `Decidir egreso migrado (D14)` ni `'Cerrar mes'`.
- Bitácora: contiene `select interno.registrar('Migrar maestros', 'migracion', 'EP-10'`, `sha256 abc123`, `"archivo":"prueba.xlsx"`, `"modo":"maestros"`.
- Conteo: contiene `MAESTROS_INCOMPLETOS` después del `select` del conteo y antes de `commit;`; los valores esperados (5 clientes, 1 alias, 6 subcategorías, 11 proveedores) aparecen en la carga de `mig_maestros_conteo`.
- **Borde/escapado**: nombre de cliente `"Cliente'); truncate public.clientes; --"` y proveedor `"O'Brien SA"` quedan dentro de su literal (`''`), `sinTextos` no contiene `truncate`/`drop`/`delete from`.
- Bloques: con 1200 proveedores sintéticos hay 3 `insert into public.proveedores` (500 por bloque), y el `values` de diferencias también va en bloques.
- **Muestra versionada**: `readFileSync(RUTA_MUESTRA_MAESTROS_EN_REPO)` es igual a `generarSqlMuestraMaestros()`; contiene `muestra-sintetica.xlsx` y termina en `commit;`.

### Vitest — `transformar.maestros.spec.ts` (nuevo)
- Camino feliz: sin D14 (`decisionesD14: null`, la validación tiene `E-D14-PENDIENTE`), `transformarMaestros` devuelve 5 clientes (uno con alias «Épsilon Industrial»), 6 categorías (con «Otros (Gastos de Proyectos)» renombrada) y 11 proveedores.
- **Equivalencia**: `clientes`, `categorias` y `proveedores` son `toEqual` a los de `destinoDe(datosSinteticos())` (carga completa con D14). Esto protege DP-4 y el refactor.
- Error: con un error real (p. ej. una categoría sin naturaleza → `E-CAT-NATURALEZA`), `transformarMaestros` lanza.

### Vitest — `sql.spec.ts` (modificar)
- La lista de marcas suma `-- 0d. Maestros existentes` (entre `-- 0.` y `-- 1. servicios`) y `-- 15.` (después de `-- 14.` y antes de `commit;`).
- Paso 0: sigue conteniendo `YA_MIGRADO`, `PERIODO_CERRADO_EN_RANGO`, `CHOQUE_DE_IDS`, `CHOQUE_DE_MAESTROS`, y además `MAESTROS_MIGRADOS_FUERA_DEL_EXCEL`; el bloque de `CHOQUE_DE_MAESTROS` contiene `not migrado` para `clientes` y `categorias_gasto` y **no** para `servicios`.
- Los inserts de `categorias_gasto`, `clientes` y `cliente_alias` llevan su `on conflict … do nothing`.
- La bitácora «Migrar histórico» sigue con `"proveedores":N` y ahora con `|| jsonb_build_object('maestros_existentes'`.
- El spec de la muestra completa sigue pasando tras regenerarla.

### Vitest — `migrar.spec.ts` (modificar; mismo `spawnSync` del archivo)
- **Camino feliz**: `generar-maestros --excel <sintético> --salida <tmp>` **sin** D14 → código 0; escribe `carga-maestros-\d{8}-\d{4}\.sql` (termina en `commit;`), `ensayo-maestros-…sql` (termina en `rollback;`) y `sha256-maestros-…txt`; no escribe `informe-validacion.md`; ningún archivo `carga-\d…` sin «maestros»; `stdout` menciona las 2 decisiones D14 pendientes como informativas.
- Ignora un `revision-d14.csv` en blanco presente en la carpeta de salida (código 0).
- **Error**: salida dentro del repo → código 2 y «dentro del repositorio».
- **Error**: `--d14-todos aprobado`, `--d14 x.csv` o `--cerrar-hasta 2026-09` → código 2.
- **Error**: Excel con un error que no es D14 (modificar el libro sintético con `filaDe` como en otros specs) → código 1, `stderr` con el código del error, sin `.sql`.
- Comando desconocido: el mensaje lista `generar-maestros`.

### Humo SQL — `supabase/tests/humo_migracion_maestros.sql` (nuevo; Postgres 17 local, stub + 001…011)

Prefijo de casos `MM`. Ensayos con `sed 's/^commit;$/rollback;/'` sobre la muestra, como el caso 18 del humo existente. Para comprobar abortos se usa un psql hijo (`\set codigo … psql -X -q -d "$HUMO_BASE" -f … ; echo $?`) y, cuando importa el código de error, capturar la salida con `2>&1 | grep -c <CÓDIGO>`.

1. **MM1 — Ensayo de maestros en base limpia**: aplicar el ensayo de `migracion_maestros_muestra.sql` → 0 clientes, 0 alias, 0 subcategorías, 0 proveedores, 0 bitácora de migración.
2. **MM2 — Primera carga de maestros**: `\i supabase/tests/fixtures/migracion_maestros_muestra.sql` →
   - 5 clientes, 1 alias (en «EPSILON INDUSTRIAL»), 6 subcategorías, 11 proveedores; todos `migrado`; «Sin proveedor» desactivado.
   - 0 servicios, técnicos, contratos, proyectos, facturas, egresos, `migracion_controles`, periodos; `migrado_hasta` nulo.
   - Bitácora: 1 «Migrar maestros» con `datos -> 'conteo' -> 'clientes' ->> 'insertados' = '5'`; 5 «Crear cliente», 6 «Crear subcategoría», 11 «Crear proveedor», 1 «Crear alias» con `origen = 'migracion'`.
3. **MM3 — Segunda carga (idempotencia)**: aplicar de nuevo el mismo archivo → no falla; mismos conteos; 2 «Migrar maestros» (la segunda con 0 insertados en las 4 tablas); los «Crear …» no aumentan.
4. **MM4 — Datos distintos se conservan y se anotan**: con `sifi.migracion = 'on'`, `update clientes set industria = 'Editada en la app' where nombre = 'Beta Comercial'` y `update categorias_gasto set naturaleza = 'general', grupo = null where subcategoria = 'Licencias software'`; aplicar la carga de maestros otra vez → la industria y la naturaleza **no** cambian; la tercera «Migrar maestros» trae en `conservados_con_diferencias` las filas `(clientes, Beta Comercial, industria)` y `(categorias_gasto, Licencias software, naturaleza)` y `(… grupo)`. Restaurar los dos valores al final del caso.
5. **MM5 — Carga completa sobre maestros ya cargados**: `\i supabase/tests/fixtures/migracion_muestra.sql` →
   - No aborta (ni `CHOQUE_DE_MAESTROS` ni `MAESTROS_MIGRADOS_FUERA_DEL_EXCEL`).
   - Siguen 5 clientes, 1 alias, 6 subcategorías, 11 proveedores (no se duplicaron); 6 servicios, 2 contratos, 4 proyectos, 8 facturas, 14 líneas, 12 egresos.
   - `interno.cuadre_migracion()`: 36 controles y todos los bloqueantes en «cuadra» con diferencia 0 (en particular `clientes_n` y `categorias_n`).
   - 12 egresos con `proveedor_id` y 11 proveedores distintos enlazados; la factura de «EPSILON INDUSTRIAL» apunta al cliente cargado en MM2 (mismo `id` que se guardó en `memo` en MM2).
   - Bitácora «Migrar histórico» con `datos -> 'maestros_existentes'` mostrando `existian = esperado` para las 4 tablas.
6. **MM6 — Maestros después de la completa**: aplicar otra vez la carga de maestros → no falla (no comprueba `YA_MIGRADO`), 0 insertados.
7. **MM7 — Comprobación 0a**: copia del bloque 0a con `public.proveedores` renombrada dentro de `pg_temp.probar` → `FALTA_MIGRACION_010` (mismo patrón que PM4).
8. **MM8 — Reversión**: `\i scripts/migracion/revertir.sql` → 0 clientes, alias, subcategorías y proveedores migrados; 0 histórico; `migrado_hasta` nulo; 1 «Revertir migración».
9. **MM9 — Choque con un cliente de la app (DU-1/DP-8)**: con `sifi.migracion = 'on'`, insertar `clientes (nombre) values ('Beta Comercial')` (no migrado). Aplicar la carga de maestros → no falla; el cliente sigue `migrado = false`; la salida/bitácora lo anota (`campo = 'migrado'`, `existian_no_migrados = 1`). Aplicar la carga completa con psql hijo → código ≠ 0, salida con `CHOQUE_DE_MAESTROS`, y 0 facturas/egresos históricos.
10. **MM10 — Maestro migrado fuera del Excel (DP-9)**: limpiar con `revertir.sql` y borrar «Beta Comercial»; cargar maestros; renombrar con `sifi.migracion = 'on'` «Delta Tech» → «Delta Tech Renombrado»; aplicar la carga completa con psql hijo → código ≠ 0 y `MAESTROS_MIGRADOS_FUERA_DEL_EXCEL`; nada histórico cargado.
11. Resumen final igual que el humo existente (`n`, ✅/❌, `X de Y ✅`).

### Humos existentes que deben seguir en verde
- `supabase/tests/humo_migracion.sql` sobre 001–010 y sobre 001–011 con la muestra regenerada: en especial 2b, 3b, 3c, 12a, PM1–PM5, 19a–19f (la recarga tras revertir pasa por los inserts tolerantes).
- `npx vitest run scripts` y `npx vue-tsc --noEmit -p tsconfig.scripts.json`.

### Criterios de aceptación (no vinieron en Gherkin; se derivan de los requisitos)
- Dado un Excel con 191 «NOT approved» sin decidir, cuando corro `generar-maestros`, entonces obtengo `ensayo-maestros-*.sql` y `carga-maestros-*.sql` fuera del repo y no se me piden decisiones D14.
- Dada una base con la 010, cuando aplico `carga-maestros` dos veces, entonces no falla, no duplica y la salida de psql muestra esperado vs insertado por tabla.
- Dada una base sin la 010, cuando aplico `carga-maestros`, entonces aborta con `FALTA_MIGRACION_010` sin escribir.
- Dados maestros ya cargados por `generar-maestros`, cuando aplico la carga completa, entonces no aborta con `CHOQUE_DE_MAESTROS`, no duplica y el cuadre da 0.
- Dado un cliente existente con tipo/industria distintos, cuando aplico cualquiera de las dos cargas, entonces se conserva lo existente y la diferencia queda en la salida y en la bitácora.

---

## Riesgos

| Riesgo | Efecto | Mitigación en el plan |
|---|---|---|
| El Excel o el `correcciones.csv` cambian entre la carga de maestros y la completa (nombre corregido, cliente quitado). | Un maestro migrado ya no coincide → duplicado o `clientes_n`/`categorias_n` descuadran. | DP-9 aborta al principio con `MAESTROS_MIGRADOS_FUERA_DEL_EXCEL` y nombra los casos; README: usar el mismo `--correcciones` y, si el Excel renombró, renombrar en la app el maestro migrado al nombre nuevo. Un migrado que el Excel ya no trae no se puede eliminar en la app (D39): solo `revertir.sql` (ver DU-2). |
| El usuario renombra en la app un **proveedor** migrado. | La carga completa crea otro proveedor con el nombre viejo (no hay control de cuadre de proveedores; `PROVEEDORES_PERDIDOS` cuenta igual). | Se informa en el `select` del paso 15 (existian < esperado) y en README. No se bloquea (ver DU-4). |
| El usuario edita en la app la naturaleza/grupo de una subcategoría migrada antes de la carga completa. | Los `_cierre` de los egresos de meses cerrados salen del Excel (TS), no de la base; los meses abiertos usan la subcategoría actual. | Se anota en `conservados_con_diferencias`; es el comportamiento deseado para el histórico (lo que dijo QuickBooks). Documentar en README. |
| Cliente creado en la app con el mismo nombre que uno del Excel antes de `generar-maestros`. | Se reutiliza con `migrado = false` y la carga completa aborta (DP-8). | Se ve en la primera corrida de maestros (`existian_no_migrados`, campo `migrado`). Ver DU-1. |
| Nombre de cliente del Excel igual al **alias** de otro cliente creado en la app. | Se crea un cliente nuevo con ese nombre (no hay restricción cruzada `clientes`↔`cliente_alias`). | Igual que hoy; fuera de alcance. Anotar en sugerencias. |
| La app empieza a usar los maestros migrados (egresos con proveedores/subcategorías migradas). | `revertir.sql` aborta entero por FK: ya no se puede revertir la carga completa sin quitar esas dependencias. | Documentar; ver DU-2. |
| Muestras versionadas desactualizadas. | Falla el spec de igualdad. | Regenerar siempre con `generar-muestra`, nunca a mano. |
| Nombres de tablas temporales chocan con los del humo. | Error en el humo. | Prefijo `mig_` y `on commit drop`. |

---

## Decisiones que necesita el usuario

- **DU-1 (recomendado: tal como está en DP-8).** Si en la base ya hay un **cliente o una subcategoría creados en la app** (no migrados) con el mismo nombre que el Excel: `generar-maestros` los reutiliza y los anota, pero la **carga completa aborta** con `CHOQUE_DE_MAESTROS` (porque si no, el cuadre de `clientes_n`/`categorias_n` falla al final). Alternativas: (a) que también `generar-maestros` aborte en ese caso (detecta el problema antes, pero contradice «no abortar por CHOQUE_DE_MAESTROS»); (b) marcarlos `migrado = true` al reutilizarlos (desaconsejado: `revertir.sql` borraría datos de la app). Los proveedores de la app **no** tienen este problema (no hay control de cuadre de proveedores).
- **DU-2 (recomendado: dejar `revertir.sql` como está y documentarlo).** Con `migrado = true`, `revertir.sql` quita los maestros cargados hoy junto con el histórico, y si la app ya los usa aborta entero. Si se quiere poder revertir **solo el histórico** después de operar meses con estos maestros, hace falta otra tarea: que `revertir.sql` conserve los maestros migrados en uso (contando referencias con `interno.uso_maestro` de la 011) en vez de abortar. Fuera de este alcance salvo que el usuario lo pida.
- **DU-3 (recomendado: bloquear).** ¿`generar-maestros` debe bloquearse por errores que no son de maestros (p. ej. `E-PRY-SIN-INICIO` o errores de facturas)? El plan bloquea con cualquier error distinto de `E-D14-PENDIENTE`. Alternativa: bloquear solo por errores de las hojas `Clientes`, `Categorias_Gasto`, `Costos` (de esta salen los proveedores) y del archivo de correcciones. Si hoy el único error del informe es el D14, la diferencia no importa.
- **DU-4 (recomendado: solo informar).** ¿La carga completa debe abortar si un proveedor migrado fue renombrado en la app (se crearía un duplicado)? El plan solo lo informa.

## Sugerencias fuera de alcance
- Restricción o comprobación cruzada entre `clientes.nombre_norm` y `cliente_alias.alias_norm` (un nombre nuevo igual a un alias existente).
- `revertir.sql` con modo «conservar maestros en uso» (DU-2).
- Un script en `package.json` para correr los humos sobre una base temporal.
