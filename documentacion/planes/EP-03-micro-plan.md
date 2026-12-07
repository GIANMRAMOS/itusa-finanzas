# Micro-plan — EP-03 · Horas y tickets (HU-03.1 a HU-03.4)

> Autor: dev-planner · 2026-12-06
>
> Entradas:
> - Historias: [historias/EP-03-horas.md](../historias/EP-03-horas.md).
> - Documentos: [00-onepage.md](../00-onepage.md) (reglas 1, 2, 3, 4, 7 y 9; fórmulas de horas a cobrar, tarifa y costo hora; D3, D7, D10 y D12), [01-epicas.md](../01-epicas.md) (EP-03), [02-arquitectura.md](../02-arquitectura.md) y [03-modelo-datos.md](../03-modelo-datos.md) (tablas `tickets` y `excedentes_facturados`, `v_tickets`, excepción D10 del trigger, FK compuestas, contrato de RPC, H-F1).
> - Migraciones 001 a 004 (aplicadas en el remoto) y sus humos.
> - Planes y código de EP-01 y EP-02.
> - Prototipo: `pg_horas` (líneas 1287-1312), `factFromTix` y `factExc` (1313-1323), `bolsas()` (1159-1164), `x.td` (1096-1101), `dr_horas` (1884-1914), `saveFac` (1766-1775), datos `tix` (947-969) y `CTR-007` (905).
>
> Fecha de referencia de las HU: "hoy" es 2026-12-05. Sep 2026 está cerrado; Oct, Nov y Dic 2026 están abiertos. Parámetros: fracción 0.25 h, mínimo 0.5 h, tarifa estándar $65/h.

---

## GATE 1 · Decisiones de Gianmarco (2026-12-07)

- **H-F1 · Opción A, registrada como D15.** `interno.exigir_mes_abierto` mira el mes de la **factura** para `excedentes_facturados`; el resto del trigger queda idéntico a la 001. El rollback restaura la versión de la 001. D15 quedó en el OnePage, el README y `03-modelo-datos.md`.
- **Consumo de la bolsa:** se descuentan las **horas invertidas**, como en el prototipo (sin cambios en `v_bolsas_mes` ni en `consumoBolsa`).

---

## Patrón arquitectónico detectado

**Monolito modular SPA (Vue 3 + Pinia + TypeScript) sobre Supabase/Postgres**, el mismo de EP-01 y EP-02, sin cambios:
- Toda escritura de movimientos pasa por una RPC `security definer` con `set search_path = ''` e `interno.tiene_rol()`. La RPC revalida, escribe y llama a `interno.registrar()`, todo en una transacción.
- El front valida en vivo con `dominio/` usando los textos exactos del prototipo. La base de datos es la autoridad (A2, A4, A12).

| Capa | Patrón establecido (EP-01/EP-02) | Cómo se aplica a EP-03 |
|---|---|---|
| `supabase/migrations/` | Una migración por épica en `begin … commit`, con cabecera de reversible/destructiva/dependencias. Helpers en `interno` revocados a `public, anon, authenticated`. Errores `raise exception 'CODIGO' using errcode = 'P0001', detail = …`. Vistas de pantalla nuevas con `security_invoker = true`; las vistas base no se tocan | Migración 005: 1 RPC nueva (`registrar_horas`), `create or replace` de `emitir_factura` (misma firma, ya previsto en el plan de EP-01), 2 helpers, 3 vistas de pantalla. **`v_tickets` no se toca** (la usan `v_facturas`, `v_factura_lineas` y `v_proyectos`). Según GATE 1, además `create or replace` de `interno.exigir_mes_abierto` (H-F1) |
| `supabase/rollback/*.down.sql` | Fuera de `migrations/`. Quita lo suyo, no borra datos, y si reemplaza funciones restaura la versión anterior (la 002 ya lo hizo con `bitacora_maestro`) | Restaura `emitir_factura` de la 003 y, si se aprueba la opción A, `exigir_mes_abierto` de la 001 |
| `supabase/tests/humo_*.sql` | Semilla con `sifi.migracion = on`, `resultados`, `pg_temp.probar/afirmar`, usuarios por uuid, resumen "N de N ✅" | `humo_horas.sql` sobre stub + 001…005. Además, los 4 humos existentes deben seguir pasando con la 005 aplicada |
| `src/dominio/*.ts` | TS puro: `formXVacio`, `validarX(form, ctx)` con textos del prototipo y resumen, filtros, totales, `situacionX`. Interfaces estructurales mínimas | `dominio/ticket.ts` (nombre fijado en 02-arquitectura). Toca `dominio/factura.ts` solo en tipos y dos validaciones |
| `src/dominio/errores.ts` | `CodigoNegocio` + `MENSAJES_NEGOCIO` + `enriquecerMensaje` con `details` | Códigos de tickets y excedentes |
| `src/servicios/*.ts` | Funciones finas sobre vista o `rpc`, `if (error) throw error`; listados grandes con `leerTodasLasFilas` (H-E1) | `servicios/tickets.ts`; `servicios/facturas.ts` pasa `tickets` y `excedente` |
| `src/stores/` | Setup-store con `filas`, `estado`, `error`, filtros, `visibles`, `cargar(forzar)`, `cargarApoyo()`, `contextoValidacion()`; las acciones recargan; los errores los muestra quien llama | `stores/horas.ts` (nombre fijado en 02-arquitectura) |
| `src/views/<modulo>/` | Listado con `EncabezadoPantalla` + `TablaDatos` + `<RouterView />`; paneles como **rutas hijas** con `meta.panel`, `props: true` y `meta.roles` en las de acción. Formularios `PanelLateral` + `Campo` + `PanelValidacion`; avisos con `useAvisosStore().mostrar()`; errores con `traducirError()`. Prellenado por query (`/facturacion/nueva?proyecto=…`) | `HorasView` real + hija `nuevo` → `TicketFormPanel` (02-arquitectura: "`/horas` … `nuevo`"). Facturar horas reutiliza `facturacion-nueva` con query `?tickets=…` o `?excedente=…` |
| Permisos | `usePermisos().puede(...)`; matriz HU-11.3 en `dominio/permisos.ts` | Ya existe `horas.registrar → analista`. Facturar desde Horas usa `factura.registrar` (analista). **Sin cambios** en la matriz ni en `roles.ts` |
| Pruebas | Vitest + `supabaseFalso` + `enrutadorFalso` con rutas reales + `montarX.ts` + `interaccion.ts` | Nuevo `__tests__/apoyo/montarHoras.ts` |

**Qué ya existe y se reutiliza:**
- `views/horas/HorasView.vue` es un placeholder (`EnConstruccion`); la ruta `horas` no tiene hijas ni `roles`.
- `v_tickets` calcula horas a cobrar (`coalesce(ajuste, greatest(minimo, ceil(horas/fraccion)*fraccion))`), tarifa (`coalesce(tarifa_extra, tarifa)`), valor, costo (`horas × costo_hora`, 0 si subcontratado), `tipo_tecnico`, `en_bolsa` y `estado_facturacion` (`facturado` / `bolsa` / `sin_facturar`), con `coalesce(_cierre, vivo)` (D7).
- `v_facturas`, `v_facturas_listado` y `v_factura_lineas` ya suman la mano de obra de los tickets vinculados. **La "mano de obra vinculada" del detalle de factura ya lee `f.mano_obra`**: deja de ser 0 en cuanto la 005 vincule tickets, sin tocar la vista ni el panel.
- `anular_factura` ya libera tickets (`factura_linea_id = null`, D10) y borra el excedente; `eliminar_borrador` libera por `on delete set null` y la cascada.
- Trigger `exigir_mes_abierto`: excepción D10 para `tickets` cuando solo cambia `factura_linea_id`.
- `tickets`: `codigo` único, `check (horas > 0 and horas <= 12)`, `check (ajuste >= 0)`, `check ((origen = 'proyecto') = (proyecto_id is not null))`, una sola referencia, FK compuestas `(contrato_id, cliente_id)` y `(proyecto_id, cliente_id)`.
- `excedentes_facturados`: PK `(contrato_id, mes)` (un excedente se factura una vez), `factura_id` con `on delete cascade`.
- `useBusquedaFactura` + `stores/egresos.buscarFactura` (patrón de búsqueda de factura por número con *debounce*), `leerTodasLasFilas`, `PanelValidacion` con "Revisé las advertencias", `EtiquetaEstado`, `TarjetasKpi`.

---

## Desviación de arquitectura

- **¿Se necesita desviarse? SÍ, una sola, acotada: el trigger de mes cerrado de `excedentes_facturados` (hallazgo H-F1). ESTO DISPARA GATE 1.** Todo lo demás (RPC, vistas, `create or replace` de `emitir_factura` con la misma firma) encaja en el patrón y estaba previsto en el plan de EP-01.

### H-F1 · Qué pasa hoy

`interno.exigir_mes_abierto()` mira, para `excedentes_facturados`, el **mes del excedente** (`new.mes` / `old.mes`), no el de la factura. Con eso:
1. Facturar en diciembre el excedente de noviembre, con noviembre ya cerrado → el `insert` falla con `MES_CERRADO`. El excedente queda **imposible de cobrar** salvo reabriendo noviembre.
2. Peor: si se factura el excedente de noviembre en diciembre **antes** de cerrar noviembre, y después se cierra noviembre, **anular** esa factura de diciembre falla (`anular_factura` hace `delete from excedentes_facturados`, y el trigger ve noviembre cerrado). La factura de diciembre, de un mes abierto, queda inanulable. Este caso ocurre en la operación normal (se factura el excedente a inicio de mes y luego se cierra el mes anterior), así que no basta con prohibir facturar excedentes de meses cerrados.

Es la misma situación que D10 resolvió para tickets: la fila de `excedentes_facturados` es un **vínculo** entre un consumo de un mes y una factura; el ingreso cuenta en el mes de la factura.

### Opciones

| Opción | Qué cambia | A favor | En contra |
|---|---|---|---|
| **A (recomendada)** · El trigger mira el mes de la **factura** para `excedentes_facturados` | `create or replace function interno.exigir_mes_abierto()` con la misma firma (los triggers no se tocan, conservan el OID). Solo cambia la rama `excedentes_facturados`: `v_mes_old/new := (select f.mes from facturas f where f.id = old/new.factura_id)`, igual que ya hace la rama de `factura_lineas` | Coherente con D10 ("el ingreso cuenta en el mes de la factura"). Resuelve los dos problemas. Mantiene la defensa en la BD: no se puede insertar ni borrar un excedente de una factura de mes cerrado. Cambio de 2 líneas, reversible | Toca una función de la 001 (estructural, por eso GATE 1). El mes del excedente deja de estar protegido por el trigger, pero esa columna no la escribe nadie salvo `emitir_factura` y no hay `update` |
| B · No tocar el trigger; prohibir facturar excedentes de meses cerrados | `emitir_factura` lanza `EXCEDENTE_MES_CERRADO` | Sin GATE 1 | **No resuelve el problema 2** (anular una factura de diciembre después de cerrar noviembre sigue fallando). Habría que además impedir cerrar un mes con excedentes facturados en meses posteriores, o dejar esas facturas inanulables. Excedentes no cobrados si el mes se cerró antes de facturar |
| C · Quitar el trigger de `excedentes_facturados` | `drop trigger excedentes_mes_abierto` | Simple | Pierde la defensa en la BD; la integridad queda solo en las RPC (contradice A8/A12). Igual de estructural que A |

