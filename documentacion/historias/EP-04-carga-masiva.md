# EP-04 · Carga masiva — Historias de usuario

> Prioridad de la épica: **Should** · Ver [01-epicas.md](../01-epicas.md) · Incluye tickets de NinjaOne (D3).
> Tipos de carga:
> - **Facturas (Revenue de QuickBooks).** Columnas: Transaction date, Customer, Invoice, Product/Service, Description, Amount, R/P.
> - **Egresos (banco y tarjeta).** Columnas: fecha, proveedor, monto, categoría, subcategoría, concepto, cliente, clase y factura QBO.

---

## HU-04.1: Subir un archivo y mapear sus columnas

Como **analista de finanzas**, quiero **subir un .xlsx o .csv y confirmar qué columna corresponde a cada campo**, para **importar archivos aunque sus encabezados cambien**.
**Prioridad:** Should

**Criterios de aceptación:**
```gherkin
Escenario 1: Autodetección de columnas
  Dado un archivo de facturas con los encabezados esperados
  Cuando lo subo (paso 1 "Archivo")
  Entonces paso a "Columnas" con cada campo del sistema ya asignado a su columna
  Y veo el nombre del archivo y la cantidad de filas

Escenario 2: Falta una columna obligatoria
  Dado que dejo "Monto" sin asignar
  Cuando reviso el mapeo
  Entonces se muestra "Faltan columnas obligatorias: Monto. Asígnalas para continuar."
  Y "Validar filas" está deshabilitado

Escenario 3: Límite de tamaño
  Dado un archivo de más de 10,000 filas
  Cuando lo subo
  Entonces se rechaza con un mensaje que indica el límite
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-04.1.1 | Autodetección | Archivo de ejemplo de noviembre 2026 | 1. Carga masiva. 2. Tipo Facturas. 3. Subir | Paso 2 con todas las columnas asignadas | Esc. 1 |
| CP-04.1.2 | Columna obligatoria sin asignar | Paso 2 | 1. Monto → "(sin asignar)" | Alerta de error; Validar deshabilitado | Esc. 2 |
| CP-04.1.3 | Archivo demasiado grande | Archivo de 10,001 filas | 1. Subir | Rechazo con mensaje | Esc. 3 |

---

## HU-04.2: Validar cada fila con las reglas del sistema

Como **analista de finanzas**, quiero **ver cada fila marcada como correcta, con advertencia o con error, y el motivo**, para **corregir antes de contabilizar**.
**Prioridad:** Should

**Notas de negocio (reglas observadas):**
- **Facturas:**
  - Fecha válida, no futura y en un mes abierto.
  - El cliente existe (por nombre o alias). Si no existe, se sugiere el más parecido.
  - El número de factura no está registrado ni aparece con otro cliente en el mismo archivo.
  - El código de servicio existe, el monto es numérico y no negativo, y el R/P es reconocido.
  - Un "Recurring" sin contrato vigente queda como A demanda (advertencia).
  - Un "Project" crea un proyecto PRY-#### nuevo.
- **Egresos:**
  - Mes abierto, monto numérico y distinto de 0, categoría y subcategoría válidas, y que no duplique un egreso ya registrado.
  - Un costo directo con factura QBO se vincula a la línea según su grupo. Sin factura QBO, queda sin vínculo (advertencia).
  - Desde el umbral queda pendiente de aprobación (informativo).

**Criterios de aceptación:**
```gherkin
Escenario 1: Resumen de la validación
  Dado un archivo de 11 filas con errores a propósito
  Cuando llego al paso 3 "Validación"
  Entonces veo los KPI de filas, de las que se contabilizan (con N advertencias) y de las que tienen error
  Y una tabla con fila, registro, estado y detalle, con las filas de error destacadas

Escenario 2: Filtrar por estado
  Dado el paso 3
  Cuando elijo "Errores (N)"
  Entonces solo veo las filas con error

Escenario 3: Cliente parecido
  Dado una fila con el cliente "Doral Logistic"
  Cuando se valida
  Entonces el detalle dice "Cliente «Doral Logistic» no existe. ¿Quisiste decir «Doral Logistics LLC»?"

