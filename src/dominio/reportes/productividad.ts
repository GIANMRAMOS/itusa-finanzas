/*
 * Pestaña Productividad de Reportes (EP-08): por técnico y por cliente. TypeScript puro.
 * Las horas disponibles y la capacidad usan las horas productivas y el costo hora vigentes
 * (son indicadores que no se restan del resultado).
 */
import { TIPO_CLIENTE } from '../catalogos'
import { formatoHoras, formatoMoneda, redondear2 } from '../dinero'
import { sumarCampos, sumarPor } from './sumas'
import {
  armarPie,
  celdaEntero,
  celdaHoras,
  celdaMoneda,
  celdaPct,
  celdaRazon,
  celdaTexto,
  claseNegativa,
  colEntero,
  colHoras,
  colMoneda,
  colPct,
  colPorHora,
  colRazon,
  colTexto,
  SIN_DATO,
  type ColumnaReporte,
  type TablaReporte,
} from './tabla'

export const NOTA_HORAS = 'Solo hay horas registradas desde Nov 2026: la utilización de meses anteriores no es representativa.'

export const TEXTO_SUBCONTRATADO = 'vía egresos'
export const TEXTO_FALTA = 'falta'

/** Subconjunto de v_reporte_tecnicos_mes. */
export interface TecnicoMes {
  mes: string
  tecnico_id: number
  horas_invertidas: number
  horas_cobrar: number
  tickets: number
  mano_obra: number
  valor_tarifa: number
}

/** Subconjunto de v_costo_hora (maestro de técnicos). */
export interface TecnicoMaestro {
  id: number
  codigo: string
  nombre: string
  puesto: string | null
  tipo: string
  horas_productivas: number | null
  costo_hora: number | null
  activo: boolean
}

/** Subconjunto de v_reporte_clientes_mes. */
export interface ClienteMes {
  mes: string
  cliente_efectivo_id: number
  cliente_efectivo_nombre: string
  cliente_tipo: string | null
  ingresos: number
  costo_directo: number
  mano_obra: number
  horas: number
  tickets: number
}

const CAMPOS_TECNICO = ['horas_invertidas', 'horas_cobrar', 'tickets', 'mano_obra', 'valor_tarifa'] as const

/** Horas disponibles del técnico en el rango: solo planilla con horas productivas. Nulo en otro caso. */
export function horasDisponibles(tecnico: TecnicoMaestro, meses: number): number | null {
  if (tecnico.tipo === 'subcontratado') return null
  if (!tecnico.horas_productivas || tecnico.horas_productivas <= 0) return null
  return redondear2(tecnico.horas_productivas * meses)
}

/** Costo de las horas productivas no registradas en tickets: máx(0, disponibles − invertidas) × costo hora. */
export function capacidadTecnico(tecnico: TecnicoMaestro, horasInvertidas: number, meses: number): number | null {
  const disponibles = horasDisponibles(tecnico, meses)
  if (disponibles === null) return null
  return redondear2(Math.max(0, disponibles - horasInvertidas) * (tecnico.costo_hora ?? 0))
}

export interface FilaProductividadTecnico {
  id: number
  codigo: string
  nombre: string
  puesto: string
  /** 'normal' tiene horas disponibles; 'subcontratado' va por egresos; 'falta' es planilla sin horas productivas. */
  estado: 'normal' | 'subcontratado' | 'falta'
  disponibles: number | null
  invertidas: number
  cobrar: number
  tickets: number
  mano_obra: number
  valor: number
  capacidad: number | null
}

function textoDisponibles(f: FilaProductividadTecnico): string {
  if (f.estado === 'subcontratado') return TEXTO_SUBCONTRATADO
  if (f.estado === 'falta') return TEXTO_FALTA
  return formatoHoras(f.disponibles)
}

