# Micro-plan — EP-01 · Facturación (HU-01.1 a HU-01.5)

> Autor: dev-planner · 2026-12-06 · Entradas: [historias/EP-01-facturacion.md](../historias/EP-01-facturacion.md), [00-onepage.md](../00-onepage.md), [01-epicas.md](../01-epicas.md), [02-arquitectura.md](../02-arquitectura.md), [03-modelo-datos.md](../03-modelo-datos.md), migraciones 001 y 002, prototipo (`vFac`, `dr_factura`, `saveFac`, `dr_facturaDet`, `pg_facturacion`, líneas 1229-1252 y 1719-1805).
> Fecha de referencia de las HU: "hoy" 2026-12-05; meses abiertos Oct, Nov y Dic 2026.

---

## Patrón arquitectónico detectado

**Monolito modular SPA (Vue 3 + Pinia + TypeScript) sobre Supabase/Postgres.** La escritura de movimientos pasa solo por RPC; el front valida en vivo con `dominio/`, y la base de datos es la autoridad (A2, A4, A12).

| Capa | Patrón ya establecido (EP-05/06, commit 20aefcc) | Cómo se aplica a EP-01 |
|---|---|---|
| `supabase/migrations/` | Una migración por épica, `begin … commit`, comentario de cabecera (reversible/destructiva). RPC `security definer` + `set search_path = ''` + `interno.tiene_rol()` + revalidar + escribir + `interno.registrar()`. Errores `raise exception 'CODIGO' using errcode = 'P0001', detail = …`. Vistas nuevas por pantalla con `security_invoker = true`, `revoke … from anon, authenticated` y `grant select … to authenticated`. `revoke all on function … from public, anon` y `grant execute … to authenticated` | Migración 003 con 4 RPC, helpers en `interno`, 2 vistas de pantalla (`v_facturas_listado`, `v_factura_lineas`). No se toca `v_facturas` (la usa `servicios/clientes.ts`) |
| `supabase/rollback/*.down.sql` | Quita solo lo que agregó su migración; no borra datos | `20261206140000_facturacion.down.sql` |
| `supabase/tests/humo_*.sql` | Semilla con `sifi.migracion = on`, tabla temporal `resultados`, helpers `pg_temp.probar/afirmar/detalle/filas_afectadas`, usuarios por uuid `:A :B :C :I`, resumen "N de N ✅" | `humo_facturacion.sql` con la misma estructura |
| `src/dominio/*.ts` | TypeScript puro (sin Vue ni Supabase). `validarX(form, contexto): Hallazgo[]` con los textos exactos del prototipo; `filtrarX`, `totales`, `alertaFicha`; interfaces estructurales mínimas (p. ej. `ProyectoCalculado`) en vez de importar tipos de `servicios/` | `dominio/factura.ts` y `dominio/periodos.ts` |
| `src/dominio/errores.ts` | `CodigoNegocio` + `MENSAJES_NEGOCIO`, con enriquecimiento por `details` (ej. `MES_CERRADO`, `PROYECTO_CON_PENDIENTES`) | Se agregan los códigos de facturación |
| `src/servicios/*.ts` | Funciones `async` finas: `supabase.from(vista).select('*')` o `supabase.rpc(nombre, { p_… })`; `if (error) throw error`; tipo `FilaX` = fila de la vista | `servicios/facturas.ts`, `servicios/periodos.ts` |
| `src/stores/` | Pinia setup-store: `filas`, `estado` (`inicial/cargando/lista/error`), `error` traducido, filtros (`chip`, `busqueda`), `visibles` computado con `dominio`, `cargar(forzar)`, acciones que llaman al servicio y recargan; los errores de escritura los muestra quien llama. `cargarApoyo()` reúne stores de maestros | `stores/facturacion.ts` (raíz de `stores/`, como dice A-estructura: `stores/ sesion · facturacion · …`) y `stores/periodos.ts` (compartido con EP-02/03/07) |
| `src/views/<modulo>/` | Vista de listado con `EncabezadoPantalla` + `TarjetasKpi` + `BarraFiltros` + `TablaDatos` + `<RouterView />`; paneles como **rutas hijas** con `meta.panel`, `props: true` y `meta.roles` en las de acción. Formularios con `PanelFormulario`/`PanelLateral`, `Campo`, `PanelValidacion` (casilla "Revisé las advertencias…"), `useAvisosStore().mostrar()`, `traducirError()` | `FacturacionView` real, `FacturaFormPanel` (nueva y editar), `FacturaDetallePanel` |
| Permisos | `usePermisos().puede('factura.registrar' / 'factura.anular')` → solo rol `analista` (matriz HU-11.3 ya en `dominio/permisos.ts`). Guardia evalúa `meta.roles` de todas las rutas de `to.matched` | Sin cambios en la matriz |
| Pruebas | Vitest; `supabaseFalso` (`responderTabla`, `responderRpc`, `supabaseFalso.rpc.mock.calls`), `enrutadorFalso` con rutas reales, montaje tipo `montarMaestros.ts` | Nuevo `__tests__/apoyo/montarFacturacion.ts` |

**EP-01 encaja en el patrón** en todas las capas: listado + paneles hijos, validación en `dominio/`, escritura por RPC atómica con bitácora, márgenes leídos de vistas (no calculados en el navegador, como pide 03-modelo-datos "Coordinación con Developer"). La única excepción está abajo y es del modelo de datos, no del patrón de capas.

Existe ya: `views/facturacion/FacturacionView.vue` (placeholder `EnConstruccion` con el botón "Nueva factura" según permiso), `views/facturacion/FacturaNuevaPanel.vue` (placeholder), ruta `facturacion` + hija `facturacion-nueva` (`roles: ['analista']`), `views/__tests__/FacturacionView.spec.ts`, catálogos `SEGMENTO_FACTURA` y `ESTADO_FACTURA` en `dominio/catalogos.ts`, `EtiquetaEstado` ya colorea Emitida/Borrador/Anulada, y `ProyectoDetallePanel` ya enlaza a `facturacion-nueva` con `query: { cliente, proyecto }`.

---

## Desviación de arquitectura

- **¿Se necesita desviarse? SÍ** (una sola, acotada). **Es estructural: cambia el modelo de datos → DISPARA GATE 1.**

**Qué choca.** HU-01.2 Esc. 1 y CP-01.2.1 piden guardar un borrador "con líneas incompletas" (línea sin precio; el prototipo además guarda líneas sin código, con cantidad 0 o precio negativo: `saveFac` no filtra líneas cuando el estado es Borrador). Pero la migración 001 define `factura_lineas` con `servicio_codigo NOT NULL` (FK a `servicios`), `cantidad NOT NULL check (> 0)` y `precio NOT NULL check (>= 0)`. Con el esquema actual **no se puede persistir** una línea sin código o sin precio, así que el borrador perdería trabajo, que es justo lo que la HU quiere evitar.

**Desviación propuesta (opción A, recomendada):**
1. En la migración 003: `alter table public.factura_lineas alter column servicio_codigo drop not null, alter column cantidad drop not null, alter column precio drop not null`. Los `check` existentes **se conservan** (en Postgres un `check` pasa con NULL), igual que la FK (no aplica con NULL). `descripcion` sigue `not null` (se guarda `''`). `subtotal` generado queda NULL en líneas incompletas y `sum()` lo ignora: no hace falta tocar la expresión.
2. Para que una factura **no borrador** nunca tenga líneas incompletas por ninguna vía (incluida la futura `contabilizar_lote` de EP-04): **constraint trigger diferido** `interno.exigir_lineas_completas()` sobre `facturas` (after insert or update of estado) y `factura_lineas` (after insert or update), `deferrable initially deferred`: si la factura está en `emitida` o `anulada` y existe alguna línea con `servicio_codigo`, `cantidad` o `precio` nulos, o con `btrim(descripcion) = ''`, lanza `LINEAS_INCOMPLETAS`. Es el mismo patrón que `exigir_un_admin` (001).
3. La RPC `guardar_borrador` normaliza los valores inválidos de una línea a NULL (cantidad ≤ 0 o no numérica, precio < 0 o no numérico, código inexistente). Al reabrir, el campo aparece vacío y la validación en vivo vuelve a marcar el error.

