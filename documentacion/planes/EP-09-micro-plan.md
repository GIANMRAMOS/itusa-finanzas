# Micro-plan — EP-09 · Inicio y bitácora (HU-09.1 y HU-09.2)

> Autor: dev-planner · 2026-12-07
>
> Entradas:
> - Historias: [historias/EP-09-inicio-bitacora.md](../historias/EP-09-inicio-bitacora.md).
> - Documentos: [00-onepage.md](../00-onepage.md) (reglas 6 y 7; D8, D10, D14 y D16), [02-arquitectura.md](../02-arquitectura.md) (A3, A7, A10, rutas `/` y `/bitacora`, vistas `v_pendientes_inicio`), [03-modelo-datos.md](../03-modelo-datos.md) (tabla `bitacora` solo inserción, `interno.registrar`, trigger `interno.bitacora_maestro`, RLS de lectura para usuarios activos).
> - Migraciones 001 a 006 (en especial `bitacora`, `interno.registrar` y los triggers `*_bitacora` de la 001, `bitacora_maestro` con acción fija de la 002, y `v_periodos`, `v_resultado_mes` y `v_estado_cierre` de la 006) y `humo_cierre.sql` como modelo de humo con meses relativos.
> - Planes y código de EP-01, EP-02, EP-03 y EP-07: `EgresosView` y `FacturacionView` ya aplican `?chip=` (y `?anio=`); `ClientesView`, `ContratosView` y `ProyectosView` **todavía no**. `InicioView` y `BitacoraView` son placeholders (`EnConstruccion`). `ItemMenu.insignia` existe pero no se usa. `detectarDuplicados` (clientes) vive en `dominio/cliente.ts` con Levenshtein, no en SQL.
> - Prototipo: `counts()` (líneas 1165-1178), `pg_inicio` (1206-1227), `logTbl` (1201-1203), `pg_bitacora` (1664-1669), `rCards` (2146-2151), menú con insignias (1184-1186) y todas las llamadas a `logp` (acciones y textos de detalle).

---

## Patrón arquitectónico detectado

**Monolito modular SPA (Vue 3 + Pinia + TypeScript) sobre Supabase/Postgres**, igual que EP-01 a EP-07, sin cambios:
- Toda escritura pasa por RPC `security definer` con `set search_path = ''` e `interno.tiene_rol()`, y cada RPC deja su entrada con `interno.registrar()`. Los maestros escriben directo bajo RLS y el trigger `interno.bitacora_maestro` registra "Crear …" / "Modificar …" con `datos` = fila nueva o `{campo: {antes, despues}}` (D8 **ya está construido en la 001/002**).
- **EP-09 no escribe datos**: son dos pantallas de lectura. Lo nuevo en la BD son dos vistas (y, según la pregunta 1, un trigger de endurecimiento).

| Capa | Patrón establecido | Cómo se aplica a EP-09 |
|---|---|---|
| `supabase/migrations/` | Una migración por épica en `begin … commit`, cabecera con reversible/destructiva/dependencias/GATE 1. Vistas `security_invoker = true`, `revoke all … from anon, authenticated; grant select … to authenticated`. Helpers en `interno` con `revoke all … from public, anon, authenticated` | Migración 007 `20261206180000_inicio.sql`: vistas `v_pendientes_inicio` y `v_bitacora`; trigger `bitacora_inmutable` solo si la pregunta 1 = A. **Sin RPC nuevas** |
| `supabase/rollback/*.down.sql` | Fuera de `migrations/`, no borra datos | Quita las vistas (y el trigger) de la 007 |
| `supabase/tests/humo_*.sql` | Semilla con `sifi.migracion = on`, `resultados`, `pg_temp.probar/afirmar`, usuarios por uuid, resumen "N de N ✅" | `humo_inicio.sql`, **con fechas relativas a `pg_temp.hoy()`** para meses, contratos (vencido/por vencer/vigente) y facturas. Ningún dato fijo de calendario |
| `src/dominio/*.ts` | TS puro, textos del prototipo, interfaces estructurales mínimas | `dominio/inicio.ts` y `dominio/bitacora.ts` |
| `src/dominio/errores.ts` | `CodigoNegocio` + `MENSAJES_NEGOCIO` | **Sin cambios** (no hay RPC nuevas; `BITACORA_INMUTABLE` nunca llega al front porque `authenticated` ya no tiene permiso) |
| `src/servicios/*.ts` | Funciones finas sobre vista o `rpc`, `if (error) throw error`; listados grandes con `leerTodasLasFilas` (`servicios/paginado.ts`) ordenando por clave única | `servicios/inicio.ts` (fila única + `v_resultado_mes`), `servicios/bitacora.ts` (lectura completa paginada por `id` + últimos 8 con `limit`) |
| `src/stores/` | Setup-store con `filas`, `estado`, `error`, `cargar(forzar)`; chip y búsqueda en el store; `visibles` computado con la función de filtro del dominio | `stores/pendientes.ts` (lo usan el menú y el Inicio), `stores/inicio.ts`, `stores/bitacora.ts` |
| `src/views/` | `EncabezadoPantalla` + secciones `itu-card app-sec` + `TablaDatos`; `RouterLink` para acciones, ocultas con `usePermisos().puede(...)`; errores con `traducirError()` en `itu-note--error` | `InicioView` y `BitacoraView` reales en sus rutas actuales (lazy ya configurado en `router/rutas.ts`). **Sin rutas nuevas** |
| Listados destino | `onMounted` aplica `?chip=` si está en `CHIPS_*` (ver `EgresosView`) | Se replica en `ClientesView`, `ContratosView` y `ProyectosView` |
| Pruebas | Vitest + `supabaseFalso` + `enrutadorFalso` + `montarX.ts` + `interaccion.ts` | Nuevo `__tests__/apoyo/montarInicio.ts` |

**Qué ya existe y se reutiliza (no se crea de nuevo):**
- `bitacora (id, ts, usuario_id, origen, accion, entidad, registro, detalle, datos)` con índice `ts desc`, RLS de lectura `usuario_activo()` y **sin** `insert/update/delete` para `authenticated` (caso "Nadie modifica la bitácora" de `humo_esquema_inicial.sql`).
- Todas las acciones de HU-09.2 que ya tienen RPC escriben la bitácora con los textos del prototipo: Emitir factura, Guardar borrador, Eliminar borrador, Anular factura (motivo en `detalle`), Registrar/Aprobar/Rechazar egreso (motivo en `detalle`), Corregir vínculo, Registrar horas, Unificar clientes, Parecido revisado, Cambiar parámetros, Cerrar mes, Reabrir mes. Crear/Modificar cliente, servicio, contrato, proyecto, técnico y subcategoría salen del trigger de maestros (D8).
- `v_resultado_mes` (006): ingresos, costo directo, mano de obra, utilidad bruta y operativa por mes → **los KPI del año se suman en el dominio**, sin vista nueva.
- `v_periodos` (006) para "Meses abiertos" e insignia de Cierre; `v_horas_a_demanda` (005), `v_egresos` (001), `v_contratos` (002) como fuente de los criterios de las tarjetas.
- `detectarDuplicados` / `useClientesStore().duplicados` (EP-05) para "Clientes posiblemente duplicados" (Levenshtein en TS; no hay equivalente SQL).
- `TarjetasKpi`, `TablaDatos`, `BarraFiltros`, `EtiquetaEstado` (con `tono: 'ink' | 'mut'`), `EncabezadoPantalla`, `formatoMoneda`, `formatoMonedaEntera`, `formatoHoras`, `formatoPorcentaje`, `normalizar`, `etiquetaMes`. CSS `app-pend`, `app-pcard`, `.crit`, `itu-badge` ya están en `app.css` / `itusa-ds.css`.

---

## Desviación de arquitectura

