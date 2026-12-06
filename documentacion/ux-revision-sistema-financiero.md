# Revisión UX — ITUSA Sistema financiero (`prototipo/itusa-sistema-financiero.html`) — 06/12/2026

## Objetivo del usuario y dispositivos
Equipo interno de IT USA Services (administración y finanzas, account managers): registrar facturas, egresos y horas, cargar archivos en lote, mantener los maestros y cerrar el mes sin descuadres. El uso principal es en escritorio. El celular sirve para consultas y acciones rápidas: revisar pendientes, aprobar o registrar algo puntual.

## Método
Recorrí los 41 escenarios de la demo y el inicio en tres anchos: escritorio (1139 px), tablet (768 px) y móvil (375 px). Medí desbordes horizontales, contraste AA de cada texto visible, tamaño de los objetivos táctiles, tamaño de letra de los controles y acceso por teclado. También probé de punta a punta el flujo de emitir una factura.

## Flujo (sin cambios funcionales)
Inicio (pendientes que afectan el cierre) → acción en un panel lateral (formulario + validación en vivo + confirmar advertencias) → aviso de resultado → registro en la Bitácora. Estados cubiertos por la demo: vacío (Facturación sin resultados), error (formularios con errores bloqueantes), advertencia (confirmación obligatoria), bloqueado (mes cerrado, lote con dependencias) y éxito (aviso).

## Comportamiento responsive (después de la revisión)
- **Móvil (≤ 600 px):**
  - El menú lateral pasa a un botón ☰ con fondo oscuro detrás, que se cierra tocando fuera o con Esc.
  - Las tablas de listado se muestran como **tarjetas**, con la etiqueta de cada dato a la izquierda. Como el orden por columna depende de los encabezados y estos se ocultan, se reemplaza por un selector **"Ordenar por"**.
  - Los filtros y la búsqueda ocupan el ancho completo y los botones de acción se reparten el ancho.
- **Tablet (601–1100 px):** el menú lateral también se abre con el botón ☰. Las tablas quedan en formato tabla con desplazamiento dentro de su caja. Los paneles de dos columnas pasan a una.
- **Escritorio (≥ 1100 px):** layout completo. Las secciones a media columna se apilan hasta 1360 px para que las tablas respiren.

## Hallazgos y correcciones (priorizados por impacto)

### 🔴 Alto impacto — corregidos
- **Tags de estado sin contraste AA.** Verde, ámbar y rojo sobre su fondo daban entre 3.5 y 4.1:1, en cientos de tags. Era la señal principal de estado de cada fila.
  - **Corrección:** el texto del tag pasa a marino (`--color-text-strong`) y el color de estado queda en un punto delante. Se lee mejor y el color sigue sin ser la única señal.
- **Filas clicables sin acceso por teclado** (Horas y tickets). Solo se podían abrir con el mouse.
  - **Corrección:** el primer dato de esas filas se vuelve un link enfocable que hace lo mismo que la fila.
- **Zoom automático en iOS.** La búsqueda, los filtros y las celdas editables tenían 13–14 px, y iOS acerca la pantalla al tocarlos.
  - **Corrección:** 16 px en móvil.
- **Objetivos táctiles < 44 px en móvil.** Chips, botones chicos, paginación, links de tabla, celdas editables y casillas.
  - **Corrección:** todos con al menos 44 px en móvil o con pantalla táctil.
- **Tablas ilegibles en móvil.** Había que deslizar de lado tablas de 8–10 columnas.
  - **Corrección:** se muestran como tarjetas con etiqueta + selector de orden. No se pierde ninguna función.

### 🟡 Medio impacto — corregidos
- **El foco se perdía tras cada clic.** Al elegir un chip o un filtro, quien navega con teclado volvía al inicio de la página.
  - **Corrección:** cada botón tiene una clave estable y el foco se mantiene entre repintados.
- **Panel lateral sin foco contenido.** Se podía tabular hacia la página de atrás, y al cerrar el foco no volvía al botón que lo abrió.
  - **Corrección:** el fondo queda inactivo (`inert`) mientras el panel está abierto. Al cerrar, el foco vuelve al botón de origen.
- **Foco poco visible** en chips, links, encabezados para ordenar, botón de cerrar y menú.
  - **Corrección:** contorno de foco del DS (`--color-border-focus`) en todos los controles.
- **Kicker cian de 12 px con 3.7:1** (sección arriba del título).
  - **Corrección:** pasa a `--color-text-brand` dentro de la app. El cian queda para íconos y acentos.
- **Fechas, montos y códigos partidos en dos líneas** en anchos medios.
  - **Corrección:** esos valores no se parten. Además, padding de celda de 12 px y secciones apiladas hasta 1360 px.
- **Textos secundarios con contraste justo**: notas de pendientes críticos, campos de solo lectura, cifras negativas sobre filas resaltadas.
  - **Corrección:** se ajustaron fondos y colores, todos con tokens del DS.
- **Desborde de 3 px en móvil** en la ficha de proyecto (selectores de filtro y orden).
  - **Corrección:** los selectores se ajustan al ancho disponible.

### 🟢 Bajo impacto — pendiente, como recomendación
- **Guardar al final del panel en móvil:** en "Nueva factura" el botón Emitir queda al final, después de la validación. Conviene una barra de acciones fija al pie del panel en móvil cuando se construya el sistema real.
- **Formato de fecha:** la demo usa AAAA-MM-DD, como su fuente de datos. Si se muestra a clientes de EE. UU., usar MM/DD/YYYY, como pide el DS.
- **Datos que se pierden al recargar:** la demo lo avisa en el menú lateral. En el sistema real hace falta guardar los datos y mostrar estados de carga (skeleton) en tablas y paneles.

## Criterios verificables (para Demoleitor)
- [ ] Ningún escenario genera scroll horizontal a 375, 768 ni 1139 px (página ni panel lateral).
- [ ] Todo texto visible cumple contraste AA: 4.5:1, o 3:1 si es texto grande.
- [ ] En móvil, todo botón, chip, selector e input tiene al menos 44 px de alto.
- [ ] En móvil, ningún input, selector ni área de texto tiene letra menor a 16 px.
- [ ] Toda fila que se abre con clic también se abre con el teclado (Tab + Enter).
- [ ] Al abrir un panel lateral el foco entra en él y no se puede tabular hacia la página de atrás. Esc lo cierra y el foco vuelve al botón que lo abrió.
- [ ] Tras elegir un chip de filtro, el foco sigue en ese chip.
- [ ] En móvil las tablas de listado se ven como tarjetas y "Ordenar por" ordena igual que el encabezado en escritorio.
- [ ] En móvil el menú se abre con ☰ y se cierra tocando fuera o con Esc.
- [ ] Emitir una factura válida muestra el aviso de confirmación y deja el registro en la Bitácora.

## Coordinación necesaria
- **Con el DS de IT USA:** los colores de texto de estado del DS (`--estado-*-600` sobre `--estado-*-100`) no llegan a AA en tags de 11–12 px. Lo resolví en la capa de la app sin tocar `itusa-ds.css`. Conviene que el DS agregue tonos de texto de estado más oscuros y use el mismo patrón de tag con punto.
- **Con Developer:**
  - Al pasar a Vue, mantener el patrón de foco estable (claves por control) y el panel lateral con fondo `inert`.
  - El modo tarjetas de tablas sale de `data-label` por celda.
  - El selector "Ordenar por" debe usar el mismo estado de orden que el encabezado.
