# Arquitectura — ITUSA Sistema Financiero — 2026-12-06

> Autor: Architect · Modo: **diseño nuevo**
> Insumos: [OnePage](00-onepage.md) (decisiones D1 a D9), [épicas](01-epicas.md), [historias](historias/) y el prototipo `prototipo/itusa-sistema-financiero.html`.
> Restricciones confirmadas por Gianmarco:
> - Stack Vue 3 + Vite + Supabase + Vercel.
> - De 1 a 5 usuarios.
> - Inicio de sesión con correo y contraseña.
> - **Solo planes gratuitos.**

## Resumen

- **Stack:**
  - Vue 3 + Vite + TypeScript + Pinia + Vue Router.
  - Supabase (Postgres, Auth, Edge Functions).
  - Vercel para el frontend.
  - GitHub Actions para los respaldos.
- **Forma:** un monolito modular. Es una SPA con una vista por opción de menú, cargada bajo demanda, sobre Postgres. **No hay una API Node propia:** la lógica que escribe datos vive en funciones de Postgres (RPC) transaccionales, y la seguridad, en Row Level Security (RLS).
- **Volumen:** unas 13,000 filas al migrar (1,189 facturas, 3,404 líneas, 6,694 egresos, clientes, tickets y otras), con un crecimiento de pocos miles por año. Entra holgado en los 500 MB del plan gratuito de Supabase.
- **Riesgos:** 1 crítico, 2 altos, 3 medios y 1 bajo. El crítico es propio del plan gratuito y tiene mitigación.

---

## Decisiones de diseño

