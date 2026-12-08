# Migración del histórico de QuickBooks (EP-10)

Script local que lee el Excel `Modelo_Rentabilidad_por_Servicio_v3`, lo valida y genera **un archivo SQL transaccional** que se aplica a mano con `psql`. El script **nunca se conecta a la base**: solo lee el Excel y escribe archivos.

## Reglas que no se rompen

- **El Excel y todo lo que se genera de él llevan datos de clientes y proveedores.** Nunca van al repositorio: el script se niega a escribir dentro del repo (excepto `generar-muestra`, que usa datos inventados) y `.gitignore` bloquea `*.xlsx`, `**/salida-migracion/` y `scripts/migracion/salida/`.
- **La cadena de conexión `SIFI_DB_URL` la ingresa quien ejecuta la carga, en su terminal.** No se escribe en ningún archivo, README, comando guardado ni mensaje. Se usa conexión **directa** o el **session pooler**; **nunca el transaction pooler** (no sostiene una transacción larga ni `set local`).
- Antes de tocar producción: **respaldo manual verificado** (`pg_dump -Fc` y una restauración de prueba en staging).
- Después de cargar: borrar o cifrar los `.sql` y los informes generados.

## Requisitos

Node 22.18 o superior (el script corre con `node` y elimina los tipos de forma nativa; no hay dependencias nuevas) y `psql`. Las migraciones 009 (`20261206200000_migracion.sql`), **010** (`20261207120000_proveedores.sql`, HU-06.4) y **011** (`20261207130000_eliminar_anular.sql`, D38 a D44) deben estar aplicadas en la base destino, en ese orden y **antes** de la carga (D-3). La 011 permite eliminar desde la app los maestros de prueba sin uso que provocan `CHOQUE_DE_MAESTROS`; no elimina los maestros `migrado = true` (D39): el histórico se revierte entero con `revertir.sql`. Sin la 010 el SQL generado aborta en su paso 0 con `FALTA_MIGRACION_010`.

## Comandos

```bash
# Ruta del Excel: --excel o la variable SIFI_MIGRACION_EXCEL.
# Salida por defecto: <carpeta del Excel>/salida-migracion/ (siempre fuera del repo).
npm run migracion -- validar       --excel <ruta> [--salida <dir>] [--d14 <csv>] [--d14-todos aprobado|rechazado] [--correcciones <csv>] [--cerrar-hasta 2026-09]
npm run migracion -- plantilla-d14 --excel <ruta> [--salida <dir>] [--correcciones <csv>]
npm run migracion -- generar       --excel <ruta> [--salida <dir>] [--d14 <csv>] [--d14-todos aprobado|rechazado] [--correcciones <csv>] [--cerrar-hasta 2026-09]
npm run migracion -- generar-maestros --excel <ruta> [--salida <dir>] [--correcciones <csv>]
npm run migracion -- generar-muestra
```

| Comando | Qué hace |
|---|---|
| `validar` | Lee y valida. Escribe `informe-validacion.md` y `.json` (conteos, errores y advertencias por hoja y fila, controles de la fuente, muestreo para comparar en pantalla). Sale con código 1 si hay errores. |
| `plantilla-d14` | Escribe `revision-d14.csv` con los egresos «NOT approved» del rango, para que negocio decida. |
| `generar` | Exige 0 errores y la decisión D14 de **todos** los «NOT approved». Escribe `carga-AAAAMMDD-HHMM.sql` (termina en `commit`), `ensayo-AAAAMMDD-HHMM.sql` (idéntico, termina en `rollback`) y `sha256-AAAAMMDD-HHMM.txt`. Si faltan decisiones, **no genera nada** y nombra las filas del Excel que faltan. |
| `generar-maestros` | Genera solo los maestros (clientes con alias, subcategorías y proveedores), **sin pedir decisiones D14**. Escribe `carga-maestros-AAAAMMDD-HHMM.sql`, `ensayo-maestros-AAAAMMDD-HHMM.sql` y `sha256-maestros-AAAAMMDD-HHMM.txt`. Bloquea ante cualquier error que no sea la decisión D14 pendiente y no escribe `informe-validacion.*`. Ver «Cargar solo maestros». |
| `generar-muestra` | Regenera `supabase/tests/fixtures/migracion_muestra.sql` y `migracion_maestros_muestra.sql` desde el libro sintético de `__tests__/fixtures/` (sin datos reales). Es lo que usan los humos de la migración. Un spec comprueba que los archivos versionados coinciden con lo generado. |