**Recomendación: A.** Se documenta como **D15** ("Facturar el excedente de un mes cerrado: se permite; el vínculo cuenta en el mes de la factura"), junto a D10, en 03-modelo-datos (H4 y H-F1) y, si Gianmarco lo confirma, en el OnePage.

**Si Gianmarco elige B**, el plan cambia así: sin `create or replace` del trigger; `emitir_factura` agrega `EXCEDENTE_MES_CERRADO`; la fila de la bolsa de un mes cerrado no es clicable; y queda abierto el problema 2 como hallazgo para EP-07 (que `cerrar_mes` lo bloquee o se acepte). **Si elige C**, se reemplaza el `create or replace` por `drop trigger` y el rollback lo recrea.

### Puntos donde el prototipo o las HU chocan con el modelo (se resuelven sin tocar el esquema)

1. **Origen "Otro".** El prototipo ofrece NinjaOne, Proyecto y Otro. La tabla solo admite `ninjaone` y `proyecto`, y exige `origen = 'proyecto'` si y solo si hay proyecto. El plan **deduce el origen de la referencia** (PRY → Proyecto; si no, NinjaOne) y lo muestra de solo lectura, como el segmento. Admitir "Otro" sería alterar un `check` (GATE 1) sin una HU que lo pida.
2. **Contrato vencido.** El prototipo compara con "hoy" (`ctrSt`). El plan compara con la **fecha del ticket** (`fin < fecha` → vencido; `inicio > fecha` → aún no inicia), igual que `emitir_factura` compara con la fecha de la factura. Un ticket del 20 de noviembre de un contrato que terminó el 30 de noviembre es válido aunque se registre el 5 de diciembre.
3. **"Facturado" del registro.** El prototipo marca `bolsa` a todo ticket con contrato. `v_tickets` marca `bolsa` solo si el contrato tiene horas incluidas; con contrato sin bolsa queda `sin_facturar`. Se sigue `v_tickets` (es la vista base) y se muestra "sí / no / bolsa".

---

## Alcance frente a otras épicas

| Tema | Épica dueña | Qué entra en EP-03 | Qué NO entra |
|---|---|---|---|
| Tickets de NinjaOne por archivo (D3, HU-04.5) | EP-04 | La validación de un ticket vive en un helper `interno.leer_ticket_datos(p_datos)` que `registrar_horas` usa y que `contabilizar_lote` podrá reutilizar fila por fila. `ticket.ts` expone `validarTicket` reutilizable para el asistente de carga. El registro muestra `lote_codigo` como origen si existe | Asistente, mapeo de columnas y lote de tickets. **Falta el archivo de ejemplo** (pregunta abierta 3 del OnePage); no bloquea EP-03 |
| Valores `_cierre` y cierre | EP-07 | **Solo lectura:** todas las vistas nuevas parten de `v_tickets` (que ya usa `coalesce(_cierre, vivo)`). `v_bolsas_mes` expone `mes_cerrado` y `facturado`, listos para la observación "Contratos con horas excedentes sin facturar" del cierre | Congelar o vaciar `_cierre` (`cerrar_mes`, `reabrir_mes`), bloqueos y observaciones del cierre |
| Reportes de productividad y rentabilidad por contrato y técnico | EP-08 | Nada nuevo: `v_tickets_listado` y `v_bolsas_mes` quedan disponibles | Rentabilidad por contrato, productividad por técnico, capacidad ociosa |
| Inicio y bitácora | EP-09 | `registrar_horas` y `emitir_factura` escriben en la bitácora. `v_horas_a_demanda` es la fuente de la tarjeta "Horas a demanda sin facturar". **CP-03.3.3, parte "baja la tarjeta de Inicio", queda diferida** (Inicio es placeholder) | Tarjetas de Inicio, pantalla de bitácora |
| Facturación | EP-01 | `emitir_factura` vincula tickets y registra el excedente; el formulario de factura se prellena desde Horas; el detalle muestra la mano de obra vinculada (ya cableado) | Cambios a `guardar_borrador`, `anular_factura` o `eliminar_borrador` (no hacen falta) |
| Editar o eliminar un ticket | — | **No aplica.** Ninguna HU ni el prototipo lo piden: HU-03.1 permite vincular a una línea y ajustar horas **al registrar**. No se crean RPC de edición ni de borrado | Sugerencia fuera de alcance |

---

## Diseño SQL — Migración 005

Archivo: `supabase/migrations/20261206160000_horas.sql`.
- **Reversible: SÍ**, con `supabase/rollback/20261206160000_horas.down.sql`.
- **Destructiva: NO.** No cambia tablas ni datos: crea funciones y vistas, reemplaza `emitir_factura` (misma firma) y, con la opción A, `interno.exigir_mes_abierto` (misma firma).
- **Dependencias:** 001, 002, 003 y 004. Usa `v_tickets`, `v_costo_hora`, `interno.mes_cerrado`, `interno.hoy`, `interno.registrar`, `interno.tiene_rol` (001); `interno.a_numero`, `interno.a_fecha`, `interno.leer_factura_datos`, `interno.escribir_lineas` (003); `interno.monto_texto` (004).
- Cabecera: "GATE 1: opción A de H-F1 aprobada por Gianmarco el …" (o la opción elegida).

### 0. Trigger de mes cerrado (solo con la opción A de GATE 1)

`create or replace function interno.exigir_mes_abierto()` copiando el cuerpo de la 001 **sin cambios** salvo la rama `excedentes_facturados`:
```sql
elsif tg_table_name = 'excedentes_facturados' then
  -- D15: el excedente es un vínculo; cuenta el mes de la factura (como D10 para tickets).
  if tg_op <> 'INSERT' then select f.mes into v_mes_old from public.facturas f where f.id = old.factura_id; end if;
  if tg_op <> 'DELETE' then select f.mes into v_mes_new from public.facturas f where f.id = new.factura_id; end if;
```
Comentario de cabecera del trigger actualizado (tres excepciones de vínculo). En el borrado por cascada desde `facturas`, la factura ya no existe y el mes queda nulo (mismo comportamiento que hoy para `factura_lineas`); el trigger de `facturas` ya bloqueó antes si el mes estaba cerrado.

### 1. Helpers internos (`revoke all … from public, anon, authenticated`)

- **`interno.leer_ticket_datos(p_datos jsonb)`** → `table (o_codigo text, o_fecha date, o_tecnico_id bigint, o_cliente_id bigint, o_contrato_id bigint, o_proyecto_id bigint, o_servicio text, o_horas numeric, o_ajuste numeric, o_descripcion text, o_origen text)`. `security definer`, `set search_path = ''`. Lanza el **primer** error en el orden de `dr_horas`:
  1. `codigo` = `btrim`; vacío o de más de 30 caracteres → `TICKET_CODIGO_INVALIDO`. Ya existe uno con `lower(btrim(codigo))` igual → `TICKET_DUPLICADO` (detail = código). Regla 2: no distingue mayúsculas ni espacios.
  2. `fecha` con `a_fecha`: nula → `FECHA_INVALIDA`; mes cerrado → `MES_CERRADO` (detail `tickets: el mes YYYY-MM está cerrado.`, mismo formato que el trigger); `> interno.hoy()` → `FECHA_FUTURA`.
  3. Técnico: inexistente → `TECNICO_NO_EXISTE`; `activo = false` → `TECNICO_INACTIVO`; `tipo = 'planilla'` y `v_costo_hora.costo_hora is null` → `TECNICO_SIN_COSTO_HORA` (detail = nombre). Subcontratado: sin error.
  4. Cliente: inexistente → `CLIENTE_NO_EXISTE`; unificado → `CLIENTE_UNIFICADO` (detail = destino); inactivo → `CLIENTE_INACTIVO`. Mismos códigos que la 003.
  5. Referencia: contrato y proyecto a la vez → `REFERENCIA_DOBLE`; de otro cliente o inexistente → `REFERENCIA_OTRO_CLIENTE` (detail = código); contrato con `inicio > fecha` → `CONTRATO_NO_INICIA` (detail = inicio); con `fin < fecha` → `CONTRATO_VENCIDO` (detail = fin); proyecto con `estado <> 'en_curso'` → `PROYECTO_NO_EN_CURSO` (detail = código).
  6. Servicio inexistente → `SERVICIO_NO_EXISTE` (detail = código o `(vacío)`).
  7. `horas` (texto, `a_numero`, redondeo a 2): nula o `<= 0` → `HORAS_INVALIDAS`; `> 12` → `HORAS_MAXIMO`. `ajuste`: vacío → NULL; no numérico, negativo o `>= 1000` → `AJUSTE_INVALIDO`.
  8. `o_origen` = `'proyecto'` si hay proyecto, si no `'ninjaone'` (ver "Desviación", punto 1). `o_descripcion` = `nullif(btrim, '')`.
  - **No** valida la jornada de 16 h (es advertencia, A4) ni el vínculo a línea (lo hace la RPC, porque la carga por archivo no lo trae).
- **`interno.texto_horas(n numeric) returns text`** (inmutable): `to_char(n, 'FM9990.00')` → `'5.25'`. Para la bitácora.

### 2. RPC pública nueva

| RPC | Firma | Rol | Comportamiento | Bitácora |
|---|---|---|---|---|
| `registrar_horas` | `(p_datos jsonb, p_advertencias text[] default '{}') returns bigint` | `analista`, si no → `SIN_PERMISO` | 1. `interno.leer_ticket_datos(p_datos)`.<br>2. **Vínculo opcional** `p_datos.linea_factura` (texto `'3886-1'`): vacío → sin vínculo; no cumple `^\d{1,9}-\d{1,4}$` → `LINEA_FACTURA_INVALIDA`; la factura o la línea no existen → `LINEA_FACTURA_NO_EXISTE` (detail = `3886-1`); la factura no está `emitida` → `LINEA_FACTURA_NO_EMITIDA` (detail); el cliente efectivo de la factura (`coalesce(unificado_en, id)`) no es el del ticket → `LINEA_OTRO_CLIENTE` (detail). Una línea de otra referencia **no** es error (advertencia del front). La factura puede ser de un mes cerrado: no se modifica ninguna fila de facturas (mismo criterio que D11).<br>3. `insert into tickets (…, registrado_por = auth.uid())`. Atrapa `unique_violation` de `tickets_codigo_key` → `TICKET_DUPLICADO` (carrera).<br>Devuelve `id` | `('Registrar horas', 'tickets', codigo, '{cliente} · 5.25 h' [+ ' · advertencias revisadas'], {id, codigo, horas, ajuste, horas_cobrar, tarifa, valor, costo, tecnico, linea_factura, advertencias})`. `horas_cobrar`, `valor` y `costo` se leen de `v_tickets` después del insert. Formato de `logp` del prototipo |

