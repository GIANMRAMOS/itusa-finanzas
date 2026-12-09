/**
 * Carga masiva de QuickBooks (HU-04.6): flujo del asistente con un CSV sintético, permisos, botón Contabilizar,
 * casilla de actualizar, lotes recientes y detalle/reversión de un lote. El servicio de carga va mockeado
 * (no hay red) y se usa el store, el router y los componentes reales.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOMWrapper, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { defineComponent, h } from 'vue'
import { armarCsv, existente, type BloqueCsv } from '@/dominio/carga/__tests__/fixtures'
import type { Rol } from '@/dominio/roles'
import * as servicio from '@/servicios/carga'
import { useAvisosStore } from '@/stores/avisos'
import { useCargaStore } from '@/stores/carga'
import { useSesionStore } from '@/stores/sesion'
import CargaView from '@/views/carga/CargaView.vue'
import DiferenciaDocumento from '@/views/carga/DiferenciaDocumento.vue'
import LoteDetallePanel from '@/views/carga/LoteDetallePanel.vue'
import PasoResultado from '@/views/carga/PasoResultado.vue'

vi.mock('@/servicios/carga')
vi.mock('@/servicios/facturas', () => ({}))

const FACTURA: BloqueCsv[] = [{ cliente: 'Cliente Uno SA', filas: [{ num: 9001, monto: '100.00' }] }]

const contextoBase: servicio.ContextoBaseCarga = {
  hoy: '2026-12-08',
  clientes: [
    { id: 7, nombre: 'Cliente Uno SA', estado: 'activo', unificadoEn: null, alias: [] },
    { id: 8, nombre: 'Acme Industrial', estado: 'activo', unificadoEn: null, alias: [] },
  ],
  servicios: [{ codigo: 'BI:OI:HW', nombre: 'Equipo', activo: true, notas: null }],
  aliasServicios: [],
  periodos: [{ mes: '2026-12-01', estado: 'abierto' }],
}

const LOTE: servicio.FilaLote = {
  id: 5, codigo: 'LT-0005', tipo: 'facturas', archivo: 'reporte.csv', cargado_en: '2026-12-08T10:00:00Z', cargado_por: 'u1', filas: 2, rechazadas: 0,
  monto: 60, estado: 'contabilizado', revertido_en: null, revertido_por: null, motivo_reversion: null, fuente: 'quickbooks', archivo_hash: 'h',
  periodo_reporte: 'December 1-8, 2026', facturas_creadas: 1, facturas_actualizadas: 0, notas_creadas: 1, notas_actualizadas: 0, omitidas: 0,
  monto_facturas: 100, monto_notas: 40, cargado_por_nombre: 'Ana Analista', revertido_por_nombre: null, documentos_n: 2, bloqueo_reversion: null, bloqueo_detalle: null,
}
const DOCS: servicio.FilaLoteDocumento[] = [
  { lote_id: 5, tipo: 'factura', num: 9001, accion: 'crear', documento_id: 1, total: 100, fecha: '2026-12-02', cliente_nombre: 'Cliente Uno SA', fecha_antes: null, cliente_antes_nombre: null, total_antes: null, vigente: true },
]

let wrapper: VueWrapper | null = null

function prepararServicios(): void {
  vi.mocked(servicio.leerContextoCarga).mockResolvedValue(contextoBase)
  vi.mocked(servicio.documentosExistentes).mockResolvedValue({ facturas: [], notas: [] })
  vi.mocked(servicio.lotesConHash).mockResolvedValue([])
  vi.mocked(servicio.documentosImportadosEnRango).mockResolvedValue([])
  vi.mocked(servicio.listarLotes).mockResolvedValue([LOTE])
  vi.mocked(servicio.detalleLote).mockResolvedValue({ lote: LOTE, documentos: DOCS })
  vi.mocked(servicio.revertirLote).mockResolvedValue(undefined)
}

async function montar(roles: Rol[], ruta = '/carga') {
  const sesion = useSesionStore()
  sesion.roles = roles
  const Nada = defineComponent({ render: () => h('div') })
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: Nada },
      { path: '/clientes/nuevo', name: 'clientes-nuevo', component: Nada },
      { path: '/carga', name: 'carga', component: CargaView, children: [{ path: 'lotes/:id', name: 'carga-lote', component: LoteDetallePanel, props: true }] },
    ],
  })
  await router.push(ruta)
  await router.isReady()
  const raiz = document.createElement('div')
  raiz.id = 'paneles'
  document.body.appendChild(raiz)
  wrapper = mount(defineComponent({ render: () => h(RouterView) }), { global: { plugins: [router] }, attachTo: document.body })
  await flushPromises()
  return { router }
}

const boton = (texto: string): HTMLButtonElement | undefined =>
  Array.from(document.body.querySelectorAll('button')).find((b) => (b.textContent ?? '').trim() === texto)
const clic = async (texto: string): Promise<void> => {
  const b = boton(texto)
  if (!b) throw new Error(`No hay botón "${texto}"`)
  await new DOMWrapper(b).trigger('click')
  await flushPromises()
}
const textoPagina = (): string => document.body.textContent ?? ''

function archivo(texto: string, nombre = 'reporte.csv') {
  const bytes = new TextEncoder().encode(texto)
  return { name: nombre, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer }
}

async function subir(texto: string): Promise<void> {
  const entrada = document.querySelector<HTMLInputElement>('#carga-archivo')!
  Object.defineProperty(entrada, 'files', { value: [archivo(texto)], configurable: true })
  await new DOMWrapper(entrada).trigger('change')
  // El SHA-256 del navegador es asíncrono de verdad: se espera a que termine la lectura y la carga del contexto.
  const store = useCargaStore()
  await vi.waitFor(() => expect(!store.leyendoArchivo && store.estadoContexto !== 'cargando').toBe(true))
  await flushPromises()
}

/** Sube el CSV y avanza hasta la revisión (paso 3). */
async function hastaRevision(texto: string): Promise<void> {
  await subir(texto)
  await clic('Continuar')
  await clic('Validar')
}