Si no se indica `--d14` ni `--d14-todos` y existe `revision-d14.csv` en la carpeta de salida, `validar` y `generar` lo usan.

## Archivos de decisiones

- **`revision-d14.csv`** (D14): columnas `fila, fecha, proveedor, subcategoria, monto, descripcion, decision, motivo, decidido_por`. Quien revisa completa `decision` (`aprobado` o `rechazado`), `motivo` (obligatorio al rechazar, 5 o más caracteres) y `decidido_por`. El script comprueba que fila + fecha + proveedor + monto coincidan con el Excel (detecta si alguien editó la fuente) y que estén **todas** las filas.
- **`correcciones.csv`** (opcional, `--correcciones`): `hoja, fila, campo, valor_nuevo, motivo`. Cada corrección se aplica sobre una copia en memoria y el informe la cuenta.
- `--d14-todos aprobado|rechazado` decide todos en bloque (motivo fijo «Decisión en bloque (D14)»). Solo se justifica con confirmación escrita de negocio.

## Reglas de datos aplicadas

| Decisión | Qué hace el script |
|---|---|
| D24 | Los egresos anteriores a 2025-01-01 no se migran (se informan como excluidos por rango). |
| D25 y D26 | «NOT approved» se decide por el CSV D14. «approved», «José», «josé», «Itusa» y el vacío se cargan como aprobados, con el texto original en `qbo_aprobacion`. |
| D27 | Las filas de egresos sin naturaleza que están vacías o son totales se ignoran; si son reales, bloquean. |
| D28 | Se cierran los meses de 2025-01 a 2026-09 (`migrado_hasta = 2026-09-01`); octubre de 2026 queda abierto con lo migrado en solo lectura. |
| D29 | `IN:NSu:LA` e `IN:NSu:LI` se cargan como servicios propios `IN:NU:LA` e `IN:NU:LI`, con el nombre del Excel y la nota «Código en QuickBooks: …». Sus líneas y contratos usan el código nuevo. |
| D30 | Las líneas con precio negativo (descuentos) se cargan con cantidad > 0 y precio < 0; una cantidad negativa se normaliza. Una factura con total negativo es error. |
| D31 | Los clientes con el mismo nombre al normalizar se unifican en el que tiene más facturas; el otro nombre queda como alias. El control `clientes_n` cuenta los clientes resultantes (filas del Excel menos las unificadas). |
| D32 | Los egresos sin proveedor se cargan con proveedor «Sin proveedor». |
| D35 y D36 | La carga **crea los proveedores** del maestro (HU-06.4): uno por cada nombre distinto al normalizar (`interno.normalizar`: minúsculas, sin tildes, espacios colapsados, **con** signos; «CDW, Inc» y «CDW Inc» son distintos), con la grafía del primer egreso en orden de carga, `migrado = true` y código `PRV-####` generado por la base en orden alfabético del nombre normalizado. «Sin proveedor» se crea **desactivado**. Cada egreso histórico lleva `proveedor_id` y conserva en `proveedor` el texto original de QuickBooks. Si un proveedor con ese nombre ya existe (creado en la app o por el relleno de la 010) se reutiliza: no se marca como migrado y `revertir.sql` no lo borra. Los nombres de más de 100 caracteres se cargan tal cual (la base lo admite solo con `migrado`). `generar-maestros` también crea los proveedores con `migrado = true` y con las mismas reglas. |
| D33 | Si las líneas de una factura traen referencias distintas, gana la de mayor subtotal (empate: la de la línea de menor N°). `facturado_<segmento>` es informativo. |
| D34 | Los proyectos con fin anterior al inicio se cargan con las fechas tal cual. |

