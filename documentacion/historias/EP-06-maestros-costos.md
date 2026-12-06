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
