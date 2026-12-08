/*
 * Catálogos fijos de los maestros y su traducción entre el valor interno de la BD
 * (minúscula, sin tildes) y el texto de pantalla.
 */

export const LINEAS: Readonly<Record<string, string>> = {
  MI: 'Managed IT Services for Business',
  BI: 'Business IT Support Services',
  NC: 'Network Cabling Services for Business',
  IN: 'IT Networking Services',
  CI: 'Cloud IT Services for Business',
  AD: 'Apps Development',
}

export const LINEAS_CORTAS: Readonly<Record<string, string>> = {
  MI: 'Managed IT',
  BI: 'Business IT Support',
  NC: 'Network Cabling',
  IN: 'IT Networking',
  CI: 'Cloud IT',
  AD: 'Apps Development',
}

export const TIPOS_SERVICIO: Readonly<Record<string, string>> = {
  LA: 'Mano de obra',
  LI: 'Licencias',
  HW: 'Hardware',
}

export const UNIDADES = ['Servicio', 'Hora', 'Mes', 'Licencia', 'Unidad', 'Punto', 'Visita'] as const

export const TIPO_CLIENTE: Readonly<Record<string, string>> = {
  recurrente: 'Recurrente',
  golondrino: 'Golondrino',
  nuevo: 'Nuevo',
}

export const ESTADO_CLIENTE: Readonly<Record<string, string>> = {
  activo: 'Activo',
  inactivo: 'Inactivo',
}

export const ESTADO_CONTRATO: Readonly<Record<string, string>> = {
  vigente: 'Vigente',
  por_vencer: 'Por vencer',
  vencido: 'Vencido',
  sin_fecha_fin: 'Sin fecha fin',
}

export const ESTADO_PROYECTO: Readonly<Record<string, string>> = {
  en_curso: 'En curso',
  cerrado: 'Cerrado',
  suspendido: 'Suspendido',
}

export const NATURALEZA: Readonly<Record<string, string>> = {
  directo: 'Directo',
  general: 'General',
  no_operativo: 'No operativo',
}

export const GRUPO: Readonly<Record<string, string>> = {
  licencias: 'Licencias',
  hardware_materiales: 'Hardware y materiales',
  tecnicos_subcontratistas: 'Técnicos y subcontratistas',
  otros_directos: 'Otros directos',
}

export const TIPO_TECNICO: Readonly<Record<string, string>> = {
  planilla: 'Planilla',
  subcontratado: 'Subcontratado',
}

export const SEGMENTO_FACTURA: Readonly<Record<string, string>> = {
  recurrente: 'Recurrente (anual)',
  proyecto: 'Proyecto',
  a_demanda: 'A demanda',
}

export const ESTADO_FACTURA: Readonly<Record<string, string>> = {
  borrador: 'Borrador',
  emitida: 'Emitida',
  anulada: 'Anulada',
}

export const ORIGEN_FACTURA: Readonly<Record<string, string>> = {
  sistema: 'Sistema',
  historico: 'Histórico',
  carga: 'Carga',
}

export const ESTADO_EGRESO: Readonly<Record<string, string>> = {
  pendiente: 'Pendiente',
  aprobado: 'Aprobado',
  rechazado: 'Rechazado',
  anulado: 'Anulado',
}

/** Tipo de línea de factura (LI, HW, LA) con el que se vincula el costo de cada grupo; otros_directos no tiene. */
export const TIPO_DE_GRUPO: Readonly<Record<string, string>> = {
  licencias: 'LI',
  hardware_materiales: 'HW',
  tecnicos_subcontratistas: 'LA',
}

export const ORIGEN_TICKET: Readonly<Record<string, string>> = {
  ninjaone: 'NinjaOne',
  proyecto: 'Proyecto',
}

/** Estado de facturación de un ticket tal como se muestra en el registro de horas. */
export const FACTURADO_TICKET: Readonly<Record<string, string>> = {
  facturado: 'sí',
  sin_facturar: 'no',
  bolsa: 'bolsa',
}