Los montos con más de 2 decimales se redondean **por fila** a centavos (mitad hacia afuera del cero, como `round()` de Postgres) y los controles de monto se calculan con el mismo redondeo.

## Cargar solo maestros

Sirve para tener ya en la base los clientes, las subcategorías y los proveedores sin esperar las decisiones D14 ni cerrar el resto de la migración.

```bash
npm run migracion -- generar-maestros --excel <ruta> [--salida <dir>] [--correcciones <csv>]
psql "$SIFI_DB_URL" -v ON_ERROR_STOP=1 -f <carpeta-de-salida>/ensayo-maestros-AAAAMMDD-HHMM.sql
psql "$SIFI_DB_URL" -v ON_ERROR_STOP=1 -f <carpeta-de-salida>/carga-maestros-AAAAMMDD-HHMM.sql
```

- **Qué carga:** clientes (`public.clientes`) con sus alias (D31), subcategorías (`public.categorias_gasto`) y proveedores (`public.proveedores`, 010). **Qué no carga:** servicios, técnicos, contratos, proyectos, facturas, líneas, egresos, periodos, `migrado_hasta` ni controles de cuadre.
- **No pide D14.** Las decisiones «NOT approved» pendientes solo se informan. Cualquier otro error de validación bloquea y no genera SQL: corra `validar` para ver el informe completo. `generar-maestros` rechaza `--d14`, `--d14-todos` y `--cerrar-hasta`.
- **Idempotente:** se puede aplicar más de una vez (y también después de la carga completa) sin duplicar; la segunda vez inserta 0. Requiere la 010 (sin ella aborta con `FALTA_MIGRACION_010` sin escribir nada).
- **Lo creado queda con `migrado = true`:** D39 impide eliminarlo desde la app y `revertir.sql` lo quita.
- **Lo que ya existe se conserva tal cual** (tipo, industria, contacto, notas, categoría, naturaleza, grupo, grafía, `activo` y `migrado`). Las diferencias con el Excel no se aplican: se listan al final de la salida de psql y quedan en la bitácora («Migrar maestros»).
- **Cómo leer la salida:** el primer cuadro muestra, por tabla, `esperado`, `existian`, `insertados`, `presentes` y `estado` (`completo` o `FALTAN`); el segundo, los maestros conservados con datos distintos del Excel. Si algo `FALTA`, el archivo aborta con `MAESTROS_INCOMPLETOS` y no queda nada cargado.
- **Use el mismo `--correcciones` en la carga completa** que usó aquí. **No renombre en la app** clientes ni subcategorías migrados antes de la carga completa (o renómbrelos al nombre que trae el Excel): si no, la carga completa aborta con `MAESTROS_MIGRADOS_FUERA_DEL_EXCEL`.
- **Proveedores renombrados (DU-4):** si renombra en la app un proveedor migrado, la carga completa crea otro con el nombre del Excel (no hay control de cuadre de proveedores). Solo se informa en el paso 15 (`existian` menor que `esperado`); después desactive o renombre el duplicado desde Proveedores.
- **Carga completa posterior:** reutiliza estos maestros sin abortar por `CHOQUE_DE_MAESTROS` y el cuadre de `clientes_n` y `categorias_n` sigue dando 0.

## Runbook

1. **Local, sin base**
   1. `validar` y revisar `informe-validacion.md`.
   2. `plantilla-d14`; negocio completa `revision-d14.csv` (y `correcciones.csv` si hace falta).
   3. `validar` de nuevo hasta llegar a **0 errores**.
