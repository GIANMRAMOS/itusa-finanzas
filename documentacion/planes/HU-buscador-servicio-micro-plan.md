# Micro-plan — Buscador de servicio (lupa + modal con combos Línea → Tipo → Unidad) en las líneas de la factura

> Autor: dev-planner · 2026-12-08
>
> Pedido del usuario: «Al registrar una nueva factura, en la sección para seleccionar el servicio debe existir una lupa al costado de la opción *Elige un servicio*. Al seleccionar la lupa se abre un modal para elegir el servicio correcto con combos relacionados de Línea, Tipo y Unidad. Al elegir, el modal se cierra y regresa a la pantalla anterior con el valor seleccionado. El modal no debe desaparecer si no se presiona la X arriba a la derecha.»
>
> Interpretación acordada con el orquestador (no hay HU formal ni Gherkin): combos en cascada Línea (prefijo del código, con el nombre de `LINEAS`) → Tipo (LA/LI/HW con su nombre) → Unidad (columna `unidad`); debajo, la lista de servicios que cumplen (código · nombre · precio ref.). Elegir un servicio cierra el modal y lo aplica a la línea igual que el `<select>` (`aplicarServicio`). Aunque quede un solo servicio, hay que elegirlo explícitamente (no se auto-cierra). Solo se cierra con la X o al elegir; no con clic en el fondo ni con Escape.
>
> Código leído: `components/form/LineasFactura.vue` y su spec, `components/layout/PanelLateral.vue`, `AppShell.vue`, `Icono.vue`, `components/datos/TablaDatos.vue` (props y modo tarjetas), `components/form/Campo.vue` (props), `dominio/servicio.ts`, `dominio/catalogos.ts`, `dominio/factura.ts` (`ServicioFactura`, `aplicarServicio`), `servicios/servicios.ts` (`FilaServicio`), `views/facturacion/FacturaFormPanel.vue`, `views/maestros/contratos/ContratoPanel.vue` (solo el selector de servicio), `styles/app.css` (drawer, `.app-cin`, `.app-x`, responsive) y `AppShell.spec.ts` (inert y Escape del panel).
> No leído en detalle: `ServicioPanel.vue` (solo se sabe de `OPCIONES_UNIDAD` por el orquestador; en `catalogos.ts` existe `UNIDADES`), los specs de `FacturaFormPanel*` y la parte de plantilla de `TablaDatos.vue` más allá de la línea 60.

---

## Patrón arquitectónico detectado

SPA modular Vue 3 + Pinia + TS, igual que los EP anteriores:

| Pieza | Patrón establecido | Cómo se aplica aquí |
|---|---|---|
| Reglas | `src/dominio/*.ts` con funciones puras y probadas en `src/dominio/__tests__` (p. ej. `filtrarServicios`, `serviciosOfrecibles` en `dominio/servicio.ts`) | La cascada de filtros va en `dominio/servicio.ts` como funciones puras |
| Componentes de formulario | `src/components/form/*` sin store: reciben datos por props y devuelven por `v-model`/emits (`LineasFactura` recibe `servicios` del panel) | `BuscadorServicio.vue` en `components/form/`, recibe `servicios` por prop y emite `elegir(codigo)`; no toca stores (reutilizable en `ContratoPanel`) |
| Superposiciones | `PanelLateral.vue` en `components/layout/`: `Teleport defer to="#paneles"` (fuera del fondo inerte, dentro de `#app` para heredar los estilos de foco), `role="dialog"`, `aria-modal`, foco al abrir y devolución al cerrar, cabecera `.app-dhead` con botón `.app-x` (44×44) + `Icono nombre="x"` | Componente nuevo `components/layout/ModalDialogo.vue` con la misma receta, centrado y **sin** cierre por fondo ni por Escape |
| Íconos | `Icono.vue` con mapa `TRAZOS`; **ya existe `search`** (lupa) | Se usa `<Icono nombre="search" />`; no hace falta agregar ícono |
| Selects | `Campo tipo="select"` con `OpcionCampo {valor, texto}` y etiqueta visible; en tablas editables, `<select class="app-cin">` con `aria-label` | Los tres combos del modal usan `Campo tipo="select"` dentro de `.app-form` |
| Tablas | `TablaDatos` (modo tarjetas a ≤600 px con `data-label`), `filasAbribles=false` para tablas sin detalle, slots `celda-<clave>` | La lista de resultados del modal es un `TablaDatos` con columna «Elegir» (botón en slot) |
| Estilos | Solo `itusa-ds.css` + `app.css` con clases `app-*`, tokens del DS, objetivos táctiles de 44 px a ≤600 px y con `pointer: coarse` | Clases nuevas en `app.css`: `.app-modal`, `.app-mscrim`, `.app-mbody`, `.app-cserv`, `.app-ibtn` |