beforeEach(() => {
  setActivePinia(createPinia())
  vi.resetAllMocks()
  prepararServicios()
})
afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('CargaView · permisos (Esc. 23)', () => {
  it('sin carga.contabilizar no ve el asistente, solo el aviso y los lotes recientes', async () => {
    await montar(['gerencia'])
    expect(document.querySelector('#carga-archivo')).toBeNull()
    expect(document.querySelector('.itu-stepper')).toBeNull()
    expect(textoPagina()).toContain('Tu rol no permite cargar archivos')
    expect(textoPagina()).toContain('Lotes recientes')
    expect(textoPagina()).toContain('LT-0005')
  })

  it('con carga.contabilizar ve el asistente en el paso 1 y se piden los lotes', async () => {
    await montar(['analista'])
    expect(document.querySelector('#carga-archivo')).not.toBeNull()
    expect(document.querySelector('[aria-current="step"]')?.textContent).toContain('Archivo')
    expect(servicio.listarLotes).toHaveBeenCalledTimes(1)
  })
})

describe('Paso 1 · archivo (Esc. 1-4, 17)', () => {
  it('Esc. 1: archivo válido muestra los KPI y habilita Continuar', async () => {
    await montar(['analista'])
    expect(boton('Continuar')!.disabled).toBe(true)
    await subir(armarCsv(FACTURA))
    const texto = textoPagina()
    expect(texto).toContain('reporte.csv')
    expect(texto).toContain('December 1-8, 2026')
    expect(texto).toContain('$100.00')
    expect(boton('Continuar')!.disabled).toBe(false)
  })

  it('Esc. 2: base Cash muestra el error y no deja continuar', async () => {
    await montar(['analista'])
    await subir(armarCsv(FACTURA, { base: 'Cash Basis' }))
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('base de efectivo')
    expect(boton('Continuar')!.disabled).toBe(true)
  })

  it('Esc. 4: totales que no cuadran muestran el error del archivo', async () => {
    await montar(['analista'])
    await subir(armarCsv(FACTURA, { totalGeneral: '999.00' }))
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('El total del reporte no cuadra')
    expect(boton('Continuar')!.disabled).toBe(true)
  })

  it('Esc. 17: archivo ya cargado avisa con el código del lote, sin bloquear', async () => {
    vi.mocked(servicio.lotesConHash).mockResolvedValue([{ codigo: 'LT-0003' }])
    await montar(['analista'])
    await subir(armarCsv(FACTURA))
    expect(textoPagina()).toContain('Este archivo ya se cargó en LT-0003')
    expect(boton('Continuar')!.disabled).toBe(false)
  })

  it('facturas faltantes dentro del rango se listan en su tabla (y el aviso de texto no se repite)', async () => {
    vi.mocked(servicio.documentosImportadosEnRango).mockResolvedValue([
      { tipo: 'factura', num: 9500, fecha: '2026-12-05', clienteNombre: 'Cliente Uno SA', total: 77, loteCodigo: 'LT-0001' },
    ])
    await montar(['analista'])
    await subir(armarCsv(FACTURA))
    expect(textoPagina()).toContain('Facturas faltantes')
    expect(textoPagina()).toContain('9500')
    expect(textoPagina()).toContain('$77.00')
    expect(textoPagina()).not.toContain('¿se borraron o cambiaron de fecha en QuickBooks?): Factura 9500')
  })

  it('sin rango («All Dates») se avisa que no se revisaron las faltantes', async () => {
    await montar(['analista'])
    await subir(armarCsv(FACTURA, { periodo: 'All Dates' }))
    expect(textoPagina()).toContain('No se revisaron las facturas faltantes')
    expect(textoPagina()).not.toContain('Facturas faltantes:')
  })
})