Escenario 4: Archivo ya migrado
  Dado el archivo real de 3,404 filas ya cargado como histórico
  Cuando se valida
  Entonces se muestra "0 filas contabilizables" con la explicación de que ya están registradas y sus meses están cerrados
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-04.2.1 | Validación de facturas de ejemplo | Ejemplo de noviembre | 1. Validar filas | Los KPI cuadran con la tabla; fila de mes cerrado (2026-09-30) con error | Esc. 1 |
| CP-04.2.2 | Factura repetida | Fila con la factura 3884 | 1. Validar | "Factura 3884 ya registrada" | Esc. 1 |
| CP-04.2.3 | Código inexistente | Fila con BI:XX:LA | 1. Validar | "Código BI:XX:LA inexistente" | Esc. 1 |
| CP-04.2.4 | Monto vacío | Fila con Amount vacío | 1. Validar | "Monto vacío o no numérico" | Esc. 1 |
| CP-04.2.5 | Filtro de errores | Paso 3 | 1. Chip Errores | Solo filas con error | Esc. 2 |
| CP-04.2.6 | Egreso con monto "abc" | Ejemplo de egresos | 1. Validar | "Monto «abc» no numérico o cero" | Esc. 1 |
| CP-04.2.7 | Categoría inexistente | Fila "Gastos de Proyecto" | 1. Validar | "Categoría «Gastos de Proyecto» inexistente" | Esc. 1 |
| CP-04.2.8 | Egreso duplicado | Fila igual a un egreso registrado | 1. Validar | "Duplicado de un egreso ya registrado…" | Esc. 1 |
| CP-04.2.9 | Archivo real ya migrado | Escenario "carga real" | 1. Validar | 0 contabilizables, con alerta | Esc. 4 |

---

## HU-04.3: Aplicar correcciones rápidas y contabilizar el lote

Como **analista de finanzas**, quiero **resolver errores comunes con un clic y contabilizar solo las filas válidas**, para **no tener que editar el archivo y volver a subirlo**.
**Prioridad:** Should

**Criterios de aceptación:**
```gherkin
Escenario 1: Guardar un alias
  Dado una fila con "SBK Legal Group", que no existe, y un cliente "SBK LEGAL" que sí existe
  Cuando pulso "Usar «SBK LEGAL» para «SBK Legal Group»"
  Entonces la fila pasa a correcta con el detalle "Alias guardado: SBK Legal Group → SBK LEGAL"

Escenario 2: Crear un cliente nuevo
  Dado una fila con "Little Havana Bakery", que no existe
  Cuando pulso "Crear 1 cliente nuevo: Little Havana Bakery"
  Entonces la fila pasa a correcta con "Cliente nuevo creado por corrección rápida"

Escenario 3: Contabilizar
  Dado 8 filas contabilizables y 3 con error
  Cuando pulso "Contabilizar 8 filas y rechazar 3"
  Entonces se crea el lote L-### con 8 filas, 3 rechazadas, su monto y el estado "Contabilizado"
  Y los registros se crean con origen L-###
  Y las correcciones rápidas quedan en la bitácora junto con "Contabilizar carga"
  Y el paso 4 "Resultado" lo confirma

Escenario 4: Nada que contabilizar
  Dado 0 filas contabilizables
  Cuando reviso la acción
  Entonces "Contabilizar" está deshabilitado
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-04.3.1 | Corrección por alias | Ejemplo de facturas | 1. Aplicar la corrección de alias | Fila correcta; al contabilizar, el alias queda en el cliente | Esc. 1 |
| CP-04.3.2 | Corrección por cliente nuevo | Ídem | 1. Crear el cliente | Fila correcta; cliente creado con la nota "Creado desde carga masiva" | Esc. 2 |
| CP-04.3.3 | Contabilizar | Ídem | 1. Contabilizar | Lote nuevo en "Lotes contabilizados"; facturas con origen L-### | Esc. 3 |
| CP-04.3.4 | Proyecto creado por "Project" | Fila Project válida | 1. Contabilizar | Nuevo PRY-#### "En curso" con la factura asociada | Esc. 3 |
| CP-04.3.5 | Egresos de lote sobre el umbral | Fila de $9,800 | 1. Contabilizar | Egreso Pendiente | Esc. 3 |
| CP-04.3.6 | Sin filas válidas | Archivo real | 1. Paso 3 | Botón deshabilitado | Esc. 4 |

---

## HU-04.4: Revertir un lote

Como **analista de finanzas**, quiero **revertir un lote completo con un motivo**, para **deshacer una carga equivocada sin tocar registro por registro**.
**Prioridad:** Should

**Criterios de aceptación:**
```gherkin
Escenario 1: Reversión válida
  Dado un lote contabilizado cuyos registros están en meses abiertos y sin egresos vinculados a sus facturas
  Cuando pulso "Revertir lote" con un motivo de al menos 5 caracteres
  Entonces sus registros dejan de existir y el lote queda "Revertido"
  Y la bitácora registra "Revertir carga" con el archivo y el motivo

