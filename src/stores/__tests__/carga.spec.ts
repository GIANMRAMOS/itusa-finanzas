import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useCargaStore, type ArchivoLeible } from '../carga'
import * as servicio from '@/servicios/carga'

vi.mock('@/servicios/carga')
vi.mock('@/servicios/facturas', () => ({}))

const CSV_VALIDO = [
  'Empresa de Prueba',
  'Sales by Customer Detail',
  '"December 1-8, 2026"',
  ',Transaction date,Transaction type,Num,Product/Service full name,Description,Quantity,Sales price,Amount,Balance',
  'Cliente Uno SA,,,,,,,,,',
  ',12/02/2026,Invoice,9001,BI:OI:HW,Equipo,1,100.00,100.00,100.00',
  ',12/03/2026,Credit Memo,9003,BI:OI:HW,Devolución,-1,40.00,-40.00,60.00',
  'Total for Cliente Uno SA,,,,,,,,60.00,',
  'TOTAL,,,,,,,,60.00,',
  '"Accrual Basis Tuesday, December 8, 2026"',
].join('\n')

const CSV_CASH = CSV_VALIDO.replace('Accrual Basis', 'Cash Basis')

function archivo(texto: string, nombre = 'reporte.csv'): ArchivoLeible {
  const bytes = new TextEncoder().encode(texto)
  return { name: nombre, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer }
}

const contextoBase: servicio.ContextoBaseCarga = {
  hoy: '2026-12-08',
  clientes: [{ id: 7, nombre: 'Cliente Uno SA', estado: 'activo', unificadoEn: null, alias: [] }],
  servicios: [{ codigo: 'BI:OI:HW', nombre: 'Equipo', activo: true, notas: null }],
  aliasServicios: [],
  periodos: [{ mes: '2026-12-01', estado: 'abierto' }],
}

function prepararServicios(): void {
  vi.mocked(servicio.leerContextoCarga).mockResolvedValue(contextoBase)
  vi.mocked(servicio.documentosExistentes).mockResolvedValue({ facturas: [], notas: [] })
  vi.mocked(servicio.lotesConHash).mockResolvedValue([])
  vi.mocked(servicio.documentosImportadosEnRango).mockResolvedValue([])
  vi.mocked(servicio.listarLotes).mockResolvedValue([])
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.resetAllMocks()
  prepararServicios()
})

describe('useCargaStore · paso 1 (archivo)', () => {
  it('lee el archivo, calcula el hash y carga el contexto con los números del archivo', async () => {
    const store = useCargaStore()
    await store.leerArchivo(archivo(CSV_VALIDO))
    expect(store.errorArchivo).toBeNull()
    expect(store.archivo?.hash).toMatch(/^[0-9a-f]{64}$/)
    expect(store.archivo?.periodoReporte).toBe('December 1-8, 2026')
    expect(store.documentosQbo).toHaveLength(2)
    expect(servicio.documentosExistentes).toHaveBeenCalledWith([9001, 9003])
    expect(servicio.lotesConHash).toHaveBeenCalledWith(store.archivo?.hash)
    expect(store.estadoContexto).toBe('lista')
    expect(store.puedeAvanzar).toBe(true)
  })

  it('un archivo en base Cash deja un error bloqueante y no deja avanzar', async () => {
    const store = useCargaStore()
    await store.leerArchivo(archivo(CSV_CASH))
    expect(store.errorArchivo?.codigo).toBe('BASE_CASH')
    expect(store.puedeAvanzar).toBe(false)
    expect(servicio.leerContextoCarga).not.toHaveBeenCalled()
  })

  it('un fallo al cargar el contexto deja el mensaje traducido y no deja avanzar', async () => {
    vi.mocked(servicio.leerContextoCarga).mockRejectedValue(new TypeError('Failed to fetch'))
    const store = useCargaStore()
    await store.leerArchivo(archivo(CSV_VALIDO))
    expect(store.estadoContexto).toBe('error')
    expect(store.error).toBe('No se pudo conectar con el servidor. Revisa tu conexión.')
    expect(store.puedeAvanzar).toBe(false)
  })
})

describe('useCargaStore · pasos 2 y 3', () => {
  it('con las correspondencias resueltas avanza de archivo a correspondencias y a revisión', async () => {
    const store = useCargaStore()
    await store.leerArchivo(archivo(CSV_VALIDO))
    store.avanzar()
    expect(store.paso).toBe(2)
    expect(store.pendientesCorrespondencia).toBe(0)
    store.avanzar()
    expect(store.paso).toBe(3)
    expect(store.contabilizables).toBe(2)
    expect(store.puedeContabilizar).toBe(true)
    expect(store.textoBotonContabilizar).toBe('Contabilizar 2 documentos')
    store.retroceder()
    expect(store.paso).toBe(2)
  })

  it('bloquea el paso 2 mientras haya correspondencias pendientes y revalida al elegir una', async () => {
    vi.mocked(servicio.leerContextoCarga).mockResolvedValue({ ...contextoBase, clientes: [] })
    const store = useCargaStore()
    await store.leerArchivo(archivo(CSV_VALIDO))
    store.avanzar()
    expect(store.pendientesCorrespondencia).toBe(1)
    expect(store.puedeAvanzar).toBe(false)
    store.avanzar()
    expect(store.paso).toBe(2)

    vi.mocked(servicio.leerContextoCarga).mockResolvedValue(contextoBase)
    await store.cargarContexto()
    store.elegirCliente('Cliente Uno SA', 7)
    expect(store.pendientesCorrespondencia).toBe(0)
    expect(store.puedeAvanzar).toBe(true)
    store.elegirCliente('Cliente Uno SA', null)
    expect(store.decisiones.clientes).toEqual({})
  })

  it('alternarActualizar marca y desmarca la clave del documento', async () => {
    const store = useCargaStore()
    store.alternarActualizar('F:9001')
    expect(store.decisiones.actualizar.has('F:9001')).toBe(true)
    store.alternarActualizar('F:9001')
    expect(store.decisiones.actualizar.has('F:9001')).toBe(false)
  })

  it('sin nada que contabilizar (fechas futuras) el botón queda deshabilitado', async () => {
    vi.mocked(servicio.leerContextoCarga).mockResolvedValue({ ...contextoBase, hoy: '2026-12-01' })
    const store = useCargaStore()
    await store.leerArchivo(archivo(CSV_VALIDO))
    store.avanzar()
    store.avanzar()
    expect(store.paso).toBe(3)
    expect(store.contabilizables).toBe(0)
    expect(store.puedeContabilizar).toBe(false)
    expect(store.validacion?.resumen.mensajeSinNada).toBe('No hay nada nuevo que cargar')
  })
})