### Hallazgos que condicionan el diseño

- **H1 · El Escape del panel de factura.** `PanelLateral` escucha `keydown` en `document` (fase burbuja) y emite `cerrar` con Escape; `AppShell` también escucha `keydown` en `document` (cierra el menú). Si el modal no hace nada, pulsar Escape con el modal abierto **cierra el panel de factura entero y se pierde lo escrito**. Solución sin tocar `PanelLateral`: `ModalDialogo` registra su listener en **`window` con `capture: true`**; `window` está antes que `document` en la ruta de propagación (también cuando el evento se despacha sobre el propio `document`, como hace `AppShell.spec.ts`), así que con Escape hace `preventDefault()` + `stopPropagation()` y ningún listener de `document` lo ve. Se elige `window` y no `document` en captura porque, si el evento se despacha sobre `document`, ambos listeners estarían «en el objetivo» y el orden entre captura y burbuja allí depende de la implementación (jsdom vs. navegador).
- **H2 · `overflow` del body.** `PanelLateral` pone `document.body.style.overflow = 'hidden'` y lo deja en `''` al desmontarse. Si el modal hiciera lo mismo, al cerrarlo dejaría la página con scroll mientras el panel sigue abierto. `ModalDialogo` debe **guardar el valor previo y restaurarlo**, no forzar `''`.
- **H3 · El tipo del prop `servicios`.** `LineasFactura` declara `servicios: readonly ServicioFactura[]` (`codigo`, `nombre`, `precio_ref`): no conoce `linea`, `tipo` ni `unidad`. `FacturaFormPanel` ya le pasa `FilaServicio` (que sí los tiene), así que basta con ampliar el tipo del prop; el único otro consumidor es `LineasFactura.spec.ts`, cuyo fixture hay que completar.
- **H4 · Teleport en pruebas.** El modal se monta con `v-if` (solo existe abierto), así que los specs actuales de `LineasFactura` y `FacturaFormPanel` no necesitan `#paneles` mientras no abran el modal. Los specs nuevos sí: `document.body.innerHTML = '<div id="paneles"></div>'` + `attachTo: document.body`, como `PanelFormulario.spec.ts`.
- **H5 · Foco de vuelta a la lupa.** La fila de `TablaDatos` usa `:clave-fila="(f) => f.indice"`; al aplicar el servicio se reemplaza la línea pero el `<tr>` conserva su clave, así que el botón lupa sigue siendo el mismo elemento. Con la receta de `PanelLateral` (guardar `document.activeElement` al montar y devolverle el foco al desmontar si sigue en el documento) basta. Como respaldo, si el elemento ya no está en el documento no se hace nada (no se lanza error).

## Desviación de arquitectura