**Por qué el patrón actual no sirve:** el esquema 001 asumió que toda línea persistida es válida, y eso solo se cumple para emitidas. No hay forma de cumplir HU-01.2 sin aflojar esas tres columnas o sin guardar el borrador en otra estructura.

**Alternativas descartadas (para que Gianmarco elija si no aprueba A):**
- **B.** Guardar las líneas del borrador en una columna `borrador_lineas jsonb` en `facturas`. También cambia el modelo, duplica la estructura de líneas y complica "Editar y emitir". Peor que A.
- **C.** Sin cambio de modelo: "Guardar borrador" solo se habilita con líneas estructuralmente válidas (código existente, cantidad > 0, precio ≥ 0, descripción). **Incumple CP-01.2.1** (línea sin precio). Solo serviría si negocio acepta ese recorte.

**Impacto de A:** solo afecta a `factura_lineas`. Las vistas existentes (`v_facturas`, `v_proyectos`, `v_clientes_listado`) filtran por `estado = 'emitida'` o suman con `coalesce`, y los borradores no son ingreso. El rollback de 003 restaura los `NOT NULL` **solo si no hay líneas incompletas**: si las hay, falla con un mensaje claro en vez de borrar datos (ver más abajo).

> **GATE 1 resuelto por Gianmarco: opción C (D13).** No se modifica `factura_lineas` (siguen `NOT NULL` `servicio_codigo`, `cantidad` y `precio`) y no hay constraint trigger `exigir_lineas_completas` ni código `LINEAS_INCOMPLETAS`. `guardar_borrador` exige líneas completas y válidas igual que `emitir_factura` (código existente, descripción, cantidad > 0, precio ≥ 0); solo la cabecera puede quedar pendiente (referencia, periodo de servicio). Quedan sin efecto los puntos 1 a 3 de la opción A y el rollback condicionado. Los casos de humo 13 y 30 se reescribieron para probar que un borrador con línea incompleta se rechaza con `LINEA_INVALIDA`. HU-01.2 Esc. 1 y CP-01.2.1 se ajustaron en la historia. Para el front: `datosBaseValidos` de `dominio/factura.ts` no basta para "Guardar borrador"; el botón también exige que todas las líneas sean válidas.
>
> *(Texto original, ya resuelto)* Sin GATE 1 aprobado, el builder puede avanzar con todo lo demás (chunks B, C y D, y la parte de la migración 003 que no toca `factura_lineas`). Lo único que espera la decisión es el punto 1-3 de arriba y los casos de humo 13 y 30.

---

## Alcance frente a otras épicas

| Tema | Épica dueña | Qué entra en EP-01 | Qué NO entra |
|---|---|---|---|
| Vincular tickets a líneas (facturar horas a demanda) | EP-03 | `anular_factura` pone `factura_linea_id = null` en los tickets de sus líneas (HU-01.3 Esc. 1, contrato de RPC). `eliminar_borrador` los libera por la FK `on delete set null`. El detalle muestra la mano de obra vinculada desde la vista (hoy en 0) | `emitir_factura` **no** lee claves de tickets en 003. EP-03 hará `create or replace` de la **misma firma** y leerá `p_lineas[i].tickets` (jsonb, así que no cambia la firma) |
| Excedentes de bolsa | EP-03 | `anular_factura` hace `delete from excedentes_facturados where factura_id = …`; `eliminar_borrador`, por la cascada | Insertar excedentes al emitir (`p_datos.excedente`, reservado para EP-03) |
| Egresos vinculados | EP-02 | Lectura: KPI "costo vinculado", columna por línea, tabla "Egresos vinculados" y bloqueo de la anulación si hay egresos no rechazados (Esc. 3) | Crear o vincular egresos. **CP-01.4.2 (clic en el proveedor → detalle del egreso) queda diferido:** el proveedor se pinta como enlace solo si `router.hasRoute('egresos-detalle')`; hoy se ve como texto. Se activa solo cuando EP-02 cree esa ruta |
| Facturas de lote L-### | EP-04 | Mostrar el origen `L-001` y la alerta "se corrige revirtiendo el lote"; `anular_factura` rechaza `origen = 'carga'` | Revertir lotes |
| Cierre de mes | EP-07 | Leer `periodos` para la validación en vivo y la alerta del detalle | Cerrar o reabrir |
| Bitácora (pantalla) | EP-09 | Las RPC escriben en `bitacora` | La pantalla de bitácora |
| "Inicio → Nueva factura" (CP-01.1.1, paso 1) | EP-09 | El punto de entrada es el botón de Facturación (y el de Proyecto, que ya existe) | El atajo desde Inicio |

---

## Diseño SQL — Migración 003

Archivo: `supabase/migrations/20261206140000_facturacion.sql`. **Reversible: SÍ. Destructiva: NO** (agrega funciones, vistas y un constraint trigger; afloja tres NOT NULL).

### 1. Cambios de esquema (sujetos a GATE 1)
- `factura_lineas`: `drop not null` en `servicio_codigo`, `cantidad` y `precio`.
- `interno.exigir_lineas_completas()`, con dos constraint triggers diferidos (`facturas_lineas_completas`, `factura_lineas_completas`). Código `LINEAS_INCOMPLETAS`.

### 2. Helpers internos (esquema `interno`, `revoke all … from public, anon, authenticated`)
- `interno.a_numero(t text) returns numeric`: convierte texto a numérico; NULL si está vacío o no es número (bloque `exception when others`). Inmutable.
- `interno.leer_factura_datos(p_datos jsonb, p_emitir boolean, p_id bigint)`: valida y devuelve un registro con num, fecha, cliente_id, contrato_id, proyecto_id, desde y hasta. Lanza el **primer** error en este orden (igual al del prototipo):
  1. `num`: texto `^\d+$` y > 0 → si no, `FACTURA_NUM_INVALIDO`. Si existe otra factura con ese `num` (`id <> p_id`) → `FACTURA_DUPLICADA` (detail = num).
  2. `fecha`: formato válido; `> interno.hoy()` → `FECHA_FUTURA`; `interno.mes_cerrado(fecha)` → `MES_CERRADO` (detail `facturas: el mes YYYY-MM está cerrado.`, mismo formato que el trigger, así `traducirError` arma "Sep 2026 está cerrado…").
  3. Cliente: no existe → `CLIENTE_NO_EXISTE`; `unificado_en` no nulo → `CLIENTE_UNIFICADO` (detail = nombre del destino); `estado <> 'activo'` → `CLIENTE_INACTIVO`.
  4. Referencia: las dos a la vez → `REFERENCIA_DOBLE`. Contrato o proyecto inexistente o de otro cliente → `REFERENCIA_OTRO_CLIENTE` (detail = código). **Solo al emitir:** `contrato.inicio > fecha` → `CONTRATO_NO_INICIA` (detail = inicio); `contrato.fin < fecha` → `CONTRATO_VENCIDO` (detail = fin); `proyecto.estado = 'cerrado'` → `PROYECTO_CERRADO`. Un proyecto suspendido **no** bloquea (en el prototipo es advertencia).
  5. Periodo: `hasta < desde` → `PERIODO_INVERTIDO` (también en el borrador, porque el `check` de 001 lo exige). **Solo al emitir:** una fecha sin la otra → `PERIODO_INCOMPLETO`.
- `interno.escribir_lineas(p_factura_id bigint, p_lineas jsonb, p_emitir boolean) returns numeric` (total): borra las líneas actuales de la factura y reinserta con `n` = posición 1..N.
  - **Al emitir:** al menos una línea (si no, `FACTURA_SIN_LINEAS`). Cada línea con servicio existente, descripción no vacía, cantidad > 0 y precio ≥ 0 (si no, `LINEA_INVALIDA`, detail = n). Total > 0 (si no, `TOTAL_CERO`).
  - **En el borrador:** normaliza los valores inválidos a NULL (ver la desviación) y acepta cero líneas.