| # | Decisión | Opción elegida | Justificación |
|---|---|---|---|
| A1 | Forma de la aplicación | **Monolito modular:** SPA más Postgres, sin servicios separados | Con 1 a 5 usuarios y un solo dominio, dividir en servicios solo agrega piezas. La modularidad se logra con carpetas por dominio, no con servidores |
| A2 | Dónde vive la lógica que escribe | **Funciones de Postgres (RPC) con `security definer`**: una por operación de negocio | Las operaciones son de varias tablas y deben ser atómicas. Por ejemplo, emitir una factura marca sus tickets como facturados, cerrar un mes congela valores y revertir un lote borra en cascada. Postgres hace transacciones de forma natural; supabase-js desde una función serverless no. Además evita mantener una API Node aparte |
| A3 | Lecturas | **Vistas de Postgres** consultadas con supabase-js y protegidas por RLS | Los listados y reportes son agregados (márgenes, costo vinculado). Calcularlos en SQL evita traer miles de filas al navegador |
| A4 | Validación | **En dos capas:** (1) el módulo `dominio/` en TypeScript da la validación en vivo, con los mismos textos que el prototipo; (2) la base de datos es la autoridad, con restricciones, triggers y RPC | La validación en vivo es parte de la experiencia (los errores bloquean y las advertencias piden confirmar). La regla de seguridad es que el backend nunca confíe en el frontend. La duplicación se limita a las invariantes críticas, y ambas capas se prueban contra los mismos casos CP |
| A5 | Lenguaje | **TypeScript** en el frontend y en `dominio/` | Hay cálculos de dinero y horas con reglas finas. Los tipos evitan errores silenciosos. *ITUSA-Comercial usa JavaScript:* si prefieres mantener la misma convención, se puede usar JavaScript con JSDoc, perdiendo parte de esa protección |
| A6 | Dinero | `numeric(12,2)` en la base de datos. En TypeScript, centavos enteros dentro de `dominio/` | Evita los errores de redondeo del punto flotante, como 0.1 + 0.2 |
| A7 | Fechas | Tipo `date` (sin hora) en los registros. **"Hoy" lo da el servidor** en la zona `America/New_York` | Las reglas de "fecha futura" y "mes abierto" no deben depender del reloj de cada computador |
| A8 | Inmutabilidad del cierre | **Trigger** en cada tabla de movimientos que rechaza insertar, modificar o borrar si el mes está cerrado. La excepción es la RPC de reapertura. Dos excepciones por columnas: cambiar solo el vínculo de un egreso (D11) y cambiar solo las columnas de cobro de una factura (F11, migración 015) | Cumple EP-07 en todas las vías de escritura, incluida la API directa, no solo en la pantalla |
| A9 | Congelar al cerrar (D6, D7) | La RPC `cerrar_mes` **materializa** en cada ticket sus horas a cobrar, tarifa y costo hora, y en cada egreso su naturaleza y grupo. Los meses abiertos se calculan en vivo con las vistas | Así reclasificar o cambiar parámetros solo afecta a los meses abiertos, sin mantener un historial versionado de configuración |
| A10 | Bitácora | Tabla `bitacora` de solo inserción. La escriben **las RPC** (con motivo y detalle) y un **trigger genérico** en los maestros (D8). RLS sin UPDATE ni DELETE para nadie | Cumple con que "toda acción queda registrada" sin depender de que el frontend se acuerde |
| A11 | Autenticación | Supabase Auth con correo y contraseña. **Registro público desactivado.** El administrador invita a los usuarios desde una Edge Function `admin-usuarios`, la única que usa la service role | 1 a 5 usuarios: nadie debe poder crearse una cuenta solo. La service role nunca llega al navegador |
| A12 | Autorización | Tabla `usuario_roles` (un usuario puede tener varios roles, lo que D1 necesita). Una función `tiene_rol(rol)` se usa en RLS y en cada RPC | Los permisos de la matriz de HU-11.3 se aplican en el servidor. El frontend solo oculta botones |
| A13 | Carga masiva | El navegador lee el .xlsx o .csv (SheetJS), mapea las columnas y valida en vivo con `dominio/`. Después envía las filas válidas a la RPC `contabilizar_lote(tipo, archivo, filas jsonb)`, que **vuelve a validar** y escribe todo o nada | 10,000 filas son unos 2 a 3 MB de JSON, dentro de lo que acepta la API. No hace falta subir el archivo ni usar colas |
| A14 | Migración del histórico | Script Node único (`scripts/migracion/`) que lee el Excel v3 y genera un `.sql` que se aplica con `psql` en **una sola transacción** (D23, en lugar de la service role), de forma local, nunca desde la app. La transacción termina con `interno.verificar_cuadre()` antes del `commit`. La vista `v_cuadre_migracion` sale de `migracion_controles` (valores de la fuente) contra lo que calcula el sistema | Se ejecuta una sola vez y no debe ser una función expuesta |
| A15 | Ambientes | **Local** con la CLI de Supabase (Docker), más **2 proyectos gratuitos**: `sifi-staging` y `sifi-prod`. Vercel con *preview deploys* contra staging | El plan gratuito permite 2 proyectos activos. Las migraciones se prueban antes de llegar a producción |
| A16 | Estilos | El `itusa-ds.css` del prototipo, sin modificarlo, más la capa `app.css` de la revisión UX. Componentes Vue propios que usan las clases `itu-*` | Se mantiene lo validado por UX y se evita una librería de UI que choque con el DS |
| A17 | Respaldos (plan gratuito) | **GitHub Action diaria** que corre `pg_dump` contra producción y guarda el respaldo cifrado (age/gpg) como artefacto privado con retención de 30 días. Además hace una consulta liviana que evita la pausa por inactividad | El plan gratuito de Supabase no tiene respaldos automáticos y pausa el proyecto tras 7 días sin actividad (ver el riesgo R1) |
| A18 | Pruebas | Vitest para `dominio/` y los componentes. Pruebas SQL (pgTAP con `supabase test db`) para RLS, triggers y RPC. Playwright (después, para Demoleitor) con los casos CP | Las reglas viven en dos capas, así que se prueban las dos |

---

## Capas

```
Navegador (Vue 3 SPA en Vercel)
 ├─ views/         una por opción de menú (carga bajo demanda)
 ├─ components/    shell, tablas, filtros, paneles, validación (DS itu-*)
 ├─ stores/        Pinia por dominio (estado de pantalla y filtros)
 ├─ servicios/     acceso a datos: llamadas a vistas y RPC (supabase-js)
 └─ dominio/       reglas puras en TypeScript: validaciones, fórmulas, textos de error
        │  HTTPS + JWT del usuario
        ▼
Supabase
 ├─ Auth           correo y contraseña, sin registro público
 ├─ PostgREST      lecturas de vistas y llamadas a RPC, todo bajo RLS
 ├─ Postgres
 │   ├─ tablas      con restricciones (unicidad, FK, check)
 │   ├─ triggers    mes cerrado, bitácora de maestros, updated_at
 │   ├─ vistas      listados y reportes (márgenes, bolsas, cierre)
 │   └─ funciones   RPC de negocio (emitir, aprobar, cerrar, contabilizar lote…)
 └─ Edge Function  admin-usuarios (invitar, roles, desactivar), con service role
```