- ¿Se necesita desviarse? **NO.**
- `ModalDialogo.vue` es un componente nuevo de `layout/`, hermano de `PanelLateral` y hecho con la misma receta (Teleport a `#paneles`, `role="dialog"`, `aria-modal`, `.app-dhead` + `.app-x`). No hay cambio de modelo de datos, ni de store, ni de RPC, ni de rutas: el modal es estado local de `LineasFactura`, no una ruta hija con `meta.panel`. Afecta a un solo flujo (líneas de factura). No dispara GATE 1.
- Única novedad técnica: el listener de teclado en `window` con captura para frenar el Escape (H1). Es una decisión local de `ModalDialogo` y no cambia `PanelLateral`.

## Archivos a crear/modificar

### Chunk A — dominio (independiente)

- `src/dominio/servicio.ts` — **modificar** — agregar, sin tocar lo existente:
  - `interface ServicioBuscable { codigo: string; nombre: string; linea: string; tipo: string; unidad: string; precio_ref: number | null }` (estructuralmente compatible con `ServicioFactura` y con `FilaServicio`; se define aquí para no importar `factura.ts` desde `servicio.ts`).
  - `interface FiltroServicio { linea: string; tipo: string; unidad: string }` donde `''` significa «todas»; `filtroServicioVacio()`.
  - `cambiarFiltroServicio(filtro, campo: 'linea' | 'tipo' | 'unidad', valor): FiltroServicio` — cascada: cambiar `linea` reinicia `tipo` y `unidad`; cambiar `tipo` reinicia `unidad`; cambiar `unidad` no reinicia nada. Devuelve un objeto nuevo.
  - `opcionesBuscadorServicio(servicios: readonly ServicioBuscable[], filtro: FiltroServicio): { lineas, tipos, unidades: {valor, texto}[]; resultados: ServicioBuscable[] }`:
    - `lineas`: primero `{ valor: '', texto: 'Todas las líneas' }`, luego solo las líneas presentes en `servicios`, en el orden de `LINEAS`, con texto `MI · Managed IT Services for Business`; una línea desconocida (no está en `LINEAS`) va al final con su código como texto.
    - `tipos`: `{ '', 'Todos los tipos' }` + los tipos presentes **entre los servicios de la línea elegida** (o de todos si `linea === ''`), en orden LA, LI, HW, texto `LA · Mano de obra`.
    - `unidades`: `{ '', 'Todas las unidades' }` + las unidades presentes entre los servicios que cumplen línea y tipo, en el orden de `UNIDADES` y luego alfabético para las que no estén ahí; se ignoran unidades vacías.
    - `resultados`: servicios que cumplen los tres filtros (comparación exacta), ordenados por `codigo`.
  - Es puro: no lee stores ni importa tipos de `components/` (devuelve `{valor, texto}` planos, que son compatibles con `OpcionCampo`).
- `src/dominio/__tests__/servicio.buscador.spec.ts` — **crear** — pruebas de lo anterior (ver plan de pruebas). Si ya existe `src/dominio/__tests__/servicio.spec.ts`, se puede agregar ahí un `describe` en vez de crear archivo; el builder decide al verlo (no se verificó si existe).

### Chunk B — modal genérico (independiente de A)

- `src/components/layout/ModalDialogo.vue` — **crear** — modal centrado reutilizable:
  - Props: `titulo: string`, `kicker?: string`. Emit: `cerrar: []`. Slot por defecto.
  - Plantilla: `<Teleport defer to="#paneles">` con `<div class="app-mscrim">` **sin** `@click`, y `<div ref class="app-modal" role="dialog" aria-modal="true" :aria-labelledby="idTitulo" tabindex="-1">`; cabecera `.app-dhead` (kicker + `<h2 :id="idTitulo">`) y botón `.app-x` `aria-label="Cerrar"` con `Icono nombre="x"`, que es el único que emite `cerrar`; cuerpo `.app-mbody` con el slot. `idTitulo` único por instancia (`useId()` de Vue 3.5 si está disponible; si no, un contador del módulo).
  - Al montar: guardar `document.activeElement`; guardar `document.body.style.overflow` previo y poner `'hidden'`; **foco a la X**; `window.addEventListener('keydown', alTeclear, { capture: true })`.
  - `alTeclear`: con `Escape` → `preventDefault()` + `stopPropagation()` (no cierra nada, H1). Con `Tab`/`Shift+Tab` → focus trap: recorrer los enfocables visibles dentro de `.app-modal` (`button, select, input, textarea, a[href], [tabindex]:not([tabindex="-1"])` sin `disabled`) y, si el foco está en el último (o primero con Shift) o fuera del modal, llevarlo al primero (o al último) con `preventDefault()`.
  - Al desmontar: quitar el listener, restaurar el `overflow` previo (H2) y devolver el foco al elemento guardado si sigue en el documento.
  - No guarda estado de negocio; no sabe nada de servicios.
