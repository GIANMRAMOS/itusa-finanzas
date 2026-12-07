# Micro-plan — EP-10 · Migración del histórico (HU-10.1 y HU-10.2)

> Autor: dev-planner · 2026-12-07
>
> Entradas:
> - Historias: [historias/EP-10-migracion.md](../historias/EP-10-migracion.md) (HU-10.1, HU-10.2, Gherkin y CP) y [historias/EP-04-carga-masiva.md](../historias/EP-04-carga-masiva.md) (HU-04.2 Esc. 4: recargar el archivo real da 0 filas contabilizables).
> - Documentos: [00-onepage.md](../00-onepage.md) (reglas 1, 6 y 8; D6, D7, D11, D12, D14, D16), [02-arquitectura.md](../02-arquitectura.md) (A8, A9, A14, A17 y el riesgo crítico de respaldos), [03-modelo-datos.md](../03-modelo-datos.md) («Orden de carga para la migración del histórico», `sifi.migracion`, `origen = 'migracion'` en la bitácora, `origen = 'historico'` en facturas y egresos, columnas `migrado`, valores `_cierre`, H-C3, H-R1, D18).
> - Migraciones 001 a 008 y su humo. Modelo de humo: `humo_reportes.sql` (`resultados`, `pg_temp.probar/afirmar`, usuarios por uuid, resumen «N de N ✅»).
> - Código del front: `dominio/factura.ts` (`situacionDetalle`), `dominio/egreso.ts` (`situacionEgreso`, `textoValidacion`), `EgresoDetallePanel.vue`, `ContratosView.vue`, `ContratoPanel.vue`, `dominio/reportes/periodo.ts` y `pestanas.ts`, `ReportesView.vue`, `CierreView.vue` y `CargaView.vue` (que sigue como `EnConstruccion`).
> - Formato: [EP-08-micro-plan.md](EP-08-micro-plan.md). EP-07 y EP-09 no se releyeron en detalle: su patrón es el mismo.
> - **Fuente real:** el perfil del Excel v3 (hojas, encabezados en la fila 3, primeras filas y conteos). El `.xlsx` **no se copia al repositorio** y este plan **no trae nombres de clientes**: solo conteos.

---

## Patrón arquitectónico detectado

**Monolito modular SPA (Vue 3 + Pinia + TS) sobre Supabase/Postgres**, como EP-01 a EP-09. Para la migración, la arquitectura ya fijó el camino (A14 y «Orden de carga» de 03-modelo-datos):

| Pieza | Patrón establecido | Cómo se aplica a EP-10 |
|---|---|---|
| Carga del histórico | A14: un script Node único en `scripts/migracion/`, local, **nunca desde la app**. Escribe con `sifi.migracion = 'on'`, así la bitácora queda con `origen = 'migracion'`. Orden: maestros → facturas y líneas → egresos, **con todos los meses abiertos**. Después se cargan los `_cierre` y **al final** se insertan los periodos cerrados, así el trigger no necesita excepciones | `scripts/migracion/`: lee el `.xlsx` por ruta, valida, genera **un archivo SQL transaccional** fuera del repo y se aplica con `psql`. Incluye ensayo (`rollback`), verificación de cuadre dentro de la transacción y reporte |
| Marcas de histórico | Ya existen: `facturas.origen` y `egresos.origen` admiten `'historico'`; hay `migrado boolean` en `clientes`, `contratos`, `proyectos` y `tecnicos`; existe `parametros.migrado_hasta`; `egresos` ya tiene `qbo_ref`, `qbo_clase`, `qbo_aprobacion`, `metodo_pago`, `cliente_origen` y `observacion`; el `check` de egresos ya permite `aprobado` sin `aprobado_en` cuando el origen es histórico | No hay que agregar marcas a los movimientos. Faltan `migrado` en `servicios` y `categorias_gasto` (ver desvío D-1) |
| Bloqueo de edición | Ya está en las RPC: `guardar_borrador`, `emitir_factura`, `eliminar_borrador` y `anular_factura` rechazan con `FACTURA_HISTORICA`; `aprobar_egreso`, `rechazar_egreso` y `vincular_egreso` rechazan con `EGRESO_HISTORICO`. `authenticated` no escribe movimientos directamente | **No cambia ninguna RPC.** El humo lo verifica sobre los datos migrados |
| Mes cerrado | Trigger `exigir_mes_abierto` (A8). `cerrar_mes` congela `naturaleza_cierre` y `grupo_cierre` desde la categoría. `v_periodos` arma la serie desde el **primer mes con datos** | El script carga los `_cierre` de los egresos de Ene 2025 a Sep 2026 con la misma regla que `cerrar_mes` (categoría → naturaleza y grupo) y después inserta las 21 filas de `periodos` como `cerrado` |
| Bitácora | Solo inserción (D18). `interno.registrar` sin sesión exige `sifi.migracion = 'on'`. Los maestros se registran solos por trigger | Los inserts de maestros dejan su «Crear …» con origen Migración. El script agrega «Migrar histórico» (resumen y hash del archivo), «Decidir egreso migrado (D14)» por cada uno de los 197 y «Cerrar mes» por cada mes migrado |
| Lecturas | Vistas `security_invoker = true` con `where interno.usuario_activo()`; `revoke all … from anon, authenticated; grant select … to authenticated` | `v_cuadre_migracion` y `v_movimientos_origen` |
| Front | `dominio/` puro con textos del prototipo; `servicios/` finos; stores setup; Reportes con pestañas en `/reportes/:tab` y una definición de tabla única para la pantalla y el CSV (`TablaReporte`) | 5.ª pestaña «Cuadre de migración». Los detalles de factura y egreso ya tienen la rama `historico`; hay que corregir el egreso (ver abajo) |
| Pruebas | Vitest para `src/**/*.spec.ts`; humos SQL con `psql` sobre stub + migraciones | Vitest se extiende a `scripts/**/*.spec.ts` (entorno node). Nuevo `humo_migracion.sql`, que carga un **SQL de muestra generado por el propio script** desde datos sintéticos |

### Lo que el front ya hace (verificado en el código) y lo que falta

- **Factura histórica:** `situacionDetalle` ya devuelve la alerta «Registro migrado de QuickBooks: solo lectura.» con el detalle «Para corregirlo, registra el ajuste en un mes abierto.» y **sin acciones**. `textoOrigen('historico')` da «Histórico». CP-10.1.1 queda cubierto; solo falta el test con datos de origen histórico en un mes cerrado.
- **Egreso histórico (hay un defecto):** `situacionEgreso` evalúa `mes_cerrado` **antes** que `origen === 'historico'`. Un egreso histórico de un mes cerrado (casi todos) muestra «Ene 2025 está cerrado: este egreso no se puede aprobar ni rechazar» en vez de «Registro migrado de QuickBooks: solo lectura.», y no cumple HU-10.1 Esc. 1. Además, la alerta histórica tiene `detalle: null` y le falta «se corrige con un ajuste en un mes abierto» (Esc. 2). Hay que poner la rama histórica primero, con el mismo detalle que la factura.
- **Validación de un egreso D14:** `textoValidacion` muestra solo «Aprobado» para un histórico. Para los 197 conviene distinguir «Aprobado en la revisión previa a la migración (D14)». Los rechazados ya muestran «Rechazado · motivo».
- **Contratos:** `v_contratos` ya calcula `sin_fecha_fin`, el listado ya tiene el chip «Sin fecha fin», la columna Notas y el subtítulo «Los contratos migrados traen el fee derivado de QuickBooks, sin fecha fin ni bolsa de horas.». Falta la nota en el **detalle** (`ContratoPanel`) cuando `migrado = true` (CP-10.1.5).
- **Cierre:** `v_periodos` muestra la nota desde `periodos.justificacion` (los fixtures del front ya usan «Migración QuickBooks») y «por» queda vacío porque `cerrado_por` es nulo. Sin cambios.
- **Parámetros:** «Meses migrados cerrados hasta» ya lee `migrado_hasta` (formato `YYYY-MM-01`). Sin cambios.
- **Reportes:** la pestaña «Cuadre de migración» quedó diferida de EP-08. Hoy `/reportes/cuadre` redirige a Resumen y el test lo afirma, así que hay que actualizarlo.
- **Carga masiva (EP-04) no está construida** (`CargaView` es `EnConstruccion`). HU-10.1 Esc. 4 / CP-10.1.4 **no se puede probar de punta a punta en EP-10** (ver «Alcance»).

### Lector de `.xlsx` sin dependencias