- **¿Se necesita desviarse? NO** en el patrón. La 007 crea dos vistas y no cambia tablas, `check` ni el modelo de datos.
- **Un punto toca GATE 1 (pregunta 1):** agregar un trigger `before update or delete` (y `before truncate`) sobre `bitacora` que la haga inmutable también para el dueño de las tablas y la service role. Es un **trigger nuevo sobre una tabla existente**: no cambia columnas ni datos y es coherente con A10 ("solo inserción"), pero por el criterio de EP-07 ("no se tocan tablas, checks ni triggers") **necesita el visto bueno de Gianmarco**. Sin él, la 007 queda solo con vistas y Esc. 2 se cumple como hoy (por permisos).

Decisiones de diseño que encajan en el patrón, pero conviene ver:
1. **Los conteos de Inicio salen de una sola vista** (`v_pendientes_inicio`, ya prevista en 02 y 03), **salvo los duplicados de clientes**, que se cuentan en el front con el mismo algoritmo del listado (`detectarDuplicados`). Llevar Levenshtein a SQL exigiría la extensión `fuzzystrmatch` y duplicaría la regla en dos capas con riesgo de que no coincidan (CP-09.1.1).
2. **Los KPI del año se suman en `dominio/inicio.ts`** a partir de `v_resultado_mes` (≈24 filas): se reutiliza la vista de la 006 y no se crea otra.
3. **El detalle legible de las entradas de maestros se arma en el dominio** (`detalleBitacora`), desde `datos`: el trigger deja `detalle = null`. Los textos viven en `dominio/` (A4) y se prueban con Vitest.
4. **`v_bitacora` resuelve el registro a un texto legible** (`registro_texto`): `parametros` → "Parámetros" (hoy el registro es `'1'`), clientes y técnicos → su nombre (hoy el código `C001`/`T01`), `usuario_roles` → nombre del perfil (hoy un uuid). El resto conserva el registro tal cual (`Factura 3886`, `E-00012`, `CTR-005`, `Oct 2026`, `A → B`). La fecha y hora se formatean en `America/New_York` en la vista (A7).
5. **La bitácora se lee completa** con `leerTodasLasFilas` (orden por `id`, clave única y creciente: las inserciones nuevas no desplazan páginas ya leídas) y se filtra, busca y pagina (40 por página, como el prototipo) en el navegador, igual que Egresos. Es el patrón de los listados; ver riesgo de volumen.

---

## Preguntas para Gianmarco (decisiones de negocio no resueltas en la documentación)

1. **(GATE 1) ¿La bitácora debe ser inmutable también para el administrador de la base?** Hoy nadie con sesión puede editarla ni borrarla (no hay permiso), pero una RPC `security definer` con un error, un script con la service role o un `truncate` sí podrían. A10 dice "RLS sin UPDATE ni DELETE para nadie".
   - **(A) Recomendada:** trigger `interno.bitacora_inmutable()` `before update or delete … for each row` y `before truncate … for each statement` que lanza `BITACORA_INMUTABLE`. Solo `insert` sigue permitido (`interno.registrar` y la migración). Para corregir algo habría que deshabilitar el trigger a mano con un `alter table` explícito, que queda en el historial de migraciones. Sin cambios en columnas ni datos; el rollback quita el trigger.
   - (B) Dejarlo como está: inmutable solo por permisos.
2. **¿Qué cuenta la tarjeta "Clientes posiblemente duplicados"?** El prototipo cuenta **pares** (`dups().pairs.length`) y el subtítulo de Clientes también dice "N pares posiblemente duplicados", pero el chip "Posibles duplicados" lista **clientes** (un par = 2 filas). CP-09.1.1 pide que "cada conteo coincida con su listado filtrado".
   - (A) Pares, como el prototipo. El número no coincide con las filas del listado filtrado (sí con el subtítulo de Clientes).
   - **(B) Recomendada:** clientes con al menos un parecido (= filas del listado con el chip). Cumple CP-09.1.1 al pie de la letra. La nota de la tarjeta no cambia.

## GATE 1 · Decisiones de Gianmarco

Respondidas las dos preguntas anteriores (registradas como **D18** y **D19** en el OnePage, `03-modelo-datos.md` y el README):

1. **Pregunta 1 = Opción A (D18).** La bitácora es inmutable también para el dueño de la tabla y la service role: la 007 incluye `interno.bitacora_inmutable()` y los triggers `bitacora_inmutable` (before update or delete) y `bitacora_sin_truncate` (before truncate), que lanzan `BITACORA_INMUTABLE`. El rollback los quita. Se verificó que ningún humo ni rollback anterior hace `update`, `delete` ni `truncate` sobre `bitacora` (el único caso, "Nadie modifica la bitácora" de `humo_esquema_inicial.sql`, corre como `authenticated` y falla por permiso antes de llegar al trigger).
2. **Pregunta 2 = Opción B (D19).** La tarjeta "Clientes posiblemente duplicados" cuenta **clientes** con al menos un parecido (`porId.size`), no pares, igual que el chip del listado. `contarDuplicados` usa `porId.size`.

Nota de construcción (chunk A): en `humo_inicio.sql` los casos 24g y 24h (insert y update sobre `v_bitacora`) esperan "cannot insert into view" y "cannot update view" en lugar de `permission denied`, porque `v_bitacora` tiene un `join` y no es actualizable: el error de vista llega antes que el de permisos. El permiso se comprueba aparte en el caso 26a.

### Decisiones que toma el plan (avísame si no estás de acuerdo; no bloquean)
- **Criterios de cada tarjeta = los del listado destino** (para CP-09.1.1):
  - Egresos por aprobar: `estado = 'pendiente'`, todos los meses (como el chip "Por aprobar"; por D14 no hay históricos pendientes).
  - Facturas en borrador: `estado = 'borrador'`, todos los años (destino con `anio=Todos`).
  - Costos directos sin vínculo **en meses abiertos**: naturaleza efectiva `directo`, sin vínculo, `estado <> 'rechazado'`, mes **no** cerrado (igual que `esDirectoSinVinculoAbierto`; incluye los pendientes, como `counts()`).
  - Horas a demanda sin facturar: mismo criterio que `v_horas_a_demanda` (incluye tickets de meses cerrados, D10). El número de la tarjeta son las **horas** (`'2.75 h'`) y la nota los tickets y el monto, como el prototipo.
  - Contratos vencidos, por vencer o sin fin: `v_contratos.estado <> 'vigente'` (chip "Requieren atención").
  - Proyectos en curso sin presupuesto: `estado = 'en_curso'` y `venta_presup` nula o 0 (chip "Sin presupuesto").
  - Técnicos sin costo hora: `tipo = 'planilla'` y `horas_productivas` nula, **activos e inactivos**, como el listado de Personal (que muestra "falta" en todos). Personal se abre sin filtro (no tiene chips), como el prototipo.