### 3. RPC públicas (todas: `security definer`, `set search_path = ''`, `if not interno.tiene_rol('analista') then raise 'SIN_PERMISO'`, una sola transacción)

| RPC | Firma | Comportamiento | Bitácora (`interno.registrar`) |
|---|---|---|---|
| `guardar_borrador` | `(p_id bigint, p_datos jsonb, p_lineas jsonb, p_advertencias text[] default '{}') returns bigint` | `p_id` nulo: inserta `estado = 'borrador'`, `origen = 'sistema'` y `registrado_por = auth.uid()`. `p_id` dado: `select … for update` y exige que exista (`FACTURA_NO_EXISTE`), que sea `borrador` (`FACTURA_NO_BORRADOR`), que sea de `origen = 'sistema'` y que su mes actual esté abierto (`MES_CERRADO`); el número puede cambiar. Valida solo los **datos base** (num, fecha, cliente, referencia del mismo cliente, periodo no invertido) y escribe las líneas en modo borrador. Captura `unique_violation` de `facturas_num_key` → `FACTURA_DUPLICADA` (patrón de `guardar_cliente`) | `('Guardar borrador', 'facturas', 'Factura ' || num, '<cliente> · $total[ · advertencias revisadas]', {id, num, total, advertencias})` |
| `emitir_factura` | `(p_id bigint, p_datos jsonb, p_lineas jsonb, p_advertencias text[] default '{}') returns bigint` | `p_id` nulo: crea directamente en `emitida`. `p_id` de un borrador: **actualiza esa misma fila** (HU-01.2 Esc. 3: "sin crear una factura nueva"). Validación completa y líneas en modo emisión. Fija `estado = 'emitida'` y `emitida_en = now()`; el segmento lo calcula la columna generada (regla 4). Reservado para EP-03: `p_lineas[i].tickets` y `p_datos.excedente`, que **no se leen** en 003 | `('Emitir factura', 'facturas', 'Factura N', '<cliente> · $1,850.00[ · advertencias revisadas]', {id, num, total, segmento, advertencias})`. Monto con `to_char(total, 'FM$999,999,990.00')`, como en `unificar_clientes` |
| `eliminar_borrador` | `(p_id bigint) returns void` | `for update`; exige que exista, que sea `borrador` y de `origen = 'sistema'`, y que su mes esté abierto. `delete`: la cascada borra las líneas, `set null` libera los tickets y la cascada borra los excedentes | `('Eliminar borrador', 'facturas', 'Factura N', 'Borrador sin efecto en el resultado', {id, num, total})` |
| `anular_factura` | `(p_id bigint, p_motivo text) returns void` | `btrim(p_motivo)` con menos de 5 caracteres → `MOTIVO_CORTO`. `for update`; que exista; `origen = 'historico'` → `FACTURA_HISTORICA`; `origen = 'carga'` → `FACTURA_DE_LOTE`; `estado <> 'emitida'` → `FACTURA_NO_EMITIDA`; mes cerrado → `MES_CERRADO`; egresos con `factura_linea_id` en sus líneas y `estado <> 'rechazado'` → `FACTURA_CON_EGRESOS` (detail = cantidad, como el prototipo `x.lexp`). Después: `update tickets set factura_linea_id = null` (D10: el trigger lo permite aunque el ticket sea de un mes cerrado), `delete from excedentes_facturados where factura_id`, `update facturas set estado = 'anulada', motivo_anulacion = btrim(motivo), anulada_en = now()` | `('Anular factura', 'facturas', 'Factura N', <motivo>, {id, num, total, tickets_liberados, excedentes_borrados})` |

Grants: `revoke all on function … from public, anon; grant execute … to authenticated` para las 4 RPC.

### 4. Vistas de pantalla (patrón de 002: vistas nuevas; `v_facturas` no se toca)
- **`v_facturas_listado`** (`security_invoker = true`), una fila por factura a partir de `v_facturas`:
  - Columnas de la factura: `id, num, fecha, mes, cliente_id, contrato_id, proyecto_id, segmento, desde, hasta, estado, origen, lote_id, motivo_anulacion, registrado_por, creado_en, emitida_en, anulada_en`.
  - Cliente: `cliente_nombre` (original), `cliente_efectivo_id`, `cliente_efectivo_nombre` (H1: el listado muestra el efectivo, como `x.eff` del prototipo).
  - Referencia: `contrato_codigo`, `proyecto_codigo`, `referencia` = `coalesce(contrato_codigo, proyecto_codigo)`; `lote_codigo`.
  - Montos: `total, costo_directo, mano_obra`, `costo_vinculado = costo_directo + mano_obra` (columna "Costo vinculado" del listado), `margen`, `margen_pct` (`margen / total` si total ≠ 0; si no, NULL).
  - `n_lineas`; `descripciones` (`string_agg` de las descripciones, para la búsqueda HU-01.5); `egresos_vinculados` (count de egresos no rechazados en sus líneas); `mes_cerrado` (left join `periodos`: `coalesce(p.estado = 'cerrado', false)`).
- **`v_factura_lineas`** (`security_invoker = true`): `id, factura_id, n, servicio_codigo, linea, tipo` (left/right del código), `linea_nombre_corto` (join `lineas_servicio`), `descripcion, cantidad, precio, subtotal`, `costo_directo` (egresos aprobados de la línea), `mano_obra` (`sum(v_tickets.costo)` de la línea), `margen = coalesce(subtotal,0) − costo_directo − mano_obra`, `margen_pct`, `egresos_vinculados` (no rechazados), `tickets` (count).
- Grants de 002: `revoke all … from anon, authenticated; grant select … to authenticated`.
- Los egresos vinculados del detalle se leen de la vista existente `v_egresos` (`in factura_linea_id`, `neq estado 'rechazado'`). No hace falta otra vista.

### 5. Advertencias (no bloquean: solo en `dominio/`, A4)
- **Posible duplicado (±7 días):** se calcula en el front sobre la lista que ya está en el store (`v_facturas_listado` completa: unas 1,200 filas más unos pocos cientos por año), excluyendo anuladas y la factura que se edita. **No se agrega RPC de apoyo:** la lista ya trae `cliente_id`, `fecha`, `total` y `estado`, y el formulario fuerza `cargar(true)` al montarse para reducir lo obsoleto. Si en el futuro el listado se pagina en el servidor, ahí sí conviene una RPC `facturas_parecidas(cliente, total, fecha, excluir_id)` (anotado como sugerencia).
- **Proyecto sobre su venta presupuestada:** `v_proyectos.facturado + total > venta_presup` (store de proyectos ya existente).
- **Contrato sin fecha fin y proyecto suspendido:** advertencias. **Info:** factura de contrato sin periodo de servicio, y factura de contrato con línea `:HW`.

### 6. Rollback `supabase/rollback/20261206140000_facturacion.down.sql`
Quita las vistas, las 4 RPC, los helpers y los constraint triggers. Antes de `set not null` en las tres columnas, un bloque `do $$` cuenta las líneas con nulos y, si hay alguna, `raise exception 'Hay N líneas de borrador incompletas: complétalas o elimina esos borradores antes de revertir.'`. **No destructivo:** no borra datos ni la bitácora.

### 7. Documentación
Actualizar `documentacion/03-modelo-datos.md`: sección "Migración 003 · Facturación" (SQL, reversible, destructiva y dependencias), filas de la tabla de RPC marcadas **Implementada** con sus códigos de error, las vistas nuevas y los hallazgos H-F1 y H-F2 de abajo.

### Códigos de error nuevos y su traducción (`src/dominio/errores.ts`)