`package.json` no tiene SheetJS: A13 lo prevé para EP-04, en el navegador. Para el script **no se agrega ninguna dependencia**. Se escribe un lector propio en `scripts/migracion/xlsx.ts`:
- **ZIP:** se lee el directorio central y se descomprime cada entrada con `node:zlib.inflateRawSync` (método 8) o se copia tal cual (método 0).
- **XML:** `xl/workbook.xml` + `xl/_rels/workbook.xml.rels` (nombre de hoja → archivo), `xl/sharedStrings.xml` (incluye texto enriquecido `<r><t>` y entidades `&amp;`, `&lt;`, `&#…;`) y `xl/worksheets/sheetN.xml`. De cada celda se toman `r`, `t` (`s`, `str`, `inlineStr`, `b`, `n`, `e`) y `<v>`. De las fórmulas se usa el **valor en caché**, que es lo que interesa de Resumen y Rent_*.
- **Fechas:** se pasan de serial de Excel a `YYYY-MM-DD` solo en las columnas de fecha conocidas, con el sistema 1900 (serial 45658 = 2025-01-01). Si `workbook.xml` trae `date1904`, se aborta.

Es un archivo fijo y conocido, se lee una sola vez y en local. Unas 200 líneas propias evitan meter en el repo un paquete grande (el `xlsx` de npm está desactualizado y su versión vigente se publica fuera del registro). Si el equipo prefiere SheetJS, se puede: ver la alternativa en D-3.

---

## Desviación de arquitectura

- **¿Se necesita desviarse? SÍ.** D-1 y D-2 son **estructurales** (cambian el modelo de datos y el mecanismo de carga de A14). **Disparan GATE 1.**

| # | Desvío | Por qué el patrón actual no alcanza | ¿Estructural? |
|---|---|---|---|
| **D-1** | **Migración 009 con cambios de esquema:** (a) tabla nueva `public.migracion_controles` (valores de control del Excel v3); (b) columnas `migrado boolean not null default false` en `servicios` y `categorias_gasto`; (c) funciones `interno.cuadre_migracion()` e `interno.verificar_cuadre()`; (d) vistas `v_cuadre_migracion` y `v_movimientos_origen` | HU-10.2 Esc. 1 exige mostrar **en pantalla** el valor del Excel junto al del sistema. Esos valores tienen que vivir en la base, y escribirlos dentro de la migración 009 ataría el esquema a un archivo concreto. Las columnas `migrado` siguen el precedente de clientes, contratos, proyectos y técnicos: sin ellas, el cuadre de maestros y la reversión no pueden distinguir lo migrado de lo creado en la app | **SÍ**: cambia el modelo de datos (tabla y columnas nuevas) |
| **D-2** | **La carga se aplica con `psql` y la cadena de conexión de Postgres** (rol `postgres`), ejecutando un `.sql` generado en **una sola transacción**. A14 decía «carga con la service role» | supabase-js con la service role hace una petición HTTP por operación: no puede envolver 13,000 filas de 8 tablas, el cierre de 21 meses y el cuadre en una transacción todo-o-nada. Una RPC de carga sería una función expuesta (A14 lo prohíbe) y chocaría con el tiempo máximo de PostgREST. `psql` ya es parte del flujo: así se corren los humos | **SÍ**: cambia el mecanismo de A14 y exige manejar localmente la contraseña de la base |
| D-3 | Lector de `.xlsx` propio (zip + xml), sin dependencias | Ver arriba. **Alternativa:** SheetJS como `devDependency` solo para el script. Sería un desvío de dependencias y no lo recomiendo | NO |
| D-4 | `scripts/` entra en Vitest (`include` + entorno node por archivo) y en el typecheck con un `tsconfig.scripts.json` referenciado. El script corre con `node` y su eliminación nativa de tipos (Node ≥ 22.18; `@types/node` 26 indica Node 26), sin `tsx` ni compilación | Hoy Vitest y `vue-tsc -b` solo miran `src/` y `vite.config.ts` | NO |
| D-5 | La pestaña «Cuadre de migración» **no usa el filtro de periodo**: lo oculta y carga sus datos una sola vez | El cuadre compara totales del histórico completo; un rango de meses no tiene sentido ahí | NO |

**Datos sensibles (regla de operación, no es desvío):** el `.sql` generado, el informe de validación y la plantilla D14 llevan nombres de clientes y proveedores. Se escriben **solo fuera del repositorio**: por defecto en `<carpeta del Excel>/salida-migracion/`. El script **se niega** a escribir dentro del repo y `.gitignore` suma `*.xlsx`, `**/salida-migracion/` y `scripts/migracion/salida/` como segunda defensa. El SQL de muestra del humo se genera con **datos sintéticos**.

---

## Preguntas para Gianmarco (negocio), con la opción recomendada

> El primer paso (chunk A) es correr `validar` sobre el archivo real. Ese informe da los **conteos exactos** de cada caso de abajo. Las preguntas 5 a 9 se confirman con esos números antes de construir el generador (chunk C).

1. **Los 588 egresos de oct–dic 2024** (fuera del rango «ene 2025–oct 2026» de la HU; 6 de ellos son «NOT approved»).
   - **(A) Recomendada: no migrarlos y mostrarlos en el cuadre como «excluidos por rango»**, con su conteo y monto. El control queda así: Excel 6,694 = migrados + 588 excluidos, con diferencia 0. Razones: no hay facturas de 2024, así que esos meses mostrarían solo costos. Además, `v_periodos` arranca en el primer mes con datos: si se cargan, Oct–Dic 2024 también tendrían que cerrarse, porque si no, `cerrar_mes` de cualquier mes posterior falla con `MES_ANTERIOR_ABIERTO`. Y HU-10.1 Esc. 3 habla de Ene 2025. **Efecto:** los «NOT approved» migrados son **191**, no 197. CP-10.2.3 se ajusta a «191 en el listado + 6 excluidos por rango, informados en la observación».
   - (B) Migrarlos y cerrar también Oct–Dic 2024 (24 meses cerrados). Cambia el texto de HU-10.1 Esc. 3 y obliga a decidir los 6 «NOT approved» de 2024.
   - (C) Migrarlos con la fecha movida a enero 2025. **No la recomiendo:** falsea la fecha de pago.
2. **D14: cómo entra la decisión de los 197 «NOT approved»**, y qué significan «José», «josé», «Itusa» y el vacío en «Aprobación (origen)».
   - **Mecanismo, (A) recomendado: un archivo de decisiones aparte, generado por el script.** `migrar plantilla-d14` escribe fuera del repo un CSV con solo esas filas: fila del Excel, fecha, proveedor, subcategoría, monto, descripción y las columnas vacías `decision` (`aprobado`/`rechazado`), `motivo` y `decidido_por`. Quien revisa lo completa. El script exige que estén las 197 (o 191, según la pregunta 1), que fila + fecha + proveedor + monto coincidan con el Excel (detecta si alguien editó la fuente) y que cada rechazo tenga un motivo de 5 o más caracteres. Si falta una decisión, **no genera nada**. La fuente queda intacta, así el hash del archivo de control no cambia, y el revisor ve 197 filas en vez de 6,694.
   - (B) Una columna nueva «Decisión D14» en una copia del Excel. Funciona, pero cambia la fuente y obliga a filtrar.
   - (C) Todos rechazados o (D) todos aprobados. Es rápido, pero contradice el espíritu de D14 («se revisan»). Solo se justifica si negocio lo confirma por escrito, y el plan lo soporta con `--d14-todos=rechazado|aprobado`, que deja el motivo fijo «Decisión en bloque (D14)».
   - **Significado de los otros valores, recomendado:** «approved», «Approved», «José», «josé», «Itusa» y el vacío se cargan como **aprobados**, porque son pagos ya hechos y registrados en QuickBooks. «José» e «Itusa» parecen el nombre de quien aprobó y el vacío, que no hubo flujo de aprobación. El texto original se guarda tal cual en `qbo_aprobacion` y el cuadre muestra el conteo y el monto por cada valor original. **Hay que confirmarlo:** son unos 1,160 egresos (644 + 7 + 1 + 508), y si alguno no debía contar, cambia el resultado histórico.
3. **Las 9 filas sin naturaleza (y las 9 sin validación).**
   - **(A) Recomendada:** el informe de `validar` las lista (fila, fecha, monto, categoría y subcategoría).
     - Si son filas vacías o de totales (sin fecha o sin monto), se ignoran y se informan como «filas no movimiento» en el cuadre.
     - Si son egresos reales sin subcategoría válida, **bloquean la generación** hasta que negocio les asigne una subcategoría existente en el archivo de correcciones (`correcciones.csv`: hoja, fila, campo, valor nuevo y motivo; cada corrección queda en la bitácora de la migración).
   - (B) Cargarlas en una subcategoría comodín «Sin clasificar» (general). **No la recomiendo:** crea una categoría que no existe en el negocio.