describe('Paso 2 · correspondencias (Esc. 5-7)', () => {
  const NUEVO_CLIENTE: BloqueCsv[] = [{ cliente: 'Acme Industrial, Inc.', filas: [{ num: 1, monto: '10.00' }] }]

  it('Esc. 5: todo automático → «Todo quedó resuelto» y Validar habilitado', async () => {
    await montar(['analista'])
    await subir(armarCsv(FACTURA))
    await clic('Continuar')
    expect(textoPagina()).toContain('Todo quedó resuelto')
    expect(textoPagina()).toContain('Automática')
    expect(boton('Validar')!.disabled).toBe(false)
  })

  it('Esc. 6: cliente pendiente bloquea Validar, ofrece el sugerido y se habilita al elegirlo', async () => {
    await montar(['analista'])
    await subir(armarCsv(NUEVO_CLIENTE))
    await clic('Continuar')
    expect(textoPagina()).toContain('Faltan 1 por resolver')
    expect(textoPagina()).toContain('Crear cliente (otra pestaña)')
    expect(boton('Validar')!.disabled).toBe(true)
    const select = document.getElementById('carga-cli-Acme Industrial, Inc.') as HTMLSelectElement
    expect(Array.from(select.options).map((o) => o.textContent?.trim())).toContain('Acme Industrial (sugerido)')
    await new DOMWrapper(select).setValue('8')
    await flushPromises()
    expect(textoPagina()).toContain('Todo quedó resuelto')
    expect(boton('Validar')!.disabled).toBe(false)
  })

  it('Esc. 7: servicio libre pendiente se elige entre los activos; un código inexistente queda marcado', async () => {
    await montar(['analista'])
    await subir(armarCsv([{ cliente: 'Cliente Uno SA', filas: [{ num: 1, producto: 'Texto libre', monto: '10.00' }, { num: 2, producto: 'ZZ:ZZ:ZZ', monto: '5.00' }] }]))
    await clic('Continuar')
    expect(textoPagina()).toContain('Código que no existe en SiFi')
    expect(textoPagina()).toContain('Rechazado')
    expect(boton('Validar')!.disabled).toBe(true)
    await new DOMWrapper(document.getElementById('carga-srv-Texto libre')!).setValue('BI:OI:HW')
    await flushPromises()
    expect(boton('Validar')!.disabled).toBe(false)
  })

  it('Atrás vuelve al paso 1', async () => {
    await montar(['analista'])
    await subir(armarCsv(FACTURA))
    await clic('Continuar')
    await clic('Atrás')
    expect(document.querySelector('#carga-archivo')).not.toBeNull()
  })
})

