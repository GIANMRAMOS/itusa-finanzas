# Micro-plan — Vínculo de líneas de factura a Proyecto/Contrato + egreso desde Proyecto/Contrato

Diseño aprobado por el usuario (reglas 1-3, mitigaciones R1-R10). Este plan solo ubica archivos y define implementación y pruebas.

## Patrón arquitectónico detectado

- **BD**: toda escritura pasa por RPC `security definer` con `set search_path = ''`, chequeo de rol con `interno.tiene_algun_rol(...)`, errores `raise exception 'CODIGO' using errcode = 'P0001', detail = ...`, bitácora con `interno.registrar(accion, tabla, clave, motivo, datos)`. Masivas «todo o nada» con tope (patrón 015 `marcar_facturas_cobradas` / `quitar_cobro_facturas`).
- **Migraciones**: `set local sifi.migracion = 'on'`, precondición `XXX_YA_APLICADO`, esquema `respaldo_0NN` revocado a public/anon/authenticated, verificación con `RAISE` si los datos no cuadran, bitácora de la migración al final (016). Rollback en `supabase/rollback/*.down.sql` que aborta si hay uso. Humo en `supabase/tests/humo_*.sql` con cabecera «Se ejecuta sobre ... a 0NN».
- **Candado de mes**: `interno.exigir_mes_abierto()` (versión vigente en `20261212180000_cobro_facturas.sql` §3) con triggers `facturas_mes_abierto` y `factura_lineas_mes_abierto` (`20261206120000_esquema_inicial.sql:540-541`). Para cambios en meses cerrados dentro de una migración se usa `alter table ... disable trigger` (precedente: `20261207120000_proveedores.sql:88`).
- **FK compuestas**: `contratos`/`proyectos` tienen `unique (id, cliente_id)`; egresos usan `foreign key (proyecto_id, cliente_id) references proyectos (id, cliente_id)`.
- **Facturas solo entran por carga QBO** (la facturación en la app se borró en 013). Versiones vigentes: `public.contabilizar_lote_facturas` en `20261212120000_correcciones_qa.sql:339` (rama actualizar l.769-797), `public.revertir_lote` en `20261211120000_limpieza_alcance.sql:1900`, `interno.escribir_lineas_carga` en `20261208120000_carga_quickbooks.sql:218`, `interno.uso_maestro` en `limpieza_alcance.sql:1112` (cuenta facturas por cabecera, l.1148/1156).
- **`public.unificar_clientes` NO existe** (borrada en 013, `limpieza_alcance.sql:222`). La parte «unificar mueve» de R7 no aplica; solo revertir.
- **Front**: vista → store Pinia (`src/stores/*`) → servicio (`src/servicios/*.ts`, `supabase.from(vista)` / `supabase.rpc`) → reglas puras en `src/dominio/*.ts`. Paneles laterales como rutas hijas (`src/router/rutas.ts`, `meta.panel`, `meta.roles`). Permisos de UI en `src/dominio/permisos.ts` (`MATRIZ_PERMISOS`) contrastados contra SQL en `src/dominio/__tests__/permisosVsSql.spec.ts`.
- `ContratoPanel.vue` es formulario de alta/edición (`esEdicion`), no hay detalle de solo lectura. `ProyectoDetallePanel.vue` sí es detalle (barra `app-acts` con «Editar proyecto»).

## Vistas que leen la cabecera (verificado)

| Vista / función | Usa `facturas.proyecto_id/contrato_id` | Acción |
|---|---|---|
| `v_proyectos` (`limpieza_alcance.sql:2167`, CTE `fact`) | Sí | Reescribir: sumar `factura_lineas.subtotal` por `fl.proyecto_id`; `n_facturas = count(distinct f.id)` |
| `v_reporte_contratos_mes` (`limpieza_alcance.sql:2431`, 1.ª rama de `mov` y rama de notas) | Sí | Reescribir rama facturas por `fl.contrato_id`. Rama notas: ver Decisión D1 |
| `v_facturas_listado` (`cobro_facturas.sql:275`) | Sí (muestra cabecera y `segmento`) | Se mantiene (cabecera derivada); añadir al final columna `destino` ('repartida' / código / null) |
| `v_factura_lineas` (`limpieza_alcance.sql:2064`) | No | Añadir al final: `cliente_id, num, fecha, mes, estado, mes_cerrado, contrato_id, proyecto_id, destino_codigo` |
| `v_egresos_listado` (016 l.949) | **No** (ya no une facturas) | Sin cambios |
| `interno.uso_maestro` | Sí | Contar facturas con alguna línea del contrato/proyecto |