Formato de `p_datos` (contrato con el front):
```jsonc
{ "codigo": "NJ-48213", "fecha": "2026-12-05", "tecnico_id": 1, "cliente_id": 12,
  "contrato_id": 7, "proyecto_id": null, "servicio_codigo": "MI:HD:LA",
  "horas": "5.25", "ajuste": "", "descripcion": "…", "linea_factura": "" }
```

### 3. `create or replace public.emitir_factura` (misma firma de la 003)

Cuerpo de la 003 **idéntico** hasta `escribir_lineas`; se agregan dos bloques antes de la bitácora. Sin `tickets` ni `excedente` se comporta exactamente como hoy (los 126 casos de `humo_facturacion.sql` deben seguir en ✅).

**a) Tickets por línea (`p_lineas[i].tickets`, arreglo de ids).**
- Si la clave no existe o es `null` / `[]` → nada. Si no es un arreglo de enteros positivos → `LINEA_INVALIDA` (detail = n), igual que una línea mal formada.
- Se juntan todos los ids con su `n` y se bloquean con `select … from tickets where id = any(…) for update` (evita que dos facturas simultáneas facturen el mismo ticket).
- Errores, en este orden, con detail = código del ticket:
  - id inexistente → `TICKET_NO_EXISTE` (detail = id);
  - el mismo ticket en dos líneas o dos veces → `TICKET_REPETIDO`;
  - cliente efectivo del ticket ≠ cliente de la factura → `TICKET_OTRO_CLIENTE`;
  - `factura_linea_id is not null` → `TICKET_YA_FACTURADO` (un ticket solo puede tener una línea: los de facturas anuladas ya quedaron en NULL);
  - contrato con horas incluidas (`en_bolsa`) → `TICKET_EN_BOLSA` (se cobra por excedente, no por ticket);
  - `contrato_id`/`proyecto_id` del ticket distintos de los de la factura → `TICKET_OTRA_REFERENCIA` (para HU-03.3: ticket a demanda en factura a demanda).
- `update tickets set factura_linea_id = <id de la línea (factura_id, n)>` — **solo esa columna**, así que la excepción D10 del trigger lo permite aunque el ticket sea de un mes cerrado.

**b) Excedente (`p_datos.excedente = { "contrato_id": 7, "mes": "2026-11" }`).**
- Ausente o `null` → nada. Mal formado (sin contrato o `mes` que no es `YYYY-MM`) → `EXCEDENTE_INVALIDO`.
- Contrato inexistente o sin `horas_incluidas` → `EXCEDENTE_SIN_BOLSA`; la factura no tiene ese contrato como referencia → `EXCEDENTE_OTRO_CONTRATO` (detail = código del contrato); el excedente recalculado con `v_bolsas_mes` es `<= 0` → `EXCEDENTE_SIN_HORAS` (detail `CTR-007|2026-11`); `insert into excedentes_facturados` con `unique_violation` → `EXCEDENTE_YA_FACTURADO` (detail `CTR-007|2026-11`).
- **No** se exige que la cantidad de la línea coincida con el excedente (la línea es editable; el front advierte).
- Con la opción A el insert funciona aunque el mes del excedente esté cerrado (H-F1). Con B, `EXCEDENTE_MES_CERRADO`.

**c) Bitácora.** Mismo `accion`, `registro` y `detalle` que la 003 (no rompe los humos ni la pantalla de bitácora). `datos` agrega `tickets` (cantidad vinculada) y `excedente` (`{contrato, mes}` o null).

**`guardar_borrador` no se reemplaza.** Un borrador no conserva tickets ni excedente (ver "Impacto en Facturación"). Si recibe esas claves, las ignora, como hoy.

### 4. Vistas de pantalla (`security_invoker = true`; `revoke all … from anon, authenticated; grant select … to authenticated`)

- **`v_tickets_listado`**: una fila por ticket, sobre `v_tickets` (hereda `_cierre`).
  - Del ticket: `id, codigo, fecha, mes, origen, tecnico_id, cliente_id, contrato_id, proyecto_id, servicio_codigo, horas, ajuste, descripcion, factura_linea_id, lote_id, en_bolsa, tipo_tecnico, horas_cobrar, tarifa, costo_hora, valor, costo, estado_facturacion`.
  - Derivados: `margen = valor − costo`; `subcontratado = (tipo_tecnico = 'subcontratado')`; `segmento` (`recurrente` / `proyecto` / `a_demanda`, regla 4); `linea_servicio = left(servicio_codigo, 2)` y `linea_nombre_corto` (join `lineas_servicio`).
  - Joins: `tecnico_codigo, tecnico_nombre, tecnico_puesto`; `cliente_nombre, cliente_efectivo_id, cliente_efectivo_nombre` (H1); `contrato_codigo, proyecto_codigo, referencia = coalesce(…)`; `factura_id, factura_num, linea_n, linea_factura = num || '-' || n, factura_estado`; `lote_codigo`; `registrado_por_nombre` y `creado_en` (join `tickets` y `perfiles`); `mes_cerrado`.
- **`v_horas_a_demanda`** (HU-03.3 Esc. 1): tickets con `contrato_id is null and proyecto_id is null and estado_facturacion = 'sin_facturar'`, agrupados por `cliente_efectivo_id`: `cliente_efectivo_nombre, tickets (count), horas_cobrar (sum), monto (sum valor), ticket_ids bigint[] (order by fecha, codigo)`. Incluye tickets de meses cerrados (D10).
- **`v_bolsas_mes`** (HU-03.4, nombre ya reservado en 03-modelo-datos): una fila por contrato con `horas_incluidas` y por mes con tickets.
  - `contrato_id, contrato_codigo, cliente_id, cliente_efectivo_id, cliente_efectivo_nombre, servicio_codigo` (el del contrato, para la línea), `mes`, `incluidas`, `consumidas` = **suma de horas invertidas** (`horas`, como `bolsas()` del prototipo; ver pregunta 2), `tickets`, `mano_obra` (sum costo), `excedente = greatest(0, consumidas − incluidas)` (mes a mes: un mes no compensa a otro, HU-03.4 Esc. 2), `tarifa = coalesce(tarifa_extra, parametros.tarifa)`, `monto = round(excedente × tarifa, 2)`, `facturado` (existe fila en `excedentes_facturados`), `factura_id, factura_num`, `mes_cerrado`.
  - Las horas invertidas no cambian al cerrar; `horas_incluidas` y `tarifa_extra` se leen en vivo del contrato (ver riesgo de EP-07).

### 5. Permisos

`revoke all on function … from public, anon; grant execute … to authenticated` para `registrar_horas` (y se re-aplica a `emitir_factura` tras el `create or replace`, aunque `create or replace` conserva los permisos). Helpers revocados a `public, anon, authenticated`.

### 6. Rollback `supabase/rollback/20261206160000_horas.down.sql`

En `begin … commit`:
- `drop view if exists` de `v_bolsas_mes`, `v_horas_a_demanda`, `v_tickets_listado`.
- `drop function if exists` de `registrar_horas(jsonb, text[])`, `interno.leer_ticket_datos(jsonb)`, `interno.texto_horas(numeric)`.
- `create or replace public.emitir_factura` con el **cuerpo exacto de la 003** (copiado), y sus `grant`.
- Con la opción A: `create or replace interno.exigir_mes_abierto` con el **cuerpo exacto de la 001**.
- **No destructivo:** conserva `tickets`, `excedentes_facturados` y la bitácora. Advertencia en la cabecera: con la opción A, si ya hay excedentes de meses cerrados facturados en meses abiertos, después del rollback esas facturas vuelven a ser inanulables (H-F1 reaparece).
- Se prueba que, tras el rollback, la 005 se reaplica limpia y que `humo_facturacion.sql` pasa también sobre la base revertida.

### 7. Documentación (`documentacion/03-modelo-datos.md`)

- Cabecera: entregable 005 y conteo de `humo_horas.sql`.
- Sección "Migración 005 · Horas (EP-03)": SQL, reversible, destructiva, dependencias, **GATE 1 (opción elegida, D15)**.
- H4 y la tabla de integridad: tercera excepción de vínculo (excedentes por mes de la factura). H-F1 marcado **Resuelto**.
- Tabla de RPC: `registrar_horas` **Implementada (005)** con su firma y errores; `emitir_factura` "Implementada (003, ampliada en 005)" con `tickets` y `excedente` y sus errores.
- Vistas de la 005.
- Pruebas: `humo_horas.sql` y la indicación de correr los cuatro humos anteriores sobre una base con la 005.
- Decisión D15 en la tabla "Decisiones de negocio sobre el modelo".

### Códigos de error nuevos y su traducción (`src/dominio/errores.ts`)