describe('Paso 3 · validación y contabilizar (Esc. 18, 19)', () => {
  it('Esc. 18: muestra los KPI, el botón con su texto y contabiliza con el payload; luego paso 4', async () => {
    vi.mocked(servicio.contabilizarLoteFacturas).mockResolvedValue({
      lote_id: 5, codigo: 'LT-0005', facturas_creadas: 1, facturas_actualizadas: 0, notas_creadas: 0, notas_actualizadas: 0, omitidas: 0, monto: 100,
    })
    const { router } = await montar(['analista'])
    await hastaRevision(armarCsv(FACTURA))
    expect(textoPagina()).toContain('1 documentos (1 facturas, 0 notas)')
    expect(boton('Contabilizar 1 documentos')!.disabled).toBe(false)
    await clic('Contabilizar 1 documentos')
    expect(servicio.contabilizarLoteFacturas).toHaveBeenCalledTimes(1)
    const payload = vi.mocked(servicio.contabilizarLoteFacturas).mock.calls[0]![0]
    expect(payload.p_documentos).toHaveLength(1)
    expect(payload.p_documentos[0]).toMatchObject({ tipo: 'factura', num: 9001, accion: 'crear', cliente_id: 7 })
    expect(textoPagina()).toContain('4 · Resultado')
    expect(textoPagina()).toContain('Se contabilizó el lote LT-0005')
    expect(textoPagina()).toContain('Ver el lote LT-0005')
    expect(servicio.listarLotes).toHaveBeenCalledTimes(2)
    await clic('Nueva carga')
    expect(document.querySelector('#carga-archivo')).not.toBeNull()
    expect(router.currentRoute.value.name).toBe('carga')
  })

  it('Esc. 19: todo idéntico → «No hay nada nuevo que cargar» y Contabilizar deshabilitado, sin llamar al servicio', async () => {
    vi.mocked(servicio.documentosExistentes).mockResolvedValue({ facturas: [existente({ num: 9001 })], notas: [] })
    await montar(['analista'])
    await hastaRevision(armarCsv(FACTURA))
    expect(textoPagina()).toContain('No hay nada nuevo que cargar')
    const b = boton('Contabilizar 0 documentos (1 sin cambios)')!
    expect(b.disabled).toBe(true)
    await new DOMWrapper(b).trigger('click')
    expect(servicio.contabilizarLoteFacturas).not.toHaveBeenCalled()
  })

  it('con cambios: muestra la diferencia y la casilla de actualizar habilita Contabilizar', async () => {
    vi.mocked(servicio.documentosExistentes).mockResolvedValue({
      facturas: [existente({ num: 9001, lineas: [{ servicio_codigo: 'BI:OI:HW', descripcion: 'Equipo', cantidad: 1, precio: 80 }] })],
      notas: [],
    })
    await montar(['analista'])
    await hastaRevision(armarCsv(FACTURA))
    expect(textoPagina()).toContain('Línea 1, precio: $80.00 → $100.00')
    expect(textoPagina()).toContain('Total: $80.00 → $100.00')
    expect(textoPagina()).toContain('Actualizar con los datos de QuickBooks')
    expect(boton('Contabilizar 0 documentos (1 sin confirmar)')!.disabled).toBe(true)
    await new DOMWrapper(document.querySelector('.itu-check input')!).setValue(true)
    await flushPromises()
    expect(boton('Contabilizar 1 documentos')!.disabled).toBe(false)
    await new DOMWrapper(document.querySelector('.itu-check input')!).setValue(false)
    await flushPromises()
    expect(boton('Contabilizar 0 documentos (1 sin confirmar)')!.disabled).toBe(true)
  })

  it('cambio bloqueado (mes cerrado): sin casilla y con el motivo', async () => {
    vi.mocked(servicio.leerContextoCarga).mockResolvedValue({ ...contextoBase, periodos: [{ mes: '2026-12-01', estado: 'cerrado' }] })
    vi.mocked(servicio.documentosExistentes).mockResolvedValue({
      facturas: [existente({ num: 9001, lineas: [{ servicio_codigo: 'BI:OI:HW', descripcion: 'Equipo', cantidad: 1, precio: 80 }] })],
      notas: [],
    })
    await montar(['analista'])
    await hastaRevision(armarCsv(FACTURA))
    expect(textoPagina()).toContain('está cerrado')
    expect(textoPagina()).not.toContain('Actualizar con los datos de QuickBooks')
  })

  it('un rechazo del servidor deja el mensaje, revalida con datos actuales y no pasa al paso 4', async () => {
    vi.mocked(servicio.contabilizarLoteFacturas).mockRejectedValue({ code: 'P0001', message: 'CARGA_SIN_CAMBIOS', details: '1' })
    await montar(['analista'])
    await hastaRevision(armarCsv(FACTURA))
    await clic('Contabilizar 1 documentos')
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('No hay nada nuevo que cargar')
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('Se volvió a validar')
    expect(textoPagina()).toContain('3 · Validación')
  })

  it('los chips filtran por estado', async () => {
    await montar(['analista'])
    await hastaRevision(armarCsv([{ cliente: 'Cliente Uno SA', filas: [{ num: 1, monto: '10.00' }, { tipo: 'Payment', num: 2, monto: '5.00' }] }]))
    const filas = () => document.querySelector('.app-chips')!.closest('section')!.querySelectorAll('tbody tr')
    expect(filas()).toHaveLength(2)
    await clic('Rechazados')
    expect(filas()).toHaveLength(1)
    expect(textoPagina()).toContain('Payment')
  })
})