2. **Base local limpia** (stub + migraciones 001 a 011): `generar`, aplicar `carga-….sql` y comprobar que el cuadre impreso da 0 en todos los controles bloqueantes. Para repetir: `psql … -f scripts/migracion/revertir.sql`.
3. **Staging**
   1. Aplicar la 009, la 010 y la 011, y correr los humos (`humo_migracion.sql` corre sobre 001 a 010 y también sobre 001 a 011).
   2. Restaurar en staging un volcado de producción, para que el ensayo choque con lo mismo que encontrará producción.
   3. Aplicar `ensayo-….sql`: debe terminar con el cuadre impreso y `ROLLBACK`.
   4. Aplicar `carga-….sql`.
   5. Revisar en la app los casos CP-10.1.1 a CP-10.1.3, CP-10.1.5 y CP-10.2.1 a CP-10.2.3.
4. **Producción**
   0. Opcional: **cargar solo maestros** (ver la sección homónima) con su ensayo y su carga, antes del punto 1.
   1. Respaldo manual verificado.
   2. Aplicar la 009, después la 010 y después la 011 (la 010 y el front de proveedores salen juntos; la 011 sale con el front de eliminar y anular). Orden: 009 → 010 → 011 → front → carga.
   3. Aplicar `ensayo-….sql`: verde y sin escribir nada.
   4. Aplicar `carga-….sql`.
   5. Abrir Reportes → «Cuadre de migración» y guardar el CSV del cuadre como evidencia.
5. **Después**: borrar o cifrar los `.sql` y los informes generados.

### Cómo se aplica un archivo

La variable de conexión la define quien ejecuta, solo en su sesión de terminal (sin dejarla en el historial ni en archivos del repo):

```bash
# SIFI_DB_URL = conexión directa o session pooler de Supabase (nunca el transaction pooler)
psql "$SIFI_DB_URL" -v ON_ERROR_STOP=1 -f <carpeta-de-salida>/ensayo-AAAAMMDD-HHMM.sql
psql "$SIFI_DB_URL" -v ON_ERROR_STOP=1 -f <carpeta-de-salida>/carga-AAAAMMDD-HHMM.sql
```

Cada archivo es **una sola transacción**: si algo falla o el cuadre no da 0, no queda nada cargado.

### Errores que puede devolver la carga

| Error | Significa | Qué hacer |
|---|---|---|
| `YA_MIGRADO` | Ya hay histórico cargado, `migrado_hasta` fijado o controles de una carga anterior. | Si es una prueba, `revertir.sql`; en producción, restaurar el respaldo. |
| `PERIODO_CERRADO_EN_RANGO` | Hay periodos cerrados entre 2025-01 y el mes de cierre. | Revisar el ambiente: la migración va antes de operar. |
| `CHOQUE_DE_IDS` | Ya existen contratos, proyectos o facturas con esos identificadores. | Limpiar el ambiente de prueba o elegir otro. |
| `CHOQUE_DE_MAESTROS` | **Carga completa:** ya existe un servicio con el mismo código, o un cliente o subcategoría **creados en la app** (`migrado = false`) con el mismo nombre (p. ej. datos de prueba creados en Supabase). Los clientes y subcategorías `migrado = true` (de `generar-maestros`) no chocan: se reutilizan. La carga aborta sin cargar nada. `generar-maestros` no devuelve este error: reutiliza lo existente y lo anota. | Elimina esos registros desde Maestros (acción «Eliminar», migración 011) si no tienen uso; si tienen movimientos, ver D44 (limpieza fuera de la app, tarea separada y pendiente). Después vuelve a aplicar la carga. |
| `MAESTROS_MIGRADOS_FUERA_DEL_EXCEL` | **Carga completa:** hay clientes o subcategorías `migrado = true` cuyo nombre no está en el Excel actual (renombrados en la app, corregidos con otro `--correcciones` o quitados del Excel). Los nombres van en `DETAIL` (máximo 20). No se cargó nada. | Renombre en la app el maestro al nombre del Excel o vuelva a generar con el mismo `--correcciones` de la carga de maestros. Si ya no hace falta, solo `revertir.sql` lo quita (D39 impide eliminarlo en la app). |
| `MAESTROS_INCOMPLETOS` | **Solo maestros:** al terminar, alguna tabla quedó con `estado = FALTAN` (el Excel esperaba más registros de los presentes). Se deshace todo. | Revise el conteo impreso antes del error y avise a desarrollo. |
| `FALTA_MIGRACION_010` | La base no tiene la tabla `proveedores` ni `egresos.proveedor_id`. | Aplicar la 010 y volver a cargar; no se escribió nada. |
| `ORDEN_EGRESOS` / `VINCULOS_PERDIDOS` / `PROVEEDORES_PERDIDOS` | Comprobación interna fallida (códigos fuera de orden, un vínculo o un proveedor no se resolvió). | No cargar; avisar a desarrollo. |
| `CUADRE_FALLIDO` | Algún control bloqueante no cuadra (la clave va en `DETAIL`). | No hay nada cargado; revisar el informe y el control. |

