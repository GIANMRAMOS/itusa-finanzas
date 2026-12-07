const BOM_UTF8 = '﻿'

/**
 * Descarga un texto como archivo en el navegador.
 * Antepone el BOM UTF-8 para que Excel (en inglés de EE. UU.) lea bien los acentos.
 */
export function descargarTexto(nombre: string, contenido: string, tipo = 'text/csv;charset=utf-8'): void {
  const blob = new Blob([BOM_UTF8 + contenido], { type: tipo })
  const url = URL.createObjectURL(blob)
  const enlace = document.createElement('a')
  enlace.href = url
  enlace.download = nombre
  document.body.appendChild(enlace)
  enlace.click()
  enlace.remove()
  URL.revokeObjectURL(url)
}