- `src/components/layout/__tests__/ModalDialogo.spec.ts` — **crear**.
- `src/styles/app.css` — **modificar** — bloque nuevo «Modal centrado» después del de «Panel lateral»:
  - `.app-mscrim { position: fixed; inset: 0; background: var(--color-bg-overlay); z-index: 50; }` (encima del drawer 40/41, debajo del toast 60).
  - `.app-modal { position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%); z-index: 51; width: min(720px, calc(100vw - 32px)); max-height: calc(100dvh - 32px); display: flex; flex-direction: column; background: var(--color-bg-page); border-radius: var(--radius-modal); box-shadow: var(--elevacion-alta); outline: none; overflow: hidden; }`.
  - `.app-mbody { flex: 1; overflow-y: auto; padding: var(--space-24) var(--space-32); display: grid; gap: var(--space-16); min-height: 0; }`; en `@media (max-width: 600px)`: `.app-mbody { padding: var(--space-16); }` y `.app-modal { width: calc(100vw - 16px); max-height: calc(100dvh - 16px); }`. `.app-dhead` ya se ajusta solo a ≤900/≤600.
  - Ver también las clases de la lupa en el chunk C (mismo archivo: si A/B/C se paralelizan, el CSS lo toca un solo builder).

### Chunk C — buscador y lupa (depende de A y B)

- `src/components/form/BuscadorServicio.vue` — **crear** — contenido del modal, reutilizable (factura hoy, contrato mañana):
  - Props: `servicios: readonly ServicioBuscable[]`, `titulo?: string` (por defecto «Buscar servicio»), `contexto?: string` (kicker, p. ej. «Línea 2»). Emits: `elegir: [codigo: string]`, `cerrar: []`.
  - Envuelve `ModalDialogo` y reenvía `cerrar`. Estado local `filtro = ref(filtroServicioVacio())`; `opciones = computed(() => opcionesBuscadorServicio(props.servicios, filtro.value))`; cada combo hace `filtro.value = cambiarFiltroServicio(filtro.value, campo, valor)`.
  - Tres `Campo tipo="select"` en `.app-form` con ids fijos `bsv-linea`, `bsv-tipo`, `bsv-unidad` y etiquetas «Línea», «Tipo», «Unidad».
  - Debajo, un texto con el conteo, con `role="status"` y `aria-live="polite"`: «N servicios» / «1 servicio».
  - `TablaDatos` con `:filas="opciones.resultados"`, `:clave-fila="(s) => s.codigo"`, `sin-orden`, `:tamano-pagina="0"`, `:filas-abribles="false"`, columnas Código, Nombre, Precio ref. (`formatoMoneda`, `—` si `null`, numérica) y «Elegir» (etiqueta vacía) con slot `celda-elegir`: `<button type="button" class="itu-btn itu-btn--secondary itu-btn--s" :aria-label="`Elegir ${s.codigo} · ${s.nombre}`" @click="emit('elegir', s.codigo)">Elegir</button>`. Vacío: `{ titulo: 'Sin servicios', sub: 'Cambia la línea, el tipo o la unidad.' }`. Solo botón, sin clic en la fila: evita el doble evento (clic en el botón que sube al `<tr>`) y el teclado ya queda resuelto por el botón.
  - Aunque `resultados.length === 1`, no emite nada por su cuenta.