4. **¿Se cierran los meses hasta Sep 2026 y Oct 2026 queda abierto? ¿Los registros migrados de octubre son editables?**
   - **(A) Recomendada (es lo que dice la HU):** se cierran de Ene 2025 a Sep 2026 (21 meses) y `migrado_hasta = 2026-09-01`. Oct 2026 queda **abierto**, pero sus registros migrados son **históricos y de solo lectura**, igual que los demás (las RPC ya lo garantizan). Octubre se completa registrando en el sistema lo que falta y se cierra con `cerrar_mes` como cualquier mes. Esa operación congela también los `_cierre` de sus egresos históricos.
     - **Consecuencia:** los costos directos históricos de octubre sin vínculo aparecerán como **observaciones** del cierre de octubre (no bloquean). Exigen justificación y no se pueden vincular, porque `vincular_egreso` rechaza los históricos.
     - **Riesgo de duplicados:** la unicidad de `facturas.num` impide registrar de nuevo una factura de QuickBooks ya migrada. Con los egresos, el aviso de duplicado probable (±3 días) lo cubre solo como advertencia.
   - (B) No migrar octubre y registrarlo entero en el sistema. Rompe el control «1,189 facturas» y deja fuera datos reales.
   - (C) Migrar octubre como origen `sistema` (editable). Mezcla orígenes y el cuadre deja de separar lo migrado. **No la recomiendo.**
5. **Facturas con líneas de referencias distintas.** En la base, la referencia (contrato o proyecto) y con ella el segmento son **de la factura**; en el Excel están **por línea** (1,545 líneas con referencia).
   - **Recomendado:**
     - Si todas las líneas con referencia comparten la misma, esa es la de la factura (las líneas sin referencia la heredan; se informa como advertencia).
     - Si hay **dos o más referencias distintas**, se usa la de mayor subtotal y el cuadre informa la diferencia de «Facturado por segmento» como control **informativo**.
   - Cliente y fecha distintos dentro de una misma factura son **error** y bloquean.
6. **Líneas que la base no acepta tal cual:** `cantidad > 0`, `precio >= 0`, `numeric(10,2)` y `numeric(12,2)`. Además, el subtotal se calcula como `round(cantidad × precio, 2)`.
   - **Recomendado:**
     - **Cantidad o precio con más de 2 decimales**, o que `round(cantidad × precio, 2)` no dé el subtotal del Excel: se carga `cantidad = 1` y `precio = subtotal`, y se agrega a la descripción `[QB: 3 × 33.3333]`. Así el monto facturado cuadra al centavo.
     - **Subtotal negativo** (descuento o crédito): **se carga tal cual** (D30). La 009 admite `precio < 0` solo en facturas `origen = 'historico'` (29 líneas, −8,502.48). **Cantidad ≤ 0**: no cabe en el esquema; bloquea y se decide línea por línea en `correcciones.csv`.
7. **Subcategorías con el mismo nombre en dos categorías.** La base exige `categorias_gasto.subcategoria` **único global**, y la fuente tiene ~200 pares Categoría|Subcategoría. Por ejemplo, «Otros» aparece bajo Gastos Financieros y probablemente bajo otras.
   - **Recomendado:** renombrar solo las repetidas a «Subcategoría (Categoría)», por ejemplo «Otros (Gastos Financieros)». Se aplica en la transformación y queda en el informe. No se toca el esquema.
   - La alternativa es `unique (categoria, subcategoria)`, un GATE 1 aparte que toca EP-02 y EP-06.
8. **Proyectos con fin anterior al inicio** (aparece al menos uno en las primeras filas; el `check` de la base lo rechaza) **o sin inicio.**
   - **Resuelto (D34):** los proyectos con fin < inicio (30) se migran **con las fechas tal cual**; la 009 reemplaza `proyectos_check` por `proyectos_fin_check` (`fin is null or fin >= inicio or migrado`). No se modifica ninguna fecha. Si falta el inicio, se usa la fecha de su primera factura y, si no tiene facturas, la fecha de su primer egreso. Todo se informa y queda en la bitácora de la migración.
9. **El ambiente remoto, ¿tiene datos de prueba?**
   - El script **aborta si ya hay datos que chocan**: códigos `CTR-001…045`, proyectos `PRY-####` con el mismo id, números de factura existentes, periodos ya cerrados en el rango o `migrado_hasta` ya fijado.
   - **Recomendado:** migrar sobre una producción **sin movimientos** (antes de salir en vivo). Los maestros creados a mano que coincidan (mismo código de servicio, misma subcategoría o mismo nombre de cliente) **se reutilizan**, y el informe muestra las diferencias.
   - Hay que confirmar si staging y producción tienen datos de prueba y si se pueden limpiar.

Preguntas menores (el plan toma una opción; avísame si no estás de acuerdo):
- **Personal, «% cargas y beneficios»:** si el valor es ≤ 1 se toma como fracción y se multiplica por 100; si es mayor, como porcentaje. Hoy todas las filas vistas traen 0.
- **Contratos con un inicio posterior a sus primeras facturas recurrentes:** se mantiene el inicio del Excel y se informa como advertencia. No cambia cifras, porque los migrados no tienen bolsa de horas.
- **«Fecha de corte de los datos»** (serial 46325 = 2026-10-30) va como control informativo, no a `parametros`.

---

## GATE 1 · Decisiones de Gianmarco

Resueltas el 2026-12-07 (todas las opciones recomendadas). Registradas como D22 a D34 en `00-onepage.md`, `03-modelo-datos.md` y `README.md`.

1. **D-1 aprobado (D22):** migración 009 con `migracion_controles`, `migrado` en `servicios` y `categorias_gasto`, funciones y vistas del cuadre.
2. **D-2 aprobado (D23):** carga por `psql` en una sola transacción, con la verificación de cuadre antes del `commit`.
3. **Pregunta 1 (D24):** los 588 egresos de oct–dic 2024 **no se migran** (excluidos por rango); los «NOT approved» migrados son 191.
4. **Pregunta 2 (D25 y D26):** D14 por CSV de decisiones de los 191 «NOT approved»; «José», «josé», «Itusa» y el vacío se migran como **aprobados**, con el texto original en `qbo_aprobacion`.
5. **Pregunta 3 (D27):** las 9 filas sin naturaleza se ignoran si son vacías o de totales y bloquean si son reales.
6. **Pregunta 4 (D28):** cierre de Ene 2025 a Sep 2026; Oct 2026 abierto con lo migrado en solo lectura.

**Reglas de datos (2026-12-07).** Decididas por Gianmarco al revisar el archivo real; registradas como D29 a D34. Modifican la 009 (D30 y D34) y el script de transformación.

7. **D29:** `IN:NSu:LA` e `IN:NSu:LI` **no se fusionan** con `IN:NS`: se migran como servicios propios `IN:NU:LA` e `IN:NU:LI` (el check exige `^[A-Z]{2}:[A-Z]{2}:(LA|LI|HW)$`), con el nombre del Excel y en `notas` «Código en QuickBooks: IN:NSu:LA» (o LI).
8. **D30:** se aceptan líneas con precio negativo (descuentos de QuickBooks; 29 líneas, −8,502.48) **solo en facturas `origen = 'historico'`**. La 009 reemplaza el check `factura_lineas_precio_check` por el trigger `factura_lineas_validar_precio`. La app sigue exigiendo precio ≥ 0.
9. **D31:** los dos clientes que solo difieren en la puntuación se unifican en el que tiene facturas; el otro nombre queda como alias.
10. **D32:** los 14 egresos sin proveedor ($13,891.77) se cargan con proveedor «Sin proveedor».
11. **D33:** en las 72 facturas con líneas de contrato y de proyecto mezcladas, la referencia es la de la línea de mayor subtotal (empate: la primera línea). Los controles `facturado_<segmento>` son informativos.
12. **D34:** los 30 proyectos con fin anterior al inicio se migran con las fechas tal cual. La 009 reemplaza `proyectos_check` por `proyectos_fin_check` = `fin is null or fin >= inicio or migrado`.

Las preguntas 5 a 9 siguen sujetas a lo que muestre `validar` sobre el archivo real; las reglas D29 a D34 ya resuelven los casos 5, 6 y 8.

---

## Alcance frente a otras épicas

