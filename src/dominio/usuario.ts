/** Hasta 2 iniciales en mayúscula; "?" si el nombre está vacío. */
export function iniciales(nombre: string): string {
  const partes = nombre.trim().split(/\s+/).filter(Boolean)
  if (partes.length === 0) return '?'
  return partes
    .slice(0, 2)
    .map((parte) => parte.charAt(0).toLocaleUpperCase('es'))
    .join('')
}

/**
 * Devuelve la ruta de redirección solo si es una ruta interna segura
 * (evita el open redirect); en cualquier otro caso, la raíz.
 */
export function rutaRedireccionSegura(valor: unknown): string {
  if (typeof valor !== 'string') return '/'
  if (!valor.startsWith('/') || valor.startsWith('//') || valor.startsWith('/\\')) return '/'
  const ruta = valor.split(/[?#]/)[0]
  if (ruta === '/ingresar') return '/'
  return valor
}