- **Insignias del menú (CP-09.1.4)**, como el prototipo: Inicio = egresos por aprobar + borradores; Facturación = borradores; Egresos = egresos por aprobar; Horas y tickets = tickets a demanda sin facturar; Cierre de periodo = meses abiertos. Con 0 no se muestra. Se recargan **al cambiar de ruta** (`route.name`), así se actualizan tras aprobar, emitir o cerrar sin acoplar los demás stores.
- **Accesos rápidos** ("Nueva factura", "Registrar egreso", "Registrar horas", "Carga masiva") **se ocultan según el permiso** (`factura.registrar`, `egreso.registrar`, `horas.registrar`, `carga.contabilizar`), como en el resto de las vistas. Gerencia, aprobador, cierre y maestros ven Inicio sin accesos. El prototipo los muestra siempre (un solo usuario).
- **KPI del "año en curso"** = año de `fecha_hoy()` (A7), meses de ese año en `v_resultado_mes` (abiertos y cerrados). Cuatro KPI como el prototipo (la HU nombra tres; se agrega "utilidad operativa", que el prototipo sí tiene).
- **Bitácora, columna Usuario:** "Tú" (etiqueta `ink`) si `usuario_id` es el de la sesión; el nombre del perfil (etiqueta `mut`) si es otro; **"Migración"** (`mut`) si `origen = 'migracion'`. Chips del prototipo: "Todos", "Tú", "Otro usuario" (incluye la migración).
- **Detalle de maestros:** "Modificar …" y "Cambiar parámetros" → `campo: antes → después` unidos con `' · '`; "Crear …" y "Eliminar …" → `campo: valor` de los campos no nulos. Se ocultan los campos técnicos (`id`, `codigo`, `nombre_norm`, `alias_norm`, `creado_en`, `actualizado_en`, `asignado_en`, `asignado_por`). Booleanos → "sí"/"no"; nulos → "—". Etiquetas legibles con un mapa (`horas_productivas` → "horas productivas", `venta_presup` → "venta presupuestada", …); sin mapa, `_` → espacio.
- **Orden de la bitácora:** `ts desc, id desc` (dos acciones de la misma transacción tienen el mismo `ts`; el `id` decide).
- **La acción de las entradas de maestros es la del trigger** ("Modificar subcategoría", no "Reclasificar subcategoría" del prototipo): HU-09.2 Esc. 3 pide literalmente "Crear …" o "Modificar …".

---

## Alcance frente a otras épicas

| Tema | Épica dueña | Qué entra en EP-09 | Qué NO entra |
|---|---|---|---|
| Acciones de carga masiva (Contabilizar carga, Revertir carga, Agregar alias) | EP-04 | La bitácora las mostrará sin cambios cuando existan (`v_bitacora` es genérica) | Las RPC y sus entradas. CP de HU-09.2 Esc. 1 para esas acciones queda **diferido** |
| Insignia de meses abiertos en "Cierre de periodo" | EP-07 la dejó a EP-09 | Sí, desde `v_pendientes_inicio.meses_abiertos` | — |
| KPI del año | EP-08 (reportes) | Suma simple de `v_resultado_mes` del año en curso | Reportes por línea, segmento, CSV |
| Usuarios ("Crear usuario", "Modificar rol de usuario") | EP-11 | Se ven en la bitácora (trigger ya existe) con `registro_texto` legible | La pantalla de usuarios |
| Detección de duplicados | EP-05 | Se reutiliza `detectarDuplicados` | Cambiar el algoritmo |

---

## Diseño SQL — Migración 007

Archivo: `supabase/migrations/20261206180000_inicio.sql`.
- **Reversible: SÍ**, con `supabase/rollback/20261206180000_inicio.down.sql`.
- **Destructiva: NO.** Crea vistas (y, con la pregunta 1 = A, una función y dos triggers). No toca filas.
- **Dependencias:** 001 a 006. Usa `bitacora`, `perfiles`, `clientes`, `tecnicos`, `proyectos`, `egresos`, `facturas`, `periodos`, `parametros`, `interno.usuario_activo`, `interno.mes_cerrado`, `public.fecha_hoy()` (002), `v_egresos`, `v_tickets` (001), `v_contratos` (002) y `v_periodos` (006).
- Cabecera: "GATE 1: sin cambios de tablas ni checks" + la opción elegida en la pregunta 1.

### 1. (Solo con la pregunta 1 = A) Bitácora inmutable

- **`interno.bitacora_inmutable() returns trigger`** (`language plpgsql`, `set search_path = ''`): `raise exception 'BITACORA_INMUTABLE' using errcode = 'P0001', detail = tg_op;`.
- `create trigger bitacora_inmutable before update or delete on public.bitacora for each row execute function interno.bitacora_inmutable();`
- `create trigger bitacora_sin_truncate before truncate on public.bitacora for each statement execute function interno.bitacora_inmutable();`
- `revoke all on function interno.bitacora_inmutable() from public, anon, authenticated;`
- Comentario en la cabecera: no hay excepción para la migración (solo inserta).

### 2. Vistas (`security_invoker = true`; `revoke all … from anon, authenticated; grant select … to authenticated`)

**`v_pendientes_inicio`** — **una sola fila** (o ninguna si el usuario está inactivo). Cada conteo con `coalesce(…, 0)`; sin subconsultas por fila (una CTE o subconsulta escalar por concepto).

| Columna | Tipo | Cálculo |
|---|---|---|
| `hoy` | date | `public.fecha_hoy()` |
| `umbral` | numeric | `parametros.umbral` (nota de la tarjeta 1) |
| `egresos_por_aprobar_n` | integer | `count(*)` de `egresos` con `estado = 'pendiente'` |
| `borradores_n` | integer | `count(*)` de `facturas` con `estado = 'borrador'` |
| `directos_sin_vinculo_n`, `directos_sin_vinculo_monto` | integer, numeric | `v_egresos` con `directo_sin_vinculo and estado <> 'rechazado' and not interno.mes_cerrado(mes)` (o `left join periodos` con `estado = 'cerrado'` excluido): cantidad y suma de `monto` |
| `horas_demanda_tickets`, `horas_demanda_horas`, `horas_demanda_monto` | integer, numeric, numeric | `v_tickets` con `contrato_id is null and proyecto_id is null and estado_facturacion = 'sin_facturar'`: cantidad, suma de `horas_cobrar` y suma de `valor` (mismo criterio que `v_horas_a_demanda`, sin pasar por `v_tickets_listado`) |
| `contratos_atencion_n` | integer | `v_contratos` con `estado <> 'vigente'` |
| `proyectos_sin_presupuesto_n` | integer | `proyectos` con `estado = 'en_curso' and coalesce(venta_presup, 0) = 0` |
| `tecnicos_sin_costo_n` | integer | `tecnicos` con `tipo = 'planilla' and horas_productivas is null` |
| `meses_abiertos` | date[] | `array_agg(mes order by mes)` de `v_periodos` con `estado = 'abierto'` (`'{}'` si ninguno) |

`where interno.usuario_activo()` en la fila final (los agregados sobre tablas con RLS darían ceros, no cero filas; así el comportamiento es igual a `v_periodos`).

**`v_bitacora`** — una fila por entrada, sin orden (el orden lo pide el servicio):

| Columna | Cálculo |
|---|---|
| `id`, `ts`, `usuario_id`, `origen`, `accion`, `entidad`, `registro`, `detalle`, `datos` | De `bitacora` |
| `fecha_hora` | `to_char(b.ts at time zone 'America/New_York', 'YYYY-MM-DD HH24:MI')` (A7; formato del prototipo) |
| `usuario_nombre` | `perfiles.nombre` (`left join` por `usuario_id`; nulo en la migración) |
| `registro_texto` | `case b.entidad when 'parametros' then 'Parámetros' when 'clientes' then coalesce(c.nombre, b.registro) when 'tecnicos' then coalesce(t.nombre, b.registro) when 'usuario_roles' then coalesce(pu.nombre, b.registro) else b.registro end`, con `left join clientes c on b.entidad = 'clientes' and c.codigo = b.registro`, `left join tecnicos t on b.entidad = 'tecnicos' and t.codigo = b.registro` y `left join perfiles pu on b.entidad = 'usuario_roles' and pu.id::text = b.registro` |

Sin filtro extra: la RLS de `bitacora` (security invoker) ya devuelve 0 filas a un usuario inactivo. La vista tiene `join`, así que no es actualizable; igual se revoca todo y solo se da `select`.

### 3. Permisos

- `revoke all on public.v_pendientes_inicio, public.v_bitacora from anon, authenticated; grant select on public.v_pendientes_inicio, public.v_bitacora to authenticated;`
- `bitacora` sigue **sin** `insert/update/delete/truncate` para `authenticated` (no se toca).