| Código | Mensaje (sin `details`) | Enriquecido con `details` |
|---|---|---|
| `TICKET_CODIGO_INVALIDO` | Indica el número de ticket. | — |
| `TICKET_DUPLICADO` | El ticket ya está registrado. | `El ticket {codigo} ya está registrado.` |
| `TECNICO_NO_EXISTE` | El técnico ya no existe. Recarga la lista. | — |
| `TECNICO_INACTIVO` | El técnico está inactivo. | — |
| `TECNICO_SIN_COSTO_HORA` | Falta el costo hora del técnico: completa sus horas productivas en Personal. | `Falta el costo hora de {nombre}: completa sus horas productivas en Personal.` |
| `PROYECTO_NO_EN_CURSO` | El proyecto no está en curso. | `El proyecto {codigo} no está en curso.` |
| `SERVICIO_NO_EXISTE` | El código de servicio no existe. | `El código de servicio {codigo} no existe.` |
| `HORAS_INVALIDAS` | Las horas deben ser mayores que 0. | — |
| `HORAS_MAXIMO` | Máximo 12 h por ticket. | — |
| `AJUSTE_INVALIDO` | El ajuste de horas a cobrar debe ser un número mayor o igual a 0. | — |
| `LINEA_FACTURA_INVALIDA` | Escribe la línea como número de factura y línea (ej. 3883-1). | — |
| `LINEA_FACTURA_NO_EXISTE` | La línea de factura no existe. | `La línea de factura {lid} no existe.` |
| `LINEA_FACTURA_NO_EMITIDA` | La factura de esa línea no está emitida. | `La factura de la línea {lid} no está emitida.` |
| `LINEA_OTRO_CLIENTE` | La línea es de otro cliente. | `La línea {lid} es de otro cliente.` |
| `TICKET_NO_EXISTE` | Un ticket de la factura ya no existe. Recarga Horas. | — |
| `TICKET_REPETIDO` | Un ticket aparece en más de una línea. | `El ticket {codigo} aparece en más de una línea.` |
| `TICKET_OTRO_CLIENTE` | Un ticket es de otro cliente. | `El ticket {codigo} es de otro cliente.` |
| `TICKET_YA_FACTURADO` | Un ticket ya está facturado. Recarga Horas. | `El ticket {codigo} ya está facturado.` |
| `TICKET_EN_BOLSA` | Un ticket es de una bolsa de horas: se cobra como excedente. | `El ticket {codigo} es de una bolsa de horas: se cobra como excedente.` |
| `TICKET_OTRA_REFERENCIA` | Un ticket tiene otra referencia que la factura. | `El ticket {codigo} tiene otra referencia que la factura.` |
| `EXCEDENTE_INVALIDO` | El excedente a facturar no es válido. | — |
| `EXCEDENTE_SIN_BOLSA` | El contrato no tiene bolsa de horas. | — |
| `EXCEDENTE_OTRO_CONTRATO` | La factura del excedente debe ir a su contrato. | `La factura del excedente debe ir al contrato {codigo}.` |
| `EXCEDENTE_SIN_HORAS` | Ese mes no tiene horas excedentes. | `{CTR} no tiene horas excedentes en {Mes}.` (detail `CTR\|YYYY-MM`) |
| `EXCEDENTE_YA_FACTURADO` | El excedente ya está facturado. | `El excedente de {CTR} de {Mes} ya está facturado.` |

Se reutilizan: `SIN_PERMISO`, `MES_CERRADO` (ya se enriquece con `YYYY-MM`), `FECHA_INVALIDA`, `FECHA_FUTURA`, `CLIENTE_NO_EXISTE`, `CLIENTE_UNIFICADO`, `CLIENTE_INACTIVO`, `REFERENCIA_DOBLE`, `REFERENCIA_OTRO_CLIENTE`, `CONTRATO_NO_INICIA`, `CONTRATO_VENCIDO` (sus textos enriquecidos "El contrato venció el {fin}." sirven también para tickets) y `LINEA_INVALIDA`. **No** se reutilizan los `VINCULO_*` de EP-02: sus textos hablan de "la factura N" y el prototipo de horas usa "La línea de factura {lid}…".

---

## Impacto en Facturación

**Flujo (HU-03.3 y HU-03.4).** Desde Horas, el clic en un cliente de "A demanda sin facturar" (o su botón "Facturar") navega a `facturacion-nueva` con `?tickets=12,13,14&volver=horas`; el clic en una fila de bolsa con excedente no facturado navega con `?excedente=7:2026-11&volver=horas`. Se usa query, como el prellenado `?proyecto=` que ya existe: sobrevive a recargar la página y no exige un store compartido.

### `src/dominio/factura.ts` (cambios mínimos y compatibles)
- `FormLinea` agrega `tickets?: number[]` (ids de tickets que factura la línea). `lineaVacia()` no lo trae.
- `FormFactura` agrega `excedente?: { contratoId: number; contratoCodigo: string; mes: string } | null`.
- `esFacturaDeHoras(form)`: alguna línea con tickets o hay excedente.
- `validarFactura` agrega, solo si `esFacturaDeHoras`:
  - (err, ámbito `emision`) si hay excedente y la referencia no es su contrato: `'La factura del excedente debe ir al contrato {CTR}.'` (el campo está bloqueado; es defensa);
  - (warn) si el excedente es del mes en curso (`mesDeFecha(hoy)`): `'{Mes} sigue en curso: el excedente puede crecer después de facturarlo.'`;
  - (warn) si la cantidad de la línea del excedente no coincide con las horas excedentes: `'La línea 1 factura {X} h y el excedente es de {Y} h.'`.
  - Ninguna validación existente cambia: los specs de EP-01 siguen igual.
- `borradorValido` es `false` si `esFacturaDeHoras(form)` (ver la decisión de abajo).

### `src/dominio/ticket.ts` (prellenado, en el chunk B)
- `facturaDesdeTickets(tickets, hoy, numero)` → `{ form, nota }`: `clienteId` = cliente efectivo; sin referencia ni periodo; una línea por ticket `{ servicio: servicio_codigo, descripcion: 'Ticket {codigo} — {descripcion}', cantidad: String(horas_cobrar), precio: String(tarifa), tickets: [id] }` (sin descripción: `'Ticket {codigo}'`); nota `'Prellenada con {n} tickets a demanda: al emitirla quedarán facturados.'`. Solo toma tickets a demanda `sin_facturar`; si no queda ninguno, `form = null` y nota `'Esos tickets ya no están pendientes de facturar.'`.
- `facturaDesdeExcedente(bolsa, hoy, numero)` → `{ form, nota }`: cliente del contrato, referencia el contrato, `desde = YYYY-MM-01`, `hasta` = último día del mes, una línea `{ servicio: servicio_codigo del contrato, descripcion: 'Horas excedentes — {Mes} ({X} h × {$Y})', cantidad: String(excedente), precio: String(tarifa) }`, `excedente` del form; nota `'Factura de horas excedentes de {CTR}.'`. Si la fila no tiene excedente o ya está facturada → `form = null` (HU-03.4 Esc. 4).

### `src/servicios/facturas.ts`
- `LineaFacturaRpc.tickets?: number[]` y `DatosFacturaRpc.excedente?: { contrato_id: number; mes: string } | null`.
- `prepararLineas` agrega la clave `tickets` **solo si** la línea trae tickets; `prepararDatos` agrega `excedente` solo si existe. Así los payloads de EP-01 quedan idénticos y sus specs no cambian.

### `src/stores/facturacion.ts`
- `emitir` y `anular`: además de lo que recargan hoy, recargan `useHorasStore()` **si ya estaba cargado** (`estado === 'lista'`), igual que egresos recarga facturación. Así "el cliente sale de la lista" (CP-03.3.3) y "los tickets vuelven a pendientes" al anular (CP-03.3.4).

### `src/views/facturacion/FacturaFormPanel.vue`
- `poblarNueva()`: si viene `route.query.tickets`, pide los tickets a `useHorasStore().ticketsPorId(ids)` y usa `facturaDesdeTickets`; si viene `route.query.excedente`, busca la fila en `useHorasStore().bolsas` (cargándolas si hace falta) y usa `facturaDesdeExcedente`. Sin query, como hoy.
- Muestra la nota en una `itu-note` informativa arriba del formulario (como `d.note` del prototipo).
- Con prellenado de horas: **Cliente** en solo lectura (ayuda `'Viene de los tickets'` o `'Viene del contrato'`) y, con excedente, también **Contrato o proyecto**. Evita facturas que la BD rechazaría (`TICKET_OTRO_CLIENTE`, `EXCEDENTE_OTRO_CONTRATO`).
- **"Guardar borrador" deshabilitado** con el texto `'Una factura de horas se emite directamente: el borrador no conserva el vínculo con los tickets.'`.
- `armarLineas()` pasa `tickets`; `armarDatos()` pasa `excedente: { contrato_id, mes: 'YYYY-MM' }`.
- `cerrar()`: si `route.query.volver === 'horas'`, vuelve a `{ name: 'horas' }`; si no, a `facturacion`, como hoy.
- Aviso tras emitir: el mismo `'Factura {n} emitida.'`.

### `src/components/form/LineasFactura.vue`
- No pierde `tickets` al editar la línea (ya usa `{ ...linea, … }`; se agrega un spec que lo fija). Quitar la línea quita sus tickets: ese ticket sigue pendiente. Sin otros cambios visuales.

### `src/views/facturacion/FacturaDetallePanel.vue`
- **Sin cambios de código.** El KPI "mano de obra vinculada" y la columna "Mano de obra" ya leen `mano_obra` de las vistas. Se agregan specs: una factura con tickets muestra la mano de obra distinta de $0 y el margen la descuenta.

### Decisión del plan sobre borradores (avisar si no se está de acuerdo; no bloquea)
El prototipo permite guardar como borrador una factura prellenada, pero el borrador **no conserva** los tickets (`saveFac` solo los marca al emitir). Si se permitiera, al emitir después ese borrador las horas se cobrarían sin marcar los tickets, que seguirían pendientes: riesgo de **cobrar dos veces**. El plan deshabilita "Guardar borrador" en facturas de horas. La alternativa (vincular tickets y excedente al borrador) exigiría reemplazar `guardar_borrador` y `escribir_lineas` y excluir de "A demanda" los tickets en borrador; queda como sugerencia.

---

## Contrato front ↔ BD (para que B, C y D avancen en paralelo)

```ts
// servicios/tickets.ts
interface DatosTicketRpc {
  codigo: string; fecha: string
  tecnico_id: number | null; cliente_id: number | null
  contrato_id: number | null; proyecto_id: number | null
  servicio_codigo: string | null
  horas: string; ajuste: string | null      // texto; coma decimal → punto; '' → null
  descripcion: string | null
  linea_factura: string | null              // '3886-1' o null
}
listarTickets(): Promise<FilaTicket[]>          // v_tickets_listado, leerTodasLasFilas, order fecha desc, codigo
ticketsPorId(ids: number[]): Promise<FilaTicket[]> // v_tickets_listado .in('id', ids); [] sin consultar si ids está vacío
listarADemanda(): Promise<FilaADemanda[]>       // v_horas_a_demanda, order cliente_efectivo_nombre
listarBolsas(): Promise<FilaBolsa[]>            // v_bolsas_mes, order mes desc, contrato_codigo
registrarHoras(datos, advertencias: string[]): Promise<number> // rpc registrar_horas { p_datos, p_advertencias }
```
`FilaTicket`, `FilaADemanda` y `FilaBolsa` reflejan las columnas de las vistas. En `dominio/ticket.ts` se declaran las interfaces estructurales mínimas (`TicketResumen`, `TecnicoTicket`, `ContratoTicket`, `ProyectoTicket`, `BolsaMes`).

Formulario (`dominio/ticket.ts`), todo como `string`:
```ts
FormTicket {
  codigo, fecha, tecnicoId, clienteId,
  referencia /* 'CTR-007' | 'PRY-1287' | '' */,
  servicio, lineaFactura /* '3886-1' | '' */,
  horas, ajuste, descripcion
}
```
El componente traduce `referencia` a `contrato_id`/`proyecto_id` con los stores de contratos y proyectos, como `FacturaFormPanel`.

---

## Archivos a crear/modificar

