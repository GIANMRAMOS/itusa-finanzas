/*
 * Comparación de un documento del archivo con el que ya existe en SiFi con el mismo número.
 * La regla de «idéntico» es la misma que aplica la base: fecha, cliente, cantidad de líneas y, línea
 * a línea en orden, servicio, cantidad y precio (2 decimales) y descripción sin diferencias de
 * espacios o saltos de línea. No se comparan el periodo, la referencia, el origen ni el lote.
 */
import { redondear2 } from '../../dinero'
import type { CampoLineaCambiada, Diferencia, DocumentoComparable, LineaComparable } from './tipos'

/** Descripción sin saltos de línea ni espacios repetidos (igual que `regexp_replace(btrim(x), '\s+', ' ', 'g')`). */
export function descripcionNormalizada(descripcion: string): string {
  return descripcion.trim().replace(/\s+/g, ' ')
}

const subtotal = (linea: LineaComparable): number => redondear2(linea.cantidad * linea.precio)

export function totalComparable(documento: DocumentoComparable): number {
  return redondear2(documento.lineas.reduce((suma, linea) => suma + subtotal(linea), 0))
}

function camposCambiados(antes: LineaComparable, despues: LineaComparable): { campo: CampoLineaCambiada; antes: string | number; despues: string | number }[] {
  const cambios: { campo: CampoLineaCambiada; antes: string | number; despues: string | number }[] = []
  if (antes.servicio_codigo !== despues.servicio_codigo) {
    cambios.push({ campo: 'servicio_codigo', antes: antes.servicio_codigo, despues: despues.servicio_codigo })
  }
  if (descripcionNormalizada(antes.descripcion) !== descripcionNormalizada(despues.descripcion)) {
    cambios.push({ campo: 'descripcion', antes: descripcionNormalizada(antes.descripcion), despues: descripcionNormalizada(despues.descripcion) })
  }
  if (redondear2(antes.cantidad) !== redondear2(despues.cantidad)) {
    cambios.push({ campo: 'cantidad', antes: antes.cantidad, despues: despues.cantidad })
  }
  if (redondear2(antes.precio) !== redondear2(despues.precio)) {
    cambios.push({ campo: 'precio', antes: antes.precio, despues: despues.precio })
  }
  return cambios
}

/** Diferencias entre lo registrado (`existente`) y lo que trae el archivo (`nuevo`); vacío si son idénticos. */
export function compararDocumento(existente: DocumentoComparable, nuevo: DocumentoComparable): Diferencia[] {
  const diferencias: Diferencia[] = []
  if (existente.fecha !== nuevo.fecha) diferencias.push({ tipo: 'fecha', antes: existente.fecha, despues: nuevo.fecha })
  if (existente.clienteId !== nuevo.clienteId) {
    diferencias.push({ tipo: 'cliente', antes: existente.clienteNombre, despues: nuevo.clienteNombre })
  }
  const largo = Math.max(existente.lineas.length, nuevo.lineas.length)
  for (let i = 0; i < largo; i++) {
    const antes = existente.lineas[i]
    const despues = nuevo.lineas[i]
    if (antes && despues) {
      for (const cambio of camposCambiados(antes, despues)) diferencias.push({ tipo: 'linea_cambiada', n: i + 1, ...cambio })
    } else if (antes) {
      diferencias.push({ tipo: 'linea_quitada', n: i + 1, linea: antes })
    } else if (despues) {
      diferencias.push({ tipo: 'linea_agregada', n: i + 1, linea: despues })
    }
  }
  const totalAntes = totalComparable(existente)
  const totalDespues = totalComparable(nuevo)
  if (totalAntes !== totalDespues) diferencias.push({ tipo: 'total', antes: totalAntes, despues: totalDespues })
  return diferencias
}

/** Mismo contenido según la regla de la base: no hay nada que actualizar. */
export function esIdentico(existente: DocumentoComparable, nuevo: DocumentoComparable): boolean {
  return compararDocumento(existente, nuevo).length === 0
}

/** Las únicas diferencias son de texto de descripción (puede ser un falso «cambió» del histórico). */
export function soloCambiaDescripcion(diferencias: readonly Diferencia[]): boolean {
  return (
    diferencias.length > 0 &&
    diferencias.every((diferencia) => diferencia.tipo === 'linea_cambiada' && diferencia.campo === 'descripcion')
  )
}