| Tema | Épica dueña | Qué entra en EP-10 | Qué NO entra |
|---|---|---|---|
| Recargar el archivo real = 0 contabilizables (HU-10.1 Esc. 4, CP-10.1.4) | EP-04 (HU-04.2 Esc. 4) | Que la base lo garantice: `facturas.num` único y meses cerrados (humo: insertar una factura con un número migrado o en un mes cerrado falla) | El asistente de carga y el mensaje «0 filas contabilizables». CP-10.1.4 **se ejecuta cuando exista EP-04** |
| Horas y tickets históricos | EP-03 | Nada: la hoja Horas_Tickets está **vacía en la fuente** | Tickets migrados (no hay) |
| Unificar clientes parecidos de la fuente | EP-05 | El informe lista los parecidos con el algoritmo del front (`sonParecidos`) como advertencia | Unificarlos (se hace después en Clientes, sin tocar el histórico, H1) |
| Respaldos | DevOps (A17) | El runbook exige un respaldo verificado antes de cargar | Crear el workflow `respaldo.yml` si aún no existe |

---

## Diseño — Migración 009 `supabase/migrations/20261206200000_migracion.sql`

Va en `begin … commit`, con la cabecera de siempre: reversible SÍ; destructiva NO; dependencias 001 a 008; GATE 1 D-1.

1. **Columnas:** `alter table public.servicios add column migrado boolean not null default false;` y lo mismo en `public.categorias_gasto`. Los grants de tabla existentes las cubren, igual que `contratos.migrado` (ver el hallazgo H-M3).
2. **Tabla `public.migracion_controles`:**
   - Columnas: `clave text primary key`, `orden smallint not null`, `grupo text not null check (grupo in ('facturas','egresos','maestros','cierre','fuente'))`, `descripcion text not null`, `tipo text not null check (tipo in ('conteo','monto'))`, `valor_fuente numeric(14,2) not null`, `bloqueante boolean not null default true`, `nota text`, `cargado_en timestamptz not null default now()`.
   - RLS activado, con la política de lectura `interno.usuario_activo()`. `revoke all` a `anon` y `authenticated`, y `grant select` a `authenticated`. **Nadie escribe por la API:** solo el script, como dueño.
3. **`interno.cuadre_migracion()`** `returns table (orden, grupo, clave, descripcion, tipo, valor_fuente, valor_sistema, diferencia, estado, bloqueante, nota)`.
   - `language sql stable`, `security invoker`, `set search_path = ''`.
   - Une `migracion_controles` con un `case clave when … then (subconsulta)` que calcula el valor del sistema.
   - `diferencia = valor_sistema − valor_fuente`.
   - `estado`: `'informativo'` si no es bloqueante, `'cuadra'` si la diferencia es 0 y `'diferencia'` si no.
   - No filtra por usuario: así la usa también `verificar_cuadre` desde `psql`.
   - `grant execute` a `authenticated` (solo lee, como H-F2).
4. **`interno.verificar_cuadre()` `returns void`:** si hay algún control bloqueante con estado `'diferencia'`, lanza `CUADRE_FALLIDO` (`P0001`), con `detail` = claves separadas por coma. `revoke all` a `public`, `anon` y `authenticated`. La llama el SQL generado **antes del `commit`**: si no cuadra, **no queda nada cargado**.
5. **`public.v_cuadre_migracion`** (`security_invoker`): `select * from interno.cuadre_migracion() where interno.usuario_activo()`. Si la migración no se ejecutó, devuelve 0 filas.
6. **`public.v_movimientos_origen`** (`security_invoker`, `where interno.usuario_activo()`). Una fila por origen: `historico`, `sistema` y cada lote (`L-###`, con su estado).
   - Columnas: `origen`, `lote_id`, `lote_codigo`, `facturas_n` (todas), `facturas_emitidas_n`, `facturado_emitido` (Σ subtotal de las emitidas), `egresos_n`, `egresos_aprobado_monto`, `egresos_rechazado_n`.
   - Agrupa `facturas` y `egresos` por `(origen, lote_id)` con `full join`.
7. **Claves del cuadre** (el script calcula `valor_fuente` desde las **filas crudas** del Excel, no desde lo transformado, para detectar pérdidas en la transformación):

| Clave | Fuente (Excel v3) | Sistema | Bloqueante |
|---|---|---|---|
| `facturas_n` | N° de factura distintos (1,189) | facturas `historico` | sí |
| `lineas_n` | filas con N° de factura (3,404) | líneas de facturas `historico` | sí |
| `facturado_total` | Σ Subtotal (1,673,913.02) | Σ `subtotal` de las líneas de facturas `historico` emitidas | sí |
| `facturado_2025`, `facturado_2026` | Σ Subtotal por año | ídem por `facturas.mes` | sí |
| `facturado_recurrente` / `_proyecto` / `_a_demanda` | Σ por la columna Segmento | Σ por `facturas.segmento` | **no** (pregunta 5) |
| `egresos_fuente_n`, `egresos_fuente_monto` | todas las filas de Costos (6,694; 1,614,649.84) | — (solo referencia) | no |
| `egresos_excluidos_n`, `_monto` | filas de oct–dic 2024 (588), según la pregunta 1 | — | no |
| `egresos_n`, `egresos_monto` | fuente − excluidos − filas no movimiento | egresos `historico` (Σ `monto` con signo) | sí |
| `egresos_aprobado_monto` | fuente − excluidos − rechazados D14 | Σ aprobados `historico` | sí |
| `not_approved_n` | filas «NOT approved» en rango | `historico` con `qbo_aprobacion` = «NOT approved» (sin distinguir mayúsculas) | sí |
| `not_approved_rechazado_n`, `_monto` | según el archivo D14 | `historico` rechazados | sí |
| `egresos_pendientes_historicos` | 0 | `historico` con estado `pendiente` | sí (D14) |
| `egresos_cierre_nulo` (H-R1) | 0 | egresos de meses `cerrado` con `naturaleza_cierre` nulo | sí |
| `meses_cerrados` | 21 | `periodos` cerrados entre 2025-01 y `migrado_hasta` | sí |
| `clientes_n`, `contratos_n`, `proyectos_n`, `servicios_n`, `categorias_n`, `tecnicos_n` | filas de cada maestro | filas con `migrado = true` | sí |
| `aprobacion_<valor>_n` (approved, José, vacío, …) | conteo por valor original | conteo por `qbo_aprobacion` | no |
| `resumen_ingresos_2026_01_10` | celda en caché de la hoja Resumen (periodo guardado en el archivo) | Σ `ingresos` de `v_resultado_mes` en ese rango | no |
| `fecha_corte` | Parámetros (2026-10-30, como número AAAAMMDD) | — | no |

8. **Permisos:** `revoke all on v_cuadre_migracion, v_movimientos_origen from anon, authenticated; grant select … to authenticated`.
9. **No cambian:** RPC ni vistas existentes. Sí cambian dos checks (D30 y D34): `factura_lineas_precio_check` pasa al trigger `factura_lineas_validar_precio` (precio negativo solo en facturas `historico`) y `proyectos_check` pasa a `proyectos_fin_check` (`fin is null or fin >= inicio or migrado`). El rollback los restaura y falla si hay datos que los violan (correr antes `scripts/migracion/revertir.sql`).

**El cierre de los meses migrados no va en la 009.** Son datos y los carga el script en su transacción, después de los movimientos y de los `_cierre`. Ver «Orden de carga» en 03-modelo-datos.

### Rollback `supabase/rollback/20261206200000_migracion.down.sql`
Quita las vistas, las funciones y la tabla `migracion_controles`, y luego `alter table … drop column migrado` en `servicios` y `categorias_gasto`. **Es destructivo para las marcas** (los valores de control y el `migrado` de esos dos maestros). Si hay datos migrados, se corre **antes** `scripts/migracion/revertir.sql`, o se acepta perder las marcas. No toca facturas, egresos, periodos ni la bitácora.

---

## Diseño — Script `scripts/migracion/`

**CLI:** `node scripts/migracion/migrar.ts <comando> --excel <ruta> [--salida <dir>] [--d14 <csv>] [--correcciones <csv>] [--cerrar-hasta 2026-09]`. La ruta del Excel también puede venir de `SIFI_MIGRACION_EXCEL`. Se agrega `"migracion": "node scripts/migracion/migrar.ts"` a `package.json`.

| Comando | Qué hace | Toca la base |
|---|---|---|
| `validar` | Lee, valida y escribe `informe-validacion.md` y `.json` en la salida: conteos, errores y advertencias por hoja y fila, parecidos de clientes, subcategorías repetidas, casos de las preguntas 1 a 9 y los controles de la fuente. Sale con código 1 si hay errores | No |
| `plantilla-d14` | Escribe `revision-d14.csv` con las filas «NOT approved» en rango | No |
| `generar` | Exige 0 errores, la decisión D14 completa y las correcciones aplicables. Escribe `carga-AAAAMMDD-HHMM.sql` (termina en `commit`) y `ensayo-….sql` (idéntico, pero termina en `rollback`), más el `sha256` del Excel | No |
| `generar-muestra` | Genera `supabase/tests/fixtures/migracion_muestra.sql` desde los **datos sintéticos** de `__tests__/fixtures/` (sin datos reales). Es el único comando que escribe dentro del repo | No |