### Chunk A — Base de datos y documentación (independiente del front)
- `supabase/migrations/20261206160000_horas.sql` — **crear** — secciones 0 a 5 del diseño SQL (la 0 según GATE 1).
- `supabase/rollback/20261206160000_horas.down.sql` — **crear** — sección 6. **Nunca** en `migrations/`.
- `supabase/tests/humo_horas.sql` — **crear** — casos del plan de pruebas, con la estructura de `humo_egresos.sql`.
- `documentacion/03-modelo-datos.md` — **modificar** — sección 7.
- `documentacion/00-onepage.md` — **modificar solo si Gianmarco aprueba la opción A** — fila D15 en "Decisiones tomadas" (si ProductOwner prefiere hacerlo, sale de este chunk).
- **No toca** los humos existentes. Si alguno falla con la 005, se corrige la 005, no el humo.

### Chunk B — Dominio puro (TS sin Vue ni Supabase)

**`src/dominio/ticket.ts`** — **crear**:
- `formTicketVacio(hoy)`: fecha = hoy, el resto vacío.
- `origenDeReferencia(ref)` → `'proyecto' | 'ninjaone'`; `ORIGEN_TICKET` en catálogos (`ninjaone: 'NinjaOne'`, `proyecto: 'Proyecto'`).
- `formatoHoras(n)` → `'5.25'` (dos decimales, como `h2`).
- `horasACobrar(horas, ajuste, { fraccion, minimo })`: ajuste numérico ≥ 0 → ajuste sin redondeo (HU-03.2 Esc. 2); si no, `max(minimo, ceil(horas / fraccion − 1e-9) × fraccion)`, en centésimas enteras para evitar ruido de flotante. 0.10 → 0.50; 1.10 → 1.25; 1.00 → 1.00.
- `tarifaTicket(contrato | null, tarifaEstandar)`: `tarifa_extra` si existe; si no, la estándar.
- `calcularTicket(form, ctx)` → `{ horasCobrar, tarifa, valor, costoHora: number | null, costo, margen, subcontratado }`. Subcontratado: `costoHora = null`, `costo = 0`.
- `textoCostoHoraTicket(fila)`: `'vía egresos'` o `formatoMoneda(costo_hora)`.
- `horasDelDia(tickets, tecnicoId, fecha)`.
- `consumoBolsa(tickets, contrato, mes, horasNuevas)` → `{ previas, total, excedente, monto, anchoPrevio, anchoNuevo, texto }`, con texto `'{prev} de {incl} h consumidas en {Mes}; con este ticket {tot} h[; {ex} h excedentes × {$} = {$} por facturar]'`. Suma horas invertidas (pregunta 2).
- `validarTicket(form, ctx)` → `{ hallazgos, errores, advertencias, calculo, bolsa }`. Contexto: `hoy, periodos, tickets, tecnicos, clientes, contratos, proyectos, servicios, parametros` y `factura: FacturaBuscada | null` (la de la línea). **Textos exactos de `dr_horas`**, en su orden:
  - `'Indica el número de ticket.'` / `'El ticket {id} ya está registrado.'` (compara normalizando mayúsculas y espacios);
  - `'Fecha inválida.'` (nuevo, como en factura) / `'El mes de {fecha} está cerrado.'` / `'La fecha no puede ser futura.'`;
  - `'Elige un técnico.'` / info `'{X} es subcontratado: su costo se registra por sus pagos en egresos.'` / `'Falta el costo hora de {X}: completa sus horas productivas en Personal.'`;
  - `'Elige un cliente.'`;
  - `'La referencia {ref} no es de este cliente.'` / `'El contrato {ref} aún no inicia ({inicio}).'` / `'El contrato {ref} está vencido.'` (por fecha del ticket) / `'El proyecto {ref} no está en curso.'`;
  - `'El código de servicio {code} no existe.'`;
  - `'Las horas deben ser mayores que 0.'` / `'Máximo 12 h por ticket.'`; ajuste inválido → `'El ajuste debe ser un número mayor o igual a 0.'`;
  - warn `'{X} pasaría de 16 h el {fecha} ({h} h).'`;
  - línea: formato inválido → `'Escribe la línea como número de factura y línea (ej. 3883-1).'`; `'La línea de factura {lid} no existe.'`; `'La factura de la línea {lid} no está emitida.'`; `'La línea {lid} es de otro cliente.'`; warn `'La línea {lid} es de otra referencia ({ref | a demanda}).'`.
  - Sin errores, se antepone `'Listo para registrar.'` (igual que el prototipo, también con advertencias).
- `textoFacturado(estado_facturacion)` → `'sí' | 'no' | 'bolsa'`.
- `filtrarTickets(filas, busqueda)`: normaliza código, descripción, cliente efectivo y técnico; fecha descendente.
- `totalesTickets(filas)` → `{ horas, horasCobrar, valor, costo, margen }`; `totalesADemanda(filas)`.
- `accionBolsa(fila)` → `'facturar' | null` (`excedente > 0 && !facturado`).
- `subtituloHoras(parametros)` → `'Horas a cobrar = máx(0.50 h; horas redondeadas hacia arriba a 0.25 h). Tarifa estándar $65.00/h.'`.
- `facturaDesdeTickets` y `facturaDesdeExcedente` (ver "Impacto en Facturación").

**Otros archivos del chunk B:**
- `src/dominio/factura.ts` — **modificar** — tipos opcionales, `esFacturaDeHoras`, las tres validaciones y `borradorValido` (ver "Impacto en Facturación").
- `src/dominio/fechas.ts` — **modificar** — `ultimoDiaMes(ym)` (`'2026-11'` → `'2026-11-30'`; bisiestos).
- `src/dominio/errores.ts` — **modificar** — códigos de la tabla y sus casos en `enriquecerMensaje`.
- `src/dominio/catalogos.ts` — **modificar** — `ORIGEN_TICKET` y `FACTURADO_TICKET` (`facturado: 'sí'`, `sin_facturar: 'no'`, `bolsa: 'bolsa'`).
- Pruebas: `src/dominio/__tests__/ticket.spec.ts` — **crear**; `factura.spec.ts`, `fechas.spec.ts` y `errores.spec.ts` — **modificar** (agregar casos, sin cambiar los existentes).

### Chunk C — Servicios y stores
- `src/servicios/tickets.ts` — **crear** — el contrato de arriba. `''` → `null`, coma → punto en `horas` y `ajuste` (reutiliza `numeroParaBd` y `textoONulo` de `servicios/facturas.ts`).
- `src/servicios/facturas.ts` — **modificar (compatible)** — `tickets` y `excedente` (ver "Impacto en Facturación").
- `src/stores/horas.ts` — **crear** — `useHorasStore`:
  - Estado: `filas`, `aDemanda`, `bolsas`, `estado`, `error`, `busqueda`.
  - Computados: `visibles` (`filtrarTickets`), `totales`, `totalADemanda`.
  - `cargar(forzar)`: tickets, a demanda y bolsas en paralelo.
  - `cargarApoyo()`: técnicos, clientes, contratos, proyectos, servicios, parámetros (hoy, fracción, mínimo, tarifa) y periodos.
  - `contextoValidacion(factura)`: null mientras no haya "hoy" o parámetros.
  - `registrar(datos, advertencias)`: RPC y `cargar(true)`; si ya estaban cargados, recarga `useFacturacionStore` (cambia la mano de obra de la línea vinculada) y `useProyectosStore` (horas y mano de obra del proyecto).
  - `ticketsPorId(ids)` y `bolsa(contratoId, mes)` (carga las bolsas si hace falta).
  - `buscarFactura(num)` → `FacturaBuscada`: igual que en `stores/egresos.ts` (reutiliza `buscarFacturaParaVinculo` y `listarLineas`; líneas solo si la factura está emitida).
- `src/stores/facturacion.ts` — **modificar** — recarga de horas tras emitir o anular (ver "Impacto en Facturación").
- `src/__tests__/apoyo/supabaseFalso.ts` — **modificar (compatible) solo si hace falta** — hoy `in` no filtra; para `ticketsPorId` puede bastar con que el spec responda la tabla ya filtrada. Si se cambia `in` para filtrar, no debe romper `listarEgresosVinculados`. Es el único archivo compartido con riesgo de choque.
- Pruebas: `src/servicios/__tests__/tickets.spec.ts` y `src/stores/__tests__/horas.spec.ts` — **crear**; `servicios/__tests__/facturas.spec.ts` y `stores/__tests__/facturacion.spec.ts` — **modificar** (casos nuevos).

### Chunk D — Vistas, componentes y rutas (depende de B y C)

**`src/router/rutas.ts`** — **modificar** — hija de `horas`: `nuevo` → `horas-nuevo`, `TicketFormPanel.vue`, `props: true`, `meta: { titulo: 'Registrar horas', seccion: 'Operación', roles: ['analista'], panel: true }`. Sin ruta de detalle (el prototipo no la tiene).

**`src/views/horas/HorasView.vue`** — **reescribir**:
- `EncabezadoPantalla`: kicker "Operación", título "Horas y tickets", subtítulo `subtituloHoras(parametros)`, botón "Registrar horas" con `puede('horas.registrar')`.
- **"A demanda sin facturar"** (clase `attn` si hay filas; subtítulo `'Clic en un cliente: abre una factura con una línea por ticket'`): columnas Cliente (enlace), Tickets, Horas a cobrar, Por facturar y botón "Facturar"; pie Total; vacío `'Al día'` / `'No hay horas a demanda pendientes de facturar.'`. Clic en la fila, en el cliente o en "Facturar" → `facturacion-nueva` con `?tickets=…&volver=horas`, **solo con** `puede('factura.registrar')`; sin permiso, la fila no es clicable y no hay botón.
- **"Bolsas de horas del mes"** (subtítulo `'Clic en una fila con excedente: crea la factura de horas excedentes'`): Mes (`nombreMes`), Contrato, Cliente, Incluidas, Consumidas, Excedente (`'3.50 h'` en rojo o `'0.00'`), Monto (`$` en rojo, etiqueta `'facturado'` o `'—'`); vacío `'Sin contratos con bolsa'`. Clic solo si `accionBolsa(fila)` y `puede('factura.registrar')` → `?excedente={contrato_id}:{YYYY-MM}&volver=horas`; si no, no pasa nada (HU-03.4 Esc. 4).
- **"Registro de horas"**: `BarraFiltros` con placeholder `'Ticket, cliente, técnico o descripción'`; `TablaDatos` con las 19 columnas de `pg_horas` (Ticket, Fecha, Origen, Técnico, Cliente, Referencia, Línea de factura, Servicio, Línea de servicio, Segmento, Descripción, Invertidas, A cobrar, Tarifa, Valor a cobrar, Costo hora — `'vía egresos'` —, Costo, Margen del ticket, Facturado — etiqueta sí/no/bolsa —); pie con totales; vacío `'No hay tickets registrados'`.
- Al montar: `store.cargar(true)` (vuelve a pedir al regresar de facturar) y parámetros. `<RouterView />`.