describe('DiferenciaDocumento y PasoResultado', () => {
  it('lista cada diferencia y avisa cuando solo cambia la descripción', () => {
    const w = mount(DiferenciaDocumento, {
      props: {
        soloDescripcion: true,
        diferencias: [
          { tipo: 'fecha', antes: '2026-12-01', despues: '2026-12-02' },
          { tipo: 'linea_cambiada', n: 2, campo: 'descripcion', antes: 'a', despues: 'b' },
          { tipo: 'linea_agregada', n: 3, linea: { servicio_codigo: 'BI:OI:HW', descripcion: 'Nueva', cantidad: 2, precio: 5 } },
          { tipo: 'linea_quitada', n: 4, linea: { servicio_codigo: 'BI:OI:HW', descripcion: 'Vieja', cantidad: 1, precio: 9 } },
          { tipo: 'cliente', antes: 'A', despues: 'B' },
        ],
      },
    })
    const items = w.findAll('li').map((l) => l.text())
    expect(items).toEqual([
      'Fecha: 2026-12-01 → 2026-12-02',
      'Línea 2, descripción: a → b',
      'Línea 3 agregada: BI:OI:HW · 2 × $5.00 · Nueva',
      'Línea 4 quitada: BI:OI:HW · 1 × $9.00 · Vieja',
      'Cliente: A → B',
    ])
    expect(w.text()).toContain('Solo cambia el texto de la descripción')
  })

  it('sin soloDescripcion no muestra el aviso', () => {
    const w = mount(DiferenciaDocumento, { props: { soloDescripcion: false, diferencias: [{ tipo: 'total', antes: 1, despues: 2 }] } })
    expect(w.text()).not.toContain('Solo cambia')
    expect(w.text()).toContain('Total: $1.00 → $2.00')
  })

  it('PasoResultado muestra los conteos del lote', async () => {
    await montar(['analista'])
    const store = useCargaStore()
    store.resultado = { lote_id: 5, codigo: 'LT-0005', facturas_creadas: 3, facturas_actualizadas: 1, notas_creadas: 2, notas_actualizadas: 0, omitidas: 4, monto: 250 }
    const w = mount(PasoResultado, { global: { stubs: { RouterLink: { template: '<a><slot /></a>' } } } })
    const texto = w.text()
    expect(texto).toContain('LT-0005')
    expect(texto).toContain('3')
    expect(texto).toContain('1 actualizadas')
    expect(texto).toContain('$250.00')
    w.unmount()
  })
})

