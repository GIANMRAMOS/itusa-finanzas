# Reporte QA — ITUSA SiFi · Limpieza de alcance X1–X10 y roles nuevos — 2026-12-12

Commit evaluado: `8cbe6f3` (desplegado en Vercel) + migración `20261211120000_limpieza_alcance.sql` (aplicada en producción).

## Resumen

- **Casos probados:** unos 900.
  - Unos 130 casos SQL exploratorios del agente funcional.
  - 23 escenarios de RPC y 30 vistas comparados antes y después de la 013.
  - 181 casos en el humo nuevo `humo_roles_013`.
  - 276 pruebas Vitest nuevas.
  - 15 humos existentes.
  - 8 verificaciones en producción, solo lectura.
- **Suite final:**
  - Vitest: 2299 de 2299, en 121 archivos.
  - typecheck limpio.
  - Humos: 16 de 16, cada uno con su rango de migraciones.
- **Errores:** 6 hallazgos.
  - 0 críticos, 1 alto, 2 medios, 3 bajos.
  - Además, 5 riesgos esperados por diseño.
- **Regresiones:** ninguna confirmada.
  - Las migraciones 001–012 no cambiaron.
  - Las vistas que se conservan devuelven los mismos datos.
  - Los meses cerrados siguen congelados.
  - El rollback deja la base igual que antes.
- **Cobertura:**
  - Front con Vitest y jsdom.
  - SQL contra Postgres 17 local (stub de `auth`).
  - Producción solo con lecturas.
  - No hubo prueba de punta a punta en navegador ni login real con Supabase Auth.

## Hallazgos

### 🔴 Crítico
Ninguno.

### 🟠 Alto

- [x] **QA-FUN-01 — Un egreso con una fecha muy antigua bloquea el cierre de meses para siempre**
  - **Resuelto:** Corregido en la migración 014 (cota `interno.fecha_inicio_sistema()`, `v_periodos` sin anulados ni rechazados) y en el front (`FECHA_INICIO_SISTEMA`). Humo `humo_correcciones_qa` (A1 a A19).
  - **Dónde:**
    - `public.registrar_egreso` e `interno.a_fecha`;
    - `public.v_periodos`;
    - `public.cerrar_mes`;
    - `src/dominio/egreso.ts:162-171`.
  - **Comportamiento:**
    - Finanzas puede registrar un egreso con fecha 1900-01-01.
    - Con eso, `v_periodos` abre 1524 meses, y `cerrar_mes` pasa a responder siempre `MES_ANTERIOR_ABIERTO [1900-01]`.
    - Anular el egreso no lo arregla.
    - Tampoco se puede eliminar, porque ya no está pendiente.
    - Con una factura de QuickBooks con fecha antigua pasa lo mismo, aunque ahí se puede revertir el lote.
  - **Causa raíz:**
    - `a_fecha` solo valida el formato, y ninguna RPC pone una fecha mínima.
    - `v_periodos` arma la serie de meses desde el mes más antiguo de cualquier movimiento, incluidos los anulados.
    - Un error de tipeo en el año (por ejemplo 2016 en vez de 2026) basta para abrir meses intermedios que bloquean el cierre.
  - **Impacto:** el cierre mensual queda bloqueado y no hay forma de corregirlo desde la app.
  - **Estado en producción:** no ocurrió. El primer movimiento es de 2025-01, el mismo mes que el primer periodo.
  - **Fix sugerido:**
    - Rechazar fechas anteriores al primer periodo (o a `migrado_hasta`) en `registrar_egreso`, en la carga de QuickBooks y en `validarEgreso` del front.
    - Excluir de `v_periodos` los egresos anulados o rechazados.

### 🟡 Medio