El constructor debe además hacer `grep` de `f.proyecto_id|f.contrato_id|segmento` en vistas vigentes (p.ej. `v_resultado_mes`, `v_inicio*`, trigger de `maestros.sql:253`) y confirmar que ninguna otra lo usa; si aparece alguna, mismo tratamiento.

## Desviación de arquitectura
- ¿Se necesita desviarse? **SÍ** (ya aprobada en GATE 1 por el usuario).
- Cambia el modelo de datos: el destino pasa de la cabecera a la línea (`factura_lineas.proyecto_id/contrato_id`); la cabecera queda **derivada** por trigger (R4). Afecta carga QBO, reversión, vistas de proyectos/contratos y tres pantallas. Patrón nuevo: columna derivada protegida por trigger-guardia (`sifi.derivando`).

## Migración `supabase/migrations/20261215120000_vinculo_lineas_factura.sql`

Número: **017** (D5 aprobada; esquema de respaldo `respaldo_017`).

**Clasificación**: NO destructiva (solo añade columnas, constraints, triggers, RPC; la cabecera no cambia de valor). Rollback **reversible** mientras no haya líneas repartidas; si las hay, aborta (`VINCULO_EN_USO`).

Pasos (en una transacción):
0. `set local sifi.migracion = 'on'`. Precondiciones: `VINCULO_LINEAS_YA_APLICADO` si existe `factura_lineas.proyecto_id`; `VINCULO_FACTURA_SIN_CLIENTE` si hay facturas con `cliente_id` nulo y líneas.
1. **Respaldo** `respaldo_017.facturas_destino (id, cliente_id, contrato_id, proyecto_id)`; revocar. Fotos temporales de totales: `_antes_proy` (proyecto_id, facturado, n_facturas desde `v_proyectos`), `_antes_ctr` (mes, contrato_id, facturado desde `v_reporte_contratos_mes`), total de `v_resultado_mes` por mes.
2. `facturas`: `add constraint facturas_id_cliente_uk unique (id, cliente_id)`.
3. `factura_lineas` (R6, opción elegida: **columna `cliente_id` denormalizada con FK compuesta**, lo más simple y seguro porque la integridad la garantiza Postgres y no un trigger):
   - `cliente_id bigint`, `contrato_id bigint`, `proyecto_id bigint`.
   - `foreign key (factura_id, cliente_id) references facturas (id, cliente_id) on update cascade` (si la carga cambia el cliente, la línea lo sigue).
   - `foreign key (contrato_id, cliente_id) references contratos (id, cliente_id)`, `foreign key (proyecto_id, cliente_id) references proyectos (id, cliente_id)`.
   - `check (num_nonnulls(contrato_id, proyecto_id) <= 1)` (regla 1).
   - Trigger `factura_lineas_cliente` BEFORE INSERT que rellena `new.cliente_id` desde la factura (así `escribir_lineas_carga` no necesita conocerlo). Tras el relleno, `set not null`.
   - Índices parciales `(proyecto_id) where proyecto_id is not null`, `(contrato_id) where contrato_id is not null`.