El SQL se aplica **a mano**: `psql "$SIFI_DB_URL" -v ON_ERROR_STOP=1 -f <archivo>`. La conexión es directa o por el *session pooler*, nunca por el *transaction pooler*. `SIFI_DB_URL` vive en el entorno y nunca en el repo.

**Módulos** (TS sin Vue ni Supabase; solo `node:fs`, `node:zlib`, `node:crypto` y `node:path`):
- `xlsx.ts`: lector zip + xml (ver arriba). Devuelve `Map<hoja, celdas[][]>`.
- `fuente.ts`: encabezados en la **fila 3** y datos desde la 4. **Valida que estén los encabezados esperados** de cada hoja (si cambia el archivo, aborta con el nombre de la columna que falta). Recorta espacios, ignora las filas vacías y conserva el número de fila del Excel en cada registro.
- `normalizar.ts`: `normalizarBD()` replica `interno.normalizar` (minúsculas, sin tildes, espacios colapsados; **no** quita signos) para predecir los choques de unicidad. Importa `sonParecidos` de `src/dominio/texto.ts` por ruta relativa con `.ts` (ese archivo no tiene alias `@`) para las advertencias de parecidos.
- `mapeos.ts`: Segmento (Recurrente (anual) / Proyecto / A demanda; equivalencias de R/P de la HU); tipo de cliente; naturaleza y grupo (`Directo` → `directo`, `Hardware y materiales` → `hardware_materiales`…); rol de Personal (`Planilla` → `planilla`, el resto → `subcontratado`); aprobación (pregunta 2); `PRY-n` → id `n − 1000` (exige n > 1000); `CTR-nnn` → id `nnn`.
- `validar.ts`: reglas con código y hoja:fila. **Errores:**
  - Encabezado faltante.
  - Número de factura no entero o repetido entre facturas distintas.
  - Línea repetida en una factura.
  - Cliente o fecha distintos dentro de una factura.
  - Cliente, servicio, contrato o proyecto inexistente.
  - Código de servicio fuera de `^[A-Z]{2}:[A-Z]{2}:(LA|LI|HW)$` o con una línea que no está en `lineas_servicio` (MI, BI, NC, IN, CI, AD).
  - Monto 0 o vacío.
  - Subcategoría inexistente para su categoría.
  - Directo sin grupo.
  - Choque de `nombre_norm` entre clientes.
  - Referencia de otro cliente.
  - Egreso vinculado a una línea que no existe o con línea y referencia contradictorias.

  **Advertencias:**
  - Los casos de las preguntas 5 a 8.
  - Clientes parecidos.
  - Egresos generales o no operativos con vínculo (se cargan tal cual: el esquema lo permite y es dato de la fuente).
  - Contratos con facturas anteriores a su inicio.
- `decisiones.ts`: lee y escribe `revision-d14.csv` y `correcciones.csv` (CSV con comillas, UTF-8). Comprueba la identidad de cada fila (fila + fecha + proveedor + monto).
- `transformar.ts`: arma los registros de destino aplicando los mapeos, las decisiones y las correcciones.
  - **Facturas:** `estado = 'emitida'`, `origen = 'historico'`, `emitida_en` = fecha a las 12:00 de Nueva York, `desde`/`hasta` = mín/máx de inicio y fin de servicio de sus líneas.
  - **Egresos:**
    - Monto: si es negativo, `devolucion = true`.
    - Vínculo: línea si hay «ID línea factura»; si no, cliente + contrato o proyecto.
    - Estado: según la pregunta 2. Los rechazados llevan `motivo_rechazo` del CSV.
    - Campos `qbo_*`, `metodo_pago`, `cliente_origen` y `observacion` desde las columnas «(origen)».
    - `naturaleza_cierre` y `grupo_cierre` = los de su categoría si el mes es ≤ `--cerrar-hasta`.
  - **Orden estable:** los egresos se ordenan por fecha y fila, para que los códigos `E-00001…` sean reproducibles.
- `controles.ts`: los valores de la fuente de la tabla de claves, calculados desde las **filas crudas**. Los montos se suman en centavos enteros.
- `sql.ts`: genera el SQL.
  - **Escapado:** literales con `'` duplicada (`standard_conforming_strings` on); nada se interpola sin escapar. Es lo único que se prueba contra inyección.
  - **Inserts:** en bloques de 500 filas.
  - **Claves:** contratos y proyectos con `overriding system value` y luego `setval` de su secuencia. Los demás ids se resuelven por subconsulta: cliente por `nombre_norm`, subcategoría por nombre y línea por `(factura num, n)`.
- `reporte.ts`: el informe en markdown. Es local y sí puede llevar nombres, porque vive fuera del repo.
- `revertir.sql` (estático, sin datos): reversión de los **datos** migrados, ver abajo.

**Estructura del SQL generado** (una sola transacción):
```
\set ON_ERROR_STOP on
begin;
set local sifi.migracion = 'on';
-- 0. Comprobaciones previas: aborta con YA_MIGRADO si parametros.migrado_hasta no es nulo o si existe
--    algún registro origen 'historico'; con PERIODO_CERRADO_EN_RANGO si hay un periodo cerrado entre
--    2025-01 y --cerrar-hasta; con CHOQUE_DE_IDS si un id de contrato o proyecto o un num de factura ya existe.
-- 1. servicios (on conflict do nothing + comparación informada en el informe) · 2. categorias_gasto
-- 3. clientes · 4. tecnicos · 5. contratos (overriding + setval) · 6. proyectos (overriding + setval)
-- 7. facturas + factura_lineas · 8. egresos (con los _cierre de los meses que se cerrarán)
-- 9. migracion_controles (valores de la fuente)
-- 10. bitácora: 'Migrar histórico' (conteos, sha256, archivo sin la ruta) y 'Decidir egreso migrado (D14)' ×N
-- 11. parametros.migrado_hasta = 'AAAA-MM-01' (deja su bitácora de parámetros)
-- 12. periodos 2025-01..cerrar-hasta en orden ascendente, 'cerrado', cerrado_en = now(), cerrado_por null,
--     justificacion 'Migración QuickBooks (EP-10)' + bitácora 'Cerrar mes' por mes
-- 13. select interno.verificar_cuadre();   -- CUADRE_FALLIDO ⇒ rollback de todo
-- 14. select * from interno.cuadre_migracion() order by orden;   -- queda en la salida de psql
commit;   -- en ensayo-*.sql: rollback;
```

**Idempotencia:** el paso 0 hace que repetir la carga aborte sin escribir nada. Una carga a medias no puede existir, porque es una sola transacción.

**Reversión de datos `revertir.sql`:**
- Se ejecuta con `psql` y `sifi.migracion = 'on'`, en una transacción, en este orden:
  1. Borra `periodos` entre 2025-01 y `migrado_hasta`.
  2. Pone `migrado_hasta` en nulo.
  3. Borra los egresos `historico`.
  4. Borra las facturas `historico` (las líneas caen en cascada).
  5. Borra los maestros con `migrado = true` (proyectos, contratos, técnicos, clientes y sus alias, categorías y servicios).
  6. Borra `migracion_controles`.
  7. Deja la bitácora «Revertir migración».
- **La bitácora de la carga no se borra (D18):** queda como rastro, junto con las entradas «Eliminar …» de los maestros.
- **Si algo de la app ya depende de lo migrado** (por ejemplo, un egreso vinculado a una línea histórica o una factura de un cliente migrado), la FK `restrict` aborta todo y no se pierde nada.
- **Si Oct 2026 ya se cerró desde la app**, falla con `MES_CERRADO`: primero hay que reabrirlo.
- La reversión **preferida en producción es restaurar el respaldo**: la carga se hace antes de salir en vivo, así que no se pierde actividad.

---

## Cómo se prueba el cuadre contra la fuente