/** Técnicos activos, más los inactivos con horas en el rango, ordenados por código. */
export function filasPorTecnico(
  tecnicos: readonly TecnicoMaestro[],
  tecnicosMes: readonly TecnicoMes[],
  meses: number,
): FilaProductividadTecnico[] {
  const porTecnico = sumarPor(tecnicosMes, (f) => f.tecnico_id, CAMPOS_TECNICO)
  return tecnicos
    .filter((t) => t.activo || (porTecnico.get(t.id)?.horas_invertidas ?? 0) > 0)
    .sort((a, b) => a.codigo.localeCompare(b.codigo))
    .map((t): FilaProductividadTecnico => {
      const s = porTecnico.get(t.id)
      const invertidas = s?.horas_invertidas ?? 0
      const disponibles = horasDisponibles(t, meses)
      return {
        id: t.id,
        codigo: t.codigo,
        nombre: t.nombre,
        puesto: t.puesto ?? '',
        estado: t.tipo === 'subcontratado' ? 'subcontratado' : disponibles === null ? 'falta' : 'normal',
        disponibles,
        invertidas,
        cobrar: s?.horas_cobrar ?? 0,
        tickets: s?.tickets ?? 0,
        mano_obra: s?.mano_obra ?? 0,
        valor: s?.valor_tarifa ?? 0,
        capacidad: capacidadTecnico(t, invertidas, meses),
      }
    })
}

/** Tabla "Por técnico" (HU-08.4 Esc. 1). */
export function productividadPorTecnico(
  tecnicos: readonly TecnicoMaestro[],
  tecnicosMes: readonly TecnicoMes[],
  meses: number,
): TablaReporte<FilaProductividadTecnico> {
  const filas = filasPorTecnico(tecnicos, tecnicosMes, meses)
  const columnas: ColumnaReporte<FilaProductividadTecnico>[] = [
    colTexto('tecnico', 'Técnico', (f) => f.nombre),
    colTexto('rol', 'Rol', (f) => f.puesto),
    {
      clave: 'disponibles',
      etiqueta: 'Horas disponibles',
      numerica: true,
      valor: textoDisponibles,
      orden: (f) => f.disponibles ?? -1,
      csv: (f) => (f.estado === 'normal' ? redondear2(f.disponibles ?? 0) : textoDisponibles(f)),
    },
    colHoras('invertidas', 'Invertidas', (f) => f.invertidas),
    colHoras('cobrar', 'A cobrar', (f) => f.cobrar),
    colEntero('tickets', 'Tickets', (f) => f.tickets),
    colRazon('horas_ticket', 'Horas/ticket', (f) => f.invertidas, (f) => f.tickets, formatoHoras),
    colPct('utilizacion', '% utilización', (f) => f.invertidas, (f) => f.disponibles ?? 0),
    colPct('facturabilidad', '% facturabilidad', (f) => f.cobrar, (f) => f.invertidas),
    colMoneda('mano_obra', 'Mano de obra', (f) => f.mano_obra),
    colMoneda('valor', 'Valor a tarifa (referencial)', (f) => f.valor),
    {
      clave: 'capacidad',
      etiqueta: 'Capacidad no asignada',
      numerica: true,
      valor: (f) => (f.capacidad === null ? SIN_DATO : formatoMoneda(f.capacidad)),
      orden: (f) => f.capacidad ?? -1,
      csv: (f) => (f.capacidad === null ? SIN_DATO : f.capacidad),
    },
  ]
  const t = sumarCampos(filas, ['invertidas', 'cobrar', 'tickets', 'mano_obra', 'valor'])
  const conDisponibles = filas.filter((f) => f.disponibles !== null)
  const disponibles = sumarCampos(
    conDisponibles.map((f) => ({ disponibles: f.disponibles ?? 0, invertidas: f.invertidas })),
    ['disponibles', 'invertidas'],
  )
  const capacidad = redondear2(filas.reduce((total, f) => total + (f.capacidad ?? 0), 0))
  return {
    id: 'por-tecnico',
    titulo: 'Por técnico',
    columnas,
    filas,
    clave: (f) => f.id,
    pie: armarPie([
      celdaTexto('Total'),
      celdaTexto(''),
      conDisponibles.length > 0 ? celdaHoras(disponibles.disponibles) : celdaTexto(SIN_DATO),
      celdaHoras(t.invertidas),
      celdaHoras(t.cobrar),
      celdaEntero(t.tickets),
      celdaRazon(t.invertidas, t.tickets, formatoHoras),
      celdaPct(disponibles.invertidas, disponibles.disponibles),
      celdaPct(t.cobrar, t.invertidas),
      celdaMoneda(t.mano_obra),
      celdaMoneda(t.valor),
      celdaMoneda(capacidad),
    ]),
    tamanoPagina: 0,
    vacio: { titulo: 'Sin técnicos en el periodo' },
  }
}