### 4. Rollback `supabase/rollback/20261206180000_inicio.down.sql`

En `begin … commit`:
- `drop view if exists public.v_bitacora, public.v_pendientes_inicio;`
- Con la pregunta 1 = A: `drop trigger if exists bitacora_sin_truncate on public.bitacora; drop trigger if exists bitacora_inmutable on public.bitacora; drop function if exists interno.bitacora_inmutable();`
- **No destructivo:** la bitácora conserva todas sus filas. Se prueba que la 007 se reaplica limpia.

### 5. Documentación

- `documentacion/03-modelo-datos.md`:
  - Cabecera: entregable 007 y conteo de `humo_inicio.sql`.
  - Sección "Migración 007 · Inicio y bitácora (EP-09)": SQL, reversible, destructiva, dependencias, GATE 1 (opción de la pregunta 1).
  - Vistas de la 007 (tabla con `v_pendientes_inicio` y `v_bitacora`); actualizar la línea 151 (`v_pendientes_inicio` ya existe).
  - Criterios verificables: con la pregunta 1 = A, "Nadie modifica ni borra la bitácora, ni siquiera el dueño de la tabla".
  - Pruebas: `humo_inicio.sql` y la indicación de correr los seis humos anteriores sobre una base con la 007.
- `documentacion/02-arquitectura.md`: línea 187, agregar `v_bitacora`.

### Códigos de error

Ninguno nuevo para el front. `BITACORA_INMUTABLE` (pregunta 1 = A) solo lo ve quien opera la base; se documenta en 03-modelo-datos.

---

## Contrato front ↔ BD (para que B, C y D avancen en paralelo)

```ts
// servicios/inicio.ts
interface FilaPendientesInicio {
  hoy: string                         // 'YYYY-MM-DD'
  umbral: number
  egresos_por_aprobar_n: number
  borradores_n: number
  directos_sin_vinculo_n: number; directos_sin_vinculo_monto: number
  horas_demanda_tickets: number; horas_demanda_horas: number; horas_demanda_monto: number
  contratos_atencion_n: number
  proyectos_sin_presupuesto_n: number
  tecnicos_sin_costo_n: number
  meses_abiertos: string[]            // ['2026-10-01', …] ascendente
}
interface FilaResultadoMes {           // v_resultado_mes (006)
  mes: string; ingresos: number; costo_directo: number; mano_obra: number
  utilidad_bruta: number; utilidad_operativa: number
}
leerPendientesInicio(): Promise<FilaPendientesInicio | null>   // from('v_pendientes_inicio').select('*').maybeSingle()
listarResultadoMeses(): Promise<FilaResultadoMes[]>           // from('v_resultado_mes').select('mes, ingresos, costo_directo, mano_obra, utilidad_bruta, utilidad_operativa').order('mes')

// servicios/bitacora.ts
interface FilaBitacora {
  id: number
  ts: string
  fecha_hora: string                  // 'YYYY-MM-DD HH:mm' en America/New_York
  usuario_id: string | null
  usuario_nombre: string | null
  origen: 'app' | 'migracion'
  accion: string
  entidad: string
  registro: string
  registro_texto: string
  detalle: string | null
  datos: Record<string, unknown> | null
}
listarBitacora(): Promise<FilaBitacora[]>          // leerTodasLasFilas sobre v_bitacora .order('id') .range(); el dominio ordena ts desc, id desc
ultimosMovimientos(n = 8): Promise<FilaBitacora[]> // from('v_bitacora').select('*').order('ts', desc).order('id', desc).limit(n)
```

---

## Archivos a crear/modificar

### Chunk A — Base de datos y documentación (independiente del front)
- `supabase/migrations/20261206180000_inicio.sql` — **crear** — secciones 1 (si pregunta 1 = A) a 3.
- `supabase/rollback/20261206180000_inicio.down.sql` — **crear** — sección 4. **Nunca** en `migrations/`.
- `supabase/tests/humo_inicio.sql` — **crear** — casos del plan de pruebas, con la estructura de `humo_cierre.sql` (copiar sus `pg_temp.hoy/mes/ym/dia`, `probar`, `afirmar`).
- `documentacion/03-modelo-datos.md` y `documentacion/02-arquitectura.md` — **modificar** — sección 5.
- **No toca** los humos existentes. Si alguno falla con la 007, se corrige la 007.

### Chunk B — Dominio puro (TS sin Vue ni Supabase)

**`src/dominio/inicio.ts`** — **crear**:
- Tipos estructurales mínimos (`PendientesInicio` = subconjunto de `FilaPendientesInicio`; `ResultadoMes`), `DestinoRuta` (objeto plano `{ name, query? }`, sin tipos de `vue-router`) y `TarjetaPendiente { clave, titulo, conteo: string, nota, clase: 'ok' | 'crit' | '', etiqueta: 'Al día' | 'Afecta el cierre' | null, cta: 'Ver' | 'Resolver', destino: DestinoRuta }` (estructuralmente igual al tipo de D2).
- Constantes del prototipo: `TITULO_INICIO = 'Qué hay que hacer hoy'`, `SUBTITULO_PENDIENTES = 'Lo amarillo bloquea o distorsiona el cierre del mes'`, `NOTA_KPI = 'Solo cuenta facturas emitidas y egresos aprobados.'`.
- `subtituloInicio(hoy, mesesAbiertos)` → `'Hoy es 2026-12-05 · Meses abiertos: Oct 2026, Nov 2026, Dic 2026'` (con `etiquetaMes`); sin meses abiertos → `'Hoy es … · Todos los meses están cerrados'`.
- `tarjetasPendientes(p, duplicados: number)` → las 8 tarjetas en el orden de `pg_inicio`:

| Clave | Título | Conteo | Nota (si > 0) | Crítica | Destino |
|---|---|---|---|---|---|
| `por_aprobar` | Egresos por aprobar | entero con miles | `'Desde ' + formatoMonedaEntera(umbral) + ' requieren aprobación'` | sí | `{ name: 'egresos', query: { chip: 'Por aprobar' } }` |
| `borradores` | Facturas en borrador | entero | `'No cuentan en el resultado hasta emitirse'` | sí | `{ name: 'facturacion', query: { chip: 'Borrador', anio: 'Todos' } }` |
| `sin_vinculo` | Costos directos sin vínculo en meses abiertos | entero | `formatoMoneda(monto) + ' sin factura asociada'` | sí | `{ name: 'egresos', query: { chip: 'Directos sin vínculo en meses abiertos' } }` |
| `horas_demanda` | Horas a demanda sin facturar | `formatoHoras(horas) + ' h'` si hay tickets; si no `'0'` | `'N tickets · ' + formatoMoneda(monto) + ' por facturar'` | sí | `{ name: 'horas' }` |
| `contratos` | Contratos vencidos, por vencer o sin fin | entero | `'Completa fechas de fin y bolsas de horas'` | no | `{ name: 'contratos', query: { chip: 'Requieren atención' } }` |
| `proyectos` | Proyectos en curso sin presupuesto | entero | `'Sin venta presupuestada no hay control de desvío'` | no | `{ name: 'proyectos', query: { chip: 'Sin presupuesto' } }` |
| `tecnicos` | Técnicos sin costo hora | entero | `'Faltan horas productivas en Personal'` | no | `{ name: 'personal' }` |
| `duplicados` | Clientes posiblemente duplicados | entero (pregunta 2) | `'Revisa y unifica para no partir el historial'` | no | `{ name: 'clientes', query: { chip: 'Posibles duplicados' } }` |

  Regla común (`rCards`): con conteo 0 → `nota = 'Al día'`, `clase = 'ok'`, `etiqueta = 'Al día'`, `cta = 'Ver'`; con conteo > 0 → `cta = 'Resolver'` y, si es crítica, `clase = 'crit'` y `etiqueta = 'Afecta el cierre'`.