1. **Controles calculados desde las filas crudas** del Excel (no desde lo transformado), guardados en `migracion_controles` y comparados en la base con `interno.cuadre_migracion()`. Toda exclusión es un control explícito (excluidos por rango y filas no movimiento), así que la igualdad es `fuente = migrados + excluidos`, al centavo.
2. **Verificación dentro de la transacción:** `interno.verificar_cuadre()` antes del `commit`. Si un control bloqueante no da 0, la carga entera se deshace (`CUADRE_FALLIDO`).
3. **Contraste con las hojas calculadas del Excel**, como controles informativos: los ingresos de la hoja Resumen para el periodo guardado en el archivo (2026, meses 1 a 10) frente a `v_resultado_mes`. Si se quiere más, los ingresos por código de Rent_Servicios frente a `v_reporte_servicios_mes` en el mismo rango. No bloquean, porque esas hojas aplican su propio criterio a los «NOT approved» y prorratean costos.
4. **Muestreo manual:** `validar` elige 10 facturas y 10 egresos al azar, con semilla fija, y los lista en el informe para compararlos en la pantalla después de cargar: total, líneas, estado, vínculo y origen.
5. **Trazabilidad:** el `sha256` del archivo queda en la bitácora «Migrar histórico» y en la nota del control `facturas_n`. Si alguien vuelve a correr la validación con otro archivo, se nota.

---

## Cómo se aplica en remoto de forma segura (runbook en `scripts/migracion/README.md`)

1. **Local:**
   1. `npm run migracion -- validar --excel …` y revisar el informe.
   2. `plantilla-d14`. Negocio completa `revision-d14.csv` y, si hace falta, `correcciones.csv`.
   3. `validar` de nuevo hasta llegar a 0 errores.
2. **Base local:** stub + 001…009 + `humo_migracion.sql` en verde. Luego `generar` y aplicar `carga-….sql` a una base local limpia (stub + 001…009) para ver el cuadre en 0.
3. **Staging:**
   1. Aplicar la 009 (`supabase db push`) y correr los humos.
   2. Restaurar en staging un volcado de producción, para que el ensayo choque con lo mismo que encontrará en producción.
   3. Aplicar `ensayo-….sql`: debe terminar con el cuadre impreso y `ROLLBACK`.
   4. Aplicar `carga-….sql`.
   5. Revisar en la app los CP-10.1.1 a CP-10.1.3, CP-10.1.5 y CP-10.2.1 a CP-10.2.3.
4. **Producción:**
   1. **Respaldo manual verificado** (`pg_dump -Fc` y una restauración de prueba en staging; riesgo crítico de 02-arquitectura).
   2. Aplicar la 009.
   3. Aplicar `ensayo-….sql`: verde y sin escribir nada.
   4. Aplicar `carga-….sql`.
   5. Abrir Reportes → «Cuadre de migración» y guardar el CSV del cuadre como evidencia.
5. **Después:** borrar o cifrar los `.sql` y los informes generados (tienen datos de clientes). Si hay que deshacer, restaurar el respaldo (lo preferido) o usar `revertir.sql`.

---

## Contrato front ↔ BD (para que los chunks avancen en paralelo)

```ts
// servicios/migracion.ts
export interface FilaCuadre { orden: number; grupo: 'facturas'|'egresos'|'maestros'|'cierre'|'fuente'; clave: string; descripcion: string;
  tipo: 'conteo'|'monto'; valor_fuente: number; valor_sistema: number | null; diferencia: number | null;
  estado: 'cuadra'|'diferencia'|'informativo'; bloqueante: boolean; nota: string | null }
export interface FilaOrigen { origen: 'historico'|'sistema'|'carga'; lote_id: number | null; lote_codigo: string | null;
  facturas_n: number; facturas_emitidas_n: number; facturado_emitido: number; egresos_n: number;
  egresos_aprobado_monto: number; egresos_rechazado_n: number }
// «NOT approved»: v_egresos_listado con origen = 'historico' y qbo_aprobacion ilike 'not approved'
// (columnas ya existentes: codigo, fecha, proveedor, categoria, subcategoria, monto, estado, motivo_rechazo).
```

---

## Archivos a crear/modificar

### Chunk A — Lector y validador del Excel (independiente)
- `scripts/migracion/xlsx.ts` — crear — lector zip + xml (directorio central, `inflateRawSync`, sharedStrings con texto enriquecido y entidades, celdas `s`/`str`/`inlineStr`/`n`/`b`/`e`, valores en caché de las fórmulas, `date1904` → aborta).
- `scripts/migracion/fuente.ts` — crear — hojas → registros tipados con su número de fila; validación de encabezados (fila 3).
- `scripts/migracion/normalizar.ts` — crear — `normalizarBD` y fechas de serial.
- `scripts/migracion/mapeos.ts` — crear — catálogos y equivalencias.
- `scripts/migracion/validar.ts` — crear — reglas con código, hoja y fila (errores y advertencias).
- `scripts/migracion/controles.ts` — crear — valores de control de la fuente.
- `scripts/migracion/decisiones.ts` — crear — plantilla D14, lectura de D14 y de correcciones, comprobación de identidad de fila.
- `scripts/migracion/reporte.ts` — crear — informe `.md` y `.json`.
- `scripts/migracion/migrar.ts` — crear — CLI (`validar`, `plantilla-d14`; `generar` y `generar-muestra` se conectan en C), resolución y protección de la ruta de salida.
- `scripts/migracion/__tests__/apoyo/zip.ts` — crear — escritor mínimo de zip para armar `.xlsx` sintéticos en memoria (método 0 y 8).
- `scripts/migracion/__tests__/fixtures/datos-sinteticos.ts` — crear — libro sintético (todas las hojas, unas 20 facturas y 40 egresos, casos borde) **sin datos reales**.
- `scripts/migracion/__tests__/xlsx.spec.ts`, `fuente.spec.ts`, `validar.spec.ts`, `decisiones.spec.ts`, `controles.spec.ts` — crear — con `// @vitest-environment node`.
- `vite.config.ts` — modificar — `test.include` suma `'scripts/**/*.spec.ts'`.
- `tsconfig.scripts.json` — crear — `include: ["scripts/**/*.ts"]`, `types: ["node"]`, `allowImportingTsExtensions`, `noEmit`, `strict`. `tsconfig.json` — modificar — lo referencia.
- `package.json` — modificar — script `migracion`. **Sin dependencias nuevas.**
- `.gitignore` — modificar — `*.xlsx`, `**/salida-migracion/`, `scripts/migracion/salida/`.

### Chunk B — Base de datos 009 y documentación (independiente)
- `supabase/migrations/20261206200000_migracion.sql` — crear — según «Diseño — Migración 009».
- `supabase/rollback/20261206200000_migracion.down.sql` — crear.
- `documentacion/03-modelo-datos.md` — modificar:
  - Entregable 009 en la cabecera.
  - Sección «Migración 009 · Migración del histórico (EP-10)» (SQL, reversible, destructiva, dependencias y GATE 1).
  - Tabla de vistas.
  - En «Orden de carga»: paso 0 (comprobaciones previas), `migracion_controles`, verificación del cuadre y reversión.
  - Hallazgos H-M1 a H-M3.
  - Las decisiones D22 y siguientes.
- `documentacion/02-arquitectura.md` — modificar — A14: la carga es por `psql` en una transacción (D-2) y `v_cuadre_migracion` sale de `migracion_controles`.
- `documentacion/00-onepage.md` — modificar — decisiones D22 y siguientes al cerrar el GATE 1.
- `documentacion/historias/EP-10-migracion.md` — modificar (solo si se elige la opción A de la pregunta 1) — CP-10.2.3 con 191 + 6 excluidos.

### Chunk C — Generador SQL y reversión (depende de A y del contrato de B)
- `scripts/migracion/transformar.ts` — crear — registros de destino (mapeos, decisiones, correcciones, `_cierre`, orden estable).
- `scripts/migracion/sql.ts` — crear — escapado, bloques de 500, `overriding system value` + `setval`, pasos 0 a 14, variante ensayo.
- `scripts/migracion/revertir.sql` — crear — reversión de datos.
- `scripts/migracion/migrar.ts` — modificar — comandos `generar` y `generar-muestra`.
- `scripts/migracion/README.md` — crear — runbook (pasos de arriba, variables `SIFI_MIGRACION_EXCEL` y `SIFI_DB_URL`, qué no subir nunca).
- `supabase/tests/fixtures/migracion_muestra.sql` — crear (generado desde los datos sintéticos y versionado).
- `scripts/migracion/__tests__/transformar.spec.ts`, `sql.spec.ts` — crear.

### Chunk D — Humo SQL (depende de B y de C)
- `supabase/tests/humo_migracion.sql` — crear — sobre stub + 001…009. Carga la muestra con `\i supabase/tests/fixtures/migracion_muestra.sql` y ejecuta los casos de abajo. Trae una copia del paso 0 para probar `YA_MIGRADO` y corre `scripts/migracion/revertir.sql` con `\i` para el caso de reversión.

### Chunk E — Front (solo depende del contrato de B; puede ir en paralelo con C y D)
- `src/dominio/egreso.ts` — modificar:
  - `situacionEgreso`: la rama `historico` va **antes** que `mes_cerrado`, con `detalle: 'Para corregirlo, registra el ajuste en un mes abierto.'`.
  - `textoValidacion`: si es histórico, aprobado y `qbo_aprobacion` es «NOT approved» (sin distinguir mayúsculas) → `'Aprobado en la revisión previa a la migración (D14)'`.
