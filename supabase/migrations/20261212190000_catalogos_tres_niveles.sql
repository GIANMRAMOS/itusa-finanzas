-- =============================================================================
-- ITUSA Sistema Financiero · Migración 016 · Catálogos de servicios y de gastos a tres niveles
-- Diseño: documentacion/planes/HU-catalogos-tres-niveles-micro-plan.md y documentacion/03-modelo-datos.md
--
-- Contenido:
--   · Servicios: tabla public.subservicios (nivel 2: Línea → Subservicio → Tipo); servicios.subservicio (columna generada
--     con FK); el check del código acepta un segmento central de 2 o 3 caracteres con minúscula (A1: IN:NSu:LA);
--     índice único sin distinguir mayúsculas. Se cargan los 56 servicios y los 27 subservicios del maestro interno
--     catalogo_servicios.csv.
--   · Gastos: tablas gasto_categorias (nivel 1), gasto_subcategorias (nivel 2), gasto_conceptos (nivel 3) y
--     categoria_gasto_conceptos (conceptos válidos de cada combinación categoría-subcategoría). categorias_gasto sigue
--     siendo la hoja que lleva naturaleza y grupo; pasa de unique(subcategoria) a unique(categoría, subcategoría) porque
--     una subcategoría vive bajo varias categorías. Se cargan 10 categorías, 44 subcategorías, 221 conceptos
--     y 63 combinaciones (305 filas) del maestro interno catalogo_egresos.csv.
--   · egresos.concepto_codigo (opcional, FK compuesta a la combinación); registrar_egreso lo recibe; v_egresos_listado y
--     v_categorias ganan columnas al final. v_egresos no se toca (el concepto sale de egresos en el listado).
--
-- GATE 1 (aprobado, recomendaciones del plan):
--   DC-1 (B) IN:NU:LA / IN:NU:LI: se crea IN:NSu:*; si no tienen uso se borran, si tienen uso quedan inactivos con nota.
--   DC-2    naturaleza y grupo de las combinaciones nuevas según la tabla del plan.
--   DC-3    lo que no está en los CSV se INACTIVA, nunca se borra (D43).
--   DC-4    el concepto es opcional al registrar un egreso.
--   DC-5    los servicios existentes conservan su nombre; los nuevos llevan «<Subservicio> · <Mano de obra|Licencias|Hardware>».
--   Sustituye a D29 (IN:NU:*): con el check nuevo el código del CSV es IN:NSu:*.
--
-- Reversible: SÍ, con supabase/rollback/20261212190000_catalogos_tres_niveles.down.sql (usa interno.catalogo_016_cambios).
-- Destructiva: la migración NO (altas e inactivaciones; solo se borran IN:NU:* sin uso, y se guardan para la bajada).
--              La BAJADA SÍ para egresos.concepto_codigo (se pierde el concepto elegido).
-- Dependencias: 001 a 015. Los fixtures viejos (migracion_muestra*.sql) usan on conflict (subcategoria): solo corren
--   sobre su versión (cabeceras «a 009/011»), no sobre esta.
-- Despliegue: 016 y front juntos. Un front viejo contra la 016 sigue funcionando: el trigger resuelve los códigos por nombre.
-- =============================================================================

begin;

-- Bitácora sin sesión = origen «Migración» (H-P5). Es local a esta transacción.
set local sifi.migracion = 'on';

-- -----------------------------------------------------------------------------
-- 0. Maestros internos (datos de los CSV), solo durante la transacción
-- -----------------------------------------------------------------------------
create temp table _c016_servicios (codigo text primary key, categoria text, subcategoria text, tipo text) on commit drop;
insert into _c016_servicios (codigo, categoria, subcategoria, tipo) values
  ('AD:BM:LA', 'Apps Development', 'BackOffice System Maintenance', 'Labor'),
  ('AD:BM:LI', 'Apps Development', 'BackOffice System Maintenance', 'License'),
  ('AD:CL:LA', 'Apps Development', 'CLIO App Integration', 'Labor'),
  ('AD:CL:LI', 'Apps Development', 'CLIO App Integration', 'License'),
  ('AD:EM:LA', 'Apps Development', 'Email Marketing', 'Labor'),
  ('AD:EM:LI', 'Apps Development', 'Email Marketing', 'License'),
  ('AD:MG:LA', 'Apps Development', 'Microsoft Graph Integration', 'Labor'),
  ('AD:MG:LI', 'Apps Development', 'Microsoft Graph Integration', 'License'),
  ('AD:PD:LA', 'Apps Development', 'Process Development', 'Labor'),
  ('AD:DH:LA', 'Apps Development', 'Setup Domain & Hosting', 'Labor'),
  ('AD:DH:LI', 'Apps Development', 'Setup Domain & Hosting', 'License'),
  ('AD:WD:LA', 'Apps Development', 'Website Development', 'Labor'),
  ('BI:AL:LA', 'Business IT Support Services', 'Antivirus Licensing & Setup', 'Labor'),
  ('BI:AL:LI', 'Business IT Support Services', 'Antivirus Licensing & Setup', 'License'),
  ('BI:BM:LA', 'Business IT Support Services', 'Backup Management', 'Labor'),
  ('BI:BM:LI', 'Business IT Support Services', 'Backup Management', 'License'),
  ('BI:EP:LA', 'Business IT Support Services', 'Email Protection', 'Labor'),
  ('BI:EP:LI', 'Business IT Support Services', 'Email Protection', 'License'),
  ('BI:EM:LA', 'Business IT Support Services', 'Email Setup & Support', 'Labor'),
  ('BI:EM:LI', 'Business IT Support Services', 'Email Setup & Support', 'License'),
  ('BI:MP:LA', 'Business IT Support Services', 'Migration Process', 'Labor'),
  ('BI:MP:LI', 'Business IT Support Services', 'Migration Process', 'License'),
  ('BI:OI:LA', 'Business IT Support Services', 'Onpremise Infrastructure', 'Labor'),
  ('BI:OI:HW', 'Business IT Support Services', 'Onpremise Infrastructure', 'Hardware'),
  ('BI:OI:LI', 'Business IT Support Services', 'Onpremise Infrastructure', 'License'),
  ('BI:PC:LA', 'Business IT Support Services', 'PC Setup and Support', 'Labor'),
  ('BI:PC:HW', 'Business IT Support Services', 'PC Setup and Support', 'Hardware'),
  ('BI:PC:LI', 'Business IT Support Services', 'PC Setup and Support', 'License'),
  ('BI:PR:LA', 'Business IT Support Services', 'Printer Setup and Support', 'Labor'),
  ('BI:PR:HW', 'Business IT Support Services', 'Printer Setup and Support', 'Hardware'),
  ('BI:RC:LA', 'Business IT Support Services', 'Remote Connection', 'Labor'),
  ('CI:AW:LI', 'Cloud IT Services for Business', 'AWS Monthly Payment', 'License'),
  ('CI:CM:LA', 'Cloud IT Services for Business', 'Cloud Maintenance', 'Labor'),
  ('CI:VP:LA', 'Cloud IT Services for Business', 'Shared VPS Hosting', 'Labor'),
  ('CI:VP:LI', 'Cloud IT Services for Business', 'Shared VPS Hosting', 'License'),
  ('IN:NM:LA', 'IT Networking Services', 'Network Management', 'Labor'),
  ('IN:NM:HW', 'IT Networking Services', 'Network Management', 'Hardware'),
  ('IN:NM:LI', 'IT Networking Services', 'Network Management', 'License'),
  ('IN:NS:LA', 'IT Networking Services', 'Network Security', 'Labor'),
  ('IN:NS:HW', 'IT Networking Services', 'Network Security', 'Hardware'),
  ('IN:NS:LI', 'IT Networking Services', 'Network Security', 'License'),
  ('IN:NSu:LA', 'IT Networking Services', 'Network Support', 'Labor'),
  ('IN:NSu:LI', 'IT Networking Services', 'Network Support', 'License'),
  ('IN:OI:LA', 'IT Networking Services', 'Onpremise Infrastructure', 'Labor'),
  ('IN:OI:HW', 'IT Networking Services', 'Onpremise Infrastructure', 'Hardware'),
  ('IN:OI:LI', 'IT Networking Services', 'Onpremise Infrastructure', 'License'),
  ('MI:IM:LA', 'Managed IT Services for Business', 'IT Management Services', 'Labor'),
  ('MI:IM:HW', 'Managed IT Services for Business', 'IT Management Services', 'Hardware'),
  ('MI:IM:LI', 'Managed IT Services for Business', 'IT Management Services', 'License'),
  ('MI:OI:LA', 'Managed IT Services for Business', 'Onpremise Infrastructure', 'Labor'),
  ('MI:OI:HW', 'Managed IT Services for Business', 'Onpremise Infrastructure', 'Hardware'),
  ('MI:OI:LI', 'Managed IT Services for Business', 'Onpremise Infrastructure', 'License'),
  ('NC:CI:LA', 'Network Cabling Services for Business', 'Cameras Installation', 'Labor'),
  ('NC:CI:HW', 'Network Cabling Services for Business', 'Cameras Installation', 'Hardware'),
  ('NC:NC:LA', 'Network Cabling Services for Business', 'Network Cabling', 'Labor'),
  ('NC:NC:HW', 'Network Cabling Services for Business', 'Network Cabling', 'Hardware');

