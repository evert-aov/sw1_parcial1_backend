-- Migración aditiva para persistir puntos intermedios (waypoints) personalizados
-- en conexiones ortogonales de diagramas UML.

ALTER TABLE public.uml_connections
  ADD COLUMN IF NOT EXISTS waypoints JSONB DEFAULT NULL;
