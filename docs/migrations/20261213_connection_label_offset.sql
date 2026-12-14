-- Migracion: desplazamiento persistente de etiquetas principales (label_offset) en conexiones y transiciones UML
ALTER TABLE public.uml_connections
  ADD COLUMN IF NOT EXISTS label_offset JSONB;