| Código | Mensaje (sin `details`) | Enriquecido con `details` |
|---|---|---|
| `FACTURA_NUM_INVALIDO` | El número de factura debe ser un entero. | — |
| `FACTURA_DUPLICADA` | Ese número de factura ya existe. | `La factura {num} ya existe.` |
| `FECHA_FUTURA` | La fecha no puede ser futura. | — |
| `CLIENTE_INACTIVO` | El cliente está inactivo. | — |
| `CLIENTE_UNIFICADO` | El cliente fue unificado en otro: factura al cliente destino. | `El cliente fue unificado en {destino}: factura al cliente destino.` |
| `REFERENCIA_DOBLE` | Elige un contrato o un proyecto, no ambos. | — |
| `REFERENCIA_OTRO_CLIENTE` | El contrato o proyecto no es de este cliente. | `El contrato CTR-xxx no es de este cliente.` / `El proyecto PRY-xxxx no es de este cliente.` (según el prefijo) |
| `CONTRATO_NO_INICIA` | El contrato aún no inicia en la fecha de la factura. | `El contrato aún no inicia ({inicio}).` |
| `CONTRATO_VENCIDO` | El contrato está vencido en la fecha de la factura. | `El contrato venció el {fin}.` |
| `PROYECTO_CERRADO` | El proyecto está cerrado. | — |
| `PERIODO_INCOMPLETO` | Periodo de servicio: indica ambas fechas o ninguna. | — |
| `PERIODO_INVERTIDO` | Periodo de servicio: el fin es anterior al inicio. | — |
| `FACTURA_SIN_LINEAS` | Agrega al menos una línea. | — |
| `LINEA_INVALIDA` | Hay líneas incompletas o con valores inválidos. | `Línea {n}: revisa código, descripción, cantidad y precio.` |
| `TOTAL_CERO` | El total debe ser mayor que $0. | — |
| `LINEAS_INCOMPLETAS` | Una factura emitida no puede tener líneas incompletas. | — |
| `FACTURA_NO_EXISTE` | La factura ya no existe. Recarga la lista. | — |
| `FACTURA_NO_BORRADOR` | La factura ya no es un borrador. Recarga la lista. | — |
| `FACTURA_NO_EMITIDA` | Solo se puede anular una factura emitida. | — |
| `FACTURA_HISTORICA` | Registro migrado de QuickBooks: solo lectura. | — |
| `FACTURA_DE_LOTE` | Factura de una carga: se corrige revirtiendo el lote. | — |
| `FACTURA_CON_EGRESOS` | No se puede anular: tiene egresos vinculados. Desvincúlalos primero. | `No se puede anular: tiene {n} egresos vinculados. Desvincúlalos primero.` |
| `MOTIVO_CORTO` | El motivo debe tener al menos 5 caracteres. | — |

`SIN_PERMISO`, `CLIENTE_NO_EXISTE` y `MES_CERRADO` ya existen y se reutilizan.

---

## Contrato front ↔ BD (para que los chunks B, C y D trabajen en paralelo)

```ts
// servicios/facturas.ts — payload de las RPC
interface DatosFacturaRpc {
  num: string            // texto: la BD devuelve FACTURA_NUM_INVALIDO si no es entero
  fecha: string          // 'YYYY-MM-DD'
  cliente_id: number | null
  contrato_id: number | null
  proyecto_id: number | null
  desde: string | null
  hasta: string | null
}
interface LineaFacturaRpc {
  servicio_codigo: string | null
  descripcion: string
  cantidad: string | null  // texto tal cual; la BD convierte (a_numero)
  precio: string | null
}
guardarBorrador(id: number | null, datos, lineas, advertencias: string[]): Promise<number>
emitirFactura(id: number | null, datos, lineas, advertencias: string[]): Promise<number>
eliminarBorrador(id: number): Promise<void>
anularFactura(id: number, motivo: string): Promise<void>
listarFacturas(): Promise<FilaFactura[]>                // v_facturas_listado, order num desc
listarLineas(facturaId: number): Promise<FilaLinea[]>    // v_factura_lineas .eq('factura_id').order('n')
listarEgresosVinculados(lineaIds: number[]): Promise<FilaEgresoVinculado[]> // v_egresos .in().neq('estado','rechazado')
// servicios/periodos.ts
listarPeriodos(): Promise<Array<{ mes: string; estado: 'abierto' | 'cerrado' }>> // tabla periodos
```
`FilaFactura` y `FilaLinea` reflejan las columnas de las vistas de la sección 4. En `dominio/factura.ts` se declaran interfaces estructurales mínimas (`FacturaResumen`, `LineaCalculada`), como `ProyectoCalculado`.

Formulario (`dominio/factura.ts`): `FormFactura { num, fecha, clienteId, referencia /* 'CTR-007' | 'PRY-1287' | '' */, desde, hasta, lineas: FormLinea[] }` y `FormLinea { servicio, descripcion, cantidad, precio }`, todo como `string`. El componente traduce `referencia` (código) a `contrato_id`/`proyecto_id` con los stores de contratos y proyectos.

---

## Archivos a crear/modificar

### Chunk A — Base de datos (independiente de todo el front)
- `supabase/migrations/20261206140000_facturacion.sql` — **crear** — secciones 1 a 4 del diseño SQL. Cabecera con reversible SÍ y destructiva NO.
- `supabase/rollback/20261206140000_facturacion.down.sql` — **crear** — sección 6.
- `supabase/tests/humo_facturacion.sql` — **crear** — casos del plan de pruebas (abajo), con la estructura de `humo_maestros.sql`. Se ejecuta sobre stub + 001 + 002 + 003.
- `documentacion/03-modelo-datos.md` — **modificar** — sección 7.