create temp table _c016_egresos (cat_id text, categoria text, sub_id text, subcategoria text, concepto_id text, concepto text) on commit drop;
insert into _c016_egresos (cat_id, categoria, sub_id, subcategoria, concepto_id, concepto) values
  ('GAD', 'Gastos Administrativos', 'SUB001', 'Área Talento Humano', 'C168', 'Emergo Global'),
  ('GAD', 'Gastos Administrativos', 'SUB001', 'Área Talento Humano', 'C001', 'Presentes colaboradores'),
  ('GAD', 'Gastos Administrativos', 'SUB002', 'Caja Chica', 'C002', 'Caja Chica'),
  ('GAD', 'Gastos Administrativos', 'SUB003', 'Capacitación', 'C003', 'Capacitación'),
  ('GAD', 'Gastos Administrativos', 'SUB003', 'Capacitación', 'C211', 'ITALKI'),
  ('GAD', 'Gastos Administrativos', 'SUB045', 'Comisión a Terceros', 'C052', 'José Villalobos'),
  ('GAD', 'Gastos Administrativos', 'SUB039', 'Compras', 'C017', 'Otros - Itusa'),
  ('GAD', 'Gastos Administrativos', 'SUB020', 'Compras hardware', 'C056', 'ADI'),
  ('GAD', 'Gastos Administrativos', 'SUB020', 'Compras hardware', 'C057', 'Amazon'),
  ('GAD', 'Gastos Administrativos', 'SUB020', 'Compras hardware', 'C004', 'Amazon GAD'),
  ('GAD', 'Gastos Administrativos', 'SUB020', 'Compras hardware', 'C005', 'Best Buy GAD'),
  ('GAD', 'Gastos Administrativos', 'SUB020', 'Compras hardware', 'C063', 'Dell'),
  ('GAD', 'Gastos Administrativos', 'SUB020', 'Compras hardware', 'C065', 'Flytec Computers Inc'),
  ('GAD', 'Gastos Administrativos', 'SUB020', 'Compras hardware', 'C138', 'Gallarday Porfirio GAD'),
  ('GAD', 'Gastos Administrativos', 'SUB020', 'Compras hardware', 'C067', 'Home Depot'),
  ('GAD', 'Gastos Administrativos', 'SUB020', 'Compras hardware', 'C153', 'Laboratorio'),
  ('GAD', 'Gastos Administrativos', 'SUB020', 'Compras hardware', 'C071', 'Office depot'),
  ('GAD', 'Gastos Administrativos', 'SUB020', 'Compras hardware', 'C140', 'Office Depot GAD'),
  ('GAD', 'Gastos Administrativos', 'SUB020', 'Compras hardware', 'C017', 'Otros - Itusa'),
  ('GAD', 'Gastos Administrativos', 'SUB020', 'Compras hardware', 'C099', 'Thomas Damian'),
  ('GAD', 'Gastos Administrativos', 'SUB020', 'Compras hardware', 'C073', 'UI'),
  ('GAD', 'Gastos Administrativos', 'SUB013', 'Consultoría', 'C097', 'Miami IT Solutions'),
  ('GAD', 'Gastos Administrativos', 'SUB030', 'Hardware Inversión', 'C057', 'Amazon'),
  ('GAD', 'Gastos Administrativos', 'SUB030', 'Hardware Inversión', 'C063', 'Dell'),
  ('GAD', 'Gastos Administrativos', 'SUB030', 'Hardware Inversión', 'C104', 'Otros'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C075', '2co.com'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C173', 'Acronis'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C204', 'Adobe'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C007', 'Appriver - Itusa'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C008', 'AWS - Itusa'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C237', 'AWS - VPS'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C120', 'Bitdefender - Itusa'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C234', 'BLUEHOSTCOM'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C078', 'CapCut'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C132', 'Chat GPT'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C127', 'City of Coral Gables'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C080', 'Digital License Retailers AS'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C187', 'DocuSign'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C009', 'Dropbox - Itusa'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C082', 'Duo'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C010', 'Duo - Itusa'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C229', 'FIREFLIES.AI'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C011', 'Firewalls - Itusa'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C183', 'Freelancer'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C012', 'Freshworks - Itusa'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C122', 'Godaddy - Itusa'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C238', 'Google Workspace'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C149', 'HEYGEN TECHNOLOGY'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C087', 'IDrive'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C232', 'IDrive - Compartido'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C123', 'Idrive - Itusa'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C013', 'Jivo Chat - Itusa'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C207', 'KEEPER SECURITY'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C227', 'KLINGAI'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C014', 'Make - Itusa'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C015', 'Malwarebytes - Itusa'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C231', 'Malwarebytes Premium'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C016', 'Microsoft - Itusa'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C217', 'Ninja MSP Pro'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C218', 'Ninja Quick Connect'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C017', 'Otros - Itusa'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C131', 'PDFfiller'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C233', 'PlanHub'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C020', 'Prime Membership Fee'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C018', 'Quickbooks'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C019', 'Scribd'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C179', 'SSL STORE'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C225', 'SUNBIZ'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C226', 'Teamviewer'),
  ('GAD', 'Gastos Administrativos', 'SUB006', 'Licencias empresa', 'C021', 'Web courses'),
  ('GAD', 'Gastos Administrativos', 'SUB031', 'Licencias Inversión', 'C011', 'Firewalls - Itusa'),
  ('GAD', 'Gastos Administrativos', 'SUB031', 'Licencias Inversión', 'C179', 'SSL STORE'),
  ('GAD', 'Gastos Administrativos', 'SUB021', 'Licencias proyectos', 'C237', 'AWS - VPS'),
  ('GAD', 'Gastos Administrativos', 'SUB021', 'Licencias proyectos', 'C217', 'Ninja MSP Pro'),
  ('GAD', 'Gastos Administrativos', 'SUB033', 'Movilidad', 'C136', 'Combustible'),
  ('GAD', 'Gastos Administrativos', 'SUB033', 'Movilidad', 'C017', 'Otros - Itusa'),
  ('GAD', 'Gastos Administrativos', 'SUB033', 'Movilidad', 'C151', 'Parking'),
  ('GAD', 'Gastos Administrativos', 'SUB033', 'Movilidad', 'C188', 'Peajes'),
  ('GAD', 'Gastos Administrativos', 'SUB033', 'Movilidad', 'C152', 'Renta de auto'),
  ('GAD', 'Gastos Administrativos', 'SUB033', 'Movilidad', 'C150', 'Reparaciones Auto'),
  ('GAD', 'Gastos Administrativos', 'SUB033', 'Movilidad', 'C102', 'Ubers'),
  ('GAD', 'Gastos Administrativos', 'SUB042', 'Otros', 'C017', 'Otros - Itusa'),
  ('GAD', 'Gastos Administrativos', 'SUB022', 'Pago a Tecnicos', 'C184', 'Cristian Sosa'),
  ('GAD', 'Gastos Administrativos', 'SUB022', 'Pago a Tecnicos', 'C167', 'Max Nunez'),
  ('GAD', 'Gastos Administrativos', 'SUB022', 'Pago a Tecnicos', 'C099', 'Thomas Damian'),
  ('GAD', 'Gastos Administrativos', 'SUB007', 'Productos de limpieza', 'C022', 'Productos de limpieza'),
  ('GAD', 'Gastos Administrativos', 'SUB005', 'Reclutamiento de personal', 'C210', 'CHECKR'),
  ('GAD', 'Gastos Administrativos', 'SUB005', 'Reclutamiento de personal', 'C006', 'Computrabajo'),
  ('GAD', 'Gastos Administrativos', 'SUB005', 'Reclutamiento de personal', 'C236', 'Inside Out LLC'),
  ('GAD', 'Gastos Administrativos', 'SUB005', 'Reclutamiento de personal', 'C246', 'LinkedIn'),
  ('GAD', 'Gastos Administrativos', 'SUB005', 'Reclutamiento de personal', 'C130', 'Man Power'),
  ('GAD', 'Gastos Administrativos', 'SUB005', 'Reclutamiento de personal', 'C017', 'Otros - Itusa'),
  ('GAD', 'Gastos Administrativos', 'SUB005', 'Reclutamiento de personal', 'C161', 'Ziprecruiter'),
  ('GAD', 'Gastos Administrativos', 'SUB008', 'Reparaciones', 'C097', 'Miami IT Solutions'),
  ('GAD', 'Gastos Administrativos', 'SUB008', 'Reparaciones', 'C189', 'Reparaciones'),
  ('GAD', 'Gastos Administrativos', 'SUB009', 'Seguros empresa', 'C212', 'Póliza de responsabilidad civil'),
  ('GAD', 'Gastos Administrativos', 'SUB009', 'Seguros empresa', 'C025', 'Prosegur'),
  ('GAD', 'Gastos Administrativos', 'SUB009', 'Seguros empresa', 'C026', 'Seguro de Responsabilidad'),
  ('GAD', 'Gastos Administrativos', 'SUB009', 'Seguros empresa', 'C027', 'Seguro de Salud'),
  ('GAD', 'Gastos Administrativos', 'SUB009', 'Seguros empresa', 'C024', 'Seguro del Trabajador'),
  ('GAD', 'Gastos Administrativos', 'SUB009', 'Seguros empresa', 'C215', 'Seguros Cibernéticos'),
  ('GAD', 'Gastos Administrativos', 'SUB010', 'Servicios', 'C028', 'Agua'),
  ('GAD', 'Gastos Administrativos', 'SUB010', 'Servicios', 'C029', 'Alquiler'),
  ('GAD', 'Gastos Administrativos', 'SUB010', 'Servicios', 'C180', 'Alquiler de equipos'),
  ('GAD', 'Gastos Administrativos', 'SUB010', 'Servicios', 'C030', 'Contabilidad'),
  ('GAD', 'Gastos Administrativos', 'SUB010', 'Servicios', 'C243', 'Contabilidad - Usa'),
  ('GAD', 'Gastos Administrativos', 'SUB010', 'Servicios', 'C031', 'Internet ATT'),
  ('GAD', 'Gastos Administrativos', 'SUB010', 'Servicios', 'C032', 'Internet WIN'),
  ('GAD', 'Gastos Administrativos', 'SUB010', 'Servicios', 'C033', 'Internet WOW'),
  ('GAD', 'Gastos Administrativos', 'SUB010', 'Servicios', 'C165', 'Legales'),
  ('GAD', 'Gastos Administrativos', 'SUB010', 'Servicios', 'C034', 'Luz'),
  ('GAD', 'Gastos Administrativos', 'SUB010', 'Servicios', 'C245', 'Mantenimiento Oficina'),
  ('GAD', 'Gastos Administrativos', 'SUB010', 'Servicios', 'C017', 'Otros - Itusa'),
  ('GAD', 'Gastos Administrativos', 'SUB010', 'Servicios', 'C035', 'Postal'),
  ('GAD', 'Gastos Administrativos', 'SUB010', 'Servicios', 'C189', 'Reparaciones'),
  ('GAD', 'Gastos Administrativos', 'SUB010', 'Servicios', 'C240', 'Seguridad'),
  ('GAD', 'Gastos Administrativos', 'SUB010', 'Servicios', 'C164', 'Seguro de Tarjeta'),
  ('GAD', 'Gastos Administrativos', 'SUB041', 'Software', 'C177', 'Fast Springs LLC'),
  ('GAD', 'Gastos Administrativos', 'SUB046', 'TRAN FEE', 'C206', 'Intuit QBO'),
  ('GAD', 'Gastos Administrativos', 'SUB011', 'Vip Orlando', 'C036', 'Vip Orlando'),
  ('GMK', 'Gastos de Marketing', 'SUB012', 'Campañas', 'C037', 'Facebook Ads'),
  ('GMK', 'Gastos de Marketing', 'SUB012', 'Campañas', 'C107', 'Google Ads/Media Lab'),
  ('GMK', 'Gastos de Marketing', 'SUB012', 'Campañas', 'C038', 'Google Ads/Oficina'),
  ('GMK', 'Gastos de Marketing', 'SUB012', 'Campañas', 'C241', 'Himani Goswami'),
  ('GMK', 'Gastos de Marketing', 'SUB012', 'Campañas', 'C039', 'Microsoft Ads'),
  ('GMK', 'Gastos de Marketing', 'SUB012', 'Campañas', 'C185', 'Sales Leads'),
  ('GMK', 'Gastos de Marketing', 'SUB012', 'Campañas', 'C244', 'SERVICES SPONSOR'),
  ('GMK', 'Gastos de Marketing', 'SUB032', 'Comercial', 'C119', 'Agente Comercial'),
  ('GMK', 'Gastos de Marketing', 'SUB013', 'Consultoría', 'C040', 'Godaddy marketing'),
  ('GMK', 'Gastos de Marketing', 'SUB013', 'Consultoría', 'C163', 'Media lab'),
  ('GMK', 'Gastos de Marketing', 'SUB013', 'Consultoría', 'C171', 'Reunión marketing'),
  ('GMK', 'Gastos de Marketing', 'SUB014', 'Licencias marketing', 'C041', 'Active Campaign'),
  ('GMK', 'Gastos de Marketing', 'SUB014', 'Licencias marketing', 'C162', 'Blue Book'),
  ('GMK', 'Gastos de Marketing', 'SUB014', 'Licencias marketing', 'C042', 'Calendly'),
  ('GMK', 'Gastos de Marketing', 'SUB014', 'Licencias marketing', 'C134', 'Captions Pro'),
  ('GMK', 'Gastos de Marketing', 'SUB014', 'Licencias marketing', 'C194', 'Clickcease'),
  ('GMK', 'Gastos de Marketing', 'SUB014', 'Licencias marketing', 'C043', 'Paddle'),
  ('GMK', 'Gastos de Marketing', 'SUB014', 'Licencias marketing', 'C239', 'Semrush'),
  ('GMK', 'Gastos de Marketing', 'SUB014', 'Licencias marketing', 'C044', 'Zoominfo'),
  ('GMK', 'Gastos de Marketing', 'SUB042', 'Otros', 'C017', 'Otros - Itusa'),
  ('GMK', 'Gastos de Marketing', 'SUB015', 'Proyectos', 'C045', 'Shopify'),
  ('GPL', 'Gastos de Planilla', 'SUB016', 'Obligaciones laborales', 'C046', 'AFP'),
  ('GPL', 'Gastos de Planilla', 'SUB016', 'Obligaciones laborales', 'C166', 'Gratificación'),
  ('GPL', 'Gastos de Planilla', 'SUB016', 'Obligaciones laborales', 'C047', 'Liquidaciones'),
  ('GPL', 'Gastos de Planilla', 'SUB016', 'Obligaciones laborales', 'C048', 'PLAME'),
  ('GPL', 'Gastos de Planilla', 'SUB016', 'Obligaciones laborales', 'C049', 'Póliza Vida Ley'),
  ('GPL', 'Gastos de Planilla', 'SUB016', 'Obligaciones laborales', 'C055', 'Vacaciones'),
  ('GPL', 'Gastos de Planilla', 'SUB017', 'Recibos por honorarios', 'C051', 'Personal Perú'),
  ('GPL', 'Gastos de Planilla', 'SUB017', 'Recibos por honorarios', 'C050', 'Personal USA'),
  ('GPL', 'Gastos de Planilla', 'SUB018', 'Remuneración personal', 'C166', 'Gratificación'),
  ('GPL', 'Gastos de Planilla', 'SUB018', 'Remuneración personal', 'C052', 'José Villalobos'),
  ('GPL', 'Gastos de Planilla', 'SUB018', 'Remuneración personal', 'C209', 'Juan Hernandez'),
  ('GPL', 'Gastos de Planilla', 'SUB018', 'Remuneración personal', 'C053', 'Personal Portugal'),
  ('GPL', 'Gastos de Planilla', 'SUB018', 'Remuneración personal', 'C054', 'Planilla Perú'),
  ('GPR', 'Gastos de Proyectos', 'SUB026', 'Bank account', 'C112', 'Por transacción'),
  ('GPR', 'Gastos de Proyectos', 'SUB012', 'Campañas', 'C107', 'Google Ads/Media Lab'),
  ('GPR', 'Gastos de Proyectos', 'SUB045', 'Comisión a Terceros', 'C096', 'Bob Wadell'),
  ('GPR', 'Gastos de Proyectos', 'SUB045', 'Comisión a Terceros', 'C222', 'Malwarebytes - W O.B'),
  ('GPR', 'Gastos de Proyectos', 'SUB045', 'Comisión a Terceros', 'C097', 'Miami IT Solutions'),
  ('GPR', 'Gastos de Proyectos', 'SUB045', 'Comisión a Terceros', 'C228', 'ROBERT WADDELL'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C056', 'ADI'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C057', 'Amazon'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C094', 'Andrew Wayne'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C058', 'Apple Store'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C059', 'Best Buy'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C145', 'Big Rentz'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C060', 'Blue Star Distributors'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C061', 'Boss Security Worldwide'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C126', 'Cable Whole Sale'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C062', 'CDW'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C063', 'Dell'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C080', 'Digital License Retailers AS'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C169', 'Electric Supply'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C065', 'Flytec Computers Inc'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C144', 'Gallarday Porfirio'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C066', 'Grainger'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C067', 'Home Depot'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C142', 'In World Tool'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C223', 'KruseCom Inc.'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C110', 'Lorex'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C068', 'Lowes'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C069', 'Marathon'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C125', 'New Tech Industries Inc.'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C230', 'Next Day Automation'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C070', 'Nodac Technology Inc.'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C071', 'Office depot'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C128', 'Otras compras hardware'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C104', 'Otros'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C017', 'Otros - Itusa'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C072', 'Planet Security Usa Inc.'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C148', 'Refunds'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C146', 'Rhino Networks'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C147', 'Ryno Smart Tech Solutions'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C099', 'Thomas Damian'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C073', 'UI'),
  ('GPR', 'Gastos de Proyectos', 'SUB020', 'Compras hardware', 'C074', 'Wave Electronics'),
  ('GPR', 'Gastos de Proyectos', 'SUB013', 'Consultoría', 'C097', 'Miami IT Solutions'),
  ('GPR', 'Gastos de Proyectos', 'SUB023', 'Envios Hardware', 'C101', 'Shipping'),
  ('GPR', 'Gastos de Proyectos', 'SUB006', 'Licencias empresa', 'C235', 'ALLINONE'),
  ('GPR', 'Gastos de Proyectos', 'SUB006', 'Licencias empresa', 'C247', 'Bittitan'),
  ('GPR', 'Gastos de Proyectos', 'SUB006', 'Licencias empresa', 'C133', 'Firewalls'),
  ('GPR', 'Gastos de Proyectos', 'SUB006', 'Licencias empresa', 'C091', 'Microsoft'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C173', 'Acronis'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C204', 'Adobe'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C076', 'Appriver'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C077', 'AWS'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C237', 'AWS - VPS'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C121', 'Bitdefender'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C078', 'CapCut'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C127', 'City of Coral Gables'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C079', 'Cloudflare'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C081', 'Dropbox'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C082', 'Duo'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C083', 'ElevenLabs'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C084', 'Envato'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C177', 'Fast Springs LLC'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C133', 'Firewalls'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C085', 'Godaddy'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C086', 'GSuite'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C087', 'IDrive'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C232', 'IDrive - Compartido'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C089', 'Live Drive'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C090', 'Malwarebytes'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C222', 'Malwarebytes - W O.B'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C231', 'Malwarebytes Premium'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C091', 'Microsoft'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C217', 'Ninja MSP Pro'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C178', 'Norton'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C104', 'Otros'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C137', 'Premium Keys'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C221', 'Proofpoint'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C172', 'Remote PC'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C179', 'SSL STORE'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C093', 'Unifi'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C213', 'Windows Licenses'),
  ('GPR', 'Gastos de Proyectos', 'SUB021', 'Licencias proyectos', 'C214', 'WP Engine'),
  ('GPR', 'Gastos de Proyectos', 'SUB033', 'Movilidad', 'C136', 'Combustible'),
  ('GPR', 'Gastos de Proyectos', 'SUB033', 'Movilidad', 'C151', 'Parking'),
  ('GPR', 'Gastos de Proyectos', 'SUB033', 'Movilidad', 'C188', 'Peajes'),
  ('GPR', 'Gastos de Proyectos', 'SUB033', 'Movilidad', 'C152', 'Renta de auto'),
  ('GPR', 'Gastos de Proyectos', 'SUB033', 'Movilidad', 'C100', 'Renting'),
  ('GPR', 'Gastos de Proyectos', 'SUB033', 'Movilidad', 'C102', 'Ubers'),
  ('GPR', 'Gastos de Proyectos', 'SUB042', 'Otros', 'C097', 'Miami IT Solutions'),
  ('GPR', 'Gastos de Proyectos', 'SUB042', 'Otros', 'C017', 'Otros - Itusa'),
  ('GPR', 'Gastos de Proyectos', 'SUB042', 'Otros', 'C129', 'Otros pagos a terceros'),
  ('GPR', 'Gastos de Proyectos', 'SUB042', 'Otros', 'C099', 'Thomas Damian'),
  ('GPR', 'Gastos de Proyectos', 'SUB022', 'Pago a Tecnicos', 'C094', 'Andrew Wayne'),
  ('GPR', 'Gastos de Proyectos', 'SUB022', 'Pago a Tecnicos', 'C098', 'Andy Moses'),
  ('GPR', 'Gastos de Proyectos', 'SUB022', 'Pago a Tecnicos', 'C135', 'Antonie Jean'),
  ('GPR', 'Gastos de Proyectos', 'SUB022', 'Pago a Tecnicos', 'C182', 'Aubrey Hines'),
  ('GPR', 'Gastos de Proyectos', 'SUB022', 'Pago a Tecnicos', 'C095', 'Benito Jeanty'),
  ('GPR', 'Gastos de Proyectos', 'SUB022', 'Pago a Tecnicos', 'C184', 'Cristian Sosa'),
  ('GPR', 'Gastos de Proyectos', 'SUB022', 'Pago a Tecnicos', 'C176', 'Frantz Martin'),
  ('GPR', 'Gastos de Proyectos', 'SUB022', 'Pago a Tecnicos', 'C208', 'Jaime Estrada'),
  ('GPR', 'Gastos de Proyectos', 'SUB022', 'Pago a Tecnicos', 'C242', 'JR CONSTRUCTION'),
  ('GPR', 'Gastos de Proyectos', 'SUB022', 'Pago a Tecnicos', 'C209', 'Juan Hernandez'),
  ('GPR', 'Gastos de Proyectos', 'SUB022', 'Pago a Tecnicos', 'C167', 'Max Nunez'),
  ('GPR', 'Gastos de Proyectos', 'SUB022', 'Pago a Tecnicos', 'C104', 'Otros'),
  ('GPR', 'Gastos de Proyectos', 'SUB022', 'Pago a Tecnicos', 'C099', 'Thomas Damian'),
  ('GPR', 'Gastos de Proyectos', 'SUB022', 'Pago a Tecnicos', 'C216', 'Wilmer Estrada'),
  ('GPR', 'Gastos de Proyectos', 'SUB046', 'TRAN FEE', 'C206', 'Intuit QBO'),
  ('GPR', 'Gastos de Proyectos', 'SUB038', 'Viáticos proyectos', 'C106', 'Alimentación'),
  ('GPR', 'Gastos de Proyectos', 'SUB038', 'Viáticos proyectos', 'C159', 'Alimentación - Viáticos'),
  ('GPR', 'Gastos de Proyectos', 'SUB038', 'Viáticos proyectos', 'C158', 'Hospedaje - Viáticos'),
  ('GPR', 'Gastos de Proyectos', 'SUB038', 'Viáticos proyectos', 'C160', 'Transporte - Viáticos'),
  ('GRP', 'Gastos de Representación', 'SUB025', 'Gerenciales', 'C106', 'Alimentación'),
  ('GRP', 'Gastos de Representación', 'SUB025', 'Gerenciales', 'C175', 'Boletos de Viaje'),
  ('GRP', 'Gastos de Representación', 'SUB025', 'Gerenciales', 'C108', 'Certificación'),
  ('GRP', 'Gastos de Representación', 'SUB025', 'Gerenciales', 'C111', 'Teléfono'),
  ('GFN', 'Gastos Financieros', 'SUB026', 'Bank account', 'C186', 'Intereses'),
  ('GFN', 'Gastos Financieros', 'SUB026', 'Bank account', 'C220', 'OVERDRAFT FEE'),
  ('GFN', 'Gastos Financieros', 'SUB026', 'Bank account', 'C112', 'Por transacción'),
  ('GFN', 'Gastos Financieros', 'SUB040', 'Membresías', 'C174', 'Membresía Capital One'),
  ('GFN', 'Gastos Financieros', 'SUB027', 'Préstamo COVID', 'C113', 'Cuotas'),
  ('GFN', 'Gastos Financieros', 'SUB048', 'Prima de seguros', 'C219', 'National Partners Pfco'),
  ('GPE', 'Gastos Personales', 'SUB039', 'Compras', 'C057', 'Amazon'),
  ('GPE', 'Gastos Personales', 'SUB039', 'Compras', 'C104', 'Otros'),
  ('GPE', 'Gastos Personales', 'SUB020', 'Compras hardware', 'C056', 'ADI'),
  ('GPE', 'Gastos Personales', 'SUB020', 'Compras hardware', 'C057', 'Amazon'),
  ('GPE', 'Gastos Personales', 'SUB020', 'Compras hardware', 'C184', 'Cristian Sosa'),
  ('GPE', 'Gastos Personales', 'SUB020', 'Compras hardware', 'C067', 'Home Depot'),
  ('GPE', 'Gastos Personales', 'SUB020', 'Compras hardware', 'C074', 'Wave Electronics'),
  ('GPE', 'Gastos Personales', 'SUB024', 'Compras personales', 'C057', 'Amazon'),
  ('GPE', 'Gastos Personales', 'SUB024', 'Compras personales', 'C059', 'Best Buy'),
  ('GPE', 'Gastos Personales', 'SUB024', 'Compras personales', 'C170', 'Compras personales - José'),
  ('GPE', 'Gastos Personales', 'SUB024', 'Compras personales', 'C109', 'Google'),
  ('GPE', 'Gastos Personales', 'SUB024', 'Compras personales', 'C067', 'Home Depot'),
  ('GPE', 'Gastos Personales', 'SUB024', 'Compras personales', 'C104', 'Otros'),
  ('GPE', 'Gastos Personales', 'SUB024', 'Compras personales', 'C181', 'Target'),
  ('GPE', 'Gastos Personales', 'SUB024', 'Compras personales', 'C203', 'Titans Services'),
  ('GPE', 'Gastos Personales', 'SUB042', 'Otros', 'C104', 'Otros'),
  ('GPE', 'Gastos Personales', 'SUB022', 'Pago a Tecnicos', 'C184', 'Cristian Sosa'),
  ('GPE', 'Gastos Personales', 'SUB022', 'Pago a Tecnicos', 'C104', 'Otros'),
  ('GPE', 'Gastos Personales', 'SUB047', 'préstamo intercompany', 'C036', 'Vip Orlando'),
  ('GPE', 'Gastos Personales', 'SUB034', 'Retiros personales', 'C154', 'Retiros personales'),
  ('GPE', 'Gastos Personales', 'SUB010', 'Servicios', 'C030', 'Contabilidad'),
  ('GPE', 'Gastos Personales', 'SUB035', 'Streaming', 'C104', 'Otros'),
  ('GPE', 'Gastos Personales', 'SUB035', 'Streaming', 'C156', 'Paramount'),
  ('GPE', 'Gastos Personales', 'SUB035', 'Streaming', 'C155', 'Prime Video'),
  ('GPE', 'Gastos Personales', 'SUB036', 'Teléfonos', 'C157', 'Teléfonos personales'),
  ('GPE', 'Gastos Personales', 'SUB028', 'Xoom=Perú', 'C154', 'Retiros personales'),
  ('PAT', 'Pagos a Terceros', 'SUB028', 'Xoom=Perú', 'C114', 'Subcontratista fijo'),
  ('PAT', 'Pagos a Terceros', 'SUB028', 'Xoom=Perú', 'C115', 'Subcontratista variable'),
  ('PAO', 'Préstamos Otorgados', 'SUB049', 'Préstamo a terceros', 'C036', 'Vip Orlando'),
  ('TAX', 'Taxes', 'SUB029', 'Taxes', 'C116', 'Taxes');

-- -----------------------------------------------------------------------------
-- 1. Precondiciones (no se escribe nada antes)
-- -----------------------------------------------------------------------------
do $$
declare
  v_lista text;
begin
  if to_regclass('public.subservicios') is not null then
    raise exception 'CATALOGOS_YA_APLICADO' using errcode = 'P0001',
      detail = 'La migración 016 ya está aplicada. Para repetirla, baje primero con su archivo .down.sql.';
  end if;

  -- Un código de servicio que solo difiere en mayúsculas de un subservicio del CSV (p. ej. IN:NSU:LA a mano).
  select string_agg(distinct s.codigo, ', ') into v_lista
    from public.servicios s
    join _c016_servicios c on upper(split_part(c.codigo, ':', 1) || ':' || split_part(c.codigo, ':', 2))
                            = upper(split_part(s.codigo, ':', 1) || ':' || split_part(s.codigo, ':', 2))
   where split_part(c.codigo, ':', 2) <> split_part(s.codigo, ':', 2);
  if v_lista is not null then
    raise exception 'CATALOGO_CODIGO_AMBIGUO' using errcode = 'P0001',
      detail = 'Corrija a mano estos códigos de servicio (solo difieren en mayúsculas del catálogo): ' || v_lista;
  end if;
end;
$$;

-- Registro de lo que hace la migración, para la bajada y la revisión. Sin acceso desde la API.
create table interno.catalogo_016_cambios (
  tabla  text not null,
  clave  text not null,
  accion text not null check (accion in ('alta', 'inactivado', 'borrado', 'actualizado')),
  antes  jsonb
);
revoke all on interno.catalogo_016_cambios from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2. Servicios: nivel 2 (subservicios) y A1
-- -----------------------------------------------------------------------------
create table public.subservicios (
  linea   char(2) not null references public.lineas_servicio (codigo),
  codigo  text    not null check (codigo ~ '^[A-Z][A-Za-z]{1,2}$'),
  nombre  text    not null check (length(btrim(nombre)) > 0),
  activo  boolean not null default true,
  primary key (linea, codigo)
);
-- Dos subservicios de una línea no pueden diferir solo en mayúsculas (NSu / NSU).
create unique index subservicios_codigo_ci on public.subservicios (linea, upper(codigo));

-- El nombre del check del código no se asume: se busca el que valida el formato viejo y debe ser uno solo.
do $$
declare
  v_n      integer;
  v_nombre text;
begin
  select count(*), min(conname) into v_n, v_nombre
    from pg_constraint
   where conrelid = 'public.servicios'::regclass and contype = 'c'
     and pg_get_constraintdef(oid) like '%[A-Z]{2}:[A-Z]{2}:%';
  if v_n <> 1 then
    raise exception 'CHECK_CODIGO_SERVICIO_NO_ENCONTRADO' using errcode = 'P0001',
      detail = format('Se esperaba un check del formato viejo en servicios y hay %s.', v_n);
  end if;
  execute format('alter table public.servicios drop constraint %I', v_nombre);
end;
$$;

alter table public.servicios add constraint servicios_codigo_formato
  check (codigo ~ '^[A-Z]{2}:[A-Z][A-Za-z]{1,2}:(LA|LI|HW)$');
alter table public.servicios add column subservicio text
  generated always as (split_part(codigo, ':', 2)) stored;
create unique index servicios_codigo_ci on public.servicios (upper(codigo));

-- 2.1 Subservicios del CSV (maestro interno nuevo: el CSV manda)
insert into public.subservicios (linea, codigo, nombre)
select distinct split_part(c.codigo, ':', 1), split_part(c.codigo, ':', 2), c.subcategoria
  from _c016_servicios c
on conflict (linea, codigo) do update set nombre = excluded.nombre;

-- 2.2 DC-1 (B): IN:NU:LA e IN:NU:LI (D29) se sustituyen por IN:NSu:*. Sin uso se borran; con uso quedan inactivos.
do $$
declare
  v_cod  text;
  v_fk   record;
  v_n    bigint;
  v_uso  bigint;
  v_antes jsonb;
begin
  foreach v_cod in array array['IN:NU:LA', 'IN:NU:LI'] loop
    continue when not exists (select 1 from public.servicios s where s.codigo = v_cod);
    v_uso := 0;
    -- Cualquier tabla que referencie servicios, salvo el alias (que cae en cascada).
    for v_fk in
      select c.conrelid::regclass::text as tabla, a.attname::text as columna
        from pg_constraint c
        join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
       where c.contype = 'f' and c.confrelid = 'public.servicios'::regclass
         and c.conrelid <> 'public.servicio_alias'::regclass
    loop
      execute format('select count(*) from %s where %I = $1', v_fk.tabla, v_fk.columna) into v_n using v_cod;
      v_uso := v_uso + v_n;
    end loop;

    if v_uso = 0 then
      select to_jsonb(s) || jsonb_build_object('alias',
               coalesce((select jsonb_agg(a.alias) from public.servicio_alias a where a.servicio_codigo = s.codigo), '[]'::jsonb))
        into v_antes from public.servicios s where s.codigo = v_cod;
      insert into interno.catalogo_016_cambios (tabla, clave, accion, antes) values ('servicios', v_cod, 'borrado', v_antes);
      delete from public.servicios where codigo = v_cod;
    else
      insert into interno.catalogo_016_cambios (tabla, clave, accion, antes)
        select 'servicios', s.codigo, 'inactivado', jsonb_build_object('activo', s.activo, 'notas', s.notas)
          from public.servicios s where s.codigo = v_cod;
      update public.servicios
         set activo = false,
             notas = coalesce(notas || ' · ', '') || 'Reemplazado por ' || replace(v_cod, 'IN:NU:', 'IN:NSu:') || ' (016)'
       where codigo = v_cod;
    end if;
  end loop;
end;
$$;

-- 2.3 Subservicios de los servicios existentes que no están en el CSV (p. ej. IN/NU histórico, MI/ST)
insert into public.subservicios (linea, codigo, nombre)
select distinct s.linea, s.subservicio,
       case when s.linea = 'IN' and s.subservicio = 'NU' then 'Network Support (código histórico)'
            else 'Subservicio ' || s.subservicio end
  from public.servicios s
on conflict (linea, codigo) do nothing;

alter table public.servicios add constraint servicios_subservicio_fk
  foreign key (linea, subservicio) references public.subservicios (linea, codigo);

-- 2.4 Servicios del CSV (DC-5: los que ya existen conservan su nombre)
with nuevos as (
  insert into public.servicios (codigo, nombre, unidad, notas)
  select c.codigo,
         c.subcategoria || ' · ' || case c.tipo when 'Labor' then 'Mano de obra' when 'License' then 'Licencias' else 'Hardware' end,
         case c.tipo when 'Labor' then 'Hora' when 'License' then 'Licencia' else 'Unidad' end,
         'Catálogo 016'
    from _c016_servicios c
  on conflict (codigo) do nothing
  returning codigo
)
insert into interno.catalogo_016_cambios (tabla, clave, accion) select 'servicios', codigo, 'alta' from nuevos;

-- 2.5 DC-3: los servicios que no están en el CSV se inactivan (no se borran)
with inactivados as (
  update public.servicios s set activo = false
   where s.activo and not exists (select 1 from _c016_servicios c where c.codigo = s.codigo)
  returning s.codigo
)
insert into interno.catalogo_016_cambios (tabla, clave, accion, antes)
  select 'servicios', codigo, 'inactivado', jsonb_build_object('activo', true) from inactivados;

-- -----------------------------------------------------------------------------
-- 3. Gastos: niveles 1, 2 y 3
-- -----------------------------------------------------------------------------
create table public.gasto_categorias (
  codigo      text primary key check (codigo ~ '^[A-Z][A-Z0-9]{2}$'),
  nombre      text not null check (length(btrim(nombre)) > 0),
  nombre_norm text generated always as (interno.normalizar(nombre)) stored,
  activo      boolean not null default true,
  constraint gasto_categorias_nombre_unico unique (nombre_norm)
);
create table public.gasto_subcategorias (
  codigo      text primary key check (codigo ~ '^(SUB[0-9]{3,}|L[0-9]{3,})$'),
  nombre      text not null check (length(btrim(nombre)) > 0),
  nombre_norm text generated always as (interno.normalizar(nombre)) stored,
  activo      boolean not null default true,
  constraint gasto_subcategorias_nombre_unico unique (nombre_norm)
);
create table public.gasto_conceptos (
  codigo text primary key check (codigo ~ '^C[0-9]{3,}$'),
  nombre text not null check (length(btrim(nombre)) > 0),
  activo boolean not null default true
);

alter table public.categorias_gasto
  add column categoria_codigo    text references public.gasto_categorias (codigo),
  add column subcategoria_codigo text references public.gasto_subcategorias (codigo);

create table public.categoria_gasto_conceptos (
  categoria_gasto_id bigint  not null references public.categorias_gasto (id) on delete cascade,
  concepto_codigo    text    not null references public.gasto_conceptos (codigo),
  activo             boolean not null default true,
  primary key (categoria_gasto_id, concepto_codigo)
);

-- 3.1 Niveles del CSV
insert into public.gasto_categorias (codigo, nombre)
select distinct e.cat_id, e.categoria from _c016_egresos e;
insert into public.gasto_subcategorias (codigo, nombre)
select distinct e.sub_id, e.subcategoria from _c016_egresos e;
insert into public.gasto_conceptos (codigo, nombre)
select distinct e.concepto_id, e.concepto from _c016_egresos e;

-- 3.2 Reconciliación de lo existente: lo que no está en el CSV entra con código legado (L01…, L001…)
insert into public.gasto_categorias (codigo, nombre)
select 'L' || lpad(row_number() over (order by x.n)::text, 2, '0'), x.nombre
  from (select distinct on (interno.normalizar(cg.categoria)) cg.categoria as nombre, interno.normalizar(cg.categoria) as n
          from public.categorias_gasto cg
         where not exists (select 1 from public.gasto_categorias g where g.nombre_norm = interno.normalizar(cg.categoria))
         order by interno.normalizar(cg.categoria), cg.id) x;
insert into public.gasto_subcategorias (codigo, nombre)
select 'L' || lpad(row_number() over (order by x.n)::text, 3, '0'), x.nombre
  from (select distinct on (interno.normalizar(cg.subcategoria)) cg.subcategoria as nombre, interno.normalizar(cg.subcategoria) as n
          from public.categorias_gasto cg
         where not exists (select 1 from public.gasto_subcategorias g where g.nombre_norm = interno.normalizar(cg.subcategoria))
         order by interno.normalizar(cg.subcategoria), cg.id) x;

-- Textos originales, para la bajada (los textos pasan a ser copia del nombre del maestro).
insert into interno.catalogo_016_cambios (tabla, clave, accion, antes)
select 'categorias_gasto', cg.id::text, 'actualizado', jsonb_build_object('categoria', cg.categoria, 'subcategoria', cg.subcategoria)
  from public.categorias_gasto cg;

update public.categorias_gasto cg
   set categoria_codigo = gc.codigo, categoria = gc.nombre,
       subcategoria_codigo = gs.codigo, subcategoria = gs.nombre
  from public.gasto_categorias gc, public.gasto_subcategorias gs
 where gc.nombre_norm = interno.normalizar(cg.categoria)
   and gs.nombre_norm = interno.normalizar(cg.subcategoria);

alter table public.categorias_gasto
  alter column categoria_codigo set not null,
  alter column subcategoria_codigo set not null;

-- La unicidad pasa de la subcategoría a la combinación (el nombre del unique no se asume).
do $$
declare
  v_n      integer;
  v_nombre text;
begin
  select count(*), min(c.conname) into v_n, v_nombre
    from pg_constraint c
   where c.conrelid = 'public.categorias_gasto'::regclass and c.contype = 'u'
     and (select array_agg(a.attname::text order by a.attname::text) from pg_attribute a
           where a.attrelid = c.conrelid and a.attnum = any (c.conkey)) = array['subcategoria'];
  if v_n <> 1 then
    raise exception 'UNIQUE_SUBCATEGORIA_NO_ENCONTRADO' using errcode = 'P0001',
      detail = format('Se esperaba un unique(subcategoria) en categorias_gasto y hay %s.', v_n);
  end if;
  execute format('alter table public.categorias_gasto drop constraint %I', v_nombre);
end;
$$;
alter table public.categorias_gasto add constraint categorias_gasto_combinacion_unica
  unique (categoria_codigo, subcategoria_codigo);

-- 3.3 Combinaciones del CSV; DC-2 da naturaleza y grupo a las nuevas (las existentes no se pisan)
with nuevas as (
  insert into public.categorias_gasto (categoria, subcategoria, naturaleza, grupo, categoria_codigo, subcategoria_codigo)
  select p.categoria, p.subcategoria,
         case when p.cat_id in ('GPR', 'PAT') then 'directo'
              when p.cat_id in ('GFN', 'GPE', 'PAO', 'TAX') then 'no_operativo'
              else 'general' end,
         case when p.cat_id = 'PAT' then 'tecnicos_subcontratistas'
              when p.cat_id = 'GPR' then
                case when p.sub_id in ('SUB020', 'SUB023') then 'hardware_materiales'
                     when p.sub_id in ('SUB006', 'SUB021') then 'licencias'
                     when p.sub_id = 'SUB022' then 'tecnicos_subcontratistas'
                     else 'otros_directos' end
         end,
         p.cat_id, p.sub_id
    from (select distinct e.cat_id, e.categoria, e.sub_id, e.subcategoria from _c016_egresos e) p
  on conflict on constraint categorias_gasto_combinacion_unica do nothing
  returning id
)
insert into interno.catalogo_016_cambios (tabla, clave, accion) select 'categorias_gasto', id::text, 'alta' from nuevas;

-- 3.4 Conceptos de cada combinación
insert into public.categoria_gasto_conceptos (categoria_gasto_id, concepto_codigo)
select distinct cg.id, e.concepto_id
  from _c016_egresos e
  join public.categorias_gasto cg on cg.categoria_codigo = e.cat_id and cg.subcategoria_codigo = e.sub_id
on conflict do nothing;

-- 3.5 DC-3: las combinaciones que no están en el CSV se inactivan (sus egresos quedan intactos)
with inactivadas as (
  update public.categorias_gasto cg set activo = false
   where cg.activo and not exists (select 1 from _c016_egresos e where e.cat_id = cg.categoria_codigo and e.sub_id = cg.subcategoria_codigo)
  returning cg.id
)
insert into interno.catalogo_016_cambios (tabla, clave, accion, antes)
  select 'categorias_gasto', id::text, 'inactivado', jsonb_build_object('activo', true) from inactivadas;

-- 3.6 egresos.concepto_codigo (opcional); la FK compuesta no valida si el concepto es nulo (MATCH SIMPLE)
alter table public.egresos add column concepto_codigo text;
alter table public.egresos add constraint egresos_concepto_fk
  foreign key (subcategoria_id, concepto_codigo)
  references public.categoria_gasto_conceptos (categoria_gasto_id, concepto_codigo);
create index egresos_concepto_idx on public.egresos (concepto_codigo) where concepto_codigo is not null;
grant select (concepto_codigo) on public.egresos to authenticated;

-- 3.7 Los textos de categorias_gasto son copia del nombre del maestro
create function interno.sincronizar_categoria_gasto() returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  -- Compatibilidad con un front viejo que envía solo los textos: se resuelven los códigos por nombre.
  if new.categoria_codigo is null then
    select g.codigo into new.categoria_codigo from public.gasto_categorias g
     where g.nombre_norm = interno.normalizar(new.categoria);
    if new.categoria_codigo is null then
      raise exception 'CATEGORIA_NO_EXISTE' using errcode = 'P0001', detail = coalesce(new.categoria, '');
    end if;
  end if;
  if new.subcategoria_codigo is null then
    select g.codigo into new.subcategoria_codigo from public.gasto_subcategorias g
     where g.nombre_norm = interno.normalizar(new.subcategoria);
    if new.subcategoria_codigo is null then
      raise exception 'SUBCATEGORIA_MAESTRO_NO_EXISTE' using errcode = 'P0001', detail = coalesce(new.subcategoria, '');
    end if;
  end if;
  select g.nombre into new.categoria from public.gasto_categorias g where g.codigo = new.categoria_codigo;
  select g.nombre into new.subcategoria from public.gasto_subcategorias g where g.codigo = new.subcategoria_codigo;
  return new;
end;
$$;
create trigger categorias_gasto_sincronizar before insert or update on public.categorias_gasto
  for each row execute function interno.sincronizar_categoria_gasto();

-- Renombrar una categoría o subcategoría del maestro actualiza el texto de todas sus combinaciones.
create function interno.propagar_nombre_nivel_gasto() returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.nombre is not distinct from old.nombre then
    return new;
  end if;
  if tg_table_name = 'gasto_categorias' then
    update public.categorias_gasto set categoria = new.nombre where categoria_codigo = new.codigo;
  else
    update public.categorias_gasto set subcategoria = new.nombre where subcategoria_codigo = new.codigo;
  end if;
  return new;
end;
$$;
create trigger gasto_categorias_propagar after update of nombre on public.gasto_categorias
  for each row execute function interno.propagar_nombre_nivel_gasto();
create trigger gasto_subcategorias_propagar after update of nombre on public.gasto_subcategorias
  for each row execute function interno.propagar_nombre_nivel_gasto();
revoke all on function interno.sincronizar_categoria_gasto(), interno.propagar_nombre_nivel_gasto()
  from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. RLS, grants y bitácora de las tablas nuevas (escritura solo admin, como en la X9)
-- -----------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['subservicios', 'gasto_categorias', 'gasto_subcategorias', 'gasto_conceptos', 'categoria_gasto_conceptos']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (interno.usuario_activo())', t || '_leer', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (interno.tiene_rol(''admin''))', t || '_crear', t);
    execute format('create policy %I on public.%I for update to authenticated using (interno.tiene_rol(''admin'')) with check (interno.tiene_rol(''admin''))', t || '_modificar', t);
  end loop;
end;
$$;
create policy categoria_gasto_conceptos_eliminar on public.categoria_gasto_conceptos for delete to authenticated
  using (interno.tiene_rol('admin'));

revoke all on public.subservicios, public.gasto_categorias, public.gasto_subcategorias, public.gasto_conceptos,
              public.categoria_gasto_conceptos from anon, authenticated;
grant select on public.subservicios, public.gasto_categorias, public.gasto_subcategorias, public.gasto_conceptos,
                public.categoria_gasto_conceptos to authenticated;
-- Sin delete en los maestros (se desactivan, D43); el código y la jerarquía no se editan.
grant insert (linea, codigo, nombre), update (nombre, activo) on public.subservicios to authenticated;
grant insert (codigo, nombre), update (nombre, activo) on public.gasto_categorias to authenticated;
grant insert (codigo, nombre), update (nombre, activo) on public.gasto_subcategorias to authenticated;
grant insert (codigo, nombre), update (nombre, activo) on public.gasto_conceptos to authenticated;
-- La combinación concepto-subcategoría sí se puede quitar si ningún egreso la usa (la FK de egresos lo impide).
grant insert (categoria_gasto_id, concepto_codigo), update (activo), delete on public.categoria_gasto_conceptos to authenticated;

-- Bitácora: se crea después de la carga para no registrar cientos de altas una por una (queda la entrada resumen).
create trigger subservicios_bitacora after insert or update or delete on public.subservicios
  for each row execute function interno.bitacora_maestro('subservicio', 'codigo');
create trigger gasto_categorias_bitacora after insert or update or delete on public.gasto_categorias
  for each row execute function interno.bitacora_maestro('categoría de gasto', 'codigo');
create trigger gasto_subcategorias_bitacora after insert or update or delete on public.gasto_subcategorias
  for each row execute function interno.bitacora_maestro('subcategoría de gasto', 'codigo');
create trigger gasto_conceptos_bitacora after insert or update or delete on public.gasto_conceptos
  for each row execute function interno.bitacora_maestro('concepto', 'codigo');
create trigger categoria_gasto_conceptos_bitacora after insert or update or delete on public.categoria_gasto_conceptos
  for each row execute function interno.bitacora_maestro('concepto de subcategoría', 'concepto_codigo');

-- -----------------------------------------------------------------------------
-- 5. registrar_egreso con concepto opcional (texto de la 014 + concepto_codigo; mismos grants)
-- -----------------------------------------------------------------------------
create or replace function public.registrar_egreso(
  p_datos jsonb,
  p_vinculo jsonb,
  p_advertencias text[] default '{}'
) returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare
  v_fecha       date;
  v_prov_id     bigint;
  v_proveedor   public.proveedores;
  v_monto_leido numeric;
  v_devolucion  boolean := coalesce(p_datos ->> 'devolucion', 'false') = 'true';
  v_monto       numeric;
  v_sub_id      bigint;
  v_cat         public.categorias_gasto;
  v_concepto    text := nullif(btrim(coalesce(p_datos ->> 'concepto_codigo', '')), '');
  v_cc          public.categoria_gasto_conceptos;
  v_categoria   text := nullif(btrim(coalesce(p_datos ->> 'categoria', '')), '');
  v_vinculo     record;
  v_umbral      numeric;
  v_estado      text;
  v_id          bigint;
  v_codigo      text;
  v_advert      text[];
  v_vinculo_txt text;
begin
  if not interno.tiene_algun_rol(array['finanzas', 'admin']) then
    raise exception 'SIN_PERMISO' using errcode = 'P0001';
  end if;

  -- 1. Fecha
  v_fecha := interno.a_fecha(p_datos ->> 'fecha');
  if v_fecha is null then
    raise exception 'FECHA_INVALIDA' using errcode = 'P0001';
  end if;
  if v_fecha < interno.fecha_inicio_sistema() then
    raise exception 'FECHA_ANTERIOR_A_SISTEMA' using errcode = 'P0001',
      detail = to_char(interno.fecha_inicio_sistema(), 'YYYY-MM');
  end if;
  if interno.mes_cerrado(v_fecha) then
    raise exception 'MES_CERRADO' using errcode = 'P0001',
      detail = format('egresos: el mes %s está cerrado.', to_char(v_fecha, 'YYYY-MM'));
  end if;
  if v_fecha > interno.hoy() then
    raise exception 'FECHA_FUTURA' using errcode = 'P0001';
  end if;

  -- 2. Proveedor
  v_prov_id := interno.a_id(p_datos ->> 'proveedor_id');
  if v_prov_id is null then
    raise exception 'PROVEEDOR_REQUERIDO' using errcode = 'P0001';
  end if;
  select * into v_proveedor from public.proveedores pv where pv.id = v_prov_id;
  if not found then
    raise exception 'PROVEEDOR_NO_EXISTE' using errcode = 'P0001';
  end if;
  if not v_proveedor.activo then
    raise exception 'PROVEEDOR_INACTIVO' using errcode = 'P0001';
  end if;

  -- 3. Monto
  v_monto_leido := round(interno.a_numero(p_datos ->> 'monto'), 2);
  if v_monto_leido is null or v_monto_leido = 0 or abs(v_monto_leido) >= 10000000000 then
    raise exception 'MONTO_INVALIDO' using errcode = 'P0001';
  end if;
  if v_monto_leido < 0 and not v_devolucion then
    raise exception 'MONTO_NEGATIVO_SIN_DEVOLUCION' using errcode = 'P0001';
  end if;
  v_monto := case when v_devolucion then -abs(v_monto_leido) else v_monto_leido end;

  -- 4. Subcategoría
  v_sub_id := interno.a_id(p_datos ->> 'subcategoria_id');
  select * into v_cat from public.categorias_gasto cg where cg.id = v_sub_id;
  if not found then
    raise exception 'SUBCATEGORIA_NO_EXISTE' using errcode = 'P0001';
  end if;
  if not v_cat.activo then
    raise exception 'SUBCATEGORIA_INACTIVA' using errcode = 'P0001';
  end if;
  if v_categoria is not null and v_categoria <> v_cat.categoria then
    raise exception 'SUBCATEGORIA_OTRA_CATEGORIA' using errcode = 'P0001',
      detail = v_cat.subcategoria || '|' || v_categoria;
  end if;

  -- 4b. Concepto (opcional, DC-4): debe ser uno activo de la combinación categoría-subcategoría elegida
  if v_concepto is not null then
    select * into v_cc from public.categoria_gasto_conceptos cc
     where cc.categoria_gasto_id = v_cat.id and cc.concepto_codigo = v_concepto;
    if not found then
      raise exception 'CONCEPTO_NO_VALIDO' using errcode = 'P0001', detail = v_concepto;
    end if;
    if not v_cc.activo or not exists (select 1 from public.gasto_conceptos gc where gc.codigo = v_concepto and gc.activo) then
      raise exception 'CONCEPTO_INACTIVO' using errcode = 'P0001', detail = v_concepto;
    end if;
  end if;

  -- 5. Vínculo (solo los costos directos se vinculan)
  select * into v_vinculo from interno.leer_vinculo_egreso(p_vinculo, v_cat.naturaleza = 'directo');

  select pa.umbral into v_umbral from public.parametros pa where pa.id = 1;
  v_estado := case when abs(v_monto) >= v_umbral then 'pendiente' else 'aprobado' end;

  -- D-2: egresos.proveedor guarda el nombre del maestro al momento de registrar (texto original congelado).
  insert into public.egresos (fecha, proveedor, proveedor_id, descripcion, monto, devolucion, subcategoria_id,
                              cliente_id, contrato_id, proyecto_id, concepto_codigo,
                              estado, origen, registrado_por, aprobado_en)
  values (v_fecha, v_proveedor.nombre, v_proveedor.id, nullif(btrim(coalesce(p_datos ->> 'descripcion', '')), ''), v_monto,
          v_devolucion, v_cat.id,
          v_vinculo.o_cliente_id, v_vinculo.o_contrato_id, v_vinculo.o_proyecto_id, v_concepto,
          v_estado, 'sistema', auth.uid(),
          case when v_estado = 'aprobado' then now() end)
  returning id, codigo into v_id, v_codigo;

  v_vinculo_txt := interno.texto_vinculo_egreso(v_vinculo.o_contrato_id, v_vinculo.o_proyecto_id);
  select coalesce(array_agg(btrim(x)), '{}') into v_advert
    from unnest(coalesce(p_advertencias, '{}')) x where btrim(x) <> '';
  perform interno.registrar(
    'Registrar egreso', 'egresos', v_codigo,
    v_proveedor.nombre || ' ' || interno.monto_texto(v_monto)
      || case when v_estado = 'aprobado' then ' · aprobado' else ' · pendiente de aprobación' end
      || case when cardinality(v_advert) > 0 then ' · advertencias revisadas' else '' end,
    jsonb_build_object('id', v_id, 'codigo', v_codigo, 'monto', v_monto, 'estado', v_estado,
                       'vinculo', v_vinculo_txt, 'advertencias', to_jsonb(v_advert),
                       'proveedor_codigo', v_proveedor.codigo, 'concepto_codigo', v_concepto));

  return v_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Vistas: columnas nuevas al final (create or replace conserva los grants)
-- -----------------------------------------------------------------------------
create or replace view public.v_categorias with (security_invoker = true) as
select cg.id, cg.categoria, cg.subcategoria, cg.naturaleza, cg.grupo, cg.activo,
       count(e.id)::integer as registros,
       coalesce(sum(e.monto) filter (where e.estado = 'aprobado'), 0) as monto_aprobado,
       (count(e.id) filter (where e.estado = 'aprobado' and e.naturaleza_cierre is null))::integer as abiertos_n,
       coalesce(sum(e.monto) filter (where e.estado = 'aprobado' and e.naturaleza_cierre is null), 0) as abiertos_monto,
       (count(e.id) filter (where e.estado = 'aprobado' and e.naturaleza_cierre is null
                              and (e.contrato_id is not null or e.proyecto_id is not null)))::integer as abiertos_vinculados,
       cg.categoria_codigo, cg.subcategoria_codigo,
       (select count(*) from public.categoria_gasto_conceptos cc
          join public.gasto_conceptos gc on gc.codigo = cc.concepto_codigo
         where cc.categoria_gasto_id = cg.id and cc.activo and gc.activo)::integer as conceptos_n
from public.categorias_gasto cg
left join public.egresos e on e.subcategoria_id = cg.id
group by cg.id;


create or replace view public.v_egresos_listado with (security_invoker = true) as
select v.id, v.codigo, v.fecha, v.mes, pv.nombre as proveedor, v.descripcion, v.monto, v.devolucion,
       v.subcategoria_id, v.categoria, v.subcategoria, v.naturaleza, v.grupo,
       v.estado, v.motivo_rechazo, v.origen, v.lote_id, v.registrado_por, v.aprobado_por, v.aprobado_en,
       v.creado_en, v.metodo_pago, v.qbo_ref, v.qbo_clase, v.qbo_aprobacion, v.cliente_origen,
       v.observacion, v.directo_sin_vinculo,
       -- Vínculo a una referencia
       v.cliente_id, v.contrato_id, v.proyecto_id,
       k.codigo as contrato_codigo, p.codigo as proyecto_codigo,
       -- Derivados
       coalesce(k.codigo, p.codigo) as vinculo,
       coalesce(k.codigo, p.codigo) as referencia,
       case when v.contrato_id is not null then 'recurrente'
            when v.proyecto_id is not null then 'proyecto' end as segmento,
       ce.id as cliente_efectivo_id,
       ce.nombre as cliente_efectivo_nombre,
       l.codigo as lote_codigo,
       pr.nombre as registrado_por_nombre,
       pa.nombre as aprobado_por_nombre,
       coalesce(pe.estado = 'cerrado', false) as mes_cerrado,
       -- HU-06.4: el proveedor del maestro
       eg.proveedor_id,
       pv.codigo as proveedor_codigo,
       pv.activo as proveedor_activo,
       v.proveedor as proveedor_original,
       -- Anulación (011)
       eg.motivo_anulacion,
       eg.anulado_en,
       eg.anulado_por,
       pan.nombre as anulado_por_nombre,
       -- Migración 016: concepto (nivel 3, opcional)
       eg.concepto_codigo,
       gcn.nombre as concepto
from public.v_egresos v
join public.egresos eg on eg.id = v.id
join public.proveedores pv on pv.id = eg.proveedor_id
left join public.contratos k on k.id = v.contrato_id
left join public.proyectos p on p.id = v.proyecto_id
left join public.clientes ce on ce.id = v.cliente_id
left join public.lotes l on l.id = v.lote_id
left join public.perfiles pr on pr.id = v.registrado_por
left join public.perfiles pa on pa.id = v.aprobado_por
left join public.perfiles pan on pan.id = eg.anulado_por
left join public.periodos pe on pe.mes = v.mes
left join public.gasto_conceptos gcn on gcn.codigo = eg.concepto_codigo;


-- -----------------------------------------------------------------------------
-- 7. Bitácora de la migración
-- -----------------------------------------------------------------------------
do $$
declare
  v_inactivos jsonb;
begin
  select coalesce(jsonb_agg(c.tabla || ':' || c.clave order by c.tabla, c.clave), '[]'::jsonb) into v_inactivos
    from interno.catalogo_016_cambios c where c.accion = 'inactivado';
  raise notice 'Catálogo 016: inactivados (fuera de los CSV) %', v_inactivos;
  perform interno.registrar('Cargar catálogos de tres niveles', 'migracion', '016',
    format('Servicios: %s altas, %s inactivados, %s borrados · Gastos: %s combinaciones nuevas, %s inactivadas',
           (select count(*) from interno.catalogo_016_cambios where tabla = 'servicios' and accion = 'alta'),
           (select count(*) from interno.catalogo_016_cambios where tabla = 'servicios' and accion = 'inactivado'),
           (select count(*) from interno.catalogo_016_cambios where tabla = 'servicios' and accion = 'borrado'),
           (select count(*) from interno.catalogo_016_cambios where tabla = 'categorias_gasto' and accion = 'alta'),
           (select count(*) from interno.catalogo_016_cambios where tabla = 'categorias_gasto' and accion = 'inactivado')),
    jsonb_build_object(
      'servicios_alta', (select count(*) from interno.catalogo_016_cambios where tabla = 'servicios' and accion = 'alta'),
      'servicios_inactivados', (select count(*) from interno.catalogo_016_cambios where tabla = 'servicios' and accion = 'inactivado'),
      'servicios_borrados', (select count(*) from interno.catalogo_016_cambios where tabla = 'servicios' and accion = 'borrado'),
      'subservicios', (select count(*) from public.subservicios),
      'combinaciones_alta', (select count(*) from interno.catalogo_016_cambios where tabla = 'categorias_gasto' and accion = 'alta'),
      'combinaciones_inactivadas', (select count(*) from interno.catalogo_016_cambios where tabla = 'categorias_gasto' and accion = 'inactivado'),
      'categorias', (select count(*) from public.gasto_categorias),
      'subcategorias', (select count(*) from public.gasto_subcategorias),
      'conceptos', (select count(*) from public.gasto_conceptos),
      'conceptos_por_combinacion', (select count(*) from public.categoria_gasto_conceptos),
      'inactivados', v_inactivos));
end;
$$;

commit;
