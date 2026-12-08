/*
 * Libro sintético de prueba: todas las hojas del Excel v3 con datos INVENTADOS (sin datos reales).
 * Encabezados en la fila 3, como describe el plan; el lector los busca en las primeras filas.
 */
import { construirZip } from '../apoyo/zip.ts'

export type Celda = string | number | null

export interface OpcionesLibro {
  /** Cómo guardar los textos: en línea (como el archivo real) o en sharedStrings. */
  textos?: 'inline' | 'compartidos'
  metodo?: 0 | 8
}

export type DatosSinteticos = Record<string, Celda[][]>

/** Serial de Excel (sistema 1900) de una fecha `AAAA-MM-DD`. */
export function serial(fecha: string): number {
  return Math.round((Date.parse(`${fecha}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 86_400_000)
}

const ENC = {
  Parametros: ['', 'Supuesto', 'Valor'],
  Clientes: ['Cliente', 'Tipo de relación', 'Industria', 'Contacto', 'Notas'],
  Servicios: ['Código', 'Servicio', 'Línea de servicio', 'Unidad', 'Precio referencial (USD)', 'Notas', 'Tipo'],
  Categorias_Gasto: ['Clave (no editar)', 'Categoría', 'Subcategoría', 'Naturaleza', 'Grupo de costo', 'N° registros', 'Monto total (USD)'],
  Personal: ['Técnico', 'Rol', 'Pago mensual promedio (USD)', '% cargas y beneficios', 'Otros costos mensuales (equipo, software) USD', 'Horas productivas / mes', 'Costo mensual total (USD)', 'Costo hora (USD)', 'Notas (origen del dato)'],
  Contratos: ['Contrato ID', 'Cliente', 'Código servicio', 'Inicio', 'Fin', 'Fee mensual (USD)', 'Horas incluidas / mes', 'Tarifa hora extra (USD)', 'Valor anual (fee × 12)', 'Estado', 'Notas (origen del dato)'],
  Proyectos: ['Proyecto ID', 'Cliente', 'Nombre del proyecto', 'Inicio', 'Fin', 'Venta presupuestada (USD)', 'Costo presupuestado (USD)', 'Estado'],
  Facturas: ['N° factura', 'N° línea', 'ID línea', 'Fecha', 'Cliente', 'Referencia (Contrato / Proyecto)', 'Código servicio', 'Descripción', 'Segmento', 'Cantidad', 'Precio unitario (USD)', 'Subtotal (USD)', 'Línea de servicio', 'Costo directo vinculado (USD)', 'Mano de obra vinculada (USD)', 'Margen de la línea (USD)', 'Margen %', 'Año', 'Mes', 'Tipo', 'Inicio servicio', 'Fin servicio'],
  Costos: ['Fecha', 'Cliente', 'Referencia (Contrato / Proyecto)', 'ID línea factura', 'Código servicio', 'Línea de servicio', 'Segmento', 'Categoría', 'Subcategoría', 'Proveedor / concepto', 'Descripción', 'Monto (USD)', 'Año', 'Mes', 'Validación', 'Naturaleza', 'Grupo de costo', 'Factura QBO (origen)', 'Clase (origen)', 'Aprobación (origen)', 'Método (origen)', 'Cliente (origen)', 'Observación (origen)'],
  Resumen: ['', 'Año', 2026],
} as const

const TITULO: Celda[] = ['Hoja sintética']

function conEncabezado(nombre: keyof typeof ENC, datos: Celda[][]): Celda[][] {
  return [TITULO, ['Datos inventados para pruebas'], [...ENC[nombre]], ...datos]
}

/** Línea de factura: [factura, línea, fecha, cliente, referencia, servicio, descripción, segmento, cantidad, precio, subtotal]. */
function linea(f: number, n: number, fecha: string, cliente: string, ref: string | null, servicio: string, segmento: string, cantidad: number, precio: number, subtotal: number): Celda[] {
  return [f, n, `${f}-${n}`, serial(fecha), cliente, ref, servicio, `Servicio de prueba ${f}-${n}`, segmento, cantidad, precio, subtotal]
}

/** Egreso: columnas A–W de Costos con los campos que importan. */
function egreso(o: {
  fecha: string
  cliente?: string | null
  ref?: string | null
  idLinea?: string | null
  cat: string | null
  sub: string | null
  proveedor: string | null
  monto: number | null
  naturaleza?: string | null
  aprobacion?: string | null
}): Celda[] {
  const f: Celda[] = new Array(23).fill(null)
  f[0] = serial(o.fecha)
  f[1] = o.cliente ?? null
  f[2] = o.ref ?? null
  f[3] = o.idLinea ?? null
  f[7] = o.cat
  f[8] = o.sub
  f[9] = o.proveedor
  f[10] = 'Concepto de prueba'
  f[11] = o.monto
  f[15] = o.naturaleza === undefined ? 'Directo' : o.naturaleza
  f[19] = o.aprobacion === undefined ? 'approved' : o.aprobacion
  return f
}

/**
 * Datos sintéticos válidos con un caso de cada regla de negocio: egresos de 2024 excluidos, «NOT approved», devolución,
 * mes abierto (oct 2026), servicios remapeados (D29), descuentos (D30), clientes unificados (D31), egreso sin proveedor (D32),
 * referencias mixtas con empate (D33) y proyecto con fin anterior al inicio (D34). Cada llamada devuelve copias nuevas.
 */
export function datosSinteticos(): DatosSinteticos {
  return {
    Parametros: conEncabezado('Parametros', [[null, 'Moneda', 'USD'], [null, 'Fecha de corte de los datos', serial('2026-10-30')]]),
    Clientes: conEncabezado('Clientes', [
      ['Alfa Servicios SA', 'Recurrente'],
      ['Beta Comercial', 'Nuevo'],
      ['Gamma Logística', 'Golondrino'],
      ['Delta Tech', null],
      ['Épsilon Industrial', 'Nuevo'], // D31: mismo nombre al normalizar que la fila siguiente; la siguiente es la que tiene facturas
      ['EPSILON INDUSTRIAL', null, 'Industria de prueba'],
      ['', '', null], // relleno con fórmulas: se ignora
    ]),
    Servicios: conEncabezado('Servicios', [
      ['MI:IM:LA', 'Managed IT mensual', 'Managed IT', 'Mes', 100],
      ['BI:AL:LI', 'Licencia de soporte', 'Business IT', 'Unidad', 25],
      ['NC:NC:HW', 'Cableado', 'Cabling', 'Unidad', 10],
      ['AD:DH:LA', 'Desarrollo', 'Apps', 'Hora', 60],
      ['IN:NSu:LA', 'Infraestructura NSu mano de obra', 'Infraestructura', 'Hora', 70], // D29: se carga como IN:NU:LA
      ['IN:NSu:LI', 'Infraestructura NSu licencia', 'Infraestructura', 'Unidad', 20], // D29: se carga como IN:NU:LI
    ]),
    Categorias_Gasto: conEncabezado('Categorias_Gasto', [
      ['k1', 'Gastos de Proyectos', 'Compras hardware', 'Directo', 'Hardware y materiales'],
      ['k2', 'Gastos de Proyectos', 'Licencias software', 'Directo', 'Licencias'],
      ['k3', 'Gastos de Proyectos', 'Otros', 'Directo', 'Otros directos'],
      ['k4', 'Gastos Administrativos', 'Otros', 'General', null],
      ['k5', 'Gastos Financieros', 'Otros', 'No operativo', null],
      ['k6', 'Gastos de Planilla', 'Sueldos', 'General', null],
      [null, 'TOTAL', null, null, null, 6, 1000],
    ]),
    Personal: conEncabezado('Personal', [
      ['Técnico Uno', 'Planilla', 2000, 0.25, 100, 160],
      ['Técnico Dos', 'Técnico subcontratado (pago por trabajo)', 1500, 0, 0, null],
    ]),
    Contratos: conEncabezado('Contratos', [
      ['CTR-001', 'Alfa Servicios SA', 'MI:IM:LA', serial('2025-01-01'), null, 500, null, null, 6000, 'Sin fecha fin (validar)'],
      ['CTR-002', 'Beta Comercial', 'MI:IM:LA', serial('2025-06-01'), null, 300, null, null, 3600, ''],
      ['CTR-003', null, null, null, null], // relleno
    ]),
    Proyectos: conEncabezado('Proyectos', [
      ['PRY-1001', 'Gamma Logística', 'Red de oficina', serial('2025-03-01'), serial('2025-04-01'), null, null, 'Cerrado'],
      ['PRY-1002', 'Delta Tech', 'Migración de servidores', serial('2025-05-01'), null, null, null, 'En curso'],
      ['PRY-1003', 'Delta Tech', 'Cableado de sucursal', serial('2025-05-15'), serial('2025-05-10'), null, null, 'Cerrado'], // D34: fin < inicio, se carga tal cual
      ['PRY-1004', 'Alfa Servicios SA', 'Sitio web', serial('2025-09-01'), null, 800, 300, 'En curso'],
    ]),
    Facturas: conEncabezado('Facturas', [
      linea(1001, 1, '2025-01-31', 'Alfa Servicios SA', 'CTR-001', 'MI:IM:LA', 'Recurrente (anual)', 1, 500, 500),
      linea(1002, 1, '2025-02-10', 'Beta Comercial', null, 'BI:AL:LI', 'A demanda', 2, 25, 50),
      linea(1002, 2, '2025-02-10', 'Beta Comercial', null, 'NC:NC:HW', 'A demanda', 1, 10, 10),
      linea(1003, 1, '2025-03-05', 'Gamma Logística', 'PRY-1001', 'AD:DH:LA', 'Proyecto', 10, 60, 600),
      // Referencias distintas por línea (misma cliente): gana PRY-1002 por mayor subtotal.
      linea(1004, 1, '2025-06-10', 'Delta Tech', 'PRY-1002', 'AD:DH:LA', 'Proyecto', 5, 60, 300),
      linea(1004, 2, '2025-06-10', 'Delta Tech', 'PRY-1003', 'NC:NC:HW', 'Proyecto', 10, 10, 100),
      linea(1004, 3, '2025-06-10', 'Delta Tech', null, 'BI:AL:LI', 'A demanda', 1, 25, 25),
      // Decimales: 3 × 33.3333 = 99.9999 pero el subtotal del Excel es 100.
      linea(1005, 1, '2026-02-01', 'Alfa Servicios SA', 'CTR-001', 'MI:IM:LA', 'Recurrente (anual)', 3, 33.3333, 100),
      linea(1006, 1, '2026-10-15', 'Beta Comercial', 'CTR-002', 'MI:IM:LA', 'Recurrente (anual)', 1, 300, 300),
      // D29 (servicios remapeados) y D30 (descuento y cantidad negativa); el cliente es el que tiene facturas (D31).
      linea(1007, 1, '2025-09-15', 'EPSILON INDUSTRIAL', null, 'IN:NSu:LA', 'A demanda', 2, 50, 100),
      linea(1007, 2, '2025-09-15', 'EPSILON INDUSTRIAL', null, 'IN:NSu:LI', 'A demanda', -1, 25, -25),
      linea(1007, 3, '2025-09-15', 'EPSILON INDUSTRIAL', null, 'MI:IM:LA', 'A demanda', 1, -20, -20),
      // D33: dos referencias con el mismo subtotal; gana la de la línea de menor N° (PRY-1004).
      linea(1008, 1, '2025-10-20', 'Alfa Servicios SA', 'PRY-1004', 'AD:DH:LA', 'Proyecto', 2, 50, 100),
      linea(1008, 2, '2025-10-20', 'Alfa Servicios SA', 'CTR-001', 'MI:IM:LA', 'Recurrente (anual)', 1, 100, 100),
      [null, null, '', null, '', '', '', '', '', null, null, null], // relleno con fórmulas
    ]),
    Costos: conEncabezado('Costos', [
      egreso({ fecha: '2024-11-05', cat: 'Gastos Administrativos', sub: 'Otros', proveedor: 'Proveedor 2024', monto: 80, naturaleza: 'General' }),
      egreso({ fecha: '2024-12-06', cat: 'Gastos Administrativos', sub: 'Otros', proveedor: 'Proveedor 2024 b', monto: null, naturaleza: null, aprobacion: 'NOT approved' }),
      egreso({ fecha: '2025-01-10', cat: 'Gastos de Planilla', sub: 'Sueldos', proveedor: 'Planilla enero', monto: 1000, naturaleza: 'General', aprobacion: 'José' }),
      egreso({ fecha: '2025-02-12', idLinea: '1002-1', cat: 'Gastos de Proyectos', sub: 'Compras hardware', proveedor: 'Proveedor hardware', monto: 30 }),
      egreso({ fecha: '2025-03-06', cliente: 'Gamma Logística', ref: 'PRY-1001', cat: 'Gastos de Proyectos', sub: 'Licencias software', proveedor: 'Proveedor licencias', monto: 120, aprobacion: 'Approved' }),
      egreso({ fecha: '2025-06-11', cat: 'Gastos Financieros', sub: 'Otros', proveedor: 'Banco', monto: -15, naturaleza: 'No operativo', aprobacion: '' }),
      egreso({ fecha: '2025-07-01', cat: 'Gastos Administrativos', sub: 'Otros', proveedor: 'Papelería', monto: 45.5, naturaleza: 'General', aprobacion: 'Itusa' }),
      egreso({ fecha: '2025-08-02', cat: 'Gastos de Proyectos', sub: 'Otros', proveedor: 'Pendiente de revisión A', monto: 70, aprobacion: 'NOT approved' }),
      egreso({ fecha: '2025-08-03', cat: 'Gastos de Proyectos', sub: 'Otros', proveedor: 'Pendiente de revisión B', monto: 90, aprobacion: 'NOT approved' }),
      egreso({ fecha: '2025-09-16', idLinea: '1007-1', cat: 'Gastos de Proyectos', sub: 'Compras hardware', proveedor: 'Proveedor infraestructura', monto: 40 }),
      egreso({ fecha: '2025-09-20', cat: 'Gastos Administrativos', sub: 'Otros', proveedor: null, monto: 12.34, naturaleza: 'General' }), // D32
      egreso({ fecha: '2025-10-25', cat: 'Gastos Administrativos', sub: 'Otros', proveedor: 'Redondeo', monto: 10.005, naturaleza: 'General' }), // más de 2 decimales
      egreso({ fecha: '2026-09-30', cat: 'Gastos Administrativos', sub: 'Otros', proveedor: 'Proveedor Uno', monto: 60, naturaleza: 'General', aprobacion: 'josé' }),
      egreso({ fecha: '2026-10-05', cliente: 'Beta Comercial', ref: 'CTR-002', cat: 'Gastos de Proyectos', sub: 'Licencias software', proveedor: 'proveedor  uno', monto: 25 }),
      [null, null, null, null, null, null, null, null, null, null, null, '', '', '', '', '', '', null, null, null, null, null, null], // relleno
    ]),
    Resumen: conEncabezado('Resumen', [
      [null, 'Mes desde (1-12)', 1],
      [null, 'Mes hasta (1-12)', 10],
      [null, 'Línea de servicio', 'Ingresos (USD)'],
      [null, 'TOTAL', 1560],
    ]),
  }
}

function escaparXml(texto: string): string {
  return texto.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function letraColumna(indice: number): string {
  let n = indice + 1
  let letras = ''
  while (n > 0) {
    letras = String.fromCharCode(65 + ((n - 1) % 26)) + letras
    n = Math.floor((n - 1) / 26)
  }
  return letras
}

/** Arma el .xlsx en memoria. Una celda con texto vacío ('') se guarda como resultado de fórmula (`t="str"`). */
export function construirLibro(datos: DatosSinteticos, opciones: OpcionesLibro = {}): Buffer {
  const compartidos = opciones.textos === 'compartidos'
  const tablaTextos: string[] = []
  const nombres = Object.keys(datos)

  const hojasXml = nombres.map((nombre) => {
    const filas = datos[nombre]!.map((celdas, i) => {
      const cuerpo = celdas
        .map((valor, j) => {
          const ref = `${letraColumna(j)}${i + 1}`
          if (valor === null) return ''
          if (typeof valor === 'number') return `<c r="${ref}"><v>${valor}</v></c>`
          if (valor === '') return `<c r="${ref}" t="str"><f>"" </f><v></v></c>`
          if (compartidos) {
            let indice = tablaTextos.indexOf(valor)
            if (indice < 0) indice = tablaTextos.push(valor) - 1
            return `<c r="${ref}" t="s"><v>${indice}</v></c>`
          }
          return `<c r="${ref}" t="inlineStr"><is><t>${escaparXml(valor)}</t></is></c>`
        })
        .join('')
      return `<row r="${i + 1}">${cuerpo}</row>`
    })
    return `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${filas.join('')}</sheetData></worksheet>`
  })

  const metodo = opciones.metodo ?? 8
  return construirZip([
    { nombre: '[Content_Types].xml', contenido: '<?xml version="1.0"?><Types/>', metodo },
    {
      nombre: 'xl/workbook.xml',
      contenido: `<?xml version="1.0"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><workbookPr/><sheets>${nombres
        .map((n, i) => `<sheet name="${escaparXml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
        .join('')}</sheets></workbook>`,
      metodo,
    },
    {
      nombre: 'xl/_rels/workbook.xml.rels',
      contenido: `<?xml version="1.0"?><Relationships>${nombres
        .map((_, i) => `<Relationship Id="rId${i + 1}" Type="x" Target="worksheets/sheet${i + 1}.xml"/>`)
        .join('')}</Relationships>`,
      metodo,
    },
    ...(compartidos
      ? [{ nombre: 'xl/sharedStrings.xml', contenido: `<?xml version="1.0"?><sst>${tablaTextos.map((t) => `<si><t>${escaparXml(t)}</t></si>`).join('')}</sst>`, metodo }]
      : []),
    ...hojasXml.map((xml, i) => ({ nombre: `xl/worksheets/sheet${i + 1}.xml`, contenido: xml, metodo })),
  ])
}

/** Atajo: libro sintético listo para leer. */
export function libroSintetico(opciones?: OpcionesLibro): Buffer {
  return construirLibro(datosSinteticos(), opciones)
}