**`src/views/horas/TicketFormPanel.vue`** — **crear**:
- `PanelLateral` de dos columnas, kicker "Horas y tickets", título "Registrar horas". Sección "Ticket" con los campos de `dr_horas`: Ticket, Fecha, Origen (solo lectura, deducido), Técnico (`'Elige un técnico'`, activos, `'{nombre} · {rol}'`), Cliente (activos y no unificados; al cambiarlo se limpia la referencia), Referencia (`'Sin referencia (a demanda)'`, contratos del cliente `'CTR-xxx · {estado}'`, proyectos en curso `'PRY-xxxx · {nombre}'`, y `'· de otro cliente'` si quedó una ajena), Código de servicio, "ID de línea de factura (opcional)" (placeholder `'ej. 3883-1'`; búsqueda con `useBusquedaFactura(store.buscarFactura)` sobre el número antes del guion), "Horas invertidas" (ayuda `'Entre 0 y 12 h'`), "Ajuste manual de horas a cobrar" (ayuda `'Vacío: se calcula con fracción y mínimo'`), "Descripción" (ancho 2).
- Lateral: número grande `'{hc} h'` con etiqueta `'a cobrar'` y nota `'{$tarifa}/h · valor {$} · costo {$ | vía egresos} · margen {$}'`; `BarraConsumo` si la referencia es un contrato con bolsa; `PanelValidacion` con confirmación de advertencias; botones "Registrar horas" (deshabilitado con errores o advertencias sin confirmar) y "Cancelar".
- Envía `p_advertencias` solo si se confirmaron. Aviso `'Horas registradas: {hc} h a cobrar.'` y vuelve a `horas`. Errores del servidor con `traducirError` en una nota de error.
- Al montar: `store.cargar(true)` (duplicados y jornada al día) + `cargarApoyo()`.

**`src/components/datos/BarraConsumo.vue`** — **crear** — barra de consumo de la bolsa (equivale a `B('prog')`): parte previa, parte del ticket, clase de excedente y el texto. Props: `{ anchoPrevio, anchoNuevo, texto, excedente }`.

**Otros archivos del chunk D:**
- `src/views/facturacion/FacturaFormPanel.vue` — **modificar** — ver "Impacto en Facturación".
- `src/components/form/LineasFactura.vue` — **sin cambio de código esperado**; solo spec nuevo.
- `src/components/datos/EtiquetaEstado.vue` — **modificar** — `'sí'` y `'facturado'` en verdes; `'no'` en amarillos; `'bolsa'` neutral.
- `src/__tests__/apoyo/montarHoras.ts` — **crear** — datos tomados del prototipo y de las HU:
  - Técnicos: T01 Carlos Medina (planilla, $34.70), T05 (planilla), T09 (subcontratado), T11 (planilla sin horas productivas), uno inactivo.
  - Clientes: Brickell Dental Group (1), Kendall Builders (2), Wynwood Design (3), otro cliente (4), uno unificado en 1.
  - Contratos: CTR-007 de Brickell con bolsa de 10 h y tarifa extra $70, vigente; CTR-012 vencido; CTR-010 de otro cliente.
  - Proyectos: PRY-1287 en curso; PRY-1100 cerrado.
  - Servicios: MI:HD:LA, MI:MS:LA, BI:PC:LA, BI:OS:LA, BI:RM:LA.
  - Tickets: NJ-48188 (ya registrado); 12 h de T01 el 2026-12-05; tres a demanda de Wynwood y dos de Kendall sin facturar; uno facturado en 3886-1; uno de PRY-1287 con T09; tickets de CTR-007 en Oct (6 h) y Nov (13.5 h).
  - Bolsas: CTR-007 Oct 6/10 (0), Nov 13.5/10 (3.50 h × $70 = $245.00, sin facturar), otra fila ya facturada.
  - Facturas: 3886 emitida de Brickell a demanda (línea 1); 3890 borrador; 3884 emitida de otro cliente.
  - Periodos: Sep cerrado; Oct, Nov y Dic abiertos. Parámetros: fracción 0.25, mínimo 0.5, tarifa 65, `fecha_hoy = 2026-12-05`.
  - `abrirHoras(ruta, roles)` y `desmontar()`.
- Pruebas de vista — **crear**: `src/views/__tests__/HorasView.spec.ts`, `TicketFormPanel.spec.ts`, `HorasFlujos.spec.ts`, `FacturaFormPanelHoras.spec.ts`, `src/components/datos/__tests__/BarraConsumo.spec.ts` y `src/components/form/__tests__/LineasFactura.spec.ts` (un caso nuevo). **Modificar** `FacturaDetallePanel.spec.ts` (mano de obra distinta de 0).

### Paralelización
- **A** es totalmente independiente: SQL y documentación.
- **B** y **C** van **en paralelo** si respetan el contrato de arriba: no comparten archivos. C importa de B solo funciones puras (`filtrarTickets`, `totalesTickets`, `traducirError`) y tipos.
- **D** va **después** de B y C. Dentro de D hay dos sub-chunks sin solaparse:
  - **D1 (Horas):** `rutas.ts`, `HorasView.vue`, `TicketFormPanel.vue`, `BarraConsumo.vue`, `EtiquetaEstado.vue`, `montarHoras.ts` y sus specs.
  - **D2 (Facturación):** `FacturaFormPanel.vue`, `FacturaFormPanelHoras.spec.ts`, `LineasFactura.spec.ts` y `FacturaDetallePanel.spec.ts`. D2 usa `montarFacturacion.ts` ampliado solo con respuestas de `v_tickets_listado` y `v_bolsas_mes` (sin cambiar los datos que usan los specs de EP-01).
  - El flujo completo Horas → factura → Horas (`HorasFlujos.spec.ts`) va al final, en D1, cuando D2 terminó.
- **Archivos compartidos y su único dueño:**
  - B: `factura.ts`, `fechas.ts`, `errores.ts` y `catalogos.ts`.
  - C: `servicios/facturas.ts`, `stores/facturacion.ts` y `supabaseFalso.ts`.
  - D1: `rutas.ts` y `EtiquetaEstado.vue`. D2: `FacturaFormPanel.vue` y `montarFacturacion.ts`.

---

## Plan de pruebas

### Camino feliz
- **CP-03.1.1:** el analista registra NJ-48213, 2026-12-05, T01, Brickell, CTR-007, MI:HD:LA, 5.25 h. Se llama a `registrar_horas` con esos datos; aviso `'Horas registradas: 5.25 h a cobrar.'`; el ticket aparece en el registro con a cobrar 5.25, tarifa $70, valor $367.50, costo 5.25 × $34.70 = $182.18 y margen; bitácora "Registrar horas".
- **CP-03.3.2 → CP-03.3.3:** clic en Wynwood (3 tickets) → "Nueva factura" con 3 líneas `'Ticket NJ-… — …'` y la nota; emitir → `emitir_factura` con `p_lineas[i].tickets = [id]`; al volver a Horas, Wynwood ya no está en "A demanda" y sus tickets dicen "sí".
- **CP-03.4.3:** clic en CTR-007 Nov → factura con referencia CTR-007, periodo 2026-11-01 a 2026-11-30 y la línea `'Horas excedentes — Nov 2026 (3.50 h × $70.00)'`; emitir → `p_datos.excedente = { contrato_id: 1, mes: '2026-11' }`; la fila muestra "facturado".

### Bordes y errores (además de los CP)
- Redondeo: 0.25 → 0.50 (mínimo); 0.51 → 0.75; 12.00 → 12.00; ajuste 0 → 0.00 a cobrar (válido); ajuste "abc" → error.
- Ticket duplicado con otra capitalización o espacios ("nj-48188 ") → `'El ticket nj-48188 ya está registrado.'` en el front y `TICKET_DUPLICADO` en la BD.
- Jornada justo en el borde: 12 + 4 = 16 h → sin advertencia; 12 + 4.25 → advertencia.
- Ticket de PRY-1287 → origen "Proyecto" de solo lectura; sin referencia → "NinjaOne".
- Cambiar el cliente limpia la referencia; cambiar una advertencia después de confirmar desmarca la casilla.
- Línea de factura de una factura en borrador → `'La factura de la línea 3890-1 no está emitida.'`.
- Factura prellenada: quitar una línea deja ese ticket pendiente; el cliente no se puede cambiar; "Guardar borrador" deshabilitado con su texto.
- `?tickets=` con tickets que otro usuario ya facturó → nota `'Esos tickets ya no están pendientes de facturar.'` y sin formulario; si la carrera ocurre al emitir → `TICKET_YA_FACTURADO` traducido en el panel.
- Excedente del mes en curso (Dic) → advertencia de mes en curso.
- Gerencia, aprobador, cierre, maestros y admin ven Horas **sin** "Registrar horas", sin "Facturar" y con filas no clicables; `/horas/nuevo` los manda a sin-permiso.
- Error de red al cargar Horas → "No se pudo conectar con el servidor…".
- Más de 1,000 tickets → `listarTickets` pide la segunda página.

### Criterios de aceptación → casos de prueba

**Unitarias de dominio (`ticket.spec.ts`)**, un `it` por CP con el texto exacto:

| CP | Afirmación |
|---|---|
| CP-03.1.1 | Form NJ-48213 / 2026-12-05 / T01 / Brickell / CTR-007 / MI:HD:LA / 5.25 → 0 errores, primer hallazgo `'Listo para registrar.'`; `calculo` = 5.25 h, $70, $367.50, costo $182.18 |
| CP-03.1.2 | NJ-48188 + T11 + CTR-010 (otro cliente) + BI:ZZ:LA + 14 h → contiene `'El ticket NJ-48188 ya está registrado.'`, `'Falta el costo hora de {T11}: completa sus horas productivas en Personal.'`, `'La referencia CTR-010 no es de este cliente.'`, `'El código de servicio BI:ZZ:LA no existe.'` y `'Máximo 12 h por ticket.'`. También: fecha futura, fecha de Sep (`'El mes de 2026-09-10 está cerrado.'`), 0 h (`'Las horas deben ser mayores que 0.'`) |
| CP-03.1.3 | Ticket ya registrado → `'El ticket NJ-48213 ya está registrado.'` |
| CP-03.1.4 | T09 → info `'{T09} es subcontratado: su costo se registra por sus pagos en egresos.'`, sin el error de costo hora; `calculo.costoHora = null` |
| CP-03.1.5 | T01 con 12 h el 2026-12-05 + 5 h → warn `'Carlos Medina pasaría de 16 h el 2026-12-05 (17.00 h).'`; `puedeGuardar` falso sin confirmar y verdadero al confirmar |
| CP-03.1.6 | Línea 3884-1 (otro cliente) → `'La línea 3884-1 es de otro cliente.'`; línea inexistente → `'La línea de factura 3886-9 no existe.'`; línea de otra referencia → warn `'La línea 3886-1 es de otra referencia (a demanda).'` |
| HU-03.1 Esc. 5 | CTR-012 vencido (por fecha del ticket) → `'El contrato CTR-012 está vencido.'`; PRY-1100 → `'El proyecto PRY-1100 no está en curso.'` |
| CP-03.2.1 | `horasACobrar(0.10, '', p)` = 0.50 |
| CP-03.2.2 | `horasACobrar(1.10, '', p)` = 1.25 |
| CP-03.2.3 | `horasACobrar(1.00, '', p)` = 1.00 (no 1.25) |
| CP-03.2.4 | `horasACobrar(5, '2.00', p)` = 2.00 |
| CP-03.2.5 | `tarifaTicket(CTR con extra 70, 65)` = 70; sin contrato o sin extra = 65 |
| CP-03.2.6 | `textoCostoHoraTicket` de un subcontratado = `'vía egresos'` |
| CP-03.3.1 | `totalesADemanda` cuadra con la suma de los tickets del registro que son a demanda y no facturados |
| CP-03.3.2 | `facturaDesdeTickets` de 3 tickets → 3 líneas `'Ticket NJ-… — …'` con cantidad = horas a cobrar y precio = tarifa, `tickets: [id]` en cada una, sin referencia, nota `'Prellenada con 3 tickets a demanda: al emitirla quedarán facturados.'` |
| CP-03.4.1 | `consumoBolsa` de CTR-007 Nov (10 h, 13.5 h) → excedente 3.50, monto $245.00 y el texto de la barra |
| CP-03.4.2 | Oct 6/10 y Nov 13/10 → excedentes 0 y 3.00 (sin compensación) |
| CP-03.4.3 | `facturaDesdeExcedente` → referencia CTR-007, `desde = '2026-11-01'`, `hasta = '2026-11-30'`, línea `'Horas excedentes — Nov 2026 (3.50 h × $70.00)'`, `excedente` en el form, nota `'Factura de horas excedentes de CTR-007.'` |
| CP-03.4.4 | `accionBolsa` con excedente 0 o facturado → null; `facturaDesdeExcedente` → `form = null` |
| Otros | `formatoHoras`, `ultimoDiaMes('2028-02')` = `'2028-02-29'`, `filtrarTickets` sin tildes, `textoFacturado`, `origenDeReferencia`, `subtituloHoras` |

**`factura.spec.ts` (casos nuevos):** `esFacturaDeHoras`; `borradorValido` falso con tickets o excedente; advertencia de mes en curso; advertencia de cantidad distinta del excedente; error si la referencia no es el contrato del excedente. **Los casos de EP-01 no cambian.**

**`errores.spec.ts`:** cada código nuevo traduce a su mensaje; enriquecimientos de `TICKET_DUPLICADO`, `TECNICO_SIN_COSTO_HORA`, `PROYECTO_NO_EN_CURSO`, `SERVICIO_NO_EXISTE`, `LINEA_FACTURA_NO_EXISTE`, `LINEA_OTRO_CLIENTE`, `TICKET_YA_FACTURADO`, `EXCEDENTE_SIN_HORAS` (`'CTR-007|2026-11'` → "CTR-007 no tiene horas excedentes en Nov 2026.") y `EXCEDENTE_YA_FACTURADO`. `MES_CERRADO` con el detail `tickets: el mes 2026-09 está cerrado.`.

**Servicios (`tickets.spec.ts`, `facturas.spec.ts`):**
- `listarTickets` lee `v_tickets_listado` y pagina.
- `ticketsPorId([])` no consulta; con ids usa `in('id', …)`.
- `registrarHoras` envía `{ p_datos, p_advertencias }` con `''` → `null` y coma → punto.
- `emitirFactura` sin tickets ni excedente envía **exactamente el mismo payload que hoy** (sin claves nuevas); con tickets agrega `tickets` solo en esas líneas; con excedente agrega `p_datos.excedente`.

**Stores (`horas.spec.ts`, `facturacion.spec.ts`):**
- `cargar` pasa a lista o a error traducido; `visibles` reacciona a la búsqueda; totales.
- `registrar` recarga horas y, si ya estaban cargados, facturación y proyectos.
- `facturacion.emitir` y `anular` recargan horas solo si estaba cargado.
- `buscarFactura` no pide líneas de una factura en borrador.

**Permisos por rol (vistas):**

| Rol | Ver Horas (3 secciones) | "Registrar horas" y `/horas/nuevo` | "Facturar", clic en a demanda y en bolsa |
|---|---|---|---|
| analista | ✅ | ✅ | ✅ |
| gerencia, aprobador, cierre, maestros, admin | ✅ | ❌ → sin-permiso | ❌ (sin botón, filas no clicables; `/facturacion/nueva?tickets=…` → sin-permiso) |

**Vistas:**
- `HorasView.spec.ts`: subtítulo con los parámetros; botón según rol; "A demanda" con clase `attn`, totales por cliente y pie (CP-03.3.1); vacío "Al día" (HU-03.3 Esc. 4); bolsas con excedente en rojo, "facturado" y "—" (CP-03.4.1, 4.2); clic en fila sin excedente no navega (CP-03.4.4); registro con "vía egresos" (CP-03.2.6), etiqueta sí/no/bolsa y búsqueda; permisos.
- `TicketFormPanel.spec.ts`: CP-03.1.1 (RPC, aviso, vuelve a `horas`); CP-03.1.2 y 1.3 ("Registrar horas" deshabilitado y los textos); CP-03.1.4 (info, sin error); CP-03.1.5 (deshabilitado hasta confirmar y `p_advertencias` no vacío); CP-03.1.6 (error de línea con la búsqueda de factura); barra de consumo con CTR-007; origen de solo lectura; error del servidor visible (`MES_CERRADO`); gerencia en `/horas/nuevo` → sin-permiso.
- `FacturaFormPanelHoras.spec.ts`: CP-03.3.2 (líneas y nota desde `?tickets=`); emitir envía `tickets` por línea y vuelve a `horas` con `volver=horas`; CP-03.4.3 (desde `?excedente=`, referencia y periodo); cliente de solo lectura; "Guardar borrador" deshabilitado; tickets ya facturados → nota sin formulario; **sin query, el formulario se comporta como en EP-01** (sin nota, cliente editable, borrador habilitado).
- `LineasFactura.spec.ts`: editar la descripción o el código de una línea con tickets los conserva; quitarla los descarta.
- `FacturaDetallePanel.spec.ts`: una factura con `mano_obra = 182.18` muestra "mano de obra vinculada" $182.18 y el margen la descuenta.
- `HorasFlujos.spec.ts` (con `montarHoras` + facturación): CP-03.3.3 (facturar Wynwood → volver → sale de la lista); CP-03.3.4 (anular la factura → al volver a Horas, el cliente vuelve a la lista); CP-03.4.3 completo (fila → emitir → "facturado").

**Humo SQL (`supabase/tests/humo_horas.sql`)**

Semilla con `sifi.migracion = on`:
- **Usuarios:** admin `:A`, analista `:B`, maestros `:C`, inactivo `:I` (analista), gerencia `:G`.
- **Técnicos:** T01 planilla con costo hora (Carlos Medina, $34.70), T02 subcontratado, T03 planilla sin horas productivas, T04 inactivo.
- **Clientes:** 1 Brickell, 2 otro cliente, 3 inactivo, 4 unificado en 1.
- **Contratos:** CTR-001 de 1 con bolsa 10 h y extra $70 (2026-01-01 a 2027-12-31); CTR-002 de 1 vencido el 2026-10-31; CTR-003 de 1 que inicia en 2027; CTR-004 de 2; CTR-005 de 1 sin bolsa.
- **Proyectos:** PRY-1001 en curso, PRY-1002 suspendido (cliente 1).
- **Servicios:** `MI:HD:LA`, `BI:OS:LA`.
- **Facturas:** 3886 emitida de Dic a demanda del cliente 1 (línea 1); 3890 borrador de Dic; 3884 emitida de Nov del cliente 2; 3870 emitida de Sep del cliente 1.
- **Tickets semilla:** NJ-1 de Sep (con `_cierre`), a demanda del cliente 1, sin facturar; NJ-2 de Oct de CTR-001 con 6 h; NJ-3 y NJ-4 de Nov de CTR-001 con 7.5 + 6 = 13.5 h; NJ-5 de Nov a demanda del cliente 1; NJ-6 de Nov a demanda del cliente 4 (unificado); 12 h de T01 el día `hoy`.
- **Periodos:** Sep cerrado; Oct y Nov abiertos (Nov se cierra a mitad del humo).