**Reglas de dependencia:**
- `views` → `stores` / `servicios` / `dominio` / `components`.
- `dominio` no importa Vue ni Supabase: es TypeScript puro y se puede probar solo.
- `servicios` es el único lugar donde se importa supabase-js.

---

## Modularización por rutas (PASO 4)

El prototipo es un **único HTML de 302 KB**: el antipatrón que hay que evitar. En el sistema, cada opción del menú es una ruta con su propia vista, cargada bajo demanda. Los paneles laterales del prototipo pasan a ser **rutas hijas**, para que el botón Atrás funcione y se pueda compartir el enlace a una factura.

| Menú | Ruta | Vista | Paneles (rutas hijas) |
|---|---|---|---|
| Inicio | `/` | `views/InicioView.vue` | — |
| Facturación | `/facturacion` | `views/facturacion/FacturacionView.vue` | `nueva`, `:num`, `:num/editar` |
| Egresos | `/egresos` | `views/egresos/EgresosView.vue` | `nuevo`, `:id` |
| Horas y tickets | `/horas` | `views/horas/HorasView.vue` | `nuevo` |
| Carga masiva | `/carga` | `views/carga/CargaView.vue` (asistente de 4 pasos) | `lotes/:id` |
| Clientes | `/maestros/clientes` | `views/maestros/ClientesView.vue` | `nuevo`, `:id`, `:id/editar` |
| Servicios | `/maestros/servicios` | `views/maestros/ServiciosView.vue` | `nuevo`, `:codigo` |
| Contratos | `/maestros/contratos` | `views/maestros/ContratosView.vue` | `nuevo`, `:id` |
| Proyectos | `/maestros/proyectos` | `views/maestros/ProyectosView.vue` | `nuevo`, `:id`, `:id/editar` |
| Personal | `/maestros/personal` | `views/maestros/PersonalView.vue` | `nuevo`, `:id` |
| Categorías de gasto | `/maestros/categorias` | `views/maestros/CategoriasView.vue` | `nueva`, `:sub` |
| Parámetros | `/maestros/parametros` | `views/maestros/ParametrosView.vue` | — |
| Cierre de periodo | `/cierre` | `views/cierre/CierreView.vue` | `:ym` |
| Reportes | `/reportes/:tab?` | `views/reportes/ReportesView.vue` (pestañas como subcomponentes) | — |
| Bitácora | `/bitacora` | `views/BitacoraView.vue` | — |
| Ayuda | `/ayuda` | `views/AyudaView.vue` | — |
| *(EP-11)* Usuarios | `/admin/usuarios` | `views/admin/UsuariosView.vue` | `nuevo`, `:id` |
| *(EP-11)* Iniciar sesión | `/ingresar` | `views/IngresarView.vue` | — |

```ts
// src/router/index.ts (extracto)
{ path: '/facturacion', component: () => import('@/views/facturacion/FacturacionView.vue'),
  children: [
    { path: 'nueva', component: () => import('@/views/facturacion/FacturaFormPanel.vue'), meta: { roles: ['analista'] } },
    { path: ':num', component: () => import('@/views/facturacion/FacturaDetallePanel.vue') },
  ] },
```

El `meta.roles` del router solo sirve para la navegación. La autorización real está en RLS y en las RPC (A12).

Regla: una ruta sin `meta.roles` la puede abrir cualquier usuario con sesión válida (con al menos un rol). Las rutas de acción (por ejemplo `facturacion/nueva`) sí declaran `meta.roles`; el guardia evalúa todos los registros de `to.matched`, incluidas las rutas hijas.

---

## Estructura del repositorio