4. **Copia inicial** (R5, regla 3): `disable trigger factura_lineas_mes_abierto`; `update factura_lineas set cliente_id = f.cliente_id, contrato_id = f.contrato_id, proyecto_id = f.proyecto_id from facturas f ...`; `enable trigger`. Sin abrir meses.
5. **Cabecera derivada** (R4):
   - `interno.derivar_destino_factura(p_factura_id)`: si la factura no tiene líneas, no toca nada; si todas las líneas tienen el mismo destino no nulo, ese; si no, ambos null. Actualiza solo si difiere, con `set_config('sifi.derivando','on',true)` y lo restaura.
   - Trigger AFTER INSERT / DELETE / UPDATE OF contrato_id, proyecto_id, factura_id en `factura_lineas` (row-level, llama para old y new factura_id).
   - Trigger-guardia BEFORE INSERT OR UPDATE OF contrato_id, proyecto_id en `facturas`: si `sifi.derivando <> 'on'` y el valor cambia (o en INSERT viene no nulo) → `FACTURA_DESTINO_DERIVADO`. Excepción: `sifi.migracion = 'on'` (rollback).
   - El update derivado en `facturas` pasa por `exigir_mes_abierto`: solo ocurre si cambió una línea, que ya exigió mes abierto. No hace falta nueva excepción en el candado.
   - Verificación: `VINCULO_DERIVADA_DIFIERE` si alguna factura con líneas tiene cabecera ≠ derivada tras la copia.
6. **`interno.escribir_lineas_carga`**: leer opcionalmente `proyecto_id`/`contrato_id` de cada elemento jsonb (para la reversión). Sin cambio de firma.
7. **`public.contabilizar_lote_facturas`** (copiar versión de 013 y modificar solo la rama factura) (R1, R2):
   - Foto `antes.lineas`: añadir `proyecto_id`, `contrato_id` por línea.
   - Rama **crear**: insertar cabecera sin destino; escribir líneas; si llega destino de correspondencias, `update factura_lineas set contrato_id/proyecto_id` a todas (R2).
   - Rama **actualizar**: (a) guardar `_vinc(n, servicio_codigo, contrato_id, proyecto_id)` de las líneas actuales; (b) **borrar líneas ANTES de actualizar la cabecera** (si cambia el cliente, el `on update cascade` rompería la FK del proyecto); (c) actualizar cabecera sin `contrato_id/proyecto_id`; (d) escribir líneas; (e) si llega destino → todas las líneas a ese destino (R2); si no llega y el cliente no cambió → restaurar vínculo en líneas con mismo `n` y mismo `servicio_codigo`; (f) contar vínculos no restaurados en `v_lineas_sin_vinculo`.
   - Resultado jsonb y datos de bitácora del lote: añadir `lineas_sin_vinculo` (total) y `facturas_con_vinculo_perdido` (nums).
8. **`public.revertir_lote`** (copiar versión de limpieza_alcance) (R7): por documento actualizado, borrar líneas → restaurar cabecera sin destino → reinsertar líneas con sus vínculos de la foto. Foto antigua (lotes anteriores a 017, sin claves de vínculo): aplicar a todas las líneas el destino de `antes.cabecera` (equivale al estado previo). Añadir a `v_datos` `vinculos_descartados` (líneas cuyo vínculo actual difería de la foto).
9. **RPC** (rol `finanzas`/`admin`, permiso UI nuevo `factura.asignar`, ver D3). Tope = el de cobro (`TOPE` en `src/dominio/factura.ts`). `revoke ... from public, anon; grant execute to authenticated`.
   - `public.asignar_lineas_factura(p_ids bigint[], p_proyecto_id bigint, p_contrato_id bigint) returns integer`. Códigos: `SIN_PERMISO`, `SELECCION_VACIA`, `SELECCION_EXCEDE_TOPE`, `DESTINO_INVALIDO` (ninguno o ambos), `DESTINO_NO_EXISTE`, `LINEA_NO_EXISTE`, `FACTURA_NO_EMITIDA`, `CLIENTE_DISTINTO` (detail num), `MES_CERRADO` (detail num/mes, chequeo previo además del trigger), `LINEA_YA_ASIGNADA` (detail `num-n → PRY-xxxx`; R8: reasignar exige quitar). Líneas ya en el mismo destino: se ignoran (no cuentan). `select ... for update`, `lock table periodos in row exclusive mode` como `revertir_lote`. Bitácora «Asignar líneas de factura», clave = código destino, datos = lista `{num, n, subtotal}`.
   - `public.quitar_lineas_factura(p_ids bigint[], p_motivo text) returns integer`. Códigos: `SIN_PERMISO`, `MOTIVO_CORTO` (<5), `SELECCION_VACIA`, `SELECCION_EXCEDE_TOPE`, `LINEA_NO_EXISTE`, `LINEA_SIN_ASIGNAR`, `MES_CERRADO`. Bitácora «Quitar líneas de factura» con motivo y destino anterior.