### Chunk B — Dominio puro (TS sin Vue ni Supabase)
- `src/dominio/factura.ts` — **crear**:
  - `formFacturaVacio(hoy)`, `lineaVacia()` (`cantidad: '1'`).
  - `numeroSugerido(facturas)` (máximo + 1; 1 si no hay facturas).
  - `segmentoDeReferencia(ref)` → `recurrente|proyecto|a_demanda`; textos con `SEGMENTO_FACTURA` (form: "Recurrente (anual)") y `segmentoCorto` (listado y detalle: "Recurrente", como `segS`).
  - `totalFactura(lineas)` en centavos enteros (A6); `subtotalLinea`.
  - `aplicarServicio(linea, servicio)`: precio = `precio_ref`; la descripción solo si está vacía.
  - `validarFactura(form, ctx)` → `{ hallazgos, errores, advertencias, total, datosBaseValidos }` con **los textos exactos del prototipo** (`vFac`), incluidos `'{Mes} está cerrado: la fecha debe caer en un mes abierto ({lista}).'`, `'{X} fue unificado en {Y}: factura al cliente destino.'`, `'{X} está inactivo.'`, `'El contrato {c} no es de este cliente.'`, `'El contrato {c} aún no inicia ({ini}).'`, `'El contrato {c} venció el {fin}.'`, `'El contrato {c} no tiene fecha fin.'` (warn), `'Factura de contrato sin periodo de servicio.'` (info), `'La factura de contrato incluye hardware: se reportará dentro del segmento Recurrente.'` (info), `'El proyecto {p} no es de este cliente.' / 'está cerrado.' / 'está suspendido.'` (warn), los textos de periodo, `'Agrega al menos una línea.'`, `'Línea i: el código X no existe.' / 'elige un código de servicio.' / 'falta la descripción.' / 'la cantidad debe ser mayor que 0.' / 'el precio debe ser ≥ $0.'`, `'El total debe ser mayor que $0.'`, `'Con esta factura el proyecto llega a $X, sobre su venta presupuestada de $Y.'` y `'Posible duplicado: la factura N del AAAA-MM-DD tiene el mismo cliente y total.'`.
  - `datosBaseValidos` = num entero y único, fecha válida en mes abierto y no futura, cliente existente, activo y no unificado, y **periodo no invertido** (ajuste respecto del prototipo, porque la BD lo exige también en el borrador).
  - `resumenFactura(hallazgos)`: antepone `'Lista para emitir.'` o `'Sin errores. Revisa las advertencias antes de emitir.'` (textos propios del prototipo, distintos de `conResumen`).
  - `textoAyudaEmitir(errores, advertencias, confirmado)`: `'Emitir está deshabilitado: corrige 1 error.' / '… corrige N errores.'` o `'Marca «Revisé las advertencias…» para habilitar la emisión.'`.
  - `posibleDuplicado(facturas, { clienteId, fecha, total, idEdicion })`: misma `cliente_id`, |Δtotal| < 0.005, |Δdías| ≤ 7, no anulada y no la misma factura.
  - `CHIPS_FACTURA = ['Todas','Emitida','Borrador','Anulada']`, `ANIOS` ('2026', '2025', 'Todos', derivados de los datos).
  - `filtrarFacturas(filas, anio, chip, busqueda)`: búsqueda normalizada (`texto.normalizar`) sobre num, `cliente_efectivo_nombre` y `descripciones`; orden num desc.
  - `totalesListado(filas)`: solo emitidas → `{ n, emitidas, total, costo, margen }`.
  - `vacioListado(chip)`: título `'No hay facturas con estos filtros'`; sub de "Anulada" `'El histórico de QuickBooks no trae facturas anuladas. Las anulaciones del sistema aparecerán aquí con su motivo.'`, y para los demás `'Prueba con otro año, otro estado o limpia la búsqueda.'`.
  - `situacionDetalle(fila)` → `{ alerta, acciones: Array<'editar'|'eliminar'|'anular'> }` con el orden del prototipo: histórico (info "Registro migrado de QuickBooks: solo lectura." / "Para corregirlo, registra el ajuste en un mes abierto.") → mes cerrado (err "{Mes} está cerrado: no se puede modificar." / "Reabre el mes desde Cierre de periodo si es imprescindible.") → lote (info "Factura de la carga L-001: se corrige revirtiendo el lote.") → borrador (`editar`, `eliminar`) → emitida (err "No se puede anular: tiene N egresos vinculados. Desvincúlalos primero." o la acción `anular`).
  - `validarMotivo(m)` → `{ valido, error: 'Mínimo 5 caracteres' | null }` (error solo si 0 < largo < 5).
  - `textoOrigen(origen, lote_codigo)` → Sistema / Histórico / L-001.
- `src/dominio/periodos.ts` — **crear** — `mesCerrado(fecha, periodos)` (**sin fila = abierto**, igual que `interno.mes_cerrado`) y `textoMesesAbiertos(periodos)` ("Oct 2026, Nov 2026, Dic 2026", con `nombreMes`).
- `src/dominio/errores.ts` — **modificar** — los códigos y mensajes de la tabla anterior, más el enriquecimiento por `details` en `traducirError`.
- `src/dominio/catalogos.ts` — **modificar** — `ORIGEN_FACTURA` (`sistema: 'Sistema'`, `historico: 'Histórico'`, `carga: 'Carga'`).
- Pruebas: `src/dominio/__tests__/factura.spec.ts` y `src/dominio/__tests__/periodos.spec.ts` — **crear**; `src/dominio/__tests__/errores.spec.ts` — **modificar**.

### Chunk C — Servicios y stores
- `src/servicios/facturas.ts` — **crear** — contrato de la sección anterior. Mapea `''` → `null` y no convierte números (la BD decide).
- `src/servicios/periodos.ts` — **crear** — `listarPeriodos()`.
- `src/stores/periodos.ts` — **crear** — `usePeriodosStore` (`filas`, `estado`, `cargar(forzar)`). Lo reutilizan EP-02, EP-03 y EP-07.
- `src/stores/facturacion.ts` — **crear** — `useFacturacionStore`: `filas`, `estado`, `error`, filtros `anio` (por defecto `'2026'`, o el año de `parametros.hoy`), `chip` (`'Todas'`) y `busqueda`; `visibles`, `totales` y `numeroSugerido` (computados con `dominio/factura`); `cargar(forzar)`; `cargarApoyo()` = clientes, servicios, contratos, proyectos, parámetros (hoy) y periodos; `guardarBorrador`, `emitir`, `eliminarBorrador` y `anular`, que llaman al servicio y después a `cargar(true)` (y también `proyectos.cargar(true)` al emitir o anular, porque cambia `v_proyectos.facturado`); `cargarDetalle(id)` → `{ lineas, egresos }`.
- Pruebas: `src/servicios/__tests__/facturas.spec.ts` y `src/stores/__tests__/facturacion.spec.ts` — **crear**.
- `src/__tests__/apoyo/supabaseFalso.ts` — **sin cambios previstos**: los servicios usan solo `select/eq/in/neq/order/rpc`. Si el builder necesita otro filtro, lo agrega aquí (es el único archivo compartido con riesgo de choque; avisar).

### Chunk D — Vistas, componentes y rutas (depende de B y C)
- `src/router/rutas.ts` — **modificar** — bajo `facturacion`:
  - `nueva` → `facturacion-nueva`, ahora con `FacturaFormPanel.vue` y `props: true` (se leen `query.cliente` y `query.proyecto`).
  - `:num` → `facturacion-detalle`, `FacturaDetallePanel.vue`, `props: true`, `meta.panel`, **sin roles**.
  - `:num/editar` → `facturacion-editar`, `FacturaFormPanel.vue`, `props: true`, `meta.roles: ['analista']`, `meta.panel`.
  - Actualizar el comentario de cabecera.
- `src/views/facturacion/FacturacionView.vue` — **reescribir**:
  - `EncabezadoPantalla`: kicker "Operación", título "Facturación", subtítulo "Solo las facturas emitidas cuentan como ingreso. El histórico migrado es de solo lectura." y botón "Nueva factura" con `puede('factura.registrar')` (conservar el comportamiento que prueba la spec actual).
  - `BarraFiltros`: placeholder "Número, cliente o texto", chips y select "Año".
  - `TablaDatos` con las columnas del prototipo: Factura, Fecha, Cliente, Segmento, Estado, Origen, Líneas, Total, Costo vinculado, Margen y Margen % (estos dos, "—" si no está emitida), con la clase `neg`.
  - Pie: "Total emitido" … total, costo, margen y %. Encabezado de sección "N facturas · M emitidas". Estado vacío desde `vacioListado`. `@abrir` → `facturacion-detalle`. `<RouterView />`.
- `src/views/facturacion/FacturaFormPanel.vue` — **crear** (reemplaza a `FacturaNuevaPanel.vue`, que se **elimina**):
  - Se compone directo con `PanelLateral` (dos columnas) + `PanelValidacion` (modelo `confirmado`), **sin modificar `PanelFormulario`**, porque necesita dos botones y el texto de ayuda.
  - Campos: N° (ayuda "Sugerido: el máximo + 1"); Fecha (ayuda "Debe caer en un mes abierto"); Cliente (ayuda "Solo clientes activos y no unificados", con el actual añadido "(inactivo)" o "(unificado)" al editar); "Contrato o proyecto" ("Sin referencia (servicio a demanda)", contratos del cliente con su estado, proyectos no cerrados o el actual, y "· de otro cliente" si está forzada); Segmento y Origen ("Sistema") de solo lectura; periodo desde y hasta.
  - Al cambiar de cliente se limpia la referencia.
  - Lateral: total grande ("total de la factura", "N líneas · segmento"), validación, botones "Emitir factura" (deshabilitado si no `puedeGuardar`) y "Guardar borrador" (deshabilitado si no `datosBaseValidos`), y el texto de ayuda.
  - En edición: nota info `'Editando el borrador N.'` y título `'Editar y emitir N'`. El panel se llena desde la fila y `listarLineas`.
  - Al guardar se envían las advertencias confirmadas (`p_advertencias`, solo si hay advertencias y la casilla está marcada).
  - Avisos: `'Factura N emitida.'` y `'Borrador N guardado: no cuenta hasta emitirse.'`; después navega a `facturacion`.
  - Error del servidor con `traducirError` en una nota de error.
  - Al montar: `store.cargar(true)` + `cargarApoyo()`.
  - Prefill: nueva → num sugerido, fecha = hoy del servidor y una línea vacía; con `query.proyecto` → cliente y referencia del proyecto.
