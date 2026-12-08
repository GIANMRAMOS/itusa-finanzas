# EP-06 · Maestros de costos y parámetros — Historias de usuario

> Prioridad de la épica: **Must** · Ver [01-epicas.md](../01-epicas.md)

---

## HU-06.1: Mantener el personal y su costo hora

Como **administrador de maestros**, quiero **registrar el pago, las cargas, los otros costos y las horas productivas de cada técnico**, para **que el sistema calcule su costo hora y costee las horas registradas**.
**Prioridad:** Must

**Notas de negocio:**
- Costo mensual = pago × (1 + % cargas) + otros costos.
- Costo hora = costo mensual / horas productivas.
- Los técnicos subcontratados no tienen costo hora: se costean por sus pagos en egresos.

**Criterios de aceptación:**
```gherkin
Escenario 1: Técnico de planilla
  Dado un pago de $4,000, cargas del 20%, otros costos de $100 y 160 horas productivas
  Cuando guardo
  Entonces el costo mensual es $4,900.00 y el costo hora es $30.63
  Y aparece el aviso "Técnico guardado."

Escenario 2: Validaciones
  Dado que falta el nombre, que el pago es 0, que las cargas están fuera de 0–100% o que las horas productivas están fuera de 1–220
  Cuando reviso la validación
  Entonces se muestra el error correspondiente

Escenario 3: Planilla sin horas productivas
  Dado un técnico de planilla sin horas productivas
  Cuando reviso la validación
  Entonces se muestra "Indica las horas productivas al mes: sin ellas no hay costo hora."
  Y en el listado su costo hora aparece como "falta"

Escenario 4: Subcontratado
  Dado el rol "Subcontratado"
  Cuando reviso la validación
  Entonces se informa que su costo se registra por sus pagos en egresos y no se exigen horas productivas
```

