# EP-05 · Maestros comerciales — Historias de usuario

> Prioridad de la épica: **Must** · Ver [01-epicas.md](../01-epicas.md)

---

## HU-05.1: Crear y editar clientes sin duplicarlos

Como **administrador de maestros**, quiero **crear y editar clientes con un control de nombres repetidos o parecidos**, para **no partir el historial de un cliente en dos registros**.
**Prioridad:** Must

**Notas de negocio:**
- Tipos de cliente: Recurrente, Golondrino o Nuevo.
- Estados: Activo o Inactivo.
- Parecido = nombres normalizados (sin mayúsculas, tildes ni signos) donde uno contiene al otro (con 5 o más caracteres) o la distancia de edición es de 2 o menos.

**Criterios de aceptación:**
```gherkin
Escenario 1: Cliente nuevo válido
  Dado el nombre "Little Havana Bakery", el tipo "Nuevo", el estado "Activo" y un correo válido
  Cuando guardo
  Entonces el cliente se crea con ID C###
  Y la bitácora registra "Crear cliente"

Escenario 2: Nombre igual a uno existente
  Dado que existe "SBK LEGAL"
  Cuando creo "sbk legal"
  Entonces se muestra el error "Ya existe «SBK LEGAL» (sin distinguir mayúsculas, espacios ni tildes)."

Escenario 3: Nombre parecido
  Dado que existe "Reardon Yacht"
  Cuando creo "Reardon Yacht Club"
  Entonces se muestra la advertencia "Se parece a «Reardon Yacht». ¿Es el mismo cliente?"
  Y guardar exige confirmar
  Y la bitácora registra "parecido revisado"

Escenario 4: Validaciones de datos
  Dado un nombre de menos de 3 letras o un correo inválido como "mark@reardonyacht"
  Cuando reviso la validación
  Entonces se muestra el error correspondiente

Escenario 5: Editar un cliente
  Dado un cliente existente
  Cuando cambio sus datos y guardo
  Entonces se actualizan
  Y la bitácora registra "Modificar cliente"
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-05.1.1 | Crear cliente | — | 1. Clientes → Nuevo cliente. 2. Datos válidos. 3. Guardar | Cliente en el listado; bitácora | Esc. 1 |
| CP-05.1.2 | Duplicado exacto normalizado | Existe "SBK LEGAL" | 1. Nombre "S.B.K. Legal" | Error de duplicado | Esc. 2 |
| CP-05.1.3 | Parecido | Escenario "cliente · dup" | 1. Abrir el formulario | Advertencia y error de correo; guardar deshabilitado | Esc. 3, 4 |
| CP-05.1.4 | Nombre corto | — | 1. Nombre "AB" | Error "al menos 3 letras" | Esc. 4 |
| CP-05.1.5 | Editar | Cliente existente | 1. Detalle. 2. Editar el contacto. 3. Guardar | Dato actualizado; bitácora | Esc. 5 |

---

## HU-05.2: Detectar y unificar clientes duplicados

Como **administrador de maestros**, quiero **ver los pares de clientes posiblemente duplicados y unificarlos en uno**, para **consolidar su facturación histórica**.
**Prioridad:** Must

**Criterios de aceptación:**
```gherkin
Escenario 1: Listado de posibles duplicados
  Dado clientes parecidos (por ejemplo "Reardon Yacht" y "Reardon Yatch")
  Cuando elijo el filtro "Posibles duplicados"
  Entonces veo cada cliente con la columna "Parecidos"
  Y el subtítulo muestra el número de pares

Escenario 2: Unificar
  Dado el detalle de "Reardon Yatch", con su parecido "Reardon Yacht"
  Cuando pulso "Unificar en Reardon Yacht"
  Entonces sus facturas y su monto pasan al destino
  Y el origen queda "Inactivo", marcado como unificado en el destino
  Y su nombre (y sus alias) quedan como alias del destino
  Y la bitácora registra "Unificar clientes" con origen → destino, la cantidad de facturas y el monto