## Reversión de datos

`revertir.sql` deshace los **datos** migrados (periodos cerrados, `migrado_hasta`, egresos y facturas históricos, maestros con `migrado = true`, incluidos los proveedores migrados si existe la tabla, y `migracion_controles`) en una sola transacción y deja la bitácora «Revertir migración». La bitácora de la carga no se borra (solo inserción). Si alguna factura o egreso del sistema usa un servicio, cliente u otro maestro migrado, `revertir.sql` aborta por clave foránea sin borrar nada (hay que quitar antes esa dependencia); si octubre de 2026 ya se cerró desde la app, hay que reabrirlo primero. En producción la reversión preferida es **restaurar el respaldo**.

`revertir.sql` también quita lo cargado por `generar-maestros` (clientes con alias, subcategorías y proveedores `migrado = true`); con `migrado_hasta` nulo no borra periodos. Es **todo o nada** (DU-2): no existe revertir solo el histórico y conservar los maestros. Si la app ya usa algún maestro migrado (un egreso del sistema con una subcategoría o proveedor migrado, una factura de un cliente migrado), la reversión aborta entera por clave foránea y hay que quitar antes esa dependencia.

```bash
psql "$SIFI_DB_URL" -v ON_ERROR_STOP=1 -f scripts/migracion/revertir.sql
```

## Pruebas

```bash
npx vitest run scripts                      # specs del script (entorno node)
npx vue-tsc --noEmit -p tsconfig.scripts.json
npm run migracion -- generar-muestra        # regenera las muestras de supabase/tests/fixtures/ (completa y de maestros)
```

Los humos SQL se corren a mano con `psql` sobre una base nueva (stub + migraciones 001 a 011, desde la raíz del repo): `supabase/tests/humo_migracion.sql` (carga completa) y `supabase/tests/humo_migracion_maestros.sql` (solo maestros: primera carga, idempotencia, datos distintos conservados, carga completa encima, reversión y choques).

El libro sintético (`__tests__/fixtures/datos-sinteticos.ts`) cubre una vez cada regla: egresos de 2024 excluidos, «NOT approved» aprobado y rechazado, devolución, octubre de 2026 abierto, D29 a D34.

## Advertencias de proveedores (`validar`)

La columna de origen es «Proveedor / concepto»: puede traer conceptos que no son proveedores (comisiones, transferencias) y variantes que solo difieren en los signos. Por eso `validar` informa, sin bloquear:

| Código | Qué informa |
|---|---|
| `W-PRV-RESUMEN` | Cuántos proveedores se crearán (uno por nombre normalizado distinto). |
| `W-PRV-LARGO` | Cada nombre de más de 100 caracteres (se carga tal cual, como migrado). |
| `W-PRV-PARECIDOS` | Pares que `sonParecidos` considera iguales pero que **no** se fusionan (p. ej. «CDW, Inc» y «CDW Inc»). Después de cargar, el administrador desactiva o renombra los que sobren desde Proveedores, sin tocar los egresos. |

El informe lista los pares parecidos en la sección «Proveedores que se crearán».