- `contarDuplicados(duplicados)` → según la pregunta 2: (B) `porId.size` (clientes con parecidos); (A) `pares.length`. Recibe el resultado de `detectarDuplicados` (interfaz estructural `{ pares: unknown[]; porId: ReadonlyMap<number, unknown[]> }`).
- `insigniasMenu(p | null)` → `Record<string, number>`: `{ inicio: por_aprobar + borradores, facturacion: borradores, egresos: por_aprobar, horas: horas_demanda_tickets, cierre: meses_abiertos.length }`; con `null` → `{}`.
- `anioDe(hoy)` → `'2026'`; `tituloKpi(anio)` → `'Año 2026 a la fecha'`.
- `kpisAnio(filas, anio)` → filtra `mes` del año, suma con `redondear2` y devuelve 4 `TarjetaKpi`:
  - `{ etiqueta: 'ingresos', valor: formatoMonedaEntera(ing), nota: 'facturas emitidas', clave: true }`
  - `{ etiqueta: 'costos directos + mano de obra', valor: formatoMonedaEntera(dir + mo), nota: '$X directos · $Y mano de obra' }`
  - `{ etiqueta: 'utilidad bruta', valor, nota: 'margen ' + formatoPorcentaje(ub, ing) }`
  - `{ etiqueta: 'utilidad operativa', valor, nota: 'margen ' + formatoPorcentaje(uo, ing) }`

**`src/dominio/bitacora.ts`** — **crear**:
- `SUBTITULO_BITACORA = 'Todo queda registrado: nada se borra, se anula o se revierte con motivo.'`, `CHIPS_BITACORA = ['Todos', 'Tú', 'Otro usuario'] as const`, `PLACEHOLDER_BITACORA = 'Acción, registro o detalle'`, `VACIO_BITACORA = { titulo: 'Sin movimientos', sub: 'No hay registros que coincidan con la búsqueda.' }`, `TAMANO_PAGINA_BITACORA = 40`, `MOVIMIENTOS_INICIO = 8`.
- Tipo estructural `EntradaBitacora` (subconjunto de `FilaBitacora`).
- `CAMPOS_TECNICOS`, `ETIQUETA_CAMPO` (mapa) y `etiquetaCampo(clave)`.
- `valorCampo(v)` → `'—'` (null), `'sí'`/`'no'` (boolean), `String(v)`.
- `detalleBitacora(e)` → `e.detalle` si no es nulo; si no, según la regla de las decisiones (Modificar/Cambiar → `campo: antes → después`; Crear/Eliminar → `campo: valor`); vacío → `'—'`.
- `usuarioBitacora(e, usuarioSesion)` → `{ texto: 'Tú', tono: 'ink' } | { texto: nombre, tono: 'mut' } | { texto: 'Migración', tono: 'mut' }`.
- `ordenarBitacora(filas)` → `ts desc, id desc` (copia).
- `filtrarBitacora(filas, chip, busqueda, usuarioSesion)` → chip (`Tú`: `usuario_id === usuarioSesion`; `Otro usuario`: distinto, incluida la migración) y búsqueda con `normalizar(accion + ' ' + registro_texto + ' ' + detalleBitacora(e))`; conserva el orden.

**Pruebas:** `src/dominio/__tests__/inicio.spec.ts` y `src/dominio/__tests__/bitacora.spec.ts` — **crear**.

### Chunk C — Servicios y stores
- `src/servicios/inicio.ts` — **crear** — `leerPendientesInicio`, `listarResultadoMeses` (contrato de arriba).
- `src/servicios/bitacora.ts` — **crear** — `listarBitacora` (con `leerTodasLasFilas`, `.order('id')`), `ultimosMovimientos`.
- `src/stores/pendientes.ts` — **crear** — `usePendientesStore`: `fila`, `estado`, `error`, `cargar(forzar)`. **Deduplica la carga en curso** (guarda la promesa y la devuelve si ya hay una): la piden a la vez el menú y el Inicio. Un error queda en `error` y **no se propaga** (el menú no debe romper ninguna pantalla).
- `src/stores/inicio.ts` — **crear** — `useInicioStore`: `resultados`, `movimientos`, `estado`, `error`, `cargar()` (las dos lecturas en paralelo; error con `traducirError`).
- `src/stores/bitacora.ts` — **crear** — `useBitacoraStore`: `filas` (ya ordenadas con `ordenarBitacora`), `estado`, `error`, `chip` (`'Todos'`), `busqueda`, `visibles` (computado con `filtrarBitacora` y `useSesionStore().usuarioId`), `cargar(forzar)`.
- `src/__tests__/apoyo/supabaseFalso.ts` — **modificar (compatible)** — agregar `limit: vi.fn(() => constructor)` al constructor (hoy no existe y `ultimosMovimientos` lo usa). Ningún spec existente cambia.
- Pruebas — **crear**: `src/servicios/__tests__/inicio.spec.ts`, `src/servicios/__tests__/bitacora.spec.ts`, `src/stores/__tests__/pendientes.spec.ts`, `src/stores/__tests__/inicio.spec.ts`, `src/stores/__tests__/bitacora.spec.ts`.

### Chunk D2 — Componentes compartidos y listados destino (independiente de B y C)
- `src/components/datos/tipos.ts` — **modificar** — tipo `TarjetaPendiente` (mismo de B) y `DestinoRuta`.
- `src/components/datos/TarjetasPendientes.vue` — **crear** — presentacional (`props: { items: TarjetaPendiente[] }`), marcado de `rCards`: `div.app-pend` > `div.app-pcard` (+ `clase`) con `span.app-pcard__n`, `EtiquetaEstado` si hay `etiqueta`, `div.app-pcard__l`, `div.app-pcard__note` y un `RouterLink` `itu-btn itu-btn--tertiary itu-btn--s` con el `cta`, `Icono nombre="arrow"` y `aria-label` = `'{cta}: {titulo}'` (dos botones con el mismo texto "Resolver" deben distinguirse).
- `src/components/datos/EtiquetaEstado.vue` — **modificar** — `'Afecta el cierre'` en `AMARILLOS` (`p-warn` del prototipo).
- `src/views/maestros/ClientesView.vue`, `ContratosView.vue`, `ProyectosView.vue` — **modificar** — en `onMounted`, aplicar `?chip=` si está en `CHIPS_CLIENTE` / `CHIPS_CONTRATO` / `CHIPS_PROYECTO`, igual que `EgresosView` (comentario: "Las tarjetas de Inicio abren la lista ya filtrada").
- Pruebas: `src/components/datos/__tests__/TarjetasPendientes.spec.ts` — **crear**; `EtiquetaEstado.spec.ts` — **modificar** (caso nuevo); un caso de `?chip=` por cada listado en el spec de maestros existente (`MaestrosFlujos.spec.ts`) o en un spec nuevo `src/views/__tests__/MaestrosChipRuta.spec.ts` (preferido: no toca specs existentes).