- `src/components/form/__tests__/BuscadorServicio.spec.ts` — **crear**.
- `src/components/form/LineasFactura.vue` — **modificar**:
  - Prop: `servicios: readonly ServicioBuscable[]` (H3). `aplicarServicio` sigue recibiendo el objeto: es compatible con `ServicioFactura`.
  - Extraer de `elegirServicio` una función `aplicarCodigo(indice, codigo)` (la búsqueda en `props.servicios` + `reemplazar`). El `@change` del select y el `elegir` del modal la usan las dos: mismo comportamiento.
  - Estado `lineaBuscando = ref<number | null>(null)`.
  - Celda servicio: envolver en `<div class="app-cserv">` el `<select>` actual (sin cambios: mismas clases, `aria-label` y opción «Elige un servicio») y, a su derecha, `<button type="button" class="app-ibtn" :aria-label="`Buscar servicio de la línea ${fila.indice + 1}`" aria-haspopup="dialog" @click="lineaBuscando = fila.indice"><Icono nombre="search" /></button>`.
  - Al final de la plantilla: `<BuscadorServicio v-if="lineaBuscando !== null" :servicios="servicios" :contexto="`Línea ${lineaBuscando + 1}`" @elegir="..." @cerrar="lineaBuscando = null" />`; `elegir` hace `aplicarCodigo(lineaBuscando, codigo)` y luego `lineaBuscando = null`.
  - Borde: si la línea que se busca se quita mientras el modal está abierto: no puede pasar (el scrim tapa el botón «Quitar»), pero `aplicarCodigo` ya ignora índices inexistentes (`if (!linea) return`).
- `src/components/form/__tests__/LineasFactura.spec.ts` — **modificar** — completar el fixture `SERVICIOS` con `linea`, `tipo` y `unidad` y agregar los casos de la lupa (ver plan de pruebas).
- `src/styles/app.css` — **modificar** (mismo bloque que el chunk B o junto a `.app-cin`):
  - `.app-cserv { display: flex; align-items: center; gap: var(--space-4); min-width: 0; }` y `.app-cserv select.app-cin { flex: 1; min-width: 0; }` (en tabla de escritorio conserva el `min-width: 160px` de `select.app-cin` si el builder lo ve necesario; a 375 px no debe desbordar la tarjeta).
  - `.app-ibtn { width: 36px; height: 36px; flex: none; display: grid; place-items: center; border: var(--border-width) solid var(--color-border-default); border-radius: var(--radius-xs); background: var(--color-bg-surface); color: var(--color-icon-strong); }`, `.app-ibtn:hover { background: var(--color-bg-brand-subtle); }`.
  - En `@media (max-width: 600px)` y en `@media (pointer: coarse)`: `.app-ibtn { width: 44px; height: 44px; }` (misma altura que `.app-cin` móvil).
  - En modo tarjetas (≤600 px) la celda servicio es `td` flex con la etiqueta «Servicio» a la izquierda: verificar a 375 px que `.app-cserv` ocupa el resto (`flex: 1`) y que select + lupa caben sin scroll horizontal; si no, agregar `.itu-table.app-cards td .app-cserv { flex: 1; }`.
- `src/views/facturacion/FacturaFormPanel.vue` — **sin cambios** esperados: `serviciosDelSelector` ya entrega `FilaServicio` (con `linea`, `tipo`, `unidad`). Solo confirmar que `vue-tsc` no se queja.

### Paralelización

- **A** (dominio + su spec) y **B** (`ModalDialogo` + su spec + CSS del modal) no se solapan y pueden ir en paralelo.
- **C** depende de A y B. Si B y C los hacen builders distintos, el CSS de la lupa lo agrega el de C en un bloque aparte de `app.css` para no pisar el del modal.