- [x] **QA-FUN-02 — Se acepta como alias de un cliente el nombre de otro cliente**
  - **Resuelto:** Corregido en la migración 014 (`validar_alias` y trigger `clientes_validar_nombre`). Humo `humo_correcciones_qa` (B1 a B10).
  - **Dónde:** `interno.validar_alias` (013:340) y el trigger `cliente_alias_validar`.
  - **Comportamiento:**
    - `guardar_cliente` y la carga de QuickBooks aceptan dar a «Cliente Dos» el alias «Cliente Uno».
    - Debería responder `ALIAS_ES_OTRO_CLIENTE`.
  - **Causa raíz:**
    - La validación compara contra `new.alias_norm`, que es una columna generada.
    - En un trigger BEFORE esa columna todavía es NULL, así que la comparación nunca coincide.
  - **Impacto:** clientes con alias cruzados, lo que vuelve ambiguas la búsqueda y la elección de cliente.
  - **Estado en producción:** no hay alias cruzados.
  - **Fix sugerido:**
    - Comparar contra `interno.normalizar(new.alias)`.
    - Agregar el caso inverso: un cliente nuevo cuyo nombre coincide con el alias de otro.
    - Sumar una prueba al humo.

- [x] **QA-FUN-03 — El rol consulta puede leer por API lo que la interfaz le oculta**
  - **Resuelto:** Corregido en la migración 014 (política de lectura por rol y vistas agregadas con permisos del dueño, opción A1 del Gate 1) y en el Inicio (sección «Últimos movimientos» solo con `bitacora.ver`). Humo `humo_correcciones_qa` (C1 a C15).
  - **Dónde:** las políticas `*_leer` de egresos, facturas, bitácora, lotes y tickets.
  - **Comportamiento:**
    - Con el rol consulta, un SELECT directo devuelve la bitácora y los egresos.
    - La interfaz le cierra esas secciones (`ROLES_SIN_CONSULTA`).
  - **Causa raíz:** la 013 restringió solo el router y el menú. Las políticas de lectura siguen siendo «cualquier usuario activo».
  - **Impacto:** quien tenga una sesión de consulta puede leer esos datos llamando directamente a la API.
  - **Fix sugerido:**
    - Cambiar esas políticas de lectura a `tiene_algun_rol(array['admin','finanzas','operaciones','gerencia'])`.
    - O, si es intencional, documentarlo.
  - **Nota:** Auditor debería revisarlo como control de acceso.

### 🟢 Bajo

- [x] **QA-FUN-04 — Una edición de maestro que la RLS rechaza se muestra como guardada**
  - **Resuelto:** Corregido en el front (`src/servicios/escritura.ts`: una edición que afecta 0 filas da `SIN_PERMISO`). Cierra con la entrega de la 014.
  - **Dónde:**
    - `src/servicios/contratos.ts:45`, `proyectos.ts:56`, `tecnicos.ts:43`, `parametros.ts:22-27`;
    - `proveedores.ts:36`, `servicios.ts:36`, `categorias.ts:43`.
  - **Comportamiento:** el UPDATE rechazado no da error, solo afecta 0 filas, y la interfaz muestra «guardado».
  - **Cuándo pasa:** solo si a un usuario le quitan el rol con la sesión abierta, porque los roles quedan en caché.
  - **Fix sugerido:** usar `.select('id')` y lanzar `SIN_PERMISO` si no vuelve ninguna fila.

- [x] **QA-FUN-05 — Un ID con decimales se redondea a otro registro**
  - **Resuelto:** Corregido en la migración 014 (`interno.a_id`). Humo `humo_correcciones_qa` (D1 a D21).
  - **Dónde:** `registrar_egreso` y `interno.leer_vinculo_egreso`.
  - **Comportamiento:** `proveedor_id: 1.5` se toma como el proveedor 2.
  - **Por qué es bajo:** el front siempre envía enteros.
  - **Fix sugerido:** exigir `a_numero(x) = trunc(a_numero(x))`, como ya hace la carga.

- [x] **QA-FUN-06 — Dos códigos de error sin traducción**
  - **Resuelto:** Corregido en el front (`src/dominio/errores.ts`, incluidos los códigos nuevos de la 014). Cierra con la entrega de la 014.
  - **Dónde:** `src/dominio/errores.ts`.
  - **Comportamiento:** `PRECIO_NEGATIVO` y `BITACORA_INMUTABLE` no tienen mensaje en español; si llegaran a la interfaz, se vería el código.
  - **Fix sugerido:** agregar los dos mensajes.

## Riesgos esperados por diseño (no son regresiones)