### Chunk D1 — Vistas, menú y apoyo de pruebas (depende de B, C y D2)
- `src/components/datos/TablaBitacora.vue` — **crear** — envuelve `TablaDatos` con las 5 columnas del prototipo (`Fecha y hora` → `fecha_hora`, orden por `ts`; `Usuario` → ranura con `EtiquetaEstado` y el `tono` de `usuarioBitacora`; `Acción`; `Registro` → `registro_texto`; `Detalle` → `detalleBitacora`). Props: `filas`, `tamanoPagina`, `sinOrden`, `cargando`, `vacio`. **`filasAbribles: false`** y ningún botón por fila (Esc. 2).
- `src/views/InicioView.vue` — **reescribir**:
  - `EncabezadoPantalla` kicker "Operación", título `TITULO_INICIO`, subtítulo `subtituloInicio`. Acciones (`RouterLink`, ocultas con `puede`): "Nueva factura" → `facturacion-nueva` (acción destacada), "Registrar egreso" → `egresos-nuevo`, "Registrar horas" → `horas-nuevo`, "Carga masiva" → `carga`.
  - Sección "Pendientes" (sub `SUBTITULO_PENDIENTES`) con `TarjetasPendientes` y `tarjetasPendientes(pendientes.fila, contarDuplicados(clientes.duplicados))`.
  - Sección `tituloKpi(anio)` con `TarjetasKpi` (`kpisAnio`) y la nota `NOTA_KPI` (texto `mut`).
  - Sección "Últimos movimientos" con `TablaBitacora` (`tamanoPagina 0`, `sinOrden`, `inicio.movimientos`) y el enlace "Ver bitácora" → `bitacora` en la cabecera de la sección.
  - Al montar: `pendientes.cargar(true)`, `inicio.cargar()`, `useClientesStore().cargar()`. Error de cualquiera → `itu-note--error` con el mensaje traducido; las secciones que sí cargaron se muestran.
- `src/views/BitacoraView.vue` — **reescribir** — `EncabezadoPantalla` kicker "Control", título "Bitácora", subtítulo `SUBTITULO_BITACORA`; `BarraFiltros` (`v-model:busqueda`, `v-model:chip`, `PLACEHOLDER_BITACORA`, `CHIPS_BITACORA`); `TablaBitacora` con `store.visibles`, `tamanoPagina 40`, `VACIO_BITACORA`. Sin botones de acción. Al montar: `store.cargar(true)`.
- `src/router/menu.ts` — **modificar** — quitar `insignia` de `ItemMenu` (o dejarla documentada como "la calcula el menú desde v_pendientes_inicio").
- `src/components/layout/AppSidebar.vue` — **modificar** — `const insignias = computed(() => insigniasMenu(pendientes.fila))`; muestra `itu-badge` con `insignias[item.ruta]` si es > 0 (mismo `aria-label` de hoy). `watch(() => route.name, () => void pendientes.cargar(true), { immediate: true })`.
- `src/__tests__/apoyo/montarInicio.ts` — **crear** — fila de `v_pendientes_inicio` de las HU (3 egresos por aprobar, 0 borradores, 2 directos sin vínculo por $500, 3 tickets / 2.75 h / $178.75, 3 contratos, 2 proyectos, 1 técnico, meses abiertos Oct–Dic 2026, `hoy = 2026-12-05`, umbral 1000); `v_resultado_mes` con meses de 2025 y 2026 (para probar el filtro del año); `v_clientes_listado` con "Reardon Yacht" y "Reardon Yatch"; 10 filas de `v_bitacora` (una de migración, una del usuario de la sesión `u-1`, una de "Modificar técnico" con `detalle` nulo y `datos`); reutiliza `datosDeEgresos`, `datosDeFacturacion` y los datos de maestros (destinos de las tarjetas). `abrirInicio(ruta, roles)`, `desmontar()`.
- Pruebas de vista — **crear**: `src/views/__tests__/InicioView.spec.ts`, `src/views/__tests__/InicioFlujos.spec.ts`, `src/views/__tests__/BitacoraView.spec.ts`, `src/components/layout/__tests__/AppSidebarInsignias.spec.ts`.

### Paralelización
- **A** es totalmente independiente: SQL y documentación.
- **B**, **C** y **D2** van **en paralelo**: no comparten archivos. C importa de B solo tipos y `ordenarBitacora`/`filtrarBitacora`/`traducirError`; si B no terminó, C usa los tipos del contrato y deja las funciones importadas (B las publica con esas firmas).
- **D1** va **después** de B, C y D2.
- **Archivos compartidos y su único dueño:**
  - C: `supabaseFalso.ts`.
  - D2: `components/datos/tipos.ts`, `EtiquetaEstado.vue`, `ClientesView.vue`, `ContratosView.vue`, `ProyectosView.vue`.
  - D1: `menu.ts`, `AppSidebar.vue`, `InicioView.vue`, `BitacoraView.vue`.
  - Nadie toca `errores.ts`, `rutas.ts` ni `AppShell.vue`.

---

## Plan de pruebas

### Camino feliz
- **Inicio (analista):** con la fila de ejemplo, se ven las 8 tarjetas en orden, los 4 KPI del año 2026 y las 8 entradas más recientes de la bitácora; "Resolver" de "Egresos por aprobar" lleva a Egresos con "Por aprobar" aplicado.
- **Bitácora:** el analista emite una factura (humo) y la entrada "Emitir factura" es la primera de `v_bitacora` ordenada `ts desc, id desc`, con fecha y hora, usuario, `Factura N` y "cliente · $total". En el front, la tabla muestra la primera fila con "Tú".

### Bordes y errores (además de los CP)
- Todas las tarjetas en 0 → 8 tarjetas "Al día" / "Ver", sin "Afecta el cierre".
- Horas a demanda con 0 tickets → conteo `'0'` (no `'0.00 h'`), "Al día".
- Un egreso directo sin vínculo **de un mes cerrado** no cuenta; uno **rechazado** tampoco; uno **pendiente** sí.
- Ticket a demanda de un mes cerrado sí cuenta (D10).
- `v_pendientes_inicio` como usuario inactivo → 0 filas; el menú no muestra insignias y el Inicio no se rompe.
- Error de red al cargar pendientes → el menú queda sin insignias (sin error visible en otras pantallas); el Inicio muestra "No se pudo conectar con el servidor…".
- KPI con ingresos 0 → margen con el texto que da `formatoPorcentaje` para 0 (sin `NaN`).
- KPI: los meses de 2025 de `v_resultado_mes` no suman en "Año 2026 a la fecha".
- Bitácora: entrada de migración → usuario "Migración"; chip "Tú" la excluye y "Otro usuario" la incluye.
- Bitácora: búsqueda `"tecnico"` encuentra "Modificar técnico" (sin tildes); búsqueda sin resultados → "Sin movimientos" / "No hay registros que coincidan con la búsqueda.".
- Bitácora con 41 filas → paginador (40 por página).
- "Modificar técnico" con `datos = { horas_productivas: { antes: null, despues: 152 }, actualizado_en: … }` → detalle `'horas productivas: — → 152'` (sin el campo técnico).
- "Cambiar parámetros" → registro "Parámetros" (de `registro_texto`).
- Una actualización de maestro **sin cambios** no deja entrada (ya lo hace el trigger; el humo lo confirma).
- Gerencia, aprobador, cierre y maestros ven Inicio y Bitácora; **no** ven los accesos rápidos.

### Criterios de aceptación → casos de prueba

**Unitarias de dominio (`inicio.spec.ts`)**

| CP / Esc. | Afirmación |
|---|---|
| HU-09.1 Esc. 1 / CP-09.1.1 | `tarjetasPendientes` con 3 egresos por aprobar → tarjeta "Egresos por aprobar" con conteo `'3'`, `clase 'crit'`, `etiqueta 'Afecta el cierre'`, `cta 'Resolver'`, nota `'Desde $1,000 requieren aprobación'` |
| HU-09.1 Esc. 2 / CP-09.1.2 | 0 borradores → `'0'`, nota `'Al día'`, `clase 'ok'`, `cta 'Ver'` |
| HU-09.1 Esc. 3 / CP-09.1.3 | Destino de cada una de las 8 tarjetas (tabla de B); "Clientes posiblemente duplicados" → `{ name: 'clientes', query: { chip: 'Posibles duplicados' } }` |
| HU-09.1 Esc. 4 | `kpisAnio(filas 2025+2026, '2026')` → 4 KPI con ingresos, "costos directos + mano de obra" con la nota de desglose, utilidad bruta y operativa con su margen |
| CP-09.1.4 | `insigniasMenu` → inicio = 3 + borradores, facturacion, egresos, horas = tickets, cierre = 3; con `null` → `{}` |
| Otros | `subtituloInicio`; tarjeta de horas (`'2.75 h'`, `'3 tickets · $178.75 por facturar'`); "Técnicos sin costo hora" no crítica (sin etiqueta); `contarDuplicados` según la pregunta 2 |

