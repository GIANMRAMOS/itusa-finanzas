# EP-08 · Reportes de rentabilidad — Historias de usuario

> Prioridad de la épica: **Should** · Ver [01-epicas.md](../01-epicas.md)
> Base de cálculo: facturas **emitidas** por fecha de factura y egresos **aprobados** por fecha de pago. Las fórmulas están en el [OnePage](../00-onepage.md#fórmulas-clave-observadas).

---

## HU-08.1: Ver el resumen y el estado de resultados

Como **gerencia**, quiero **ver el estado de resultados, la rentabilidad por línea de servicio y por segmento, y la tendencia mensual**, para **entender cómo va el negocio en el periodo**.
**Prioridad:** Should

**Criterios de aceptación:**
```gherkin
Escenario 1: Estado de resultados en cascada
  Dado un periodo con datos
  Cuando abro Reportes → Resumen
  Entonces veo: Ingresos − Costos directos − Mano de obra = Utilidad bruta
  Y luego los gastos generales por categoría, "+ Planilla reclasificada a mano de obra" = Gastos generales netos
  Y = UTILIDAD OPERATIVA, luego − Partidas no operativas = Resultado
  Y cada concepto con su % del ingreso

Escenario 2: Rentabilidad por línea y por segmento
  Dado el mismo periodo
  Cuando veo las tablas por línea de servicio y por segmento
  Entonces cada fila muestra ingresos, mano de obra, directos, utilidad bruta, margen, horas invertidas, horas a cobrar e ingreso por hora
  Y lo que no tiene línea o segmento aparece como "Sin línea asignada" o "Sin segmento"

Escenario 3: Aviso del 2025
  Dado el año 2025
  Cuando abro el Resumen
  Entonces se advierte que en 2025 casi todo figura como «IT Services» (A demanda), por lo que la clasificación por segmento solo es confiable desde 2026

Escenario 4: Tendencia mensual
  Dado el periodo
  Cuando veo la tendencia
  Entonces hay una fila por mes con los ingresos por segmento, la utilidad bruta y el margen
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-08.1.1 | Cuadre de la cascada | Periodo 2026 Ene–Oct | 1. Resumen | Utilidad bruta = ing − dir − mo; utilidad operativa = UB − generales netos | Esc. 1 |
| CP-08.1.2 | Sin doble conteo de planilla | Técnicos con horas | 1. Comparar mano de obra y "Planilla reclasificada" | Los montos son iguales y se compensan | Esc. 1 |
| CP-08.1.3 | Suma por línea = total | — | 1. Sumar los ingresos por línea | Igual al ingreso total | Esc. 2 |
| CP-08.1.4 | Aviso del 2025 | Año 2025 | 1. Resumen | Alerta visible | Esc. 3 |

---

## HU-08.2: Ver la rentabilidad por código de servicio y los egresos por categoría

Como **gerencia**, quiero **ver la utilidad de cada código de servicio y el gasto por categoría y subcategoría**, para **saber qué servicios dejan margen y en qué se gasta**.
**Prioridad:** Could

**Criterios de aceptación:**
```gherkin
Escenario 1: Por código
  Dado el periodo
  Cuando abro "Por servicio"
  Entonces veo cada código con su nombre, ingresos, costos, utilidad y margen, con la utilidad negativa destacada

Escenario 2: Por categoría
  Dado el periodo
  Cuando veo "Egresos por categoría y subcategoría"
  Entonces cada fila muestra la categoría, la subcategoría, la naturaleza y el monto aprobado
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-08.2.1 | Utilidad por código | — | 1. Pestaña Por servicio | Las filas negativas se ven destacadas | Esc. 1 |
| CP-08.2.2 | Total por categoría | — | 1. Sumar | Igual al total aprobado de Egresos en el periodo | Esc. 2 |

---

## HU-08.3: Ver la rentabilidad por contrato

Como **gerencia / account manager**, quiero **ver por contrato el fee, el consumo de la bolsa, los excedentes, los costos y los indicadores por ticket**, para **renegociar los contratos que no rinden**.
**Prioridad:** Should

**Criterios de aceptación:**
```gherkin
Escenario 1: Tabla de contratos
  Dado contratos con tickets en el periodo
  Cuando abro la pestaña Contratos
  Entonces cada contrato muestra las horas invertidas, el consumo de la bolsa, los excedentes, la mano de obra, las licencias, otros directos, los tickets, las horas por ticket y el costo por ticket
  Y una nota aclara que los excedentes se calculan mes a mes
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-08.3.1 | Excedentes coherentes | CTR con excedente en Horas | 1. Pestaña Contratos | El mismo excedente que en "Bolsas de horas" | Esc. 1 |
| CP-08.3.2 | Contrato sin bolsa | CTR sin horas | 1. Ver el consumo | "—" | Esc. 1 |

---

## HU-08.4: Ver la productividad por técnico y por cliente

Como **gerencia**, quiero **ver la utilización y la facturabilidad de cada técnico y la rentabilidad de cada cliente**, para **ajustar la capacidad y la cartera**.
**Prioridad:** Should

**Criterios de aceptación:**
```gherkin
Escenario 1: Por técnico
  Dado técnicos con horas en el periodo
  Cuando abro Productividad
  Entonces cada técnico muestra las horas disponibles, invertidas y a cobrar, las horas por ticket, el % de utilización (invertidas / disponibles) y el % de facturabilidad
  Y los subcontratados muestran "vía egresos" en las horas disponibles

Escenario 2: Por cliente
  Dado el periodo
  Cuando veo la tabla por cliente
  Entonces cada cliente muestra su tipo, ingresos, costos, utilidad y margen
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-08.4.1 | % de utilización | Técnico con 80 h invertidas y 160 disponibles en el mes | 1. Productividad | 50.0% | Esc. 1 |
| CP-08.4.2 | Subcontratado | — | 1. Ver la fila | "vía egresos" | Esc. 1 |
| CP-08.4.3 | Cliente con pérdida | — | 1. Ordenar por utilidad | Las pérdidas primero, destacadas | Esc. 2 |

---

## HU-08.5: Filtrar el periodo y descargar en CSV

Como **gerencia**, quiero **elegir el año y el rango de meses y descargar el reporte**, para **analizarlo fuera del sistema o compartirlo**.
**Prioridad:** Should

**Criterios de aceptación:**
```gherkin
Escenario 1: Periodo
  Dado el año 2026 y los meses de Ene a Oct
  Cuando cambio el rango
  Entonces todas las pestañas se recalculan y el subtítulo muestra "Ene 2026 – Oct 2026"

Escenario 2: Descarga
  Dado una pestaña abierta
  Cuando pulso "Descargar CSV"
  Entonces se genera reporte_<pestaña>_<periodo>.csv con los datos de la pantalla
  Y aparece el aviso "CSV generado: …"
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-08.5.1 | Cambiar el rango | — | 1. Rango Jul–Sep | Las cifras cambian; subtítulo correcto | Esc. 1 |
| CP-08.5.2 | El CSV coincide con la pantalla | — | 1. Descargar. 2. Abrir en Excel | Mismas filas y totales | Esc. 2 |