| # | Caso | Espera |
|---|---|---|
| 1 | `:B` registra NJ-48213, hoy, T01, cliente 1, CTR-001, MI:HD:LA, `'5.25'` | id; fila con `origen = 'ninjaone'`, `registrado_por = :B`; `v_tickets`: `horas_cobrar = 5.25`, `tarifa = 70`, `valor = 367.50`, `costo = 182.18` |
| 2 | Bitácora del caso 1 | `accion = 'Registrar horas'`, `entidad = 'tickets'`, `registro = 'NJ-48213'`, `detalle = 'Brickell Dental Group · 5.25 h'`; `datos.horas_cobrar = 5.25` |
| 3 | Mismo código / `' nj-48213 '` | `TICKET_DUPLICADO` ×2 (detail con el código) |
| 4 | Código vacío / de 31 caracteres | `TICKET_CODIGO_INVALIDO` ×2 |
| 5 | Fecha `'2026-13-01'` / de Sep / `hoy + 1` | `FECHA_INVALIDA` / `MES_CERRADO` (detail `tickets: el mes 2026-09 está cerrado.`) / `FECHA_FUTURA` |
| 6 | T03 (sin costo hora) / T04 inactivo / técnico 999 / T02 subcontratado | `TECNICO_SIN_COSTO_HORA` (detail = nombre) / `TECNICO_INACTIVO` / `TECNICO_NO_EXISTE` / OK con `costo = 0` |
| 7 | Cliente 999 / 3 inactivo / 4 unificado | `CLIENTE_NO_EXISTE` / `CLIENTE_INACTIVO` / `CLIENTE_UNIFICADO` |
| 8 | CTR-004 con cliente 1 / contrato y proyecto / CTR-002 con fecha de Nov / CTR-002 con fecha de Oct / CTR-003 / PRY-1002 | `REFERENCIA_OTRO_CLIENTE` (detail `CTR-004`) / `REFERENCIA_DOBLE` / `CONTRATO_VENCIDO` / OK / `CONTRATO_NO_INICIA` / `PROYECTO_NO_EN_CURSO` (detail `PRY-1002`) |
| 9 | Servicio `BI:ZZ:LA` | `SERVICIO_NO_EXISTE` (detail `BI:ZZ:LA`) |
| 10 | Horas `'0'` / `'abc'` / `''` / `'12.01'` / `'12'` | `HORAS_INVALIDAS` ×3 / `HORAS_MAXIMO` / OK |
| 11 | Ajuste `'2'` / `'-1'` / `'x'` / `''` | OK con `horas_cobrar = 2.00` / `AJUSTE_INVALIDO` ×2 / OK con ajuste NULL |
| 12 | Redondeo vía `v_tickets`: 0.10, 1.10 y 1.00 h | 0.50, 1.25, 1.00 |
| 13 | Ticket de PRY-1001 | `origen = 'proyecto'`; sin referencia → `'ninjaone'` |
| 14 | Jornada: T01 ya tiene 12 h hoy y registra 5 h con `p_advertencias` | OK (la BD no bloquea); detalle termina en `· advertencias revisadas` |
| 15 | `linea_factura`: `'abc'` / `'3886-9'` / `'3890-1'` (borrador) / `'3884-1'` (otro cliente) / `'3886-1'` / `'3870-1'` (Sep, cerrado) | `LINEA_FACTURA_INVALIDA` / `LINEA_FACTURA_NO_EXISTE` / `LINEA_FACTURA_NO_EMITIDA` / `LINEA_OTRO_CLIENTE` / OK y `estado_facturacion = 'facturado'`, `v_factura_lineas.mano_obra` sube / OK |
| 16 | `:G`, `:C` e `:I` llaman a `registrar_horas` | `SIN_PERMISO` ×3 |
| 17 | Atomicidad: `registrar_horas` con línea inválida | No queda el ticket ni la bitácora |
| 18 | `v_horas_a_demanda` | Cliente 1 con NJ-1 (Sep), NJ-5 y NJ-6 (unificado, por cliente efectivo); excluye los de CTR, PRY y facturados; `monto` = suma de `valor` |
| 19 | **HU-03.3:** `emitir_factura` de Dic a demanda del cliente 1 con 3 líneas y `tickets` [NJ-1], [NJ-5], [NJ-6] | OK; los 3 con `factura_linea_id` de su línea, `estado_facturacion = 'facturado'`; el cliente sale de `v_horas_a_demanda`; `datos.tickets = 3` en la bitácora |
| 20 | **D10:** NJ-1 es de Sep (cerrado) | Quedó vinculado (caso 19) y sus `_cierre` y horas no cambiaron |
| 21 | Emitir otra factura con NJ-5 / con el mismo ticket en dos líneas / ticket 99999 / ticket del cliente 2 / ticket de CTR-001 / ticket de PRY-1001 en factura a demanda / `tickets: 'x'` | `TICKET_YA_FACTURADO` / `TICKET_REPETIDO` / `TICKET_NO_EXISTE` / `TICKET_OTRO_CLIENTE` / `TICKET_EN_BOLSA` / `TICKET_OTRA_REFERENCIA` / `LINEA_INVALIDA` |
| 22 | Atomicidad: emitir con un ticket inválido en la línea 2 | No queda la factura, ni sus líneas, ni tickets vinculados, ni bitácora |
| 23 | **CP-03.3.4:** `anular_factura` de la factura del caso 19 | Los 3 tickets vuelven a NULL (incluido el de Sep) y el cliente vuelve a `v_horas_a_demanda` |
| 24 | `v_bolsas_mes` | CTR-001 Oct: consumidas 6, excedente 0; Nov: consumidas 13.5, excedente 3.50, tarifa 70, monto 245.00, `facturado` falso (sin compensación, HU-03.4 Esc. 2); CTR-005 (sin bolsa) no aparece |
| 25 | **HU-03.4:** emitir de Dic a CTR-001, periodo Nov completo, con `excedente {CTR-001, 2026-11}` | OK; fila en `excedentes_facturados`; `v_bolsas_mes.facturado` verdadero con `factura_num` |
| 26 | Facturar otra vez el mismo excedente / excedente de Oct (0 h) / factura a CTR-005 con excedente de CTR-001 / contrato sin bolsa / `mes: 'nov'` | `EXCEDENTE_YA_FACTURADO` / `EXCEDENTE_SIN_HORAS` / `EXCEDENTE_OTRO_CONTRATO` / `EXCEDENTE_SIN_BOLSA` / `EXCEDENTE_INVALIDO` |
| 27 | **H-F1 (opción A):** cerrar Oct y Nov; después anular la factura del caso 25 (de Dic) | OK: el excedente de Nov se borra aunque Nov esté cerrado |
| 28 | **H-F1 (opción A):** con Nov cerrado, emitir en Dic el excedente de Nov | OK (el vínculo cuenta en Dic) |
| 29 | **H-F1:** insertar a mano (como migración) un excedente de una factura de Sep (cerrado) | `MES_CERRADO`: la protección por mes de la factura sigue |
| 30 | Interacción con EP-01: emitir sin `tickets` ni `excedente` | Igual que la 003: mismo detalle de bitácora y ningún ticket tocado |
| 31 | `v_tickets_listado` | `linea_factura = '3886-1'`, `factura_num`, `factura_estado`, `tecnico_nombre`, `cliente_efectivo_nombre` (el unificado resuelto), `referencia`, `segmento`, `linea_nombre_corto`, `margen = valor − costo`, `subcontratado`, `mes_cerrado` en Sep, `registrado_por_nombre` |
| 32 | Permisos | `anon` no ejecuta `registrar_horas` ni lee las 3 vistas; `authenticated` sigue sin insert/update/delete en `tickets` y `excedentes_facturados`; no ejecuta los `interno.*` nuevos |
| 33 | `search_path` | Las funciones nuevas o reemplazadas tienen `proconfig` con `search_path=""` |
| 34 | Rollback | El `.down.sql` quita vistas y funciones nuevas, restaura `emitir_factura` (vuelve a ignorar `tickets`) y `exigir_mes_abierto` de la 001; `tickets`, `excedentes_facturados` y `bitacora` conservan sus filas; la 005 se reaplica sin errores |

**Regresión obligatoria:** `humo_esquema_inicial.sql` (32), `humo_maestros.sql` (51), `humo_facturacion.sql` (126) y `humo_egresos.sql` (151), cada uno en una base limpia con stub + 001…005. Todos ✅. Y la suite de Vitest completa (incluidos los specs de EP-01 y EP-02) sin cambios en sus expectativas, salvo los casos nuevos que se agregan.

---

## Riesgos, hallazgos y preguntas abiertas

### Preguntas para Gianmarco (imprescindibles)

1. **GATE 1 · H-F1: excedentes de un mes cerrado.** Hoy, facturar en diciembre el excedente de un noviembre cerrado falla, y anular una factura de diciembre con el excedente de noviembre falla si noviembre se cerró después. ¿Qué opción eliges?
   - **(A) Recomendada:** el trigger mira el mes de la **factura** para los excedentes (como D10 para tickets). Se registra como D15.
   - (B) Prohibir facturar excedentes de meses cerrados. No resuelve la anulación.
   - (C) Quitar el trigger de `excedentes_facturados`.
2. **Consumo de la bolsa: ¿horas invertidas o horas a cobrar?** El prototipo descuenta de la bolsa las **horas invertidas** (5.10 h invertidas consumen 5.10). La alternativa es descontar las **horas a cobrar** (con redondeo y mínimo: 5.10 → 5.25), que da excedentes algo mayores. El plan sigue al prototipo (invertidas). Cambiarlo es una línea en `v_bolsas_mes` y en `consumoBolsa`, sin GATE 1.

### Decisiones que toma el plan (avísame si no estás de acuerdo; no bloquean)
- **Origen deducido de la referencia** (Proyecto / NinjaOne), de solo lectura; no existe "Otro". Ver "Desviación", punto 1.
- **Contrato vencido o no iniciado se evalúa con la fecha del ticket**, no con "hoy". Ver "Desviación", punto 2.
- **Vincular un ticket al registrarlo solo a líneas de facturas emitidas** (error si es borrador). La factura puede ser de un mes cerrado: solo cambia la mano de obra de esa línea (mismo criterio que D11).
- **"Guardar borrador" deshabilitado en facturas de horas**, para no cobrar dos veces. Ver "Impacto en Facturación".
- **En la factura prellenada, el cliente (y con excedente, el contrato) no se puede cambiar.**
- **`emitir_factura` exige que los tickets tengan la misma referencia que la factura** y rechaza los de bolsa (se cobran por excedente).
- **Sin edición ni borrado de tickets** (ninguna HU los pide).
- **No se exige que la cantidad de la línea del excedente coincida** con las horas excedentes; el front advierte.

### Hallazgos para Data/DBA (anotar en 03-modelo-datos.md)
- **H-H1 · Bolsas de meses cerrados leen el contrato en vivo.** `v_bolsas_mes` usa `horas_incluidas` y `tarifa_extra` actuales del contrato. Si se editan después de cerrar un mes, cambia el excedente mostrado de ese mes (no el facturado). Las horas invertidas sí son inmutables. EP-07 decide si congelar `incluidas` y `tarifa` del excedente al cerrar (afecta a D7).
- **H-H2 · Excedente del mes en curso.** Se puede facturar el excedente de un mes abierto que todavía recibe tickets; la PK impide facturar después el resto. Se mitiga con una advertencia en el front; EP-07 puede sumar la observación "excedente facturado antes de cerrar el mes con horas posteriores".
- **H-F1:** resuelto según la opción elegida (D15).

### Riesgos técnicos
- **Reemplazar `emitir_factura`** podría romper EP-01 si el cuerpo copiado difiere de la 003. Mitigación: copiar el cuerpo exacto, agregar solo los dos bloques y correr `humo_facturacion.sql` (126 casos) sobre la base con la 005.
- **`create or replace` de `exigir_mes_abierto`** afecta a todas las tablas de movimientos. Mitigación: cuerpo idéntico salvo la rama de excedentes y regresión de los casos 1 a 8 de `humo_esquema_inicial.sql`.
- **Volumen:** `v_tickets_listado` sobre `v_tickets` con joins. Se pagina con `leerTodasLasFilas`. Si tarda más de 1 s en staging, filtrar por año en el servidor.
- **`supabaseFalso.in` no filtra.** Si C lo cambia para filtrar, revisar los specs de EP-01 que usan `listarEgresosVinculados`.

### Sugerencias fuera de alcance (no van en este plan)
- Editar o eliminar un ticket (con su RPC y bitácora) y vincular después un ticket ya registrado a una línea.
- Vincular tickets y excedente también en los borradores (`guardar_borrador`).
- Sección "Tickets vinculados" en el detalle de la factura, con enlace a Horas.
- Insignia en el menú "Horas" con la cantidad de clientes a demanda pendientes (EP-09).
- Revocar `execute` de las funciones `interno.*` antiguas (H-F2).