> **Nota de ajuste (eliminar y desactivar, 2026-12-07):** el técnico suma el campo **Estado** (Activo/Inactivo), con chip y columna en el listado. Un técnico inactivo no registra horas (`TECNICO_INACTIVO`); lo ya registrado no cambia. Un técnico sin tickets se elimina según [HU-05.7](EP-05-maestros-comerciales.md#hu-057-eliminar-un-maestro-sin-uso-o-desactivarlo) (D38 y D43).

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-06.1.1 | Cálculo del costo hora | — | 1. Nuevo técnico con 4000 / 20 / 100 / 160. 2. Guardar | Costo hora $30.63 | Esc. 1 |
| CP-06.1.2 | Cargas fuera de rango | — | 1. Cargas 120 | Error de rango | Esc. 2 |
| CP-06.1.3 | Sin horas productivas | — | 1. Rol de planilla con horas vacías | Error; el listado muestra "falta" | Esc. 3 |
| CP-06.1.4 | Subcontratado | — | 1. Rol subcontratado sin horas | Solo el mensaje informativo | Esc. 4 |
| CP-06.1.5 | Pie de planilla | — | 1. Ver Personal | El total de planilla excluye a los subcontratados | Esc. 1 |

---

## HU-06.2: Mantener las categorías de gasto y su naturaleza

Como **administrador de maestros**, quiero **definir categorías y subcategorías con naturaleza (Directo, General o No operativo) y grupo**, para **que cada egreso caiga en el lugar correcto del resultado**.
**Prioridad:** Must

**Notas de negocio:**
- Grupos de costos directos: Licencias, Hardware y materiales, Técnicos y subcontratistas, y Otros directos.
- Reclasificar entre directos y generales no cambia la utilidad operativa, pero sí la utilidad bruta y los márgenes.

**Criterios de aceptación:**
```gherkin
Escenario 1: Nueva subcategoría
  Dado la categoría "Gastos de Proyectos", la subcategoría "Viáticos de proyecto", la naturaleza Directo y el grupo "Otros directos"
  Cuando guardo
  Entonces aparece en el listado
  Y queda disponible al registrar egresos

Escenario 2: Validaciones
  Dado que falta la categoría o la subcategoría, que la subcategoría ya existe, o que es directa sin grupo
  Cuando reviso la validación
  Entonces se muestra el error correspondiente

Escenario 3: Reclasificar solo hacia adelante (D6)
  Dado una subcategoría con egresos en meses cerrados y en meses abiertos
  Cuando cambio su naturaleza
  Entonces solo los egresos de los meses abiertos toman la nueva naturaleza
  Y los de los meses cerrados conservan la naturaleza con la que se cerraron
  Y se informa "N egresos de meses abiertos, $X, cambian de naturaleza; los meses cerrados no se modifican."

Escenario 4: Dejar de ser directa con egresos vinculados
  Dado una subcategoría directa con egresos vinculados
  Cuando la paso a General
  Entonces se advierte que esos vínculos dejarán de contar en los márgenes
  Y se informa que reclasificar mueve $X sin cambiar la utilidad operativa
```

> **Nota de ajuste (eliminar y desactivar, 2026-12-07):** la subcategoría suma el campo **Estado** (Activo/Inactivo), con chip y columna. Una subcategoría inactiva no se usa en egresos nuevos (`SUBCATEGORIA_INACTIVA`); lo ya registrado no cambia. Una subcategoría sin egresos se elimina según [HU-05.7](EP-05-maestros-comerciales.md#hu-057-eliminar-un-maestro-sin-uso-o-desactivarlo) (D38 y D43).

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-06.2.1 | Crear subcategoría | — | 1. Nueva subcategoría. 2. Guardar | Disponible en el registro de egresos | Esc. 1 |
| CP-06.2.2 | Directa sin grupo | — | 1. Naturaleza Directo, grupo vacío | Error | Esc. 2 |
| CP-06.2.3 | Repetida | Existe "Hardware" | 1. Subcategoría "Hardware" | Error de repetida | Esc. 2 |
| CP-06.2.4 | Meses cerrados intactos | Subcategoría con egresos en Sep (cerrado) y Nov (abierto) | 1. Cambiar la naturaleza. 2. Ver Reportes de Sep y Nov | Sep sin cambios; Nov con la nueva naturaleza | Esc. 3 |
| CP-06.2.5 | Utilidad operativa sin cambio | Reportes antes y después | 1. Reclasificar Directo → General. 2. Comparar | Utilidad operativa igual; la utilidad bruta cambia | Esc. 4 |

> **Decisión D6:** reclasificar es **solo hacia adelante**. Esto cambia el prototipo, que modificaba también los meses cerrados. Implica guardar la naturaleza de cada egreso al cerrar su mes (nota para Data/Architect).

---

## HU-06.3: Configurar los parámetros de cálculo

Como **administrador de maestros**, quiero **ajustar la fracción facturable, el mínimo por ticket, la tarifa estándar, el umbral de aprobación y la alerta de vencimiento**, para **adaptar las reglas sin cambiar el código**.
**Prioridad:** Must

**Criterios de aceptación:**
```gherkin
Escenario 1: Guardar cambios válidos
  Dado que cambio el umbral de aprobación de 1000 a 1500
  Cuando pulso "Guardar parámetros"
  Entonces se aplica desde ese momento
  Y la bitácora registra "Cambiar parámetros" con los valores

Escenario 2: Valores fuera de rango
  Dado una fracción fuera de 0.01–1, un mínimo fuera de 0–4, una tarifa ≤ 0, un umbral inválido o una alerta fuera de 1–180 días
  Cuando reviso la validación
  Entonces se muestra el error y "Guardar parámetros" queda deshabilitado

Escenario 3: Mínimo que no es múltiplo de la fracción
  Dado un mínimo de 0.6 y una fracción de 0.25
  Cuando reviso la validación
  Entonces se advierte "El mínimo no es múltiplo de la fracción: habrá redondeos irregulares."

Escenario 4: Sin cambios o descartar
  Dado que no modifiqué nada
  Cuando reviso las acciones
  Entonces "Guardar parámetros" está deshabilitado
  Y si modifiqué algo, puedo pulsar "Descartar cambios"

Escenario 5: Cierre de la migración
  Dado el campo "Meses migrados cerrados hasta"
  Cuando lo veo
  Entonces es de solo lectura (Sep 2026)

Escenario 6: Recálculo solo en meses abiertos (D7)
  Dado tickets en un mes cerrado y en un mes abierto
  Cuando cambio la fracción facturable de 0.25 a 0.5
  Entonces las horas a cobrar de los tickets del mes abierto se recalculan con 0.5
  Y las del mes cerrado conservan el valor con que se cerró
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-06.3.1 | Cambiar el umbral | — | 1. Umbral 1500. 2. Guardar. 3. Registrar un egreso de $1,200 | Queda Aprobado; bitácora | Esc. 1 |
| CP-06.3.2 | Fracción inválida | — | 1. Fracción 0 | Error; guardar deshabilitado | Esc. 2 |
| CP-06.3.3 | Alerta fuera de rango | — | 1. Alerta 200 | Error | Esc. 2 |
| CP-06.3.4 | Mínimo no múltiplo | — | 1. Mínimo 0.6 | Advertencia | Esc. 3 |
| CP-06.3.5 | Descartar | Cambios hechos | 1. Descartar cambios | Vuelven los valores guardados | Esc. 4 |
| CP-06.3.6 | Recálculo selectivo | Ticket de 1.10 h en Sep (cerrado) y en Nov (abierto) | 1. Fracción 0.5. 2. Guardar. 3. Ver ambos | Nov: 1.50 h a cobrar; Sep: 1.25 h sin cambio | Esc. 6 |

> **Decisión D7:** los meses abiertos se recalculan con el valor vigente y los cerrados quedan fijos. Implica guardar los parámetros vigentes (o los valores calculados) al cerrar cada mes (nota para Data/Architect).

---

## HU-06.4: Mantener el maestro de proveedores y elegirlo al registrar un egreso

Como **administrador de maestros**, quiero **mantener la lista de proveedores a quienes les compramos, con su nombre y un código interno que genera el sistema**, para **que el analista de finanzas elija el proveedor de una lista al registrar un egreso, en vez de escribirlo a mano cada vez**.
**Prioridad:** Must

**Notas de negocio:**
- Datos del proveedor:
  - **Código interno (D35):** lo **genera el sistema** al crear el proveedor (`PRV-0001`, `PRV-0002`, …; pasado `PRV-9999` sigue con el número completo, sin truncar). No se escribe ni se puede cambiar.
  - **Nombre:** de 2 a 100 caracteres. No puede repetirse sin importar mayúsculas, tildes ni espacios ("CDW" y "cdw " son el mismo proveedor).
- Un proveedor con egresos no se elimina: se **desactiva**. Los desactivados no aparecen al registrar egresos, pero los egresos anteriores conservan su proveedor.
- En el egreso, el proveedor **se elige del maestro**. Ya no se acepta texto libre (cambia el campo proveedor de HU-02.1).
- Búsqueda al elegir: desde la **3.ª letra** escrita se muestran los proveedores activos cuyo nombre o código **contiene** ese texto, sin distinguir mayúsculas ni tildes. Primero los que empiezan por el texto y luego el resto, en orden alfabético, con un máximo de 10.
- **Quién da de alta (D37):** solo el administrador de maestros crea, edita y desactiva proveedores. El analista de finanzas solo los busca y elige.
- **Alta desde el egreso (D37):** cuando la búsqueda no encuentra nada, el administrador de maestros ve el enlace «Crear proveedor», que abre el alta **en otra pestaña** con el nombre ya escrito, para no perder el egreso a medio llenar. El analista ve «Pide al administrador de maestros que lo cree.».
- **Histórico de QuickBooks (D36):** de la migración se crea **un proveedor por cada nombre distinto** (sin importar mayúsculas, tildes ni espacios), con el código generado y marcado como migrado. «Sin proveedor» (D32) se crea **desactivado**.
- Toda alta, edición o desactivación queda en la bitácora.

**Criterios de aceptación:**
```gherkin
Escenario 1: Crear un proveedor
  Dado el nombre "CDW Corporation"
  Cuando pulso "Guardar proveedor"
  Entonces el proveedor queda activo en el listado con el código "PRV-0001" que genera el sistema
  Y aparece el aviso "Proveedor guardado."
  Y la bitácora registra "Crear proveedor"

Escenario 2: Validaciones
  Dado un nombre vacío, de 1 carácter o de más de 100 caracteres
  Cuando reviso la validación
  Entonces se muestra "El nombre debe tener entre 2 y 100 caracteres."
  Y "Guardar proveedor" queda deshabilitado

Escenario 3: Nombre repetido
  Dado que ya existe el proveedor "PRV-0001 · CDW Corporation"
  Cuando intento crear otro con el nombre "cdw corporation"
  Entonces se muestra "Ya existe un proveedor con ese nombre."
  Y no se crea

Escenario 4: Editar y desactivar
  Dado un proveedor con egresos registrados
  Cuando cambio su nombre o lo desactivo
  Entonces el cambio se guarda y queda en la bitácora
  Y el código se muestra pero no se puede editar
  Y no existe la opción de eliminarlo

Escenario 5: Buscar el proveedor al registrar un egreso
  Dado los proveedores activos "CDW Corporation", "Amazon Business" y "Cdwise LLC"
  Cuando escribo "cdw" en el campo proveedor del egreso
  Entonces se muestran "CDW Corporation" y "Cdwise LLC" con su código
  Y al elegir uno queda seleccionado en el egreso

Escenario 6: Menos de 3 letras
  Dado el campo proveedor del egreso
  Cuando escribo "cd"
  Entonces no se muestra la lista
  Y se indica "Escribe al menos 3 letras para buscar."

Escenario 7: Sin coincidencias
  Dado que ningún proveedor activo contiene "xyz"
  Cuando escribo "xyz"
  Entonces se muestra "No hay proveedores que coincidan."
  Y si tengo rol de administrador de maestros, aparece el enlace "Crear proveedor", que abre el alta en otra pestaña con "xyz" escrito
  Y si no lo tengo, se muestra "Pide al administrador de maestros que lo cree."

Escenario 8: El egreso exige un proveedor del maestro
  Dado que escribí un texto en el campo proveedor pero no elegí ninguno de la lista
  Cuando intento guardar el egreso
  Entonces se muestra "Elige un proveedor de la lista."
  Y el egreso no se guarda

Escenario 9: Proveedor desactivado
  Dado el proveedor desactivado "Old Vendor Inc"
  Cuando busco "old" al registrar un egreso
  Entonces no aparece en la lista
  Y los egresos que ya lo tenían siguen mostrándolo
```

> **Nota de ajuste (eliminar y desactivar, 2026-12-07):** un proveedor **sin egresos** y no migrado se puede eliminar; si tiene egresos (incluidos rechazados o anulados) o es migrado, solo se desactiva. Ver [HU-05.7](EP-05-maestros-comerciales.md#hu-057-eliminar-un-maestro-sin-uso-o-desactivarlo) (D38 y D39).

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-06.4.1 | Crear proveedor | — | 1. Nombre CDW Corporation. 2. Guardar | Activo en el listado con el código PRV-0001; aviso; bitácora | Esc. 1 |
| CP-06.4.2 | Nombre de 101 caracteres | — | 1. Nombre de 101 caracteres | Error; guardar deshabilitado | Esc. 2 |
| CP-06.4.5 | Nombre repetido | Existe CDW Corporation | 1. Crear con nombre "cdw  corporation" | "Ya existe un proveedor con ese nombre." | Esc. 3 |
| CP-06.4.6 | Editar y desactivar | Proveedor con egresos | 1. Cambiar nombre. 2. Desactivar | Guardado; código no editable; sin opción de eliminar; bitácora | Esc. 4 |
| CP-06.4.7 | Búsqueda con 3 letras | CDW Corporation, Amazon Business, Cdwise LLC | 1. Nuevo egreso. 2. Escribir "cdw" | CDW Corporation y Cdwise LLC, con código | Esc. 5 |
| CP-06.4.8 | Búsqueda por código y sin tildes | Proveedor "Línea Técnica" con código PRV-0004 | 1. Escribir "lin". 2. Escribir "prv-0004" | Aparece en ambos casos | Esc. 5 |
| CP-06.4.9 | Menos de 3 letras | — | 1. Escribir "cd" | Sin lista; "Escribe al menos 3 letras para buscar." | Esc. 6 |
| CP-06.4.10 | Sin coincidencias | — | 1. Escribir "xyz" como administrador de maestros y como analista | "No hay proveedores que coincidan."; el administrador ve el enlace "Crear proveedor" (otra pestaña, con "xyz" escrito); el analista ve "Pide al administrador de maestros que lo cree." | Esc. 7 |
| CP-06.4.11 | Texto libre no aceptado | — | 1. Escribir "Proveedor nuevo" sin elegir. 2. Guardar egreso | "Elige un proveedor de la lista."; no se guarda | Esc. 8 |
| CP-06.4.12 | Desactivado fuera de la búsqueda | Old Vendor Inc desactivado con egresos | 1. Buscar "old". 2. Abrir un egreso anterior | No aparece en la búsqueda; el egreso anterior lo muestra | Esc. 9 |

> Los casos CP-06.4.3 (código con caracteres no permitidos) y CP-06.4.4 (código repetido) se **retiraron** por D35: el código ya no lo escribe el usuario. Los demás conservan su ID.

**Impacto en otras historias:**
- **HU-02.1:** el proveedor deja de ser texto libre y pasa a elegirse del maestro (Esc. 5 a 8). El aviso de posible duplicado (mismo proveedor y monto en menos de 3 días) compara por proveedor del maestro. Los egresos muestran el **nombre vigente** del maestro; el texto con que se registraron queda guardado como «texto original» (D-2).
- **EP-04 (carga masiva):** el archivo debe traer el código o el nombre exacto de un proveedor activo; si no existe, la fila se rechaza.
- **EP-10 (migración):** los egresos históricos traen el proveedor como texto, incluido «Sin proveedor» (D32). Según D36, el generador crea un proveedor por cada nombre normalizado distinto (migrado, con código generado) y enlaza los egresos; «Sin proveedor» queda desactivado. La migración 010 se aplica después de la 009 y antes de la carga.
- **EP-11 (roles):** crear, editar y desactivar proveedores es del administrador de maestros; el analista de finanzas solo los busca y elige.

**GATE 1 · Decisiones de Gianmarco (2026-12-07):**
- **D35 · Código interno:** lo genera el sistema (`PRV-0001`, sin truncar pasado `PRV-9999`); no es editable ni se escribe.
- **D36 · Histórico de QuickBooks:** se crea un proveedor por cada nombre normalizado distinto, con `migrado = true`; «Sin proveedor» se crea desactivado.
- **D37 · Quién crea proveedores:** solo el administrador de maestros crea, edita y desactiva. Desde el egreso, el enlace «Crear proveedor» abre el alta en otra pestaña con el nombre prellenado; el analista ve «Pide al administrador de maestros que lo cree.».