| ID | Riesgo | Dato en producción |
|---|---|---|
| QA-REG-01 | X5: los egresos que estaban ligados a una línea de factura sin contrato ni proyecto quedan solo con cliente y cuentan como «directo sin vínculo». | 315 egresos. 314 están en meses cerrados ($28,003.10) y la interfaz no los muestra. **1 está en un mes abierto ($2,323.00) y va a pedir justificación al cerrar ese mes.** |
| QA-REG-02 | X5: en el reporte por servicio, todo el costo directo pasa a la fila «sin código», también en meses históricos. Los totales se mantienen. | Afecta el margen por servicio de los meses pasados. |
| QA-REG-03 | X2: los chips «Incompletos» y «Sin fecha fin» de Contratos ahora filtran lo mismo (`src/dominio/contrato.ts:42-49`). | — |
| QA-REG-04 | Revertir un lote ya no se bloquea por los egresos vinculados a sus facturas. | — |
| QA-REG-05 | Los 14 humos viejos solo prueban su esquema histórico. Sobre el esquema final corren `humo_limpieza_alcance` y `humo_roles_013`. | — |

Además, X10 dejó a **2 técnicos de planilla sin costo hora**, porque no tenían pago ni horas cargados. Finanzas tiene que registrarlo; si no, su mano de obra sale en 0.

## Verificado en producción (solo lectura)

- **Bitácora de la 013:** tiene las 4 entradas esperadas.
- **X5:**
  - pasaron 2004 egresos, 1951 de ellos en meses cerrados;
  - el respaldo tiene 2004 filas;
  - 0 descuadres contra la factura de origen.
- **X9:** los 5 roles se mapearon. Queda 1 usuario, con admin y finanzas.
- **X10:** 0 descuadres contra el cálculo anterior.
- **Meses cerrados:** 0 egresos sin congelar.
- **Trigger:** `egresos_mes_abierto` sigue habilitado.
- **Fechas:** no hay movimientos anteriores a 2025-01.
- **Alias:** no hay alias cruzados.

## Casos probados sin errores (resumen)

- **Roles:**
  - no queda ninguna referencia a roles viejos en funciones, políticas ni vistas;
  - la matriz de permisos del front coincide con todas las RPC y políticas de la 013. La compara una prueba automática (`permisosVsSql.spec.ts`), y una prueba de mutación confirmó que detecta los cambios.
- **Egresos:**
  - límites de monto, fecha, proveedor, subcategoría y vínculo;
  - todas las transiciones inválidas y los motivos cortos;
  - bitácora y escritura directa bloqueada.
- **Mes cerrado:**
  - el trigger bloquea las escrituras;
  - la excepción D11 sigue permitida;
  - `cerrar_mes` y `reabrir_mes` rechazan todas las entradas inválidas.
- **Carga QuickBooks:**
  - todos los rechazos por rol y por dato;
  - el caso normal;
  - `revertir_lote` y el bloqueo por mes cerrado.
- **Maestros:**
  - cada rol edita lo suyo según la RLS;
  - `eliminar_maestro` responde de forma controlada.
- **Regresión:**
  - columnas y datos de las vistas iguales antes y después, salvo lo retirado;
  - 23 escenarios de RPC equivalentes;
  - los helpers movidos son idénticos;
  - el front no pide columnas ni RPC que ya no existan.

## Pruebas nuevas (sin commit)

- `src/dominio/__tests__/permisosVsSql.spec.ts`: 37 pruebas.
- `src/router/__tests__/guardiaMatriz.spec.ts`: 215 pruebas.
- `src/views/__tests__/EgresosPorRol.spec.ts`: 24 pruebas.
- `supabase/tests/humo_roles_013.sql`: 181 casos, sobre las migraciones 001–013.

## Pruebas obsoletas (inofensivas)

- `src/stores/__tests__/pendientes.spec.ts` usa `borradores_n`.
- `src/components/datos/__tests__/TarjetasPendientes.spec.ts` usa «Facturas en borrador».
- `EtiquetaEstado.vue` todavía incluye «Borrador».

## Pendiente de validar

- Prueba de punta a punta en navegador sobre la app publicada, con login real.
- La administración de usuarios (`usuarios.administrar`) no tiene respaldo en SQL. `UsuariosView` está en construcción.
- La carga de egresos desde QuickBooks no existe (E6 del análisis).