Escenario 3: Uso posterior del cliente unificado
  Dado un cliente unificado
  Cuando intento facturarle
  Entonces no aparece entre las opciones activas
  Y si estaba elegido, se indica que hay que facturar al cliente destino
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-05.2.1 | Ver duplicados | Datos de ejemplo | 1. Chip "Posibles duplicados" | Aparecen los pares conocidos (Reardon, SBK) | Esc. 1 |
| CP-05.2.2 | Unificar | Par Reardon | 1. Detalle de "Reardon Yatch". 2. Unificar | Facturas en el destino; alias agregado; bitácora | Esc. 2 |
| CP-05.2.3 | Búsqueda por alias | Tras unificar | 1. Buscar "Yatch" | Aparece el destino | Esc. 2 |
| CP-05.2.4 | Facturar a un unificado | Tras unificar | 1. Nueva factura | El unificado no está en la lista | Esc. 3 |

---

## HU-05.3: Mantener el catálogo de servicios

Como **administrador de maestros**, quiero **crear y editar los códigos de servicio con el formato LÍNEA:SUBSERVICIO:TIPO**, para **que la línea de servicio y el tipo se deduzcan del código**.
**Prioridad:** Must

**Notas de negocio:**
- Líneas de servicio: MI Managed IT, BI Business IT Support, NC Network Cabling, IN IT Networking, CI Cloud IT y AD Apps Development.
- Tipos: LA mano de obra, LI licencias y HW hardware.

**Criterios de aceptación:**
```gherkin
Escenario 1: Servicio válido
  Dado el código "CI:BK:LA", el nombre "Restauración de respaldo", la unidad "Servicio" y el precio 350
  Cuando guardo
  Entonces el servicio aparece en el catálogo con la línea "Cloud IT Services for Business" y el tipo "Mano de obra"

Escenario 2: Formato inválido
  Dado un código "CIBK" con un prefijo que no es una línea de servicio, o un tipo que no es LA, LI ni HW
  Cuando reviso la validación
  Entonces se muestra el error de formato, de prefijo o de tipo

Escenario 3: Código repetido
  Dado que existe "BI:PC:LA"
  Cuando creo "BI:PC:LA"
  Entonces se muestra "El código BI:PC:LA ya existe."

Escenario 4: Datos obligatorios
  Dado que no hay nombre comercial o el precio es negativo
  Cuando reviso la validación
  Entonces se muestra el error correspondiente
```