10. **Vistas**: `create or replace` de `v_proyectos`, `v_reporte_contratos_mes`, `v_factura_lineas`, `v_facturas_listado` (columnas nuevas solo al final). `interno.uso_maestro` actualizado.
11. **Verificación R3**: comparar `_antes_proy`, `_antes_ctr` y `v_resultado_mes` contra lo nuevo (`is distinct from`); si difieren → `VINCULO_TOTALES_DIFIEREN` con detalle del primer código distinto.
12. Bitácora de la migración (cuántas líneas recibieron destino, por proyecto/contrato/sin destino).

**Rollback `supabase/rollback/20261215120000_vinculo_lineas_factura.down.sql`**: aborta con `VINCULO_EN_USO` (detalle: cuántas facturas) si alguna factura tiene líneas con destinos distintos o asignaciones posteriores que no coinciden con la cabecera derivable. Si no: drop de RPC y triggers nuevos; restaurar las versiones previas de `contabilizar_lote_facturas` (013), `revertir_lote`, `escribir_lineas_carga`, `uso_maestro` y las 4 vistas (texto literal anterior); con `sifi.migracion='on'` y candado deshabilitado, restaurar cabeceras desde `respaldo_017` para las facturas que existían; drop de columnas/constraints de `factura_lineas` y `facturas_id_cliente_uk`; drop `respaldo_017`.

## Archivos a crear/modificar

**Chunk A — BD (secuencial, un solo responsable)**
- `supabase/migrations/20261215120000_vinculo_lineas_factura.sql` — crear — pasos 0-12.
- `supabase/rollback/20261215120000_vinculo_lineas_factura.down.sql` — crear.
- `supabase/tests/humo_vinculo_lineas_factura.sql` — crear — «Se ejecuta sobre ... a 017».
- `supabase/tests/humo_roles_013.sql` — modificar — añadir las 2 RPC a la matriz (finanzas/admin sí; operaciones/gerencia/consulta `SIN_PERMISO`).
- `supabase/tests/humo_carga_quickbooks.sql` / `humo_correcciones_qa.sql` — revisar — que sigan pasando (cabecera ya no se escribe directo; si algún caso hace `update facturas set proyecto_id`, ajustarlo a líneas).
- `documentacion/03-modelo-datos.md`, `documentacion/02-arquitectura.md` — modificar — destino en línea, cabecera derivada, RPC nuevas.

**Chunk B — dominio/servicios/store (independiente de vistas; depende del contrato de la RPC)**
- `src/dominio/permisos.ts` — modificar — `'factura.asignar': ['finanzas', 'admin']`.
- `src/dominio/__tests__/permisosVsSql.spec.ts` — modificar — mapear `factura.asignar` → `asignar_lineas_factura`, `quitar_lineas_factura`; test de la migración nueva como el de 015.
- `src/dominio/factura.ts` — modificar — `estadoAsignacion(linea, destino)` ('libre' | 'propia' | 'ajena' | 'mes_cerrado'), `textoDestino(linea)`, mensajes de los códigos de error nuevos.
- `src/servicios/facturas.ts` — modificar — tipo `FilaLinea` con columnas nuevas; `listarLineasCliente(clienteId)` (v_factura_lineas, `cliente_id`, `estado='emitida'`, paginado con `leerTodasLasFilas`); `asignarLineas(ids, destino)`; `quitarLineas(ids, motivo)`.
- `src/stores/vinculoLineas.ts` — crear — carga por cliente, selección, asignar/quitar, recarga de `proyectos`/`contratos` tras cambio.