### Fuera de alcance (sugerencias aparte)

- `ContratoPanel.vue` tiene el mismo selector («Servicio base», `Campo tipo="select"`). `BuscadorServicio` queda listo para reutilizarse ahí (recibe servicios, emite el código), pero **no** se toca en esta tarea.
- Precargar los combos según el servicio que ya tiene la línea (p. ej. abrir con Línea = MI si la línea tiene `MI:HD:LA`). Sería una mejora útil, pero no se pidió.
- Agregar un campo de texto para buscar por nombre dentro del modal (`filtrarServicios` ya existe). Tampoco se pidió.

## Plan de pruebas

Vitest + @vue/test-utils, con el estilo de `src/dominio/__tests__` y `src/components/form/__tests__`. Fixture común sugerido (6 servicios): `MI:HD:LA` (Hora), `MI:MS:LA` (Mes), `MI:LC:LI` (Licencia), `BI:PC:LA` (Hora), `BI:PC:HW` (Unidad), `NC:PT:LA` (Punto, `precio_ref: null`).

### Dominio — `servicio.buscador.spec.ts`

- Camino feliz:
  - Sin filtro, `lineas` = «Todas las líneas» + MI, BI, NC (en orden de `LINEAS`, con su nombre largo); no aparecen líneas sin servicios (IN, CI, AD).
  - Con `linea: 'MI'`, `tipos` = Todos + LA, LI (no HW); `unidades` = Todas + Hora, Mes, Licencia; `resultados` = los 3 de MI ordenados por código.
  - Con `MI` + `LA`, `unidades` = Todas + Hora, Mes (orden de `UNIDADES`); con `MI` + `LA` + `Mes`, `resultados` = `[MI:MS:LA]`.
  - Textos: tipo `LA · Mano de obra`, línea `MI · Managed IT Services for Business`.
- Cascada (`cambiarFiltroServicio`): cambiar `linea` reinicia `tipo` y `unidad`; cambiar `tipo` reinicia solo `unidad`; cambiar `unidad` no toca los demás; no muta el objeto de entrada.
- Bordes / error:
  - Lista vacía → solo las opciones «Todas…» y `resultados: []`.
  - Filtro con una combinación que no existe (p. ej. `{ linea: 'NC', tipo: 'HW', unidad: '' }`) → `resultados: []`, sin lanzar.
  - Una línea desconocida (`ZZ:AA:LA` con `linea: 'ZZ'`) aparece al final con su código como texto.
  - Unidad vacía (`''`) no genera opción; una unidad que no está en `UNIDADES` (p. ej. «Paquete») va después de las conocidas.

### `ModalDialogo.spec.ts` (con `#paneles` y `attachTo: document.body`)

- Renderiza `role="dialog"`, `aria-modal="true"` y `aria-labelledby` apuntando al `h2` con el título; el foco inicial queda en la X (`aria-label="Cerrar"`).
- Clic en la X → emite `cerrar` una vez.
- Clic en `.app-mscrim` → **no** emite `cerrar`.
- `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))` → no emite `cerrar`; y un listener espía en `document` **no** recibe el evento (prueba de H1).
- Focus trap: con el foco en el último enfocable, `Tab` lo lleva al primero (la X); con el foco en la X, `Shift+Tab` lo lleva al último. (En jsdom, Tab no mueve el foco solo: la prueba despacha el `keydown` y comprueba `document.activeElement` y que se llamó a `preventDefault`.)
- Al desmontar, el foco vuelve al botón que estaba enfocado antes de montar, y `document.body.style.overflow` vuelve a su valor previo (probar con un previo `'hidden'` → queda `'hidden'`).

### `BuscadorServicio.spec.ts`

