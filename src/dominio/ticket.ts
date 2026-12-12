/*
 * Reglas del registro de horas y tickets (EP-03), solo lectura: filtra el registro y calcula sus totales.
 * Las horas llegarán por la carga de NinjaOne; aquí no se registran ni se editan.
 * TypeScript puro: sin Vue ni Supabase.
 */
import { formatoHoras, formatoMoneda, redondear2 } from './dinero'
import { normalizar } from './texto'

export { formatoHoras }

/** 'vía egresos' para el subcontratado; si no, el costo hora en dólares. */
export function textoCostoHoraTicket(fila: { subcontratado: boolean; costo_hora: number | null }): string {
  return fila.subcontratado ? 'vía egresos' : formatoMoneda(fila.costo_hora)
}

interface TicketFiltrable {
  codigo: string
  fecha: string
  descripcion: string | null
  cliente_efectivo_nombre: string
  tecnico_nombre: string
}

/** Filtra por ticket, descripción, cliente o técnico (sin tildes ni mayúsculas); fecha descendente. */
export function filtrarTickets<T extends TicketFiltrable>(filas: readonly T[], busqueda: string): T[] {
  const q = normalizar(busqueda)
  return filas
    .filter(
      (f) =>
        !q ||
        normalizar(`${f.codigo} ${f.descripcion ?? ''} ${f.cliente_efectivo_nombre} ${f.tecnico_nombre}`).includes(q),
    )
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || a.codigo.localeCompare(b.codigo))
}

/** Totales del registro filtrado: horas invertidas y costo. */
export function totalesTickets(filas: readonly { horas: number; costo: number }[]): { horas: number; costo: number } {
  const sumar = (campo: 'horas' | 'costo'): number => redondear2(filas.reduce((suma, f) => suma + f[campo], 0))
  return { horas: sumar('horas'), costo: sumar('costo') }
}

/** Subtítulo de la pantalla. */
export function subtituloHoras(): string {
  return 'Las horas llegarán por la carga de NinjaOne.'
}