**Unitarias de dominio (`bitacora.spec.ts`)**

| CP / Esc. | Afirmación |
|---|---|
| HU-09.2 Esc. 1 / CP-09.2.2 | `detalleBitacora` de "Anular factura" devuelve el motivo tal cual (`detalle` no nulo) |
| HU-09.2 Esc. 3 / CP-09.2.4 | "Modificar técnico" → `'horas productivas: — → 152'`; "Crear contrato" → `'fee: 1850 · horas incluidas: 10 · …'` sin `id`, `codigo` ni nulos; booleanos `'sí'`/`'no'` |
| Esc. 1 (usuario) | `usuarioBitacora` → "Tú" (`ink`), nombre (`mut`), "Migración" (`mut`) |
| Orden | `ordenarBitacora` → `ts desc`, y con `ts` igual, `id desc` |
| Filtros | Chips "Tú" / "Otro usuario"; búsqueda sin tildes sobre acción, registro y detalle derivado |

**Servicios y stores:**
- `leerPendientesInicio` lee `v_pendientes_inicio` con `maybeSingle`; `listarResultadoMeses` lee `v_resultado_mes` ordenado por `mes`.
- `listarBitacora` pagina con `range` sobre `v_bitacora` ordenada por `id` (dos páginas con `responderTablaPaginada`); `ultimosMovimientos` ordena por `ts` y `id` descendentes y usa `limit(8)`.
- `pendientes.cargar` deduplica dos llamadas simultáneas (una sola lectura) y, con error, deja `error` sin lanzar.
- `bitacora.visibles` aplica chip y búsqueda con el `usuarioId` de la sesión.

**Permisos por rol (vistas):**

| Rol | Inicio (tarjetas, KPI, movimientos) | Accesos rápidos | Bitácora |
|---|---|---|---|
| analista | ✅ | ✅ los 4 | ✅ |
| aprobador, cierre, maestros, gerencia, admin | ✅ | ❌ | ✅ |

**Vistas:**
- `InicioView.spec.ts`: Esc. 1 (tarjeta con 3, clase `crit`, "Afecta el cierre", "Resolver"), Esc. 2 ("Al día" y "Ver"), Esc. 4 (KPI y 8 filas de movimientos con sus 5 columnas; accesos del analista), permisos de los accesos, error de carga, enlace "Ver bitácora".
- `InicioFlujos.spec.ts` (CP-09.1.3): pulsar cada una de las 8 tarjetas → llega a la ruta con el chip ya aplicado en el listado (Egresos "Por aprobar" y "Directos sin vínculo…", Facturación "Borrador" + año "Todos", Contratos "Requieren atención", Proyectos "Sin presupuesto", Clientes "Posibles duplicados", Horas y Personal sin filtro).
- `AppSidebarInsignias.spec.ts` (CP-09.1.4): insignias en Inicio, Facturación, Egresos, Horas y Cierre con los valores de la fila; sin insignia en los ítems con 0 y en Carga masiva; se recargan al navegar; sin respuesta configurada no rompe el menú.
- `BitacoraView.spec.ts`: CP-09.2.1 (primera fila "Emitir factura" con cliente y total), CP-09.2.2 (motivo visible en el detalle), **CP-09.2.3 (sin botones ni enlaces de editar/borrar en la tabla; las filas no se abren)**, CP-09.2.4 (filas "Crear contrato" y "Modificar técnico" con su detalle derivado), chips, búsqueda, vacío, paginado 40, error de carga.
- Specs de D2: `TarjetasPendientes.spec.ts` (marcado, clases, `aria-label`), `EtiquetaEstado.spec.ts` ("Afecta el cierre" amarillo), `MaestrosChipRuta.spec.ts` (`?chip=` válido se aplica; inválido se ignora).

**Humo SQL (`supabase/tests/humo_inicio.sql`)**

Fechas **relativas a `pg_temp.hoy()`**: `pg_temp.mes(k)`, `pg_temp.dia(k, n)` (con `n = 1` en M0 para no caer en el futuro) y contratos con `pg_temp.hoy() ± días`. Ningún contrato ni factura con fecha fija de calendario.

Semilla con `sifi.migracion = on`:
- **Usuarios:** admin `:A`, analista `:B`, aprobador `:P`, cierre `:K`, maestros `:M`, gerencia `:G`, gerencia inactivo `:I`.
- **Parámetros:** por defecto (umbral 1000, alerta 30 días).
- **Maestros:** clientes "Brickell Dental Group", "Reardon Yacht", "Reardon Yatch"; servicios `MI:HD:LA`, `BI:OS:LA`; técnicos T01 planilla con horas productivas, T02 planilla sin horas, T03 subcontratado sin horas, T04 planilla sin horas e inactivo; contratos K1 vigente (`inicio = hoy − 400`, `fin = hoy + 365`), K2 vencido (`fin = hoy − 10`), K3 por vencer (`fin = hoy + 10`), K4 sin fin; proyectos P1 en curso con venta 5000, P2 en curso sin venta, P3 en curso con venta 0, P4 cerrado sin venta, P5 suspendido sin venta; subcategorías directa (Licencias) y general (Renta).
- **M2 cerrado** (fila en `periodos`, insertada al final como la migración); M1 y M0 sin fila (abiertos).
- **Facturas:** 2001 emitida en M2; 2101 emitida en M1; 2102 borrador en M1; 2201 borrador en M0.
- **Egresos:** M1 pendiente $1,500 (Renta) y pendiente $2,000 (Renta); M0 pendiente $1,200 (Renta); directos aprobados sin vínculo en M2 ($100), M1 ($200) y M0 ($300); directo rechazado sin vínculo en M0 ($50, con motivo); directo aprobado vinculado a 2101-1 en M1.
- **Tickets a demanda sin facturar:** M2 1 h (con `_cierre` cargados: 1 / 65 / 34.70), M1 1.10 h, M0 0.30 h; uno a demanda vinculado a 2101-1 (facturado); uno del contrato K1.