describe('useCargaStore · contabilizar', () => {
  async function enRevision() {
    const store = useCargaStore()
    await store.leerArchivo(archivo(CSV_VALIDO))
    store.avanzar()
    store.avanzar()
    return store
  }

  it('éxito: envía el payload, pasa al paso 4 y recarga los lotes', async () => {
    const resultado = {
      lote_id: 1, codigo: 'L-001', facturas_creadas: 1, facturas_actualizadas: 0,
      notas_creadas: 1, notas_actualizadas: 0, omitidas: 0, monto: 60,
    }
    vi.mocked(servicio.contabilizarLoteFacturas).mockResolvedValue(resultado)
    const store = await enRevision()
    expect(await store.contabilizar()).toBe(true)
    const payload = vi.mocked(servicio.contabilizarLoteFacturas).mock.calls[0]?.[0]
    expect(payload?.p_lote.base).toBe('accrual')
    expect(payload?.p_documentos.map((d) => `${d.tipo}:${d.num}`)).toEqual(['factura:9001', 'nota_credito:9003'])
    expect(store.paso).toBe(4)
    expect(store.resultado).toEqual(resultado)
    expect(servicio.listarLotes).toHaveBeenCalled()
  })

  it('CARGA_DOC_YA_EXISTE: muestra el aviso, recarga el contexto y revalida', async () => {
    vi.mocked(servicio.contabilizarLoteFacturas).mockRejectedValue({ code: 'P0001', message: 'CARGA_DOC_YA_EXISTE', details: 'F:9001' })
    const store = await enRevision()
    vi.mocked(servicio.leerContextoCarga).mockClear()
    expect(await store.contabilizar()).toBe(false)
    expect(store.errorContabilizar).toBe('Factura 9001: ya existe en SiFi. Vuelve a validar el archivo.')
    expect(servicio.leerContextoCarga).toHaveBeenCalledTimes(1)
    expect(store.paso).toBe(3)
    expect(store.contabilizando).toBe(false)
  })

  it('no contabiliza fuera del paso de revisión', async () => {
    const store = useCargaStore()
    await store.leerArchivo(archivo(CSV_VALIDO))
    expect(await store.contabilizar()).toBe(false)
    expect(servicio.contabilizarLoteFacturas).not.toHaveBeenCalled()
  })

  it('reiniciar limpia el asistente', async () => {
    const store = await enRevision()
    store.reiniciar()
    expect(store.paso).toBe(1)
    expect(store.archivo).toBeNull()
    expect(store.validacion).toBeNull()
    expect(store.resultado).toBeNull()
  })
})

describe('useCargaStore · lotes', () => {
  it('cargarLotes carga una sola vez salvo que se fuerce', async () => {
    const store = useCargaStore()
    await store.cargarLotes()
    await store.cargarLotes()
    expect(servicio.listarLotes).toHaveBeenCalledTimes(1)
    await store.cargarLotes(true)
    expect(servicio.listarLotes).toHaveBeenCalledTimes(2)
    expect(store.estadoLotes).toBe('lista')
  })

  it('un fallo al listar deja el mensaje traducido', async () => {
    vi.mocked(servicio.listarLotes).mockRejectedValue(new TypeError('Failed to fetch'))
    const store = useCargaStore()
    await store.cargarLotes()
    expect(store.estadoLotes).toBe('error')
    expect(store.errorLotes).toBe('No se pudo conectar con el servidor. Revisa tu conexión.')
  })

  it('revertir llama a la RPC y recarga lotes y detalle', async () => {
    vi.mocked(servicio.revertirLote).mockResolvedValue()
    vi.mocked(servicio.detalleLote).mockResolvedValue(null)
    const store = useCargaStore()
    await store.cargarDetalle(5)
    store.detalle = { lote: { id: 5 } as servicio.FilaLote, documentos: [] }
    await store.revertir(5, 'Archivo equivocado')
    expect(servicio.revertirLote).toHaveBeenCalledWith(5, 'Archivo equivocado')
    expect(servicio.listarLotes).toHaveBeenCalledTimes(1)
    expect(servicio.detalleLote).toHaveBeenCalledTimes(2)
  })

  it('revertir propaga el error del servidor para que lo muestre quien llama', async () => {
    vi.mocked(servicio.revertirLote).mockRejectedValue({ code: 'P0001', message: 'LOTE_CON_NOTAS', details: 'NC:9031' })
    const store = useCargaStore()
    await expect(store.revertir(5, 'Archivo equivocado')).rejects.toBeTruthy()
  })
})