describe('LotesRecientes', () => {
  it('lista los lotes y un clic abre el detalle', async () => {
    const { router } = await montar(['analista'])
    const fila = document.querySelector('tbody tr')!
    expect(fila.textContent).toContain('LT-0005')
    expect(fila.textContent).toContain('Contabilizado')
    expect(fila.textContent).toContain('$60.00')
    await new DOMWrapper(fila).trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('carga-lote')
    expect(router.currentRoute.value.params.id).toBe('5')
  })

  it('sin lotes muestra el vacío; un fallo al listar muestra el error', async () => {
    vi.mocked(servicio.listarLotes).mockResolvedValue([])
    await montar(['analista'])
    expect(textoPagina()).toContain('Aún no hay lotes')
  })

  it('un fallo al listar muestra el error traducido', async () => {
    vi.mocked(servicio.listarLotes).mockRejectedValue({ code: 'PGRST301', message: 'JWT expired' })
    await montar(['analista'])
    expect(document.querySelector('[role="alert"]')).not.toBeNull()
  })
})

describe('LoteDetallePanel · reversión (Esc. 21, 22)', () => {
  const motivo = (): HTMLTextAreaElement => document.getElementById('lote-motivo') as HTMLTextAreaElement

  it('muestra KPI, atributos y documentos del lote', async () => {
    await montar(['analista'], '/carga/lotes/5')
    const panel = document.querySelector('.app-drawer')!.textContent!
    expect(panel).toContain('Lote LT-0005')
    expect(panel).toContain('$60.00')
    expect(panel).toContain('Ana Analista')
    expect(panel).toContain('9001')
    expect(panel).toContain('Vigente')
  })

  it('Esc. 21: motivo menor de 5 caracteres deshabilita Revertir y avisa; con 5 o más revierte con el motivo recortado', async () => {
    await montar(['analista'], '/carga/lotes/5')
    expect(boton('Revertir lote')!.disabled).toBe(true)
    await new DOMWrapper(motivo()).setValue('abc')
    expect(document.body.textContent).toContain('Mínimo 5 caracteres')
    expect(boton('Revertir lote')!.disabled).toBe(true)
    await new DOMWrapper(motivo()).setValue('  Se cargó dos veces  ')
    expect(boton('Revertir lote')!.disabled).toBe(false)
    await clic('Revertir lote')
    expect(servicio.revertirLote).toHaveBeenCalledWith(5, 'Se cargó dos veces')
    expect(useAvisosStore().texto).toBe('Lote LT-0005 revertido.')
    expect(motivo().value).toBe('')
  })

  it('Esc. 21: tras revertir, el detalle recargado muestra el estado, quién y el motivo', async () => {
    await montar(['analista'], '/carga/lotes/5')
    vi.mocked(servicio.detalleLote).mockResolvedValue({
      lote: { ...LOTE, estado: 'revertido', revertido_en: '2026-12-08T12:00:00Z', revertido_por_nombre: 'Ana Analista', motivo_reversion: 'Se cargó dos veces' },
      documentos: DOCS,
    })
    await new DOMWrapper(motivo()).setValue('Se cargó dos veces')
    await clic('Revertir lote')
    const panel = document.querySelector('.app-drawer')!.textContent!
    expect(panel).toContain('Revertido')
    expect(panel).toContain('Se cargó dos veces')
    expect(boton('Revertir lote')).toBeUndefined()
  })

  it('Esc. 22: un bloqueo de reversión se muestra y no ofrece revertir', async () => {
    vi.mocked(servicio.detalleLote).mockResolvedValue({ lote: { ...LOTE, bloqueo_reversion: 'egresos', bloqueo_detalle: '3' }, documentos: DOCS })
    await montar(['analista'], '/carga/lotes/5')
    const alerta = document.querySelector('.app-drawer [role="alert"]')!.textContent!
    expect(alerta).toContain('No se puede revertir: hay egresos vinculados (3)')
    expect(boton('Revertir lote')).toBeUndefined()
    expect(document.getElementById('lote-motivo')).toBeNull()
  })

  it('Esc. 22: lote superado por otra carga muestra su motivo', async () => {
    vi.mocked(servicio.detalleLote).mockResolvedValue({ lote: { ...LOTE, bloqueo_reversion: 'superado' }, documentos: DOCS })
    await montar(['analista'], '/carga/lotes/5')
    expect(document.querySelector('.app-drawer [role="alert"]')!.textContent).toContain('otra carga posterior')
  })

  it('Esc. 22: si el servidor rechaza la reversión, muestra el error y deja el motivo', async () => {
    vi.mocked(servicio.revertirLote).mockRejectedValue({ code: 'P0001', message: 'LOTE_CON_EGRESOS' })
    await montar(['analista'], '/carga/lotes/5')
    await new DOMWrapper(motivo()).setValue('Motivo válido')
    await clic('Revertir lote')
    expect(document.querySelector('.app-drawer [role="alert"]')!.textContent).toContain('egresos vinculados')
    expect(motivo().value).toBe('Motivo válido')
    expect(useAvisosStore().texto).toBeNull()
  })

  it('Esc. 23: revertir solo con lote.revertir (aunque tenga carga.contabilizar)', async () => {
    await montar(['analista'], '/carga/lotes/5')
    const sesion = useSesionStore()
    expect(boton('Revertir lote')).toBeDefined()
    wrapper?.unmount()
    wrapper = null
    document.body.innerHTML = ''
    const original = sesion.puede
    vi.spyOn(sesion, 'puede').mockImplementation((accion) => accion !== 'lote.revertir' && original(accion))
    await montar(['analista'], '/carga/lotes/5')
    expect(document.querySelector('.app-drawer')).not.toBeNull()
    expect(boton('Revertir lote')).toBeUndefined()
    expect(document.getElementById('lote-motivo')).toBeNull()
  })

  it('un rol sin lote.revertir ve el lote pero no la reversión', async () => {
    await montar(['gerencia'], '/carga/lotes/5')
    expect(document.querySelector('.app-drawer')!.textContent).toContain('LT-0005')
    expect(boton('Revertir lote')).toBeUndefined()
  })

  it('un lote que no existe muestra «El lote ya no existe»', async () => {
    vi.mocked(servicio.detalleLote).mockResolvedValue(null)
    await montar(['analista'], '/carga/lotes/99')
    expect(document.querySelector('.app-drawer')!.textContent).toContain('El lote ya no existe')
  })

  it('un fallo al cargar el detalle muestra el error', async () => {
    vi.mocked(servicio.detalleLote).mockRejectedValue({ code: 'PGRST301', message: 'JWT expired' })
    await montar(['analista'], '/carga/lotes/5')
    expect(document.querySelector('.app-drawer [role="alert"]')).not.toBeNull()
  })

  it('Cerrar vuelve a la lista de carga', async () => {
    const { router } = await montar(['analista'], '/carga/lotes/5')
    await new DOMWrapper(document.querySelector('.app-x')!).trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('carga')
  })
})