| # | Caso | Espera |
|---|---|---|
| 1 | `v_pendientes_inicio` como `:G` | 1 fila; `hoy = fecha_hoy()`; `umbral = 1000` |
| 2 | Como `:I` (inactivo) / como `anon` | 0 filas / sin permiso |
| 3 | **CP-09.1.1** egresos por aprobar | 3 = `count(*)` de `v_egresos_listado` con `estado = 'pendiente'` |
| 4 | **CP-09.1.1** borradores | 2 = `count(*)` de `v_facturas_listado` con `estado = 'borrador'` |
| 5 | **CP-09.1.1** directos sin vínculo en meses abiertos | n = 2, monto = 500 (excluye M2 cerrado, el rechazado y el vinculado) = conteo de `v_egresos_listado` con `estado <> 'rechazado' and not mes_cerrado and naturaleza = 'directo' and vinculo is null` |
| 6 | **CP-09.1.1** horas a demanda | tickets 3, horas 2.75, monto 178.75 = sumas de `v_horas_a_demanda` (incluye el ticket de M2 cerrado, D10) |
| 7 | **CP-09.1.1** contratos | 3 = `v_contratos` con `estado <> 'vigente'`; existen K2 `vencido`, K3 `por_vencer` y K4 `sin_fecha_fin` (prueba que las fechas relativas funcionan) |
| 8 | **CP-09.1.1** proyectos | 2 (P2 y P3) = `v_proyectos` con `estado = 'en_curso' and coalesce(venta_presup, 0) = 0` |
| 9 | **CP-09.1.1** técnicos | 2 (T02 y T04) = `v_costo_hora` con `tipo = 'planilla' and costo_hora is null` |
| 10 | Meses abiertos | `meses_abiertos = array[M1, M0]` = meses `abierto` de `v_periodos` |
| 11 | `v_bitacora` como `:G` | Filas con `fecha_hora ~ '^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$'`; las de la semilla con `origen = 'migracion'` y `usuario_nombre` nulo |
| 12 | `v_bitacora` como `:I` / `anon` | 0 filas / sin permiso |
| 13 | **CP-09.2.1:** `:B` `emitir_factura` en M0 para Brickell | Primera fila (`order by ts desc, id desc`): `accion = 'Emitir factura'`, `registro = 'Factura N'`, `detalle` contiene `'Brickell Dental Group'` y `'$'`, `usuario_nombre = 'Analista'` |
| 14 | **CP-09.2.2:** `:B` `anular_factura` con `'Cliente pidió nota de crédito'` | Primera fila `'Anular factura'` con `detalle` = el motivo |
| 15 | `:B` `guardar_borrador` y `eliminar_borrador` de 2102 | Entradas "Guardar borrador" y "Eliminar borrador"; `borradores_n` baja en 1 |
| 16 | `:B` `registrar_egreso`; `:P` `aprobar_egreso` ($1,500 de M1) y `rechazar_egreso` ($2,000 de M1, con motivo); `:B` `vincular_egreso` (directo de M0) | Entradas "Registrar egreso", "Aprobar egreso", "Rechazar egreso" (detalle con el motivo) y "Corregir vínculo"; `egresos_por_aprobar_n` y `directos_sin_vinculo_n` cambian en consecuencia |
| 17 | `:B` `registrar_horas` | Entrada "Registrar horas" |
| 18 | `:M` `guardar_cliente` (crear y luego modificar) y `unificar_clientes` (Reardon Yatch → Reardon Yacht) | "Crear cliente" con `registro_texto` = nombre; "Modificar cliente" con `datos` solo con las claves cambiadas; "Unificar clientes" |
| 19 | **CP-09.2.4 / Esc. 3:** como `:M`, `insert` de un contrato, `update` de `tecnicos.horas_productivas` de T02, `insert`/`update` de servicio, proyecto y subcategoría | "Crear contrato" (`registro = 'CTR-005'`), "Modificar técnico" (`registro_texto` = nombre de T02, `datos ? 'horas_productivas'`), "Crear/Modificar servicio", "Crear/Modificar proyecto", "Crear/Modificar subcategoría". Además `tecnicos_sin_costo_n` baja a 1 |
| 20 | Actualización sin cambios de un técnico | Sin entrada nueva |
| 21 | `:M` cambia `parametros.alerta_dias` | "Cambiar parámetros" con `registro_texto = 'Parámetros'` |
| 22 | `:K` `cerrar_mes(M1, justificación de 10+ caracteres)` (tras resolver sus bloqueos en 15 y 16) | "Cerrar mes" con `detalle = 'Justificación: …'`; `directos_sin_vinculo` deja de contar el de M1; `meses_abiertos = array[M0]` |
| 23 | `:K` `reabrir_mes(M1, motivo)` | "Reabrir mes" con el motivo; los conteos vuelven a incluir M1 |
| 24 | **CP-09.2.3 / Esc. 2:** como `:A` y `:B`: `update`, `delete`, `insert` y `truncate` sobre `bitacora`; `insert`/`update` sobre `v_bitacora` | `permission denied` en todos |
| 25 | (Pregunta 1 = A) Como dueño (sin `set role`): `update bitacora …`, `delete from bitacora …`, `truncate bitacora` | `BITACORA_INMUTABLE` ×3; el conteo de filas no cambia. Los casos 13 a 23 prueban que `insert` sigue funcionando |
| 26 | Permisos | `authenticated` solo tiene `select` en las 2 vistas; `anon` nada; `interno.bitacora_inmutable` no la ejecuta `authenticated` |
| 27 | `search_path` | `interno.bitacora_inmutable` con `proconfig` `search_path=""` |
| 28 | Rollback (aparte) | El `.down.sql` quita vistas (y trigger y función); `bitacora` conserva sus filas; la 007 se reaplica sin errores |

**Regresión obligatoria:** `humo_esquema_inicial.sql` (32), `humo_maestros.sql` (51), `humo_facturacion.sql` (126), `humo_egresos.sql` (151), `humo_horas.sql` (141) y `humo_cierre.sql` (117), cada uno en una base limpia con stub + 001…007. Todos ✅ (ninguno hace `update`/`delete` sobre `bitacora` salvo el caso que ya espera `permission denied`). **Ojo:** `humo_cierre.sql` sigue con el contrato fijo 2026–2027 (hallazgo de EP-07); fuera de alcance aquí, pero si en la fecha de la regresión ya falla, no es por la 007. Y la suite completa de Vitest sin cambios en sus expectativas.

---

## Riesgos, hallazgos y sugerencias

### Riesgos técnicos
- **Volumen de la bitácora leída completa.** Hoy son pocas filas (la migración solo registra maestros), pero crece con cada acción y `datos` de "Crear …" trae la fila entera. Con la lectura completa en páginas de 1,000 es aceptable hasta unas decenas de miles de filas. Si en staging la pantalla tarda más de 1 s, pasar a paginado y búsqueda en el servidor (`range` + `count`, búsqueda sobre una columna normalizada en la vista). Es un cambio solo de `servicios/bitacora.ts` y del store.
- **`v_pendientes_inicio` se consulta en cada navegación** (insignias). Agrega `v_tickets` y `v_egresos` completos (~13,000 filas). Se esperan milisegundos; si pasa de 300 ms en staging, recargar las insignias solo al cambiar de pantalla principal (no de panel).
- **El Inicio carga `v_clientes_listado` completo** para los duplicados (cientos de filas, como la pantalla de Clientes). Aceptable; si crece, mover la detección a una vista con `fuzzystrmatch` (cambio de patrón, GATE 1).
- **Specs existentes que montan `AppShell`:** el menú pedirá `v_pendientes_inicio` y el falso responderá "Sin respuesta configurada". Por eso el store de pendientes **no propaga errores**; ningún spec existente debe cambiar. Si alguno falla, se corrige en D1, no en el spec.
- **`registro_texto` muestra el nombre actual** del cliente o técnico (si se renombra, las entradas viejas muestran el nombre nuevo). `datos` conserva el valor de la época.

### Hallazgos
- **H-B1 · Ruido de alias en la bitácora.** `guardar_cliente` sincroniza alias con borrados e inserciones, así que una edición de cliente puede dejar varias entradas "Crear alias"/"Eliminar alias" además de "Modificar cliente". No es un error; anotar en 03-modelo-datos.
- **H-B2 · `ItemMenu.insignia`** estaba previsto pero nunca se llenó; D1 lo reemplaza por el cálculo desde `v_pendientes_inicio`.
- **H-B3 · Clientes, Contratos y Proyectos no aplicaban `?chip=`**: las tarjetas del prototipo habrían llevado a listados sin filtrar. Se corrige en D2.

### Sugerencias fuera de alcance (no van en este plan)
- Historial por registro en el detalle de cada factura, egreso, cliente o contrato (el índice `bitacora (entidad, registro)` ya existe).
- Filtro de la bitácora por rango de fechas y por entidad, y exportación a CSV (útil para auditoría).
- Mostrar "Reclasificar subcategoría" (texto del prototipo) cuando cambia la naturaleza, en lugar de "Modificar subcategoría".
- Corregir `humo_cierre.sql` para que el contrato CTR-001 use fechas relativas (hallazgo de EP-07).
- Revocar `execute` de las funciones `interno.*` antiguas (H-F2).