- `src/components/form/LineasFactura.vue` — **crear** (ubicación indicada en 02-arquitectura):
  - Tabla editable N°, Servicio (select "Elige un servicio" + `codigo · nombre`), Descripción, Cant., Precio, Subtotal ("—" si no es válido) y "Quitar".
  - Pie con el total y el botón "Agregar línea"; estado vacío "Sin líneas" / "Agrega al menos una línea.".
  - `v-model` de `FormLinea[]`; al elegir un código usa `aplicarServicio`.
- `src/views/facturacion/FacturaDetallePanel.vue` — **crear**:
  - `PanelLateral` con título "Factura N" y etiquetas de estado, segmento y origen.
  - KPI: total ("N líneas"), costo vinculado ("N egresos"), mano de obra vinculada ("horas con esta línea") y margen (%).
  - Tabla atributo-valor (`clase="kv"`): Cliente, Fecha, Segmento, Referencia o "Sin referencia", Origen y Motivo de anulación si existe.
  - Alerta de `situacionDetalle`.
  - Acciones según el permiso:
    - "Editar y emitir" → `facturacion-editar`.
    - "Eliminar borrador" → RPC, aviso `'Borrador N eliminado.'` y cierre del panel.
    - "Anular factura" → muestra la sección "Anular factura" con el texto "La factura queda en la bitácora con su motivo; sus tickets vuelven a «sin facturar».", el campo Motivo (área, error "Mínimo 5 caracteres"), "Confirmar anulación" (deshabilitado si el motivo es inválido) y "Cancelar". Aviso `'Factura N anulada.'`.
  - Tabla de líneas: N°, Código, Línea de servicio, Tipo, Descripción, Periodo de servicio, Cant., Precio, Subtotal, Costo directo, Mano de obra, Margen (`neg` si < 0) y Margen %, con pie.
  - Tabla "Egresos vinculados": Fecha, Proveedor (enlace solo si existe la ruta `egresos-detalle`), Subcategoría, Línea ("N-n"), Estado y Monto. Vacío: "Sin egresos vinculados".
  - Si no se encuentra: "La factura ya no existe".
- `src/components/datos/BarraFiltros.vue` — **modificar (compatible)** — agrega un `<slot />` después del buscador para los selects extra (el "Año"). No cambia a quienes ya lo usan.
- `src/views/facturacion/FacturaNuevaPanel.vue` — **eliminar**.
- `src/components/layout/__tests__/AppShell.spec.ts` — **modificar** — importar `FacturaFormPanel` en lugar de `FacturaNuevaPanel` y responder las tablas que el panel carga al montarse.
- `src/views/__tests__/FacturacionView.spec.ts` — **modificar** — responder `v_facturas_listado` y casos del listado.
- `src/__tests__/apoyo/montarFacturacion.ts` — **crear** — datos de ejemplo del prototipo:
  - Clientes: Brickell Dental Group activo, uno inactivo y uno unificado.
  - Contratos: CTR-007 vigente de Brickell, uno vencido y uno de otro cliente.
  - Proyectos: PRY-1287 en curso con venta, uno cerrado y uno suspendido.
  - Servicios: MI:MS:LA 1850 y BI:PC:LA.
  - Periodos: Sep cerrado; Oct, Nov y Dic abiertos.
  - Facturas: 3884 histórica emitida con 2 egresos vinculados, 3890 borrador, una L-001, una de Sep, una del sistema emitida sin egresos y una anulada.
  - Líneas y egresos.
  - `responderRpc('fecha_hoy','2026-12-05')`.
  - `abrirFacturacion(ruta, roles)` y `desmontar()`, como en `montarMaestros.ts`.
- Pruebas de vista — **crear**: `src/views/__tests__/FacturaFormPanel.spec.ts`, `src/views/__tests__/FacturaDetallePanel.spec.ts`, `src/views/__tests__/FacturacionFlujos.spec.ts` y `src/components/form/__tests__/LineasFactura.spec.ts`.

### Paralelización
- **A** es totalmente independiente (solo SQL y documentación).
- **B** y **C** pueden ir **en paralelo** entre sí si respetan el "Contrato front ↔ BD" de arriba: no comparten archivos. C importa de B solo funciones puras (`filtrarFacturas`, `totalesListado`, `numeroSugerido`, `traducirError`); si C empieza antes, deja esos imports para el final o usa la firma ya acordada.
- **D** va **después** de B y C, porque consume sus API. Dentro de D, `LineasFactura.vue` + spec puede hacerse en paralelo con el resto.
- **No se solapan:** cada archivo pertenece a un solo chunk. Archivos compartidos que se tocan: `errores.ts` y `catalogos.ts` (B), `BarraFiltros.vue`, `rutas.ts` y `AppShell.spec.ts` (D).

---

## Plan de pruebas

### Camino feliz
- Analista abre Nueva factura, deja los datos sugeridos (Brickell, CTR-007, 2026-12-05, MI:MS:LA × 1 × 1850) y emite. Resultado: RPC `emitir_factura` con `p_id null`, aviso "Factura 3891 emitida.", la fila aparece como Emitida, segmento "Recurrente", total $1,850.00 y bitácora "Emitir factura" con el cliente y el total (CP-01.1.1).
- Guardar un borrador incompleto, abrirlo, "Editar y emitir", completarlo y emitir: mismo id y número, estado Emitida, sin duplicado en el listado (CP-01.2.1 y CP-01.2.3).
- Anular una emitida del sistema con el motivo "Error de cliente": estado Anulada, motivo visible, tickets liberados y bitácora (CP-01.3.1).

### Bordes y errores (además de los CP)
- Total con decimales: 3 × 33.33 = $99.99 exacto (centavos).
- Duplicado justo en el límite: 7 días → advertencia; 8 días → nada. No compara con anuladas ni consigo misma al editar.
- Cambiar una advertencia después de marcar la casilla la desmarca (comportamiento ya cubierto en `PanelFormulario`; se replica en `FacturaFormPanel`).
- Carrera: otro usuario toma el número entre la validación y el guardado → la BD devuelve `FACTURA_DUPLICADA` → "La factura N ya existe." en el panel.
- Mes sin fila en `periodos` = abierto (igual que la BD).
- El borrador cuyo cliente pasó a inactivo no se puede volver a guardar ni emitir (el cliente aparece con "(inactivo)").
- Gerencia, aprobador, cierre, maestros y admin ven el listado y el detalle **sin** botones de acción, y no entran a `/facturacion/nueva` ni a `/facturacion/:num/editar` (los redirige a sin-permiso).
- Error de red al cargar → nota "No se pudo conectar con el servidor…".

### Criterios de aceptación → casos de prueba

**Unitarias de dominio (`factura.spec.ts`)**: un `it` por CP con el texto exacto.