- `src/dominio/__tests__/egreso.spec.ts` (o el que exista) — modificar — casos nuevos de las dos funciones.
- `src/dominio/contrato.ts` — modificar — `NOTA_CONTRATO_MIGRADO = 'Contrato migrado: el fee se derivó de la facturación recurrente de QuickBooks, sin fecha fin ni bolsa de horas.'`.
- `src/views/maestros/contratos/ContratoPanel.vue` — modificar — `itu-note` informativa con esa nota si `contratoActual.migrado`.
- `src/dominio/reportes/periodo.ts` — modificar — `PESTANAS` suma `['cuadre', 'Cuadre de migración']` (al final) y agrega `usaPeriodo(pestana)`: falso para `cuadre`.
- `src/dominio/reportes/cuadre.ts` — crear — `tablaControles(filas)`, con las columnas Control, Excel v3, Sistema, Diferencia y Estado (conteos sin decimales, montos con `formatoMoneda`; Estado: «Cuadra», «Diferencia» o «Informativo»), agrupada por `grupo` y en `orden`. También:
  - `tablaOrigenes(filas)`: «Histórico», «Sistema» o `L-###`, más una fila de total.
  - `tablaNotApproved(filas)`: ID, Fecha, Proveedor, Subcategoría, Monto y Estado decidido, con totales de todo, aprobado y rechazado.
  - `notaNotApproved(n, excluidos)`: «Los rechazados no suman al resultado.» y, si aplica, «6 egresos «NOT approved» de oct–dic 2024 quedaron fuera por rango.».
  - `resumenCuadre(filas)`: «Todos los controles cuadran» o «N controles con diferencia».
  - `vacioCuadre`: «La migración del histórico aún no se ejecutó.».
- `src/dominio/reportes/pestanas.ts` — modificar — `DatosReporte` suma `cuadre: { controles, origenes, notApproved }` y `armarPestana` agrega el caso `'cuadre'` (switch exhaustivo).
- `src/dominio/reportes/__tests__/cuadre.spec.ts` — crear.
- `src/servicios/migracion.ts` — crear — `listarCuadre()` (`v_cuadre_migracion` ordenado por `orden`), `listarMovimientosOrigen()` y `listarNotApproved()` (sobre `v_egresos_listado`).
- `src/stores/reportes.ts` — modificar — `cargar('cuadre')` lee las tres listas una sola vez (con caché, sin depender del rango).
- `src/views/reportes/pestanas/PestanaCuadre.vue` — crear — resumen, tres `TablaDatos` y notas. El vacío usa `vacioCuadre`.
- `src/views/reportes/ReportesView.vue` — modificar — registrar `cuadre` en `COMPONENTES`. Si `!usaPeriodo(pestana)`, ocultar los tres selectores de periodo, la nota de fuente incompleta y el aviso 2025. El CSV se mantiene, con el nombre `reporte_cuadre.csv` (sin rango): ajustar `nombreArchivoCsv`.
- `src/__tests__/apoyo/montarReportes.ts` — modificar — respuestas falsas de las vistas nuevas.
- `src/views/reportes/__tests__/ReportesView.spec.ts` — modificar — 5 chips; `/reportes/cuadre` ya no redirige; `/reportes/xyz` sigue yendo a Resumen.
- `src/views/reportes/__tests__/PestanaCuadre.spec.ts`, `src/views/egresos/__tests__/EgresoDetallePanel.spec.ts` (caso histórico en mes cerrado), `src/views/maestros/__tests__/ContratoPanel.spec.ts` (nota del migrado) — crear o modificar según lo que exista.

### Chunk F — Ejecución (operación; después del GATE 1 y de las decisiones)
Sin archivos del repo. Se sigue el runbook. Lo hace Gianmarco o DevOps, porque necesita las credenciales y el archivo real.

### Paralelización
- **A ∥ B ∥ E:** sin archivos en común. E solo usa el contrato de arriba.
- **C** después de A (usa `fuente`, `mapeos`, `controles` y `decisiones`) y del nombre de los objetos de B.
- **D** después de B y C (necesita la muestra generada).
- **F** al final, con A–E en verde.
- Antes de C conviene correr `validar` (A) con el archivo real, para responder las preguntas 5 a 9 con números.

---

## Plan de pruebas

### Camino feliz
- `validar` sobre el libro sintético → 0 errores y los conteos esperados. `generar-muestra` → SQL determinista (mismo resultado en dos corridas).
- En la base local, la muestra carga en una transacción, `verificar_cuadre()` no lanza error y `v_cuadre_migracion` da todo `cuadra`. Los meses de Ene 2025 a Sep 2026 quedan `cerrado` y Oct 2026, `abierto`.
- En la pantalla: factura y egreso históricos con «Histórico», la alerta de solo lectura y sin acciones. Contratos migrados en «Sin fecha fin» con la nota. Pestaña Cuadre con todos los controles en «Cuadra».

### Bordes y errores (script, Vitest)
- xlsx: cadenas compartidas con texto enriquecido y entidades; celdas `inlineStr`; celdas vacías sin `<v>`; filas salteadas (`r="A10"` después de `A4`); una entrada sin comprimir; `date1904` → aborta; hoja que falta → error claro.
- Encabezado renombrado → error con el nombre de la columna.
- Facturas: número no entero; dos facturas con el mismo número y distinto cliente; línea repetida; cliente o fecha distintos dentro de una factura → errores. Líneas con referencias mixtas → advertencia y referencia de la línea de mayor subtotal; empate: la primera línea (D33). `3 × 33.3333` → `cantidad 1`, `precio 100.00`, descripción con `[QB: …]` (pregunta 6). Subtotal negativo → error.
- Egresos:
  - Monto negativo → `devolucion = true`. Monto 0 → error.
  - Subcategoría repetida en dos categorías → renombrada (pregunta 7).
  - Filas de 2024 → excluidas y contadas (pregunta 1).
  - Fila sin naturaleza → error si tiene fecha y monto; «no movimiento» si está vacía (pregunta 3).
  - Aprobación: «José», vacío e «Itusa» → aprobado, con el texto original conservado.
- D14:
  - Falta una decisión → `generar` falla y nombra la fila.
  - El monto del CSV no coincide con el Excel → error de identidad.
  - Rechazo sin motivo o con menos de 5 caracteres → error.
  - `--d14-todos=rechazado` → motivo fijo.