Escenario 2: Registros en un mes cerrado
  Dado un lote con registros en un mes que ya se cerró
  Cuando abro el lote
  Entonces se muestra "No se puede revertir: tiene registros en meses cerrados."

Escenario 3: Egresos vinculados a sus facturas
  Dado un lote de facturas al que después se vinculó un egreso
  Cuando abro el lote
  Entonces se muestra "No se puede revertir: 1 egreso vinculado a sus facturas (E-S###). Desvincúlalo primero."
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-04.4.1 | Revertir | Lote recién contabilizado | 1. Abrir el lote. 2. Motivo "Archivo equivocado". 3. Revertir | Registros eliminados; lote revertido; bitácora | Esc. 1 |
| CP-04.4.2 | Mes cerrado | Lote de un mes ya cerrado | 1. Abrir el lote | Alerta; sin acción | Esc. 2 |
| CP-04.4.3 | Egreso vinculado | Escenario "lote con dependencias" | 1. Abrir el lote | Alerta con los IDs | Esc. 3 |

---

## HU-04.5: Cargar los tickets de NinjaOne por archivo

Como **analista de finanzas**, quiero **importar la exportación de tickets de NinjaOne**, para **no digitar las horas una por una**.
**Prioridad:** Should · **Origen:** decisión D3 (no existe en el prototipo).

> ⚠️ **Falta un archivo de ejemplo** de la exportación de NinjaOne para fijar las columnas. Los campos mínimos que se esperan son los del formulario de horas (HU-03.1): ID de ticket, fecha, técnico, cliente, referencia, código de servicio, horas y descripción.

**Notas de negocio:** sigue el mismo asistente de 4 pasos (archivo, columnas, validación y resultado) y cada fila se valida con las reglas de HU-03.1.

**Criterios de aceptación:**
```gherkin
Escenario 1: Tipo de carga "Tickets (NinjaOne)"
  Dado la pantalla de Carga masiva
  Cuando elijo el tipo "Tickets (NinjaOne)" y subo la exportación
  Entonces paso al mapeo de columnas con los campos del formulario de horas

Escenario 2: Validación por fila
  Dado filas con un ticket ya registrado, un técnico o cliente inexistente, un mes cerrado, 0 horas o más de 12 h
  Cuando se valida el archivo
  Entonces cada fila muestra el error correspondiente, con el mismo texto que en el formulario

Escenario 3: Técnico o cliente por nombre
  Dado que la exportación trae nombres en lugar de IDs
  Cuando se valida
  Entonces el técnico y el cliente se buscan por nombre o alias, y se sugiere el más parecido si no hay coincidencia

Escenario 4: Contabilizar y revertir
  Dado filas válidas
  Cuando contabilizo
  Entonces los tickets se crean con origen L-### y se pueden revertir como cualquier lote (HU-04.4), salvo que alguno ya esté facturado
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-04.5.1 | Elegir tipo y mapear | Archivo de ejemplo de NinjaOne | 1. Tipo Tickets. 2. Subir | Mapeo con los campos de horas | Esc. 1 |
| CP-04.5.2 | Ticket repetido | Fila con NJ-48213 ya registrado | 1. Validar | "El ticket NJ-48213 ya está registrado." | Esc. 2 |
| CP-04.5.3 | Más de 12 h | Fila con 14 h | 1. Validar | "Máximo 12 h por ticket." | Esc. 2 |
| CP-04.5.4 | Técnico parecido | Fila con un nombre mal escrito | 1. Validar | Sugerencia del técnico más parecido | Esc. 3 |
| CP-04.5.5 | Revertir con un ticket facturado | Lote con un ticket ya facturado | 1. Abrir el lote | No se puede revertir; se indica el ticket | Esc. 4 |