| CP | Afirmación |
|---|---|
| CP-01.1.1 | Form sugerido → 0 errores, primer hallazgo "Lista para emitir.", segmento `recurrente`, total 1850 |
| CP-01.1.2 | Fecha 2026-09-15 + cliente inactivo + PRY-1287 de otro cliente + periodo invertido + línea vacía + precio −5 → un error por regla (el mes cerrado con la lista de meses abiertos, "{X} está inactivo.", el proyecto que no es de este cliente, el periodo invertido, "Línea 1: elige un código de servicio.", "Línea 1: falta la descripción.", "Línea 1: la cantidad debe ser mayor que 0.", "Línea 2: el precio debe ser ≥ $0."); `textoAyudaEmitir` → "corrige N errores." |
| CP-01.1.3 | num 3884 existente → "La factura 3884 ya existe."; editando la 3884 no se marca |
| CP-01.1.4 | "38A1" → "El número de factura debe ser un entero." |
| CP-01.1.5 | 2026-12-20 con hoy 2026-12-05 → "La fecha no puede ser futura." |
| CP-01.1.6 | Mismo cliente y total hace 3 días → advertencia "Posible duplicado: la factura N del AAAA-MM-DD tiene el mismo cliente y total."; `puedeGuardar` es falso sin confirmar y verdadero al confirmar |
| CP-01.1.7 | CTR de otro cliente → "El contrato CTR-xxx no es de este cliente." |
| CP-01.1.8 | Proyecto con venta 1500, facturado 1000 y total 600 → "…sobre su venta presupuestada de $1,500.00." |
| CP-01.1.9 | Cliente unificado → "{X} fue unificado en {Y}: factura al cliente destino." |
| Esc. 5 | Contrato que aún no inicia, contrato vencido, proyecto cerrado (error) y suspendido (advertencia) |
| Esc. 6 | Solo "desde" → "Periodo de servicio: indica ambas fechas o ninguna."; invertido → "…el fin (…) es anterior al inicio (…)." |
| CP-01.2.1 | Línea sin precio → `datosBaseValidos` verdadero aunque haya errores de línea |
| CP-01.2.2 | Número repetido, mes cerrado o sin cliente → `datosBaseValidos` falso |
| CP-01.3.2 | `validarMotivo('abc')` → inválido con "Mínimo 5 caracteres"; `''` → inválido sin mensaje; `'Error de cliente'` → válido |
| CP-01.3.3–3.6 | `situacionDetalle`: con 2 egresos → alerta de error y sin `anular`; histórico → "Registro migrado de QuickBooks: solo lectura."; L-001 → "Factura de la carga L-001: se corrige revirtiendo el lote."; Sep → "Sep 2026 está cerrado: no se puede modificar." (sin acciones en ninguno); borrador abierto → `editar` y `eliminar` |
| CP-01.4.3 | Línea con costo mayor que el subtotal → margen negativo (lo marca la clase `neg`) |
| CP-01.5.1 | 2026 + Emitida + "Brickell" → solo esas filas; `totalesListado` recalculado solo sobre emitidas |
| CP-01.5.2 | "BRICKELL" y "brickell" dan el mismo resultado (sin tildes ni mayúsculas); también busca por número y por descripción de línea |
| CP-01.5.3 | "zzzz" → [] y `vacioListado('Todas')` con la sugerencia |
| CP-01.5.4 | `vacioListado('Anulada')` → texto del histórico |
| Otros | `numeroSugerido` (máximo + 1 y lista vacía), `aplicarServicio` (no pisa una descripción escrita), `segmentoDeReferencia`, `textoOrigen`, info de contrato sin periodo y de HW |

**`periodos.spec.ts`**: `mesCerrado` (fila cerrada, fila abierta, sin fila) y `textoMesesAbiertos`.

**`errores.spec.ts`**: cada código nuevo traduce a su mensaje; `FACTURA_DUPLICADA` con detail 3884 → "La factura 3884 ya existe."; `FACTURA_CON_EGRESOS` con detail 2; `CLIENTE_UNIFICADO` con el destino; `REFERENCIA_OTRO_CLIENTE` con CTR o PRY; `MES_CERRADO` que viene de la RPC → "Sep 2026 está cerrado…".

**Servicios (`facturas.spec.ts`)**:
- `listarFacturas` lee `v_facturas_listado`.
- `guardarBorrador` y `emitirFactura` llaman a la RPC con `{ p_id, p_datos, p_lineas, p_advertencias }` y mapean `''` → `null` (revisar `supabaseFalso.rpc.mock.calls`).
- `eliminarBorrador` → `{ p_id }`; `anularFactura` → `{ p_id, p_motivo }`.
- `listarLineas` filtra por `factura_id`.
- `listarEgresosVinculados` usa `in` y `neq('estado','rechazado')`; con `[]` no consulta.
- Los errores P0001 se propagan y se traducen.

**Store (`facturacion.spec.ts`)**:
- `cargar` lleva el estado a lista o a error (traducido).
- `visibles` reacciona a año, chip y búsqueda.
- `numeroSugerido`.
- `emitir`, `guardarBorrador`, `eliminarBorrador` y `anular` recargan la lista; un error de la RPC se propaga sin recargar.

**Vistas**:
- `FacturacionView.spec.ts` (se extiende): botón por rol (casos actuales); listado con columnas, "—" en el margen de no emitidas, pie "Total emitido" y vacío anulado (CP-01.5.1 a CP-01.5.4); clic en la fila → `/facturacion/:num`.
- `FacturaFormPanel.spec.ts`:
  - CP-01.1.1: emitir llama a `emitir_factura`, muestra el aviso y vuelve a `facturacion`.
  - CP-01.1.2: Emitir deshabilitado con "corrige N errores.".
  - CP-01.1.3: muestra el error de número repetido.
  - CP-01.1.6: Emitir deshabilitado hasta marcar la casilla; después `p_advertencias` no viene vacío.
  - CP-01.2.1: borrador → `guardar_borrador` y aviso "…no cuenta hasta emitirse.".
  - CP-01.2.2: Guardar borrador deshabilitado.
  - CP-01.2.3: `/facturacion/3890/editar` → nota "Editando el borrador 3890." y emitir manda `p_id` = id del borrador.
  - Prefill desde `?cliente&proyecto`.
  - Cambiar el cliente limpia la referencia.
  - Elegir servicio completa el precio y la descripción.
  - Error de servidor visible (por ejemplo, `MES_CERRADO`).
  - Gerencia en `/facturacion/nueva` → sin-permiso.
- `FacturaDetallePanel.spec.ts`:
  - CP-01.4.1: los KPI cuadran (total − costo − mano de obra) y la tabla de líneas y de egresos se pintan.
  - CP-01.4.3: celda `neg`.
  - CP-01.3.1: anular → `anular_factura` con el motivo y aviso.
  - CP-01.3.2: botón deshabilitado y "Mínimo 5 caracteres".
  - CP-01.3.3 a CP-01.3.6: alertas y sin botón "Anular factura".
  - CP-01.2.4: eliminar borrador → RPC y aviso.
  - Gerencia ve el detalle sin acciones.
  - Número inexistente → "La factura ya no existe".
  - Proveedor sin enlace mientras no exista `egresos-detalle` (CP-01.4.2 diferido).
- `LineasFactura.spec.ts`: agregar y quitar líneas, subtotal "—" si no es válido, total y `aplicarServicio` al elegir el código.
- `FacturacionFlujos.spec.ts` (flujo completo con `montarFacturacion`): nueva → emitir → aparece en el listado; borrador → detalle → editar y emitir; detalle → anular → aparece en el chip Anulada.

**Humo SQL (`supabase/tests/humo_facturacion.sql`)**

Semilla con `sifi.migracion = on`:
- Usuarios: analista `:B`, gerencia `:G`, maestros `:C` e inactivo `:I` (con analista).
- Clientes: activo, inactivo y unificado.
- Contratos: vigente, vencido, futuro y uno de otro cliente.
- Proyectos: en curso con venta, cerrado y suspendido.
- Servicios y periodos: Sep cerrado; Oct, Nov y Dic abiertos.
- Facturas: histórica emitida con un egreso aprobado, uno pendiente y uno rechazado vinculados a sus líneas; una de carga con lote; un borrador en Sep insertado antes de cerrar el mes; un ticket de Nov y otro de Sep (congelado) vinculados a una factura emitida del sistema en Dic; un excedente de Dic de esa factura.