```
SiFi/
├─ documentacion/                 backlog, arquitectura, UX
├─ prototipo/
│  └─ itusa-sistema-financiero.html
├─ src/
│  ├─ main.ts · App.vue
│  ├─ router/index.ts
│  ├─ views/                      ver la tabla de rutas
│  ├─ components/
│  │  ├─ layout/                  AppShell, Sidebar, Topbar, Drawer
│  │  ├─ datos/                   DataTable (con modo tarjetas en móvil), FilterBar, Paginador
│  │  ├─ form/                    Campo, SelectCliente, LineasFactura
│  │  └─ feedback/                PanelValidacion, Toast, Alerta, KpiCard
│  ├─ stores/                     sesion · facturacion · egresos · horas · carga · maestros · cierre · reportes
│  ├─ servicios/                  supabase.ts · facturas.ts · egresos.ts · … (vistas y RPC)
│  ├─ dominio/                    sin Vue y sin Supabase
│  │  ├─ dinero.ts · fechas.ts · normalizar.ts (norm, levenshtein, similar)
│  │  ├─ factura.ts · egreso.ts · ticket.ts · cliente.ts · servicio.ts · contrato.ts · proyecto.ts · tecnico.ts
│  │  ├─ carga/ (facturas.ts · egresos.ts · tickets.ts)
│  │  └─ __tests__/
│  ├─ composables/                useValidacion, useFiltros, useOrden, usePermisos
│  └─ styles/                     itusa-ds.css (sin cambios) · app.css (capa UX)
├─ supabase/
│  ├─ config.toml
│  ├─ migrations/                 una por cambio, numeradas
│  ├─ seed.sql                    datos de ejemplo del prototipo (para dev y staging)
│  ├─ tests/                      pgTAP: rls_*.sql · cierre_*.sql · rpc_*.sql
│  └─ functions/admin-usuarios/
├─ scripts/migracion/             carga única del Excel v3 + reporte de cuadre
├─ .github/workflows/             ci.yml (lint, test, build) · respaldo.yml (pg_dump diario)
├─ .env.example                   VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY (nunca la service role)
└─ vercel.json                    rewrites para la SPA y cabeceras de seguridad
```

---

## Modelo de datos inicial

> Propuesta de partida. **Data/DBA ya la revisó:** el modelo vigente y la migración inicial están en [03-modelo-datos.md](03-modelo-datos.md), que cambia, entre otras cosas, la unificación de clientes (H1) y el alcance de la Edge Function de usuarios (H5).

