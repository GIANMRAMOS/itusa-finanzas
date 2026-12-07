# Documentación — ITUSA Sistema Financiero

Backlog ágil del sistema, armado a partir de la exploración funcional del prototipo [`prototipo/itusa-sistema-financiero.html`](../prototipo/itusa-sistema-financiero.html).

| Documento | Contenido |
|---|---|
| [00-onepage.md](00-onepage.md) | Objetivo, alcance, roles, reglas transversales, fórmulas, decisiones (D1 a D13) y preguntas abiertas |
| [01-epicas.md](01-epicas.md) | 11 épicas con su prioridad MoSCoW, alcance y criterio de "done" |
| [02-arquitectura.md](02-arquitectura.md) | Stack, decisiones A1 a A18, rutas, estructura del repositorio, modelo de datos inicial y riesgos |
| [03-modelo-datos.md](03-modelo-datos.md) | Modelo de datos revisado por Data/DBA: integridad, índices, RLS, contrato de las RPC y la migración inicial probada |
| [historias/](historias/) | 43 HU con 169 escenarios Gherkin y 201 casos de prueba, un archivo por épica |
| [ux-revision-sistema-financiero.md](ux-revision-sistema-financiero.md) | Revisión de UX del prototipo y criterios responsive |

## Historias por épica

| Épica | Prioridad | HU | Casos de prueba |
|---|---|---|---|
| [EP-01 Facturación](historias/EP-01-facturacion.md) | Must | 5 | 26 |
| [EP-02 Egresos y aprobación](historias/EP-02-egresos.md) | Must | 5 | 27 |
| [EP-03 Horas y tickets](historias/EP-03-horas.md) | Must | 4 | 20 |
| [EP-04 Carga masiva](historias/EP-04-carga-masiva.md) | Should | 5 | 26 |
| [EP-05 Maestros comerciales](historias/EP-05-maestros-comerciales.md) | Must | 6 | 28 |
| [EP-06 Maestros de costos y parámetros](historias/EP-06-maestros-costos.md) | Must | 3 | 16 |
| [EP-07 Cierre de periodo](historias/EP-07-cierre.md) | Must | 3 | 14 |
| [EP-08 Reportes de rentabilidad](historias/EP-08-reportes.md) | Should | 5 | 13 |
| [EP-09 Inicio y bitácora](historias/EP-09-inicio-bitacora.md) | Should | 2 | 8 |
| [EP-10 Migración del histórico](historias/EP-10-migracion.md) | Must | 2 | 8 |
| [EP-11 Acceso y roles](historias/EP-11-acceso-roles.md) | Must | 3 | 15 |

## Convenciones

- **IDs:**
  - Épicas: `EP-NN`.
  - Historias: `HU-NN.M`.
  - Casos de prueba: `CP-NN.M.K`. Cada caso indica el escenario Gherkin que cubre.
- **Datos de prueba:** los del prototipo, con "hoy" = 2026-12-05 y los meses Oct, Nov y Dic 2026 abiertos.
- **Marcas ⚠️:** decisiones que hay que validar con negocio antes de construir.
- **D1 a D13:** decisiones ya tomadas, listadas en el OnePage.
- Los casos de prueba son el insumo de **Demoleitor**.