- Camino feliz: elegir Línea «MI», Tipo «LA», Unidad «Mes» en los combos → la tabla muestra solo `MI:MS:LA` y el conteo dice «1 servicio»; clic en «Elegir» → emite `elegir` con `'MI:MS:LA'`.
- Cascada en la UI: tras elegir Línea «MI», el combo Tipo no ofrece «HW»; cambiar la línea a «BI» devuelve Tipo y Unidad a «Todos/Todas».
- Un solo resultado → no emite `elegir` por su cuenta (no se auto-cierra).
- Sin resultados → muestra «Sin servicios».
- Precio `null` → muestra «—».
- El botón tiene `aria-label="Elegir MI:MS:LA · …"`.

### `LineasFactura.spec.ts` (casos nuevos; los existentes deben seguir pasando con el fixture completado)

- Cada línea muestra, junto al select, un botón con `aria-label="Buscar servicio de la línea N"` y la opción «Elige un servicio» sigue siendo la primera del select.
- Clic en la lupa de la línea 2 → aparece el diálogo con kicker «Línea 2»; elegir `MI:MS:LA` → el diálogo desaparece y `lineas[1]` queda con `servicio: 'MI:MS:LA'`, `precio: '1850'` y la descripción completada solo si estaba vacía (mismo resultado que el select); `lineas[0]` no cambia; el select de la línea 2 muestra el valor elegido.
- Línea con `tickets` → elegir por el modal conserva los `tickets` (igual que el caso del select).
- Clic en la X → el diálogo desaparece y las líneas no cambian; el foco vuelve a la lupa.
- Escape con el diálogo abierto → el diálogo sigue abierto.

### Integración — `FacturaFormPanel` (en `src/views/__tests__/`, con el montaje que usan los specs de factura)

- En `/facturacion/nueva`, abrir la lupa de la línea 1, pulsar Escape → el modal sigue abierto, el panel `.app-drawer` «Nueva factura» sigue abierto y la ruta sigue siendo la del formulario (H1 extremo a extremo).
- Elegir un servicio desde el modal → el total y la validación del panel se recalculan como con el select.
- Solo aparecen servicios activos, más el que ya usa el borrador (mismo `serviciosDelSelector`).

### Criterios de aceptación (derivados del pedido; no hay Gherkin formal)

1. **Dado** el formulario de nueva factura con una línea, **cuando** miro la celda Servicio, **entonces** veo el select «Elige un servicio» y una lupa a su derecha.
2. **Dado** que pulso la lupa, **entonces** se abre un modal con los combos Línea, Tipo y Unidad y la lista de servicios.
3. **Dado** que elijo una Línea, **entonces** Tipo solo ofrece los tipos que existen en esa línea, y Unidad solo las unidades que existen para Línea + Tipo.
4. **Dado** que pulso «Elegir» en un servicio, **entonces** el modal se cierra y la línea queda con ese servicio, su precio de referencia y la descripción (si estaba vacía).
5. **Dado** el modal abierto, **cuando** hago clic fuera o pulso Escape, **entonces** el modal **no** se cierra (y el panel de factura tampoco).
6. **Dado** el modal abierto, **cuando** pulso la X arriba a la derecha, **entonces** se cierra sin cambiar la línea y el foco vuelve a la lupa.
7. **Dado** un ancho de 375 px, **entonces** la lupa mide al menos 44×44, cabe junto al select sin scroll horizontal y el modal entra en la pantalla con su cuerpo desplazable. (Verificación manual o visual: jsdom no calcula layout.)

### Preguntas abiertas (no bloquean; se aplica la decisión indicada)

- ¿Tipo y Unidad deben estar deshabilitados hasta elegir Línea? Decisión del plan: **habilitados**, con «Todos/Todas» por defecto y opciones acotadas por lo elegido antes; la lista se ve desde el inicio.
- ¿El modal debe abrir con los combos precargados según el servicio actual de la línea? Decisión: **no** (queda como sugerencia).
