import { describe, expect, it } from 'vitest'
import { validarCarga } from '../quickbooks/validacion'
import { SIN_DECISIONES, contexto, documentosDe } from './fixtures'

function validarConFecha(fecha: string) {
  const { reporte, documentos } = documentosDe([{ cliente: 'Cliente Uno SA', filas: [{ num: 1, fecha, monto: '10.00' }] }])
  return validarCarga(documentos, contexto({}), SIN_DECISIONES, reporte)
}
const textos = (r: ReturnType<typeof validarConFecha>) => r.documentos[0]!.hallazgos.map((h) => h.texto).join('|')

describe('validarCarga · bordes de la cota de fecha (QA-FUN-01)', () => {
  it('el 31/12/2024 es error y deja el documento en estado error', () => {
    const r = validarConFecha('12/31/2024')
    expect(textos(r)).toContain('anterior al inicio del sistema (Ene 2025)')
    expect(r.documentos[0]!.estado).toBe('error')
  })

  it('el 01/01/2025 pasa la cota', () => {
    const r = validarConFecha('01/01/2025')
    expect(textos(r)).not.toContain('anterior al inicio')
  })
})