- SQL: nombres con `'`, `\`, `;` y `$$` quedan escapados; el ensayo termina en `rollback`; `--salida` dentro del repo → rechazado.
- Proyecto con fin < inicio → se carga con las fechas tal cual, con `migrado = true`, e informa el conteo (D34). `PRY-0999` → error.

### Humo `humo_migracion.sql` (fechas fijas del histórico; solo supone hoy ≥ 2026-11-01, que siempre se cumple de aquí en adelante)
| # | Caso | Esperado |
|---|---|---|
| 1 | Objetos de la 009 | Existen `migracion_controles` con RLS, las 2 vistas y las 2 funciones; `servicios.migrado` y `categorias_gasto.migrado` en `false` por defecto |
| 2 | Cargar la muestra | Termina en `COMMIT`; conteos = los de la fuente sintética |
| 3 | Orígenes | Facturas y egresos con `origen = 'historico'`; maestros con `migrado = true`; bitácora con `origen = 'migracion'` («Migrar histórico», «Decidir egreso migrado (D14)» y 21 «Cerrar mes») |
| 4 | Códigos | `CTR-001` y los proyectos `PRY-1001`..`PRY-1004` de la muestra conservan su código de la fuente; un contrato y un proyecto nuevos reciben el siguiente (`CTR-003` y `PRY-1005`, por `setval`). `PRY-3146` era del dato real, no de la muestra |
| 5 | Segmento | Factura con `CTR` → `recurrente`; con `PRY` → `proyecto`; sin referencia → `a_demanda` |
| 6 | **Esc. 3 (CP-10.1.3)** | `v_periodos`: 2025-01 a 2026-09 `cerrado` con la nota «Migración QuickBooks (EP-10)»; 2026-10 `abierto`; `migrado_hasta = 2026-09-01`; la serie empieza en 2025-01 (no hay 2024) |
| 7 | **H-R1** | 0 egresos de meses cerrados con `naturaleza_cierre` nulo; los de 2026-10, nulos |
| 8 | D6 sobre lo migrado | Reclasificar una subcategoría → `v_resultado_mes` de 2025-03 sin cambios; 2026-10 cambia |
| 9 | **Esc. 2: RPC** | `anular_factura` (2026-10 y 2025-03) → `FACTURA_HISTORICA`; `eliminar_borrador` sobre una factura histórica emitida → `FACTURA_NO_BORRADOR` (la RPC valida el estado primero; `FACTURA_HISTORICA` solo sale en un borrador histórico forzado); `aprobar_egreso`, `rechazar_egreso` y `vincular_egreso` → `EGRESO_HISTORICO` (`aprobar_egreso` y `rechazar_egreso` exigen rol aprobador) |
| 10 | **Esc. 4 (base de HU-04.2)** | `guardar_borrador` con un número migrado → `FACTURA_DUPLICADA`; insertar un egreso en 2025-03 (como dueño) → `MES_CERRADO` |
| 11 | Volver a cargar | Paso 0 de nuevo → `YA_MIGRADO`; los conteos no cambian |
| 12 | **CP-10.2.1** | `v_cuadre_migracion` (usuario activo): los 20 controles bloqueantes de la muestra en `cuadra`, con diferencia 0 |
| 13 | Descuadre | En una transacción, `update migracion_controles set valor_fuente = valor_fuente + 1 where clave = 'facturado_total'` → estado `diferencia` y `verificar_cuadre()` → `CUADRE_FALLIDO` con detail `facturado_total`; luego rollback |
| 14 | **CP-10.2.2** | Lote `L-001` contabilizado con una factura en 2026-11 + una factura del sistema → `v_movimientos_origen` con 3 filas (histórico, sistema, L-001) y sus montos |
| 15 | **CP-10.2.3** | Los «NOT approved» de la muestra: ninguno `pendiente`; los rechazados no suman en `v_resultado_mes`; el control `not_approved_n` cuadra |
| 16 | Cerrar Oct 2026 | `:K` `cerrar_mes('2026-10', justificación)` → OK; congela los `_cierre` de los egresos históricos de octubre; un directo histórico sin vínculo cuenta en las observaciones |
| 17 | Reabrir Sep 2026 (H-C3) | Antes hay que reabrir Oct (caso 16). `reabrir_mes('2026-10')` y luego `('2026-09')` → los `_cierre` de Sep quedan nulos; `egresos_cierre_nulo` sigue en `cuadra` (solo cuenta los meses cerrados) |
| 18 | Ensayo | En una base limpia, el SQL de ensayo deja 0 filas y `migrado_hasta` nulo |
| 19 | Reversión | `\i scripts/migracion/revertir.sql` → 0 históricos, 0 maestros migrados, 0 periodos del rango; la bitácora **conserva** sus filas y suma «Revertir migración»; la muestra se vuelve a cargar sin errores |
| 20 | Reversión bloqueada | Un egreso del sistema vinculado a una línea histórica → la reversión aborta por FK y no borra nada |
| 21 | Permisos | `anon`: `permission denied` en las 2 vistas y en la tabla; `authenticated` no puede insertar en `migracion_controles` ni ejecutar `verificar_cuadre`; usuario inactivo → 0 filas |
| 22 | `search_path` | Las 2 funciones nuevas fijan `search_path = ''` |

El rollback de la 009 se prueba aparte: aplicar el `.down.sql`, comprobar que las columnas y objetos ya no están y que facturas y egresos conservan sus filas, y reaplicar la 009. Los 8 humos anteriores deben pasar sobre una base con la 009.

### Front (Vitest)
- `situacionEgreso`: histórico en un mes cerrado → alerta «Registro migrado de QuickBooks: solo lectura.» con el detalle del ajuste y `acciones: []`; histórico en un mes abierto → igual; del sistema en un mes cerrado → sin cambios (D11).
- `textoValidacion`: D14 aprobado → «Aprobado en la revisión previa a la migración (D14)»; D14 rechazado → «Rechazado · motivo»; histórico «approved» → «Aprobado».
- `cuadre.ts`: formatos; estados; agrupación y orden; totales de «NOT approved» (todo, aprobado y rechazado); vacío.
- `ReportesView`: 5 chips; en Cuadre no se ven los selectores de periodo ni las notas de rango; el CSV del cuadre trae las 3 tablas; volver a Resumen no vuelve a leer el cuadre.
- `ContratoPanel`: contrato migrado → nota visible; no migrado → no aparece.

### Criterios de aceptación → casos de prueba
| Escenario | Cómo se prueba |
|---|---|
| HU-10.1 Esc. 1 · Origen Histórico (CP-10.1.1, CP-10.1.5) | Humo 3; Vitest `situacionDetalle` / `situacionEgreso` con origen histórico; `ContratoPanel` con la nota; a mano en staging: abrir una factura de 2025 |
| HU-10.1 Esc. 2 · Sin acciones (CP-10.1.2) | Vitest: `acciones: []` y el detalle «registra el ajuste en un mes abierto»; humo 9 (la base también lo rechaza) |
| HU-10.1 Esc. 3 · Meses cerrados (CP-10.1.3) | Humo 6; a mano: Cierre de periodo en staging |
| HU-10.1 Esc. 4 · No se puede volver a cargar (CP-10.1.4) | Humo 10 y 11 (base). **El CP de pantalla queda pendiente de EP-04** |
| HU-10.2 Esc. 1 · Cuadre por control (CP-10.2.1) | Humo 12 y 13; Vitest `tablaControles` y `PestanaCuadre`; en producción, el cuadre en 0 como evidencia |
| HU-10.2 Esc. 2 · Movimientos por origen (CP-10.2.2) | Humo 14; Vitest `tablaOrigenes` |
| HU-10.2 Esc. 3 · «NOT approved» (CP-10.2.3) | Humo 15; Vitest `tablaNotApproved` y `notaNotApproved`; script: D14 completo o no genera |

---

## Riesgos, hallazgos y sugerencias

### Riesgos técnicos
- **Formato real del `.xlsx`:** el lector propio solo se probó con libros sintéticos. **Mitigación:** `validar` sobre el archivo real es el primer entregable (chunk A) y compara sus conteos con los del perfil (3,404 líneas, 1,189 facturas, 6,694 egresos, total facturado 1,673,913.02 y total de egresos 1,614,649.84). Si no coinciden, no se sigue.
- **Versión de Node:** la eliminación nativa de tipos exige Node ≥ 22.18 (o `--experimental-strip-types` en 22.6–22.17). El README lo indica y el CLI comprueba `process.versions.node` al arrancar.
- **Duración de la transacción:** unas 13,000 filas y ~1,000 entradas de bitácora en un `psql` local. Son segundos. El ensayo en staging lo mide.
- **Credenciales:** `SIFI_DB_URL` lleva la contraseña de `postgres`. Va solo en el entorno de la sesión, nunca en `.env` del repo ni en el historial de la shell (usar `read -s`).
- **Datos de clientes fuera del repo:** el SQL y los informes generados. El runbook pide borrarlos o cifrarlos al terminar.

### Hallazgos para Data/DBA (anotar en 03-modelo-datos.md)
- **H-M1 · `v_periodos` empieza en el primer mes con datos.** Cualquier movimiento anterior a 2025-01 (por ejemplo, los egresos de 2024) obliga a cerrar también esos meses, o `cerrar_mes` falla con `MES_ANTERIOR_ABIERTO`. Por eso la pregunta 1.
- **H-M2 · La reversión no limpia la bitácora (D18).** Revertir la migración deja las entradas «Crear …», «Cerrar mes» y «Decidir egreso migrado» con origen Migración, más las de «Eliminar …». Es lo esperado. Si se quiere una bitácora limpia en producción, la vía es restaurar el respaldo.
- **H-M3 · `migrado` editable por el rol Maestros.** Con el grant de tabla de `insert`/`update` sobre servicios, contratos, proyectos, técnicos y categorías, el rol Maestros puede cambiar `migrado` por la API (como en H3). No afecta los movimientos, pero sí el cuadre de maestros. Sugerencia: un trigger que impida cambiar `migrado` fuera de `sifi.migracion = 'on'` (migración aparte).
- **H-M4 · `situacionEgreso` daba prioridad al mes cerrado sobre el origen histórico** (se corrige en el chunk E).

### Sugerencias fuera de alcance (no van en este plan)
- Un trigger «histórico inmutable» que rechace `update` y `delete` de filas `historico` (salvo los `_cierre` al cerrar o reabrir) también para el dueño, como defensa adicional a las RPC.
- Unificar en EP-05 los clientes parecidos que liste el informe (por ejemplo, variantes de un mismo nombre con una letra cambiada).
- Cuando EP-04 exista, que el asistente reconozca el archivo de la migración por su `sha256` (guardado en la bitácora) y muestre directamente el mensaje de HU-04.2 Esc. 4.