export interface FilaRentabilidadCliente {
  id: number
  nombre: string
  tipo: string
  ingresos: number
  horas: number
  mano_obra: number
  costo_directo: number
  utilidad: number
  tickets: number
}

const CAMPOS_CLIENTE = ['ingresos', 'costo_directo', 'mano_obra', 'horas', 'tickets'] as const

function textoTipoCliente(tipo: string | null): string {
  if (tipo === null) return 'sin tipo'
  return TIPO_CLIENTE[tipo] ?? tipo
}

/** Una fila por cliente efectivo (H1), de mayor a menor ingreso. */
export function filasPorCliente(clientesMes: readonly ClienteMes[]): FilaRentabilidadCliente[] {
  const porCliente = sumarPor(clientesMes, (f) => f.cliente_efectivo_id, CAMPOS_CLIENTE)
  const datos = new Map<number, { nombre: string; tipo: string | null }>()
  for (const f of clientesMes) {
    if (!datos.has(f.cliente_efectivo_id)) datos.set(f.cliente_efectivo_id, { nombre: f.cliente_efectivo_nombre, tipo: f.cliente_tipo })
  }
  const filas: FilaRentabilidadCliente[] = []
  for (const [id, s] of porCliente) {
    const d = datos.get(id)
    filas.push({
      id,
      nombre: d?.nombre ?? '',
      tipo: textoTipoCliente(d?.tipo ?? null),
      ingresos: s.ingresos,
      horas: s.horas,
      mano_obra: s.mano_obra,
      costo_directo: s.costo_directo,
      utilidad: redondear2(s.ingresos - s.mano_obra - s.costo_directo),
      tickets: s.tickets,
    })
  }
  return filas.sort((a, b) => b.ingresos - a.ingresos || a.nombre.localeCompare(b.nombre))
}

/** Tabla "Por cliente" (HU-08.4 Esc. 2). */
export function rentabilidadPorCliente(clientesMes: readonly ClienteMes[]): TablaReporte<FilaRentabilidadCliente> {
  const filas = filasPorCliente(clientesMes)
  const t = sumarCampos(filas, ['ingresos', 'horas', 'mano_obra', 'costo_directo', 'utilidad', 'tickets'])
  const columnas: ColumnaReporte<FilaRentabilidadCliente>[] = [
    colTexto('cliente', 'Cliente', (f) => f.nombre),
    colTexto('tipo', 'Tipo', (f) => f.tipo),
    colMoneda('ingresos', 'Ingresos', (f) => f.ingresos),
    colHoras('horas', 'Horas', (f) => f.horas),
    colMoneda('mano_obra', 'Mano de obra', (f) => f.mano_obra),
    colMoneda('costo_directo', 'Costos directos', (f) => f.costo_directo),
    colMoneda('utilidad', 'Utilidad', (f) => f.utilidad, { clase: (f) => claseNegativa(f.utilidad) }),
    colPct('margen', 'Margen', (f) => f.utilidad, (f) => f.ingresos),
    colPorHora('ingreso_hora', 'Ingreso por hora', (f) => f.ingresos, (f) => f.horas),
    colEntero('tickets', 'Tickets', (f) => f.tickets),
    colRazon('horas_ticket', 'Horas/ticket', (f) => f.horas, (f) => f.tickets, formatoHoras),
  ]
  return {
    id: 'por-cliente',
    titulo: 'Por cliente',
    columnas,
    filas,
    clave: (f) => f.id,
    pie: armarPie([
      celdaTexto('Total'),
      celdaTexto(''),
      celdaMoneda(t.ingresos),
      celdaHoras(t.horas),
      celdaMoneda(t.mano_obra),
      celdaMoneda(t.costo_directo),
      celdaMoneda(t.utilidad),
      celdaPct(t.utilidad, t.ingresos),
      celdaRazon(t.ingresos, t.horas, formatoMoneda),
      celdaEntero(t.tickets),
      celdaRazon(t.horas, t.tickets, formatoHoras),
    ]),
    tamanoPagina: 30,
    vacio: { titulo: 'Sin movimientos de clientes en el periodo' },
  }
}