**Chunk C — vistas y rutas (depende de B)**
- `src/views/facturacion/AsignarLineasPanel.vue` — crear — props `tipo: 'proyecto'|'contrato'`, `id`. Tabla de líneas del cliente en meses abiertos (num, fecha, n, servicio, descripción, subtotal, destino). Ajenas bloqueadas con «Asignada a PRY-xxxx»; propias con casilla para quitar (diálogo de motivo); libres con casilla para asignar. Total seleccionado. Sin `factura.asignar`: solo lectura.
- `src/router/rutas.ts` — modificar — hijas `proyectos-facturacion` (`maestros/proyectos/:id/facturacion`) y `contratos-facturacion` (`maestros/contratos/:id/facturacion`), `meta.roles: ['finanzas','admin']`, `panel: true`.
- `src/router/__tests__/guardiaMatriz.spec.ts` — modificar — las 2 rutas → `factura.asignar`.
- `src/views/maestros/proyectos/ProyectoDetallePanel.vue` — modificar — en `app-acts`: «Registrar egreso» (`puede('egreso.registrar')`, `{ name: 'egresos-nuevo', query: { proyecto: codigo } }`) y «Facturación» (`puede('factura.asignar')`).
- `src/views/maestros/contratos/ContratoPanel.vue` — modificar — propuesta mínima: solo en `esEdicion`, barra `app-acts` arriba del formulario con los mismos dos botones (`query: { contrato: codigo }`). No se crea vista de detalle nueva.
- `src/views/egresos/EgresoFormPanel.vue` — modificar — leer `route.query.proyecto|contrato`; prellenar `form.referencia` y cliente; vínculo en solo lectura; subcategorías filtradas a `naturaleza === 'directo'` con nota «Desde un proyecto/contrato solo se registran costos directos» (R9); al guardar o cerrar, volver al panel de origen. Referencia inexistente → aviso y formulario normal.
- `src/views/facturacion/FacturaDetallePanel.vue` — modificar — columna «Destino» por línea (código o «Sin asignar»).
- `src/views/facturacion/FacturacionView.vue` — modificar (menor) — mostrar «Repartida» cuando `destino = 'repartida'`.

## Plan de pruebas

**Humo SQL `humo_vinculo_lineas_factura.sql`** (sobre BD con datos de prueba, todo en transacción con rollback):
- Copia/R3/R5: tras migrar, cada línea tiene el destino de su cabecera, también en meses cerrados; `v_proyectos.facturado/n_facturas` y `v_reporte_contratos_mes.facturado` iguales a la foto previa; ninguna cabecera cambió.
- Regla 1: `update` con ambos destinos falla por check; asignar línea a PRY de otro cliente → `CLIENTE_DISTINTO` (y la FK lo impide por debajo).
- Regla 2: asignar/quitar una línea de mes cerrado → `MES_CERRADO`; sin cambios.
- Regla 3: factura con cabecera PRY → todas sus líneas en PRY.
- R4: factura de 3 líneas, quitar 1 → cabecera null; reasignarla al mismo PRY → cabecera vuelve a PRY; `update facturas set proyecto_id` directo → `FACTURA_DESTINO_DERIVADO`.
- R8: asignar línea ya en PRY-A a PRY-B → `LINEA_YA_ASIGNADA`; quitar con motivo de 3 caracteres → `MOTIVO_CORTO`; quitar con motivo válido → bitácora con motivo; luego asignar a PRY-B ok.
- R1: recarga sin cambios (repartida A/B se conserva, `lineas_sin_vinculo = 0`); recarga con línea nueva (la nueva sin asignar, las demás conservan); recarga con línea eliminada (`lineas_sin_vinculo = 1`); recarga con cambio de `servicio_codigo` en un n (pierde vínculo); recarga que cambia el cliente (todas sin vínculo, sin error de FK); recarga con destino en correspondencias (todas al destino, R2).
- R7: revertir un lote de actualización restaura el reparto exacto de la foto; revertir lote antiguo sin claves de vínculo aplica destino de la cabecera; revertir lote de creación borra líneas sin error.
- R6: insertar línea sin `cliente_id` lo rellena; cambio de cliente de la factura cascada a líneas sin destino.
- `uso_maestro` cuenta facturas por líneas; eliminar un PRY con líneas asignadas queda bloqueado.
- Roles: finanzas/admin ejecutan; operaciones, gerencia, consulta → `SIN_PERMISO` (también en `humo_roles_013.sql`).
- Rollback: con reparto → `VINCULO_EN_USO`; sin reparto → estado idéntico a `respaldo_017` y vistas como antes.

