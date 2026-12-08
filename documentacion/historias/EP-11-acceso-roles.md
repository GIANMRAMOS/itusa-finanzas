# EP-11 · Acceso y roles — Historias de usuario

> Prioridad de la épica: **Must** · Ver [01-epicas.md](../01-epicas.md)
> **Origen:** no existe en el prototipo. Se define a partir de las decisiones D1 y D2 del [OnePage](../00-onepage.md#decisiones-tomadas-gianmarco-2026-12-06).
> ⚠️ Falta confirmar la lista final de roles (pregunta abierta 2). El método de inicio de sesión lo define Architect.

---

## HU-11.1: Entrar al sistema con mi usuario

Como **usuario del sistema**, quiero **iniciar sesión con mi propia cuenta**, para **que el sistema sepa quién soy y registre mis acciones con mi nombre**.
**Prioridad:** Must

**Criterios de aceptación:**
```gherkin
Escenario 1: Inicio de sesión válido
  Dado un usuario activo con al menos un rol
  Cuando inicia sesión con sus credenciales
  Entonces llega a Inicio
  Y ve su nombre en la barra superior en lugar de "Tú"

Escenario 2: Credenciales inválidas
  Dado credenciales incorrectas
  Cuando intenta iniciar sesión
  Entonces ve un error que no indica cuál de los datos falló, y no entra

Escenario 3: Usuario desactivado
  Dado un usuario desactivado
  Cuando intenta iniciar sesión
  Entonces no puede entrar

Escenario 4: Cerrar sesión
  Dado un usuario con la sesión iniciada
  Cuando pulsa "Cerrar sesión"
  Entonces vuelve a la pantalla de inicio de sesión y no puede ver datos sin entrar de nuevo

Escenario 5: Acciones con autor
  Dado un usuario con la sesión iniciada
  Cuando ejecuta cualquier acción registrada en la bitácora
  Entonces la entrada lleva su usuario
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-11.1.1 | Inicio válido | Usuario activo | 1. Iniciar sesión | Llega a Inicio con su nombre visible | Esc. 1 |
| CP-11.1.2 | Clave incorrecta | — | 1. Clave errada | Error genérico; no entra | Esc. 2 |
| CP-11.1.3 | Usuario desactivado | Usuario inactivo | 1. Iniciar sesión | No entra | Esc. 3 |
| CP-11.1.4 | Cerrar sesión | Con la sesión iniciada | 1. Cerrar sesión. 2. Abrir una URL interna | Se pide iniciar sesión | Esc. 4 |
| CP-11.1.5 | Autor en la bitácora | — | 1. Emitir una factura. 2. Bitácora | El usuario es el que inició sesión | Esc. 5 |

---

## HU-11.2: Administrar usuarios y sus roles

Como **administrador del sistema**, quiero **crear y desactivar usuarios y asignarles uno o varios roles**, para **controlar quién puede hacer cada cosa**.
**Prioridad:** Must

> ⚠️ **A confirmar:** quién es el administrador del sistema. Se asume que **un usuario puede tener varios roles**, porque D1 implica que una misma persona registra y aprueba egresos.

**Criterios de aceptación:**
```gherkin
Escenario 1: Crear un usuario con roles
  Dado el nombre, el correo y los roles "Analista de finanzas" y "Aprobador de egresos"
  Cuando guardo
  Entonces el usuario queda activo con ambos roles
  Y la bitácora registra "Crear usuario"

Escenario 2: Usuario sin roles
  Dado que no elijo ningún rol
  Cuando intento guardar
  Entonces se muestra el error "Asigna al menos un rol."

Escenario 3: Correo repetido
  Dado un correo ya usado por otro usuario
  Cuando intento guardar
  Entonces se muestra un error de correo repetido

Escenario 4: Cambiar roles o desactivar
  Dado un usuario existente
  Cuando cambio sus roles o lo desactivo
  Entonces el cambio aplica en su siguiente acción
  Y la bitácora registra "Modificar usuario" con los roles de antes y de después

Escenario 5: No dejar el sistema sin administrador
  Dado que hay un solo administrador del sistema
  Cuando intento quitarle ese rol o desactivarlo
  Entonces el sistema lo impide
```

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-11.2.1 | Crear con varios roles | — | 1. Nuevo usuario con 2 roles. 2. Guardar | Activo con 2 roles; bitácora | Esc. 1 |
| CP-11.2.2 | Sin roles | — | 1. Guardar sin roles | Error | Esc. 2 |
| CP-11.2.3 | Correo repetido | Correo existente | 1. Guardar | Error | Esc. 3 |
| CP-11.2.4 | Quitar un rol | Usuario aprobador | 1. Quitarle Aprobador. 2. Con ese usuario, abrir un egreso pendiente | Ya no ve Aprobar | Esc. 4 |
| CP-11.2.5 | Último administrador | Un solo administrador | 1. Intentar desactivarlo | Bloqueado | Esc. 5 |

---

## HU-11.3: Restringir las acciones según el rol

Como **responsable de cierre**, quiero **que cada acción sensible solo esté disponible para los roles que corresponden**, para **proteger los resultados y los meses cerrados**.
**Prioridad:** Must

**Matriz de permisos (propuesta, a partir de lo que hace cada rol en el prototipo y de las decisiones D1 y D2):**

| Acción | Analista de finanzas | Aprobador de egresos | Responsable de cierre | Administrador de maestros | Gerencia / AM |
|---|:-:|:-:|:-:|:-:|:-:|
| Ver Inicio, listados y detalles | ✅ | ✅ | ✅ | ✅ | ✅ |
| Registrar facturas, egresos y horas; anular; vincular | ✅ | — | — | — | — |
| Carga masiva y revertir lotes | ✅ | — | — | — | — |
| Aprobar y rechazar egresos (incluidos los propios, D1) y anular un egreso aprobado (D42) | — | ✅ | — | — | — |
| Eliminar un egreso pendiente (D40) | ✅ | — | — | — | — |
| Cerrar mes | — | — | ✅ | — | — |
| Reabrir mes (D2) | — | — | ✅ | — | — |
| Clientes, servicios, contratos, proyectos, personal, categorías y parámetros | — | — | — | ✅ | — |
| Eliminar un maestro sin uso y cambiar su Estado (D38 y D43) | — | — | — | ✅ | — |
| Reportes y descarga de CSV | ✅ | ✅ | ✅ | ✅ | ✅ |
| Bitácora | ✅ | ✅ | ✅ | ✅ | ✅ |

**Criterios de aceptación:**
```gherkin
Escenario 1: Acción no permitida oculta
  Dado un usuario sin un permiso
  Cuando abre una pantalla con esa acción
  Entonces el botón no se muestra

Escenario 2: Acción no permitida bloqueada en el servidor
  Dado un usuario sin un permiso
  Cuando intenta ejecutar la acción por otra vía (por ejemplo, llamando directo a la API)
  Entonces el sistema la rechaza y no cambia ningún dato

Escenario 3: Reabrir solo con el rol de cierre (D2)
  Dado un usuario Analista de finanzas
  Cuando abre un mes cerrado
  Entonces no ve "Reabrir mes"

Escenario 4: Autoaprobación permitida (D1)
  Dado un usuario con los roles Analista y Aprobador
  Cuando aprueba un egreso que él mismo registró
  Entonces el sistema lo permite y la bitácora deja ambos registros con su usuario
```

> **Nota de ajuste (eliminar y anular, 2026-12-07):** acciones del front: `egreso.eliminar` (analista), `egreso.anular` (aprobador) y `maestros.eliminar` (administrador de maestros). Una persona con los roles de analista y aprobador puede hacer ambas acciones sobre los egresos.

**Casos de prueba:**

| ID | Caso | Precondición | Pasos | Resultado esperado | Criterio |
|---|---|---|---|---|---|
| CP-11.3.1 | Gerencia solo lectura | Usuario Gerencia | 1. Recorrer todas las pantallas | Sin botones de registrar, aprobar, cerrar ni editar | Esc. 1 |
| CP-11.3.2 | Bloqueo en el servidor | Usuario Analista | 1. Llamar directo a la acción "aprobar egreso" | Rechazada; el estado no cambia | Esc. 2 |
| CP-11.3.3 | Reabrir sin el rol | Usuario Analista | 1. Abrir Sep 2026 | Sin la sección Reabrir | Esc. 3 |
| CP-11.3.4 | Autoaprobación | Usuario Analista + Aprobador | 1. Registrar un egreso de $2,310. 2. Aprobarlo | Aprobado; bitácora con el mismo usuario | Esc. 4 |
| CP-11.3.5 | Matriz completa | Un usuario por rol | 1. Probar cada acción de la matriz con cada rol | Coincide con la matriz | Esc. 1, 2 |
