/*
 * Atajos para pruebas de interfaz sobre el DOM real (paneles teletransportados incluidos).
 */
import { DOMWrapper, flushPromises } from '@vue/test-utils'
import { supabaseFalso } from './supabaseFalso'

export const el = <T extends Element = HTMLElement>(selector: string): T => {
  const e = document.body.querySelector<T>(selector)
  if (!e) throw new Error(`No se encontró ${selector}`)
  return e
}

export const escribir = async (selector: string, valor: string): Promise<void> => {
  await new DOMWrapper(el(selector)).setValue(valor)
}

export const boton = (texto: string): HTMLButtonElement | undefined =>
  Array.from(document.body.querySelectorAll('button')).find((b) => (b.textContent ?? '').trim() === texto)

export const clic = async (texto: string): Promise<void> => {
  const b = boton(texto)
  if (!b) throw new Error(`No hay botón "${texto}"`)
  await new DOMWrapper(b).trigger('click')
  await flushPromises()
}

export const textoValidacion = (): string => document.body.querySelector('.app-valid')?.textContent ?? ''
export const avisoActual = (): string => document.body.querySelector('.app-toast')?.textContent?.trim() ?? ''
export const panel = (): string => document.querySelector('.app-drawer')?.textContent ?? ''
export const llamadas = (rpc: string): unknown[][] => supabaseFalso.rpc.mock.calls.filter((c) => c[0] === rpc)

/** Escribe en el selector de proveedor del egreso y elige la opción `indice` de la lista (la primera por defecto). */
export const elegirProveedor = async (busqueda: string, indice = 0): Promise<void> => {
  await escribir('#egr-proveedor', busqueda)
  await flushPromises()
  const opcion = document.body.querySelectorAll('[role="option"]')[indice]
  if (!opcion) throw new Error(`No hay opción ${indice} para "${busqueda}"`)
  await new DOMWrapper(opcion).trigger('click')
  await flushPromises()
}