**Vitest**
- `src/dominio/__tests__/factura.spec.ts`: `estadoAsignacion` (libre, propia, ajena, mes cerrado), `textoDestino`, mensajes de códigos.
- `src/servicios/__tests__/facturas.spec.ts`: `asignarLineas` llama `asignar_lineas_factura` con `{ p_ids, p_proyecto_id, p_contrato_id: null }`; `quitarLineas` con motivo; propagación de error; `listarLineasCliente` filtra por cliente y pagina.
- `src/stores/__tests__/vinculoLineas.spec.ts`: selección, asignar ok recarga, `LINEA_YA_ASIGNADA` muestra aviso y no limpia selección.
- `src/views/__tests__/AsignarLineasPanel.spec.ts`: ajena deshabilitada con «Asignada a PRY-xxxx»; asignar 2 líneas → RPC con esos ids; quitar pide motivo; sin permiso, solo lectura.
- `src/views/__tests__/ProyectoDetallePanel*.spec.ts` / ContratoPanel: botones visibles según permiso y con la query correcta; ContratoPanel en alta no los muestra.
- `src/views/__tests__/EgresoFormPanel*.spec.ts`: `?proyecto=PRY-1234` prellena cliente y referencia, vínculo bloqueado, solo subcategorías directas con nota; referencia inexistente → formulario normal.
- `FacturaDetallePanel`: columna Destino.
- `permisosVsSql.spec.ts`, `guardiaMatriz.spec.ts` actualizados.

**Criterios de aceptación (casos)**
- Dado un proyecto de cliente X, cuando abro «Facturación», veo solo líneas de facturas de X en meses abiertos; las de otro destino bloqueadas.
- Cuando asigno líneas, el facturado del proyecto sube exactamente su subtotal y la factura muestra el destino por línea.
- Cuando quito una línea con motivo, queda en bitácora y el facturado baja.
- Una línea no puede estar en dos destinos ni repartirse; un mes cerrado no se modifica.
- Lo mismo aplica a contratos.
- «Registrar egreso» desde el proyecto/contrato abre el formulario con el vínculo prellenado y solo costos directos.

## Decisiones pendientes del usuario
- **D1 Notas de crédito por contrato**: hoy restan en `v_reporte_contratos_mes` según la cabecera de la factura de origen. Con una factura repartida la cabecera queda null y la nota deja de restar a cualquier contrato. Recomendación: prorratear la nota por la proporción del subtotal de las líneas del contrato en la factura de origen (no cambia nada al migrar). Alternativa: dejarla sin contrato. (`v_proyectos` hoy no resta notas; se deja así.)
- **D2 Recarga con destino en correspondencias sobre una factura ya repartida**: R2 literal pisa el reparto manual. Recomendación: aplicar R2 e informar `repartos_pisados` en el resultado de la carga. Alternativa: no pisar si ya está repartida.
- **D3 Permiso**: nuevo `factura.asignar` = finanzas + admin (es imputación de ingresos, mismo dueño que `factura.cobro`; `referencias.editar` es admin + operaciones y no incluye a finanzas). Confirmar si operaciones también debe poder asignar.
- **D4 Destinos admitidos**: ¿se puede asignar a un proyecto cerrado o a un contrato no vigente? Recomendación: sí, si es del mismo cliente (las facturas pueden llegar tarde); solo se exige mes abierto.
- **D5 Numeración**: aprobada: 017.

## Sugerencias fuera de alcance
- Eliminar la cabecera `facturas.proyecto_id/contrato_id` en una etapa futura (R4).
- `facturas.segmento` de una factura repartida queda en 'a_demanda'; revisar si algún reporte lo usa antes de esa etapa.