> **Nota de ajuste (eliminar y desactivar, 2026-12-07):** el servicio suma el campo **Estado** (Activo/Inactivo), con chip y columna en el catálogo. Un servicio inactivo deja de ofrecerse al armar facturas, contratos y tickets; lo ya registrado no cambia, y la base no lo valida (H-EA1). Un servicio sin uso se elimina según [HU-05.7](#hu-057-eliminar-un-maestro-sin-uso-o-desactivarlo) (D38 y D43).

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-05.3.1 | Crear servicio | — | 1. Nuevo servicio con los datos sugeridos. 2. Guardar | En el catálogo, con su línea y tipo deducidos | Esc. 1 |
| CP-05.3.2 | Formato | — | 1. Código "CIBK" | Error de formato | Esc. 2 |
| CP-05.3.3 | Prefijo | — | 1. Código "ZZ:BK:LA" | "El prefijo ZZ no es una línea de servicio." | Esc. 2 |
| CP-05.3.4 | Tipo | — | 1. Código "CI:BK:XX" | "El tipo debe ser LA, LI o HW." | Esc. 2 |
| CP-05.3.5 | Repetido | — | 1. Código "BI:PC:LA" | Error de repetido | Esc. 3 |
| CP-05.3.6 | Filtro por línea | — | 1. Chip "Network Cabling (NC)" | Solo códigos NC | Esc. 1 |

---

## HU-05.4: Mantener los contratos recurrentes

Como **administrador de maestros**, quiero **registrar cada contrato con su fee mensual, vigencia, bolsa de horas y tarifa extra**, para **controlar los vencimientos y cobrar los excedentes**.
**Prioridad:** Must

**Notas de negocio:**
- **Estados:**
  - Sin fecha fin.
  - Vencido: la fecha fin ya pasó.
  - Por vencer: faltan 30 días o menos, según el parámetro de alerta.
  - Vigente.
- Los contratos migrados traen el fee derivado de QuickBooks, sin fecha fin ni bolsa de horas.

**Criterios de aceptación:**
```gherkin
Escenario 1: Contrato válido
  Dado el cliente "Wynwood Design Co", el servicio MI:HD:LA, del 2026-12-01 al 2027-11-30, fee de $1,200, 10 h incluidas y extra de $70
  Cuando guardo
  Entonces el contrato aparece como "Vigente" con valor anual = fee × 12

Escenario 2: Validaciones
  Dado que falta el cliente, el servicio base o el inicio, que el fee es 0, que las horas son 0 o que hay horas incluidas sin tarifa extra
  Cuando reviso la validación
  Entonces se muestra el error correspondiente

Escenario 3: Advertencias
  Dado un contrato sin fecha fin, o que se superpone con otro del mismo cliente
  Cuando reviso la validación
  Entonces se muestra la advertencia y guardar exige confirmar

Escenario 4: Contratos que requieren atención
  Dado contratos vencidos, por vencer o sin fecha fin
  Cuando elijo el filtro "Requieren atención"
  Entonces solo veo los que no están "Vigente"
  Y el título indica cuántos tienen datos incompletos
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-05.4.1 | Crear contrato | — | 1. Nuevo contrato con los datos sugeridos. 2. Guardar | Vigente; aviso "Contrato guardado." | Esc. 1 |
| CP-05.4.2 | Horas sin tarifa extra | — | 1. Horas 10 sin extra | Error "indica la tarifa por hora extra" | Esc. 2 |
| CP-05.4.3 | Superposición | El cliente tiene un CTR vigente | 1. Crear otro en fechas que se cruzan | Advertencia y confirmación | Esc. 3 |
| CP-05.4.4 | Por vencer | Fin dentro de 20 días | 1. Ver el listado | Estado "Por vencer" | Esc. 4 |
| CP-05.4.5 | Completar contrato migrado | CTR sin fin | 1. Editar. 2. Agregar el fin y la bolsa. 3. Guardar | Deja de aparecer en "Incompletos" | Esc. 4 |

---

## HU-05.5: Mantener los proyectos y su presupuesto

Como **administrador de maestros**, quiero **registrar cada proyecto con su venta y su costo presupuestados**, para **controlar el desvío y el margen**.
**Prioridad:** Must

**Notas de negocio:** estados posibles: En curso, Suspendido y Cerrado.

**Criterios de aceptación:**
```gherkin
Escenario 1: Proyecto válido
  Dado el cliente "Wynwood Design Co", el nombre "Red Wi-Fi del nuevo estudio", del 2026-12-05 al 2027-01-31, venta de $14,500 y costo de $9,200
  Cuando guardo
  Entonces se crea un PRY-#### "En curso"

Escenario 2: Validaciones
  Dado que falta el cliente, el nombre o el inicio, o que el fin es anterior al inicio
  Cuando reviso la validación
  Entonces se muestra el error correspondiente

Escenario 3: Presupuesto riesgoso
  Dado un costo presupuestado mayor que la venta, o un margen presupuestado menor al 15%
  Cuando reviso la validación
  Entonces se muestra la advertencia correspondiente

Escenario 4: No se puede cerrar con egresos pendientes
  Dado un proyecto con $X en egresos pendientes de aprobación
  Cuando cambio su estado a "Cerrado"
  Entonces se muestra "No se puede cerrar: tiene $X en egresos pendientes de aprobación."
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-05.5.1 | Crear proyecto | — | 1. Nuevo proyecto con los datos sugeridos. 2. Guardar | PRY en curso | Esc. 1 |
| CP-05.5.2 | Fin anterior al inicio | — | 1. Fin 2026-11-01 | Error | Esc. 2 |
| CP-05.5.3 | Margen bajo | — | 1. Venta 10000, costo 9000 | Advertencia de margen 10.0% | Esc. 3 |
| CP-05.5.4 | Cierre bloqueado | Proyecto con un egreso pendiente | 1. Estado Cerrado | Error y guardar deshabilitado | Esc. 4 |

---

## HU-05.6: Ver la ficha de un proyecto con su costo real

Como **gerencia / account manager**, quiero **ver lo facturado, el costo por tipo, la utilidad y el desvío de cada proyecto**, para **detectar a tiempo pérdidas y sobrecostos**.
**Prioridad:** Should

**Notas de negocio:** costo del proyecto = mano de obra + licencias + hardware y materiales + técnicos y subcontratistas + otros directos.

**Criterios de aceptación:**
```gherkin
Escenario 1: Listado de proyectos
  Dado proyectos con facturas, egresos y horas
  Cuando abro Proyectos
  Entonces veo los KPI totales (facturado, mano de obra, licencias, hardware, técnicos y otros) y una fila por proyecto con su costo, utilidad, margen, venta presupuestada, desvío de costo y % facturado
  Y puedo filtrar por: En curso, Cerrados, Con pérdida, Sin presupuesto o Costo sobre presupuesto

Escenario 2: Sobrecosto
  Dado un proyecto cuyo costo real supera el presupuestado
  Cuando abro su ficha
  Entonces se muestra la alerta "Sobrecosto: el costo real supera el presupuesto en $X"

Escenario 3: Sin presupuesto
  Dado un proyecto en curso sin venta presupuestada
  Cuando abro su ficha
  Entonces se muestra la advertencia "Proyecto sin presupuesto."

Escenario 4: Facturar desde el proyecto
  Dado la ficha de un proyecto en curso
  Cuando pulso "Nueva factura del proyecto"
  Entonces se abre "Nueva factura" con el cliente y la referencia del proyecto
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-05.6.1 | Filtro "Con pérdida" | Proyectos con utilidad negativa | 1. Chip "Con pérdida" | Solo los de utilidad < 0 | Esc. 1 |
| CP-05.6.2 | Sobrecosto | Escenario "proyecto ficha" | 1. Abrir la ficha | Alerta con el monto | Esc. 2 |
| CP-05.6.3 | Sin presupuesto | Proyecto sin venta | 1. Abrir la ficha | Advertencia | Esc. 3 |
| CP-05.6.4 | Factura del proyecto | Proyecto en curso | 1. Nueva factura del proyecto | Formulario con el cliente y el PRY ya elegidos | Esc. 4 |

---

## HU-05.7: Eliminar un maestro sin uso o desactivarlo

Como **administrador de maestros**, quiero **eliminar un registro maestro que nadie usa y desactivar los que ya tienen movimientos**, para **mantener limpio el catálogo y poder borrar los registros de prueba**.
**Prioridad:** Must

> Transversal a los 7 maestros: clientes, contratos, proyectos y servicios (EP-05) y técnicos, subcategorías y proveedores (EP-06). EP-06 la enlaza desde HU-06.1, HU-06.2 y HU-06.4.
>
> **Decisiones D38, D39 y D43:**
> - **Solo se elimina un registro sin ninguna referencia**, incluidos movimientos rechazados, anulados y borradores. Si la tiene, «Eliminar» sale deshabilitado con la explicación y la acción equivalente (clientes: márcalo Inactivo; servicios, subcategorías, técnicos y proveedores: desactívalo; proyectos: ciérralo o suspéndelo; contratos: fija su fecha de fin).
> - **Los registros migrados de QuickBooks no se eliminan desde la app** (se pueden desactivar). El histórico se revierte entero con `scripts/migracion/revertir.sql`.
> - Rol: administrador de maestros. No pide motivo; la bitácora guarda el registro eliminado completo.
> - **D44:** limpiar datos de prueba que ya tienen movimientos queda fuera de esta historia (tarea separada y pendiente, fuera de la app).

**Criterios de aceptación:**
```gherkin
Escenario 1: Eliminar un registro sin uso
  Dado un servicio "ZZ:PR:LA" creado en el sistema que no usa ningún contrato, línea de factura ni ticket
  Y un usuario administrador de maestros
  Cuando abro su ficha, pulso "Eliminar" y confirmo
  Entonces el servicio desaparece del listado
  Y aparece el aviso "Servicio eliminado."
  Y la bitácora registra "Eliminar servicio" con sus datos

Escenario 2: Registro en uso
  Dado un cliente con 2 facturas y 1 ticket
  Cuando abro su ficha
  Entonces "Eliminar" está deshabilitado
  Y veo "No se puede eliminar: tiene 2 facturas y 1 ticket. Márcalo Inactivo para que no se use más."

Escenario 3: Registro migrado
  Dado un proveedor migrado de QuickBooks sin egresos
  Cuando abro su ficha
  Entonces "Eliminar" está deshabilitado con "Registro migrado de QuickBooks: no se elimina. Puedes desactivarlo."

Escenario 4: Cliente unificado
  Dado un cliente unificado en otro, o en el que se unificó otro
  Entonces "Eliminar" está deshabilitado y se explica la unificación

Escenario 5: Desactivar servicios, subcategorías y técnicos
  Dado un servicio, subcategoría o técnico activo
  Cuando cambio su Estado a "Inactivo" y guardo
  Entonces deja de ofrecerse al registrar facturas, contratos, egresos u horas
  Y lo ya registrado no cambia
  Y la bitácora registra "Modificar …" con activo: true → false

Escenario 6: Sin permiso
  Dado un usuario sin rol de administrador de maestros
  Entonces no ve "Eliminar" ni puede cambiar el Estado

Escenario 7: Alguien lo usa mientras tanto
  Dado que abrí la ficha de un registro sin uso
  Y otro usuario lo usa antes de que confirme
  Cuando confirmo "Eliminar"
  Entonces veo "No se puede eliminar: …" y el registro sigue existiendo
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-05.7.1 | Eliminar sin uso (uno por cada uno de los 7 tipos) | Registro creado en el sistema, sin referencias | 1. Abrir la ficha. 2. «Eliminar». 3. Confirmar | Desaparece; bitácora «Eliminar <entidad>» | Esc. 1 |
| CP-05.7.2 | Cliente con alias y sin uso | Cliente con alias | 1. Eliminar el cliente | Se elimina con sus alias («Eliminar alias») | Esc. 1 |
| CP-05.7.3 | En uso | Un registro de cada tipo con su referencia (incluidos un egreso rechazado, uno anulado y una factura borrador) | 1. Abrir la ficha | «Eliminar» deshabilitado con el texto de conteo; la RPC responde `MAESTRO_EN_USO` | Esc. 2 |
| CP-05.7.4 | Migrado | Cliente, servicio o proveedor migrado sin referencias | 1. Abrir la ficha | «Eliminar» deshabilitado; la RPC responde `MAESTRO_MIGRADO` | Esc. 3 |
| CP-05.7.5 | Unificado / destino de unificación | Cliente unificado en otro y su destino | 1. Abrir cada ficha | «Eliminar» deshabilitado; `MAESTRO_EN_USO` (`unificado_en_otro`, `clientes_unificados`) | Esc. 4 |
| CP-05.7.6 | Desactivar servicio / subcategoría / técnico | Registros activos | 1. Estado «Inactivo». 2. Guardar. 3. Abrir un formulario que lo use | Sale de los selectores; la base responde `SUBCATEGORIA_INACTIVA` / `TECNICO_INACTIVO` | Esc. 5 |
| CP-05.7.7 | Analista o aprobador | Usuario sin rol de maestros | 1. Abrir una ficha | Sin botón ni campo Estado editable; la RPC responde `SIN_PERMISO`; el `delete` directo se rechaza por permisos | Esc. 6 |
| CP-05.7.8 | Limpieza antes de la carga | Proveedor de prueba usado solo por un egreso pendiente | 1. Eliminar el egreso pendiente. 2. Eliminar el proveedor. 3. Aplicar la carga | El proveedor se elimina y la carga ya no da `CHOQUE_DE_MAESTROS` por él | Esc. 1 |
| CP-05.7.9 | Carrera | Ficha abierta de un registro sin uso | 1. Otra sesión lo usa. 2. Confirmar «Eliminar» | «No se puede eliminar: …»; el registro sigue | Esc. 7 |