| Tabla | Clave | Columnas principales | Notas |
|---|---|---|---|
| `perfiles` | `id` (= auth.users) | nombre, activo | |
| `usuario_roles` | (usuario_id, rol) | rol ∈ analista, aprobador, cierre, maestros, gerencia, admin | Varios roles por usuario (D1) |
| `parametros` | `id` = 1 | fraccion, minimo, tarifa, umbral, alerta_dias, migrado_hasta | Una sola fila |
| `periodos` | `ym` (char 7) | estado, cerrado_en, cerrado_por, nota | El trigger de mes cerrado lo consulta |
| `clientes` | `id` | nombre, nombre_norm **unique**, tipo, estado, industria, contacto, correo, unificado_en → clientes | `nombre_norm` aplica la regla de unicidad |
| `cliente_alias` | (cliente_id, alias_norm) | alias | |
| `lineas_servicio` | `codigo` (MI, BI…) | nombre, nombre_corto | Catálogo fijo |
| `servicios` | `codigo` | nombre, unidad, precio_ref, notas | `check` del formato `^[A-Z]{2}:[A-Z]{2}:(LA\|LI\|HW)$`; línea y tipo como columnas generadas |
| `contratos` | `id` (CTR-###) | cliente_id, servicio, inicio, fin, fee, horas_incluidas, tarifa_extra | Estado calculado en una vista |
| `proyectos` | `id` (PRY-####) | cliente_id, nombre, inicio, fin, venta_presup, costo_presup, estado | |
| `facturas` | `num` | fecha, cliente_id, contrato_id \| proyecto_id, segmento (deducido), desde, hasta, estado, origen, lote_id, motivo_anulacion | `check`: solo una referencia; el segmento lo fija un trigger |
| `factura_lineas` | (factura_num, n) | servicio, descripcion, cantidad, precio, subtotal (generado) | |
| `categorias_gasto` | `subcategoria` | categoria, naturaleza, grupo | `check`: si es directo, exige grupo |
| `egresos` | `id` (E-S###) | fecha, proveedor (texto original congelado, D-2), **proveedor_id → proveedores (not null)**, descripcion, monto, devolucion, subcategoria, vinculo (factura_num, n) \| (cliente, referencia), estado (`pendiente`, `aprobado`, `rechazado` o `anulado`, D40), motivo, **motivo_anulacion, anulado_por, anulado_en**, origen, lote_id, registrado_por, aprobado_por, **naturaleza_cierre, grupo_cierre** | Los campos `_cierre` los llena `cerrar_mes` (D6) |
| `proveedores` | `id` (PRV-####, generado) | nombre, nombre_norm **unique**, activo, migrado, creado_en | Maestro de HU-06.4 (migración 010). Escritura directa bajo RLS (rol `maestros`), sin `delete` directo (se elimina solo con `eliminar_maestro` si no tiene uso, D38); el código no es editable |
| `tecnicos` | `id` | nombre, rol, pago, cargas_pct, otros, horas_productivas | Costo hora calculado en una vista |
| `tickets` | `id` | fecha, origen, tecnico_id, cliente_id, referencia, servicio, factura_linea, horas, ajuste, descripcion, facturado, lote_id, **hc_cierre, tarifa_cierre, costo_hora_cierre** | Los campos `_cierre` los llena `cerrar_mes` (D7) |
| `excedentes_facturados` | (contrato_id, ym) | factura_num | Evita facturar dos veces el mismo excedente |
| `lotes` | `id` (L-###) | tipo, archivo, fecha, filas, rechazadas, monto, estado | |
| `bitacora` | `id` | ts, usuario_id, accion, registro, detalle | Solo inserción |

**Vistas principales:**
- `v_facturas` (con costo y margen).
- `v_egresos` (con la naturaleza efectiva: la de `_cierre` si el mes está cerrado, si no la de la categoría).
- `v_tickets` (horas a cobrar, valor y costo: de `_cierre` o calculados).
- `v_bolsas_mes`, `v_periodos`, `v_resultado_mes` y `v_estado_cierre` (vistas sin parámetro: una fila por mes).
- `v_pendientes_inicio` (una sola fila con los conteos de las tarjetas del Inicio y las insignias del menú) y `v_bitacora` (bitácora con fecha legible, nombre del usuario y registro resuelto; la bitácora es inmutable, D18).
- `v_cuadre_migracion`.
- Vistas `v_reporte_*_mes` (una fila por mes × dimensión, filtradas por rango desde el front): `v_reporte_servicios_mes`, `v_reporte_segmentos_mes`, `v_reporte_categorias_mes`, `v_reporte_contratos_mes`, `v_reporte_tecnicos_mes` y `v_reporte_clientes_mes`.

**RPC de negocio (cada una valida, escribe y registra en la bitácora en una sola transacción):**
- Facturas: `emitir_factura`, `guardar_borrador`, `eliminar_borrador`, `anular_factura`.
- Egresos: `registrar_egreso`, `aprobar_egreso`, `rechazar_egreso`, `vincular_egreso`, `eliminar_egreso`, `anular_egreso`.
- Maestros: `eliminar_maestro` (solo un registro sin ninguna referencia y no migrado) y `uso_maestro` (lectura de sus referencias).
- Horas: `registrar_horas`.
- Clientes: `unificar_clientes`.
- Lotes: `contabilizar_lote`, `revertir_lote`.
- Cierre: `cerrar_mes`, `reabrir_mes`.
- Parámetros: `guardar_parametros`.

Los maestros simples (servicios, contratos, proyectos, técnicos y categorías) usan insert y update directos bajo RLS, con el trigger de bitácora. **Excepción, el borrado (D38):** no hay `delete` directo; un maestro sin uso se elimina solo con la RPC `eliminar_maestro`, y el trigger de bitácora deja «Eliminar <entidad>».

---

## Riesgos y hallazgos del diseño

### 🔴 Crítico
- [ ] **Sin respaldos automáticos en el plan gratuito.** Categoría: base de datos / operación.
  - **Problema:** Supabase Free no hace respaldos diarios. Un `delete` equivocado o una migración fallida podría borrar datos financieros sin forma de recuperarlos.
  - **Cómo resolverlo:**
    - Respaldo propio desde el día uno con el workflow `respaldo.yml` (A17).
    - **Probar la restauración** en staging una vez por mes; un respaldo que nunca se restauró no está probado.
    - Antes de cada migración a producción, sacar un respaldo manual. Esto coincide con el flujo de DevOps: *deploy-preflight* exige un backup verificado.
  - **Plan B:** pasar a Supabase Pro (~US$25/mes) cuando el sistema entre en producción con datos reales.

  ```yaml
  # .github/workflows/respaldo.yml (extracto)
  on: { schedule: [{ cron: '0 9 * * *' }], workflow_dispatch: {} }
  jobs:
    dump:
      runs-on: ubuntu-latest
      steps:
        - run: pg_dump "$DB_URL" -Fc -f sifi.dump && age -r "$AGE_PUB" -o sifi.dump.age sifi.dump
          env: { DB_URL: '${{ secrets.SIFI_PROD_DB_URL }}', AGE_PUB: '${{ secrets.AGE_PUBLIC_KEY }}' }
        - uses: actions/upload-artifact@v4
          with: { name: 'sifi-${{ github.run_id }}', path: sifi.dump.age, retention-days: 30 }
  ```

### 🟠 Alto
- [ ] **Pausa por inactividad.** Categoría: operación.
  - **Problema:** el proyecto gratuito se pausa tras 7 días sin uso, por ejemplo en vacaciones.
  - **Cómo resolverlo:** el mismo workflow diario hace una consulta, y eso cuenta como actividad. Además, documentar cómo reactivar el proyecto desde el panel.
- [ ] **Reglas duplicadas entre `dominio/` y SQL (A4).** Categoría: arquitectura.
  - **Problema:** si cambia una regla en un lado y no en el otro, la pantalla dice "lista para emitir" y la base de datos la rechaza, o al revés.
  - **Cómo resolverlo:**
    - La base de datos solo aplica **invariantes**: mes abierto, unicidad, referencias del mismo cliente, montos válidos y permisos.
    - Las **advertencias** (duplicados probables, margen bajo, jornadas de más de 16 h) viven solo en `dominio/`, porque no bloquean.
    - Un test por regla en cada capa, con el mismo ID de caso de prueba.
    - Los textos de error del servidor se devuelven con un código (`MES_CERRADO`, `FACTURA_DUPLICADA`…) que `dominio/` traduce.

### 🟡 Medio
- [ ] **Egresos «NOT approved» frente al cierre (D9).** Categoría: datos.
  - **Problema:** el trigger de mes cerrado (A8) impediría aprobarlos.
  - **Cómo resolverlo:** depende de la pregunta abierta 1 del OnePage. Si se elige la opción (b), la RPC `decidir_egreso_migrado` sería la única excepción al trigger, con una bitácora reforzada. Recomiendo la opción (c): decidirlos antes de migrar, sin excepción en el código.
- [ ] **Reportes calculados en vivo.** Categoría: escalabilidad.
  - **Problema:** con unas 13,000 filas, las vistas responden bien. Si el histórico crece mucho, los reportes de varios años se pondrán lentos.
  - **Cómo resolverlo:** índices por `fecha` y referencias desde el inicio. Más adelante, una vista materializada por mes cerrado (los meses cerrados no cambian, así que cachearlos es seguro). **No hacerlo antes de medir.**
- [ ] **Tamaño del payload de la carga masiva.** Categoría: escalabilidad.
  - **Problema:** 10,000 filas en una sola RPC pueden acercarse al límite de tiempo.
  - **Cómo resolverlo:** dentro de la RPC, insertar en bloque desde `jsonb_to_recordset`, en lugar de fila por fila. Si aun así pasa del límite, partir en bloques de 2,000 filas dentro del mismo lote, con el estado `en_proceso`.

### 🟢 Bajo
- [x] **Prototipo en la raíz del repositorio.**
  - **Cómo resolverlo:** moverlo a `prototipo/` cuando se cree el proyecto Vue, para que no se confunda con el `index.html` de Vite.
  - Resuelto: movido a `prototipo/`.

---

## Seguridad (resumen)

- **RLS activo en todas las tablas.** No hay acceso anónimo y sin sesión no se lee nada.
- **Lectura por rol (migración 014):** `bitacora`, `egresos`, `facturas`, `factura_lineas`, `notas_credito`, `nota_credito_lineas`, `lotes` y `lote_documentos` solo las leen `admin`, `finanzas`, `operaciones` y `gerencia`; `consulta` no las lee por API. El resto de las tablas sigue abierto a cualquier usuario activo.
- **Excepción al patrón «toda vista es `security_invoker`» (Gate 1 de la 014, opción A1):** cuatro vistas leen con los permisos de su dueño (`security_invoker = false`): `v_periodos`, `v_resultado_mes`, `v_pendientes_inicio` y `v_reporte_clientes_mes`.
  - **Razón:** `consulta` ve en Inicio (tarjetas y KPI), Horas y Productividad agregados que salen de egresos, facturas y notas, pero ya no puede leer ese detalle.
  - **Lista cerrada:** una vista nueva debe ser `security_invoker = true`; `humo_correcciones_qa` falla si aparece otra sin esa opción.
  - **Salvaguardas:** siguen filtrando por `interno.usuario_activo()` (usa `auth.uid()`, no `current_user`), `anon` no tiene `select` y nada de lo que devuelven es detalle por fila de las 8 tablas.
  - **Riesgo aceptado:** el asesor de seguridad de Supabase las marca como 0010 (`security_definer_view`).
  - **Cuidado al escribir estas vistas:** una vista invoker anidada (por ejemplo `v_egresos`) aplica el RLS de quien consulta, aunque la vista de arriba lea como dueño. Por eso no deben apoyarse en vistas invoker que lean tablas restringidas: se expande la consulta en línea.
- **Escrituras:**
  - Las tablas de movimientos se escriben **solo** por RPC: se revocan los permisos directos de `insert`, `update` y `delete` al rol `authenticated`.
  - Cada RPC valida el rol con `tiene_rol()` al inicio.
- **Llaves:** la service role solo existe en la Edge Function `admin-usuarios`, en los secretos de GitHub y en el script local de migración. El frontend solo usa la anon key.
- **Cuentas:** registro público desactivado, contraseña de 12 caracteres como mínimo y rate limiting de Auth activado (viene por defecto).
- **Cabeceras** en `vercel.json`: `Content-Security-Policy` (solo el propio origen, Supabase y Google Fonts), `X-Frame-Options: DENY` y `Referrer-Policy`.
- **Archivos:** la carga masiva lee el archivo **en el navegador** y no lo sube a ningún storage. No se guardan archivos de terceros.
- **Auditoría:** se hará con **Auditor** antes del primer deploy a producción, con foco en RLS, las RPC y la bitácora.

---

## Fortalezas que se heredan del prototipo

- Las reglas de negocio ya están probadas en la interacción: 41 escenarios y los textos de error ya validados.
- La experiencia ya pasó una revisión de UX (contraste, teclado y móvil). La capa `app.css` se reutiliza tal cual.
- El modelo conceptual (factura → líneas ← egresos y tickets, periodo como candado) es simple y relacional: encaja de forma natural en Postgres.

---

## Siguientes pasos

1. ~~**Data/DBA:** revisar el modelo de datos, los índices y las políticas RLS, y redactar las primeras migraciones.~~ Hecho en [03-modelo-datos.md](03-modelo-datos.md).
2. Resolver las preguntas abiertas 1 (egresos NOT approved) y 2 (roles finales) del OnePage.
3. **Developer:** crear el esqueleto (Vite, router, shell, DS, auth) y construir en el orden sugerido en [01-epicas.md](01-epicas.md). La base es EP-11 + maestros + migración.
4. **DevOps:** configurar los dos proyectos de Supabase, Vercel y los workflows `ci.yml` y `respaldo.yml` antes de cargar datos reales.