| # | Caso | Espera |
|---|---|---|
| 1 | Analista emite una factura válida con contrato | id devuelto; `estado = emitida`, `segmento = recurrente`, `total = 1850`, `emitida_en` no nulo, `registrado_por = :B` |
| 2 | Bitácora del caso 1 | `accion = 'Emitir factura'`, `registro = 'Factura N'`, el detalle contiene el nombre del cliente y `$1,850.00` |
| 3 | Emitir con `p_advertencias` no vacío | El detalle contiene `advertencias revisadas` |
| 4 | Gerencia, maestros o inactivo llaman a cada RPC | `SIN_PERMISO` |
| 5 | Número repetido / `'38A1'` / `'0'` | `FACTURA_DUPLICADA` / `FACTURA_NUM_INVALIDO` ×2 |
| 6 | Fecha `interno.hoy() + 1` | `FECHA_FUTURA` |
| 7 | Fecha en Sep | `MES_CERRADO` (detail con `2026-09`) |
| 8 | Cliente inexistente / inactivo / unificado | `CLIENTE_NO_EXISTE` / `CLIENTE_INACTIVO` / `CLIENTE_UNIFICADO` (detail = destino) |
| 9 | Contrato de otro cliente / proyecto de otro cliente / ambos | `REFERENCIA_OTRO_CLIENTE` ×2 / `REFERENCIA_DOBLE` |
| 10 | Contrato que aún no inicia / vencido / proyecto cerrado / proyecto suspendido | `CONTRATO_NO_INICIA` / `CONTRATO_VENCIDO` / `PROYECTO_CERRADO` / OK |
| 11 | Solo `desde` / invertido | `PERIODO_INCOMPLETO` / `PERIODO_INVERTIDO` |
| 12 | Sin líneas / línea sin código / código inexistente / cantidad 0 / precio −5 / sin descripción / precio 0 (total 0) | `FACTURA_SIN_LINEAS` / `LINEA_INVALIDA` ×5 / `TOTAL_CERO` |
| 13 | **(GATE 1)** `guardar_borrador` con una línea sin precio y otra sin código | OK; `estado = borrador`; líneas con NULL; `v_clientes_listado.facturado` no cambia; bitácora "Guardar borrador" |
| 14 | `guardar_borrador`: número repetido / sin cliente / mes cerrado / periodo invertido | `FACTURA_DUPLICADA` / `CLIENTE_NO_EXISTE` / `MES_CERRADO` / `PERIODO_INVERTIDO` |
| 15 | `guardar_borrador(p_id)` sobre un borrador | Mismo id; líneas reemplazadas (count y `n` 1..N) |
| 16 | `emitir_factura(p_id borrador)` | Mismo id, `emitida`, `count(facturas)` sin cambio |
| 17 | `emitir_factura` o `guardar_borrador` con `p_id` de una emitida | `FACTURA_NO_BORRADOR` |
| 18 | `eliminar_borrador` | Fila y líneas borradas; bitácora "Eliminar borrador" con "Borrador sin efecto en el resultado" |
| 19 | `eliminar_borrador` de una emitida / del borrador de Sep | `FACTURA_NO_BORRADOR` / `MES_CERRADO` |
| 20 | `anular_factura` con "Error de cliente" sobre la emitida con tickets | `anulada`, motivo guardado, `anulada_en`; los 2 tickets (incluido el de Sep, D10) con `factura_linea_id` nulo y `v_tickets.estado_facturacion <> 'facturado'`; excedente borrado; bitácora "Anular factura" con el motivo |
| 21 | Motivo `'abc'` / `'   abcd  '` | `MOTIVO_CORTO` ×2 |
| 22 | Anular la que tiene egresos aprobado y pendiente | `FACTURA_CON_EGRESOS`, detail `'2'` |
| 23 | Anular una factura cuyo único egreso vinculado está rechazado | OK |
| 24 | Anular histórica / de lote / borrador / emitida de Sep | `FACTURA_HISTORICA` / `FACTURA_DE_LOTE` / `FACTURA_NO_EMITIDA` / `MES_CERRADO` |
| 25 | Atomicidad: emitir con la línea 2 inválida | No queda la factura ni la línea 1 ni la bitácora |
| 26 | `v_facturas_listado` | total, costo_directo (solo aprobados), mano_obra, `costo_vinculado`, margen, `margen_pct`, `egresos_vinculados = 2` (sin el rechazado), `cliente_efectivo_nombre` de la factura del unificado, `mes_cerrado` verdadero en Sep, `referencia`, `lote_codigo`, `descripciones` |
| 27 | `v_factura_lineas` | Margen por línea; margen negativo cuando el costo supera el subtotal |
| 28 | Permisos | `anon` no ejecuta las RPC ni lee las vistas nuevas; `authenticated` sigue sin insert/update/delete directo en `facturas` y `factura_lineas`; `authenticated` no ejecuta las funciones `interno.*` nuevas |
| 29 | `search_path` | Todas las funciones nuevas (`public` e `interno`) tienen `proconfig` con `search_path=""` |
| 30 | **(GATE 1)** Constraint trigger: insertar como migración una factura `emitida` con una línea de `servicio_codigo` NULL y `set constraints all immediate` | `LINEAS_INCOMPLETAS` |
| 31 | Rollback: aplicar el `.down.sql` en una base con un borrador incompleto | Falla con el mensaje de líneas incompletas. Sin borradores incompletos revierte limpio y la 003 se vuelve a aplicar |

---

## Riesgos, hallazgos y preguntas abiertas

### Pregunta para Gianmarco (imprescindible)
1. **GATE 1: borradores con líneas incompletas.** ¿Apruebas la opción A (aflojar `NOT NULL` en `servicio_codigo`, `cantidad` y `precio` de `factura_lineas` + constraint trigger que exige líneas completas en facturas emitidas o anuladas)? Si prefieres no tocar el modelo, la opción C hace que "Guardar borrador" exija líneas completas, pero **CP-01.2.1 no se cumpliría** tal como está escrito.

### Hallazgos para Data/DBA (no bloquean EP-01; anotar en 03-modelo-datos.md)
- **H-F1 · Excedentes en mes cerrado (EP-03).** `excedentes_facturados` tiene el trigger de mes cerrado sobre `mes` (el mes del excedente, no el de la factura). Si EP-03 factura en diciembre el excedente de noviembre y noviembre ya está cerrado, el **insert** falla. Por la misma razón, **anular o eliminar** esa factura falla después con `MES_CERRADO`. D10 dio una excepción para tickets pero no para excedentes. Hay que decidirlo en EP-03. En EP-01 no ocurre, porque todavía no se crean excedentes.
- **H-F2 · Funciones `interno.*` ejecutables por PUBLIC.** En 001 solo se revocó `interno.registrar`. `mes_cerrado`, `normalizar` y otras quedan ejecutables por `authenticated` (son de solo lectura, el riesgo es bajo). Las funciones nuevas de 003 sí se revocan. Fuera de alcance; conviene revisarlo con Auditor.

### Riesgos técnicos
- **Rendimiento de `v_facturas_listado`:** hereda las subconsultas `lateral` de `v_facturas`, incluida `v_tickets` por factura. Con unas 1,200 a 2,000 facturas es aceptable. Si el listado tarda más de 1 s en staging, materializar o paginar por año en el servidor (y entonces agregar la RPC de duplicados).
- **Advertencia de duplicado con datos viejos:** se mitiga recargando al abrir el formulario. La BD no la exige (es advertencia, A4).
- **Renombrar `FacturaNuevaPanel` a `FacturaFormPanel`** rompe la importación de `AppShell.spec.ts`; está incluido en el chunk D.
- **Texto del segmento:** el formulario muestra "Recurrente (anual)" y el listado y el detalle "Recurrente" (igual que el prototipo y HU-01.1 Esc. 1). No es una pregunta, solo se deja explícito.

### Sugerencias fuera de alcance (no van en este plan)
- RPC `facturas_parecidas(...)` si el listado pasa a paginarse en el servidor.
- Barra de acciones fija al pie del panel en móvil (revisión de UX, punto 51) para "Nueva factura".
- Atajo "Nueva factura" desde Inicio (EP-09).
