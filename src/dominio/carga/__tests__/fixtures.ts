/*
 * Fixtures SINTÉTICOS de la carga de QuickBooks (nada sale de archivos reales de clientes).
 * Arma el CSV del reporte «Sales by Customer Detail» y el contexto de SiFi de las pruebas.
 */
import { agruparDocumentos } from '../quickbooks/documentos'
import { leerReporteQbo } from '../quickbooks/reporte'
import type {
  ClienteCarga,
  ContextoValidacion,
  DecisionesCarga,
  DocumentoExistente,
  DocumentoQbo,
  ReporteQbo,
  ServicioCarga,
} from '../quickbooks/tipos'
import { parsearCsv } from '../csv'

export const ENCABEZADO = ',Transaction date,Transaction type,Num,Product/Service full name,Description,Quantity,Sales price,Amount,Balance'

export interface FilaCsv {
  fecha?: string
  tipo?: string
  num: string | number
  producto?: string
  descripcion?: string
  cantidad?: string | number
  precio?: string | number
  monto: string | number
}

export interface BloqueCsv {
  cliente: string
  filas: FilaCsv[]
  /** Total declarado (por defecto, la suma de los montos). */
  totalDeclarado?: string
}

export interface OpcionesCsv {
  periodo?: string
  base?: string | null
  encabezado?: string
  totalGeneral?: string
  sinTotal?: boolean
  titulo?: string
}

const dinero = (n: string | number): number => Number(String(n).replace(/[",$]/g, ''))
const campo = (v: string | number | undefined): string => {
  const t = String(v ?? '')
  return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
}

export function armarCsv(bloques: BloqueCsv[], o: OpcionesCsv = {}): string {
  const lineas = ['Empresa de Prueba', o.titulo ?? 'Sales by Customer Detail', `"${o.periodo ?? 'December 1-8, 2026'}"`, o.encabezado ?? ENCABEZADO]
  let general = 0
  for (const b of bloques) {
    lineas.push(`${campo(b.cliente)},,,,,,,,,`)
    let suma = 0
    for (const f of b.filas) {
      suma += Math.round(dinero(f.monto) * 100)
      lineas.push(
        [
          '',
          f.fecha ?? '12/02/2026',
          f.tipo ?? 'Invoice',
          f.num,
          f.producto ?? 'BI:OI:HW',
          f.descripcion ?? 'Equipo',
          f.cantidad ?? '1',
          f.precio ?? f.monto,
          f.monto,
          '',
        ]
          .map(campo)
          .join(','),
      )
    }
    general += suma
    lineas.push(`${campo(`Total for ${b.cliente}`)},,,,,,,,${campo(b.totalDeclarado ?? (suma / 100).toFixed(2))},`)
  }
  if (!o.sinTotal) lineas.push(`TOTAL,,,,,,,,${campo(o.totalGeneral ?? (general / 100).toFixed(2))},`)
  if (o.base !== null) lineas.push(`"${o.base ?? 'Accrual Basis'} Tuesday, December 8, 2026"`)
  return lineas.join('\n')
}

export function leerCsv(texto: string): ReturnType<typeof leerReporteQbo> {
  return leerReporteQbo(parsearCsv(texto))
}

export function reporteDe(bloques: BloqueCsv[], o: OpcionesCsv = {}): ReporteQbo {
  const r = leerCsv(armarCsv(bloques, o))
  if (!('reporte' in r)) throw new Error(`fixture inválido: ${r.error.mensaje}`)
  return r.reporte
}

export function documentosDe(bloques: BloqueCsv[], o: OpcionesCsv = {}): { reporte: ReporteQbo; documentos: DocumentoQbo[] } {
  const reporte = reporteDe(bloques, o)
  return { reporte, documentos: agruparDocumentos(reporte) }
}

export const CLIENTE_UNO: ClienteCarga = { id: 7, nombre: 'Cliente Uno SA', estado: 'activo', unificadoEn: null, alias: [] }
export const SERVICIO_HW: ServicioCarga = { codigo: 'BI:OI:HW', nombre: 'Equipo', activo: true, notas: null }

export function contexto(parcial: Partial<ContextoValidacion> = {}): ContextoValidacion {
  return {
    hoy: '2026-12-08',
    clientes: [CLIENTE_UNO],
    servicios: [SERVICIO_HW],
    aliasServicios: [],
    periodos: [{ mes: '2026-12-01', estado: 'abierto' }],
    facturasExistentes: [],
    notasExistentes: [],
    lotesConHash: [],
    importados: [],
    ...parcial,
  }
}

export const SIN_DECISIONES: DecisionesCarga = { clientes: {}, servicios: {}, actualizar: new Set(), referencias: {} }

export function existente(parcial: Partial<DocumentoExistente> & { num: number }): DocumentoExistente {
  return {
    tipo: 'factura',
    id: 1,
    estado: 'emitida',
    origen: 'carga',
    loteCodigo: 'LT-0001',
    total: 100,
    vinculos: { egresos: 0, tickets: 0, excedentes: 0 },
    fecha: '2026-12-02',
    clienteId: CLIENTE_UNO.id,
    clienteNombre: CLIENTE_UNO.nombre,
    lineas: [{ servicio_codigo: 'BI:OI:HW', descripcion: 'Equipo', cantidad: 1, precio: 100 }],
    ...parcial,
  }
}
