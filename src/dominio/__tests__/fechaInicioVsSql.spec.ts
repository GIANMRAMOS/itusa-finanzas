import { describe, expect, it } from 'vitest'
import { FECHA_INICIO_SISTEMA } from '../periodos'
// Se lee como texto la migración 014, donde vive la cota de fecha real (`interno.fecha_inicio_sistema`).
import sql014 from '../../../supabase/migrations/20261212120000_correcciones_qa.sql?raw'

/*
 * La cota de fecha del front (FECHA_INICIO_SISTEMA) debe ser la misma que aplica la base de datos;
 * si se desalinean, el front dejaría pasar fechas que la RPC rechaza (o al revés).
 */
describe('cota de fecha del front contra la migración 014', () => {
  it('interno.fecha_inicio_sistema() devuelve la misma fecha que FECHA_INICIO_SISTEMA', () => {
    const cuerpo = /function\s+interno\.fecha_inicio_sistema\s*\(\s*\)[\s\S]*?\$\$([\s\S]*?)\$\$/i.exec(sql014)?.[1]
    expect(cuerpo, 'no se encontró interno.fecha_inicio_sistema en la 014').toBeDefined()
    expect(cuerpo).toContain(`date '${FECHA_INICIO_SISTEMA}'`)
  })
})
