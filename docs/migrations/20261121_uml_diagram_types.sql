ALTER TABLE public.uml_nodes ADD COLUMN IF NOT EXISTS element_properties JSONB;
ALTER TABLE public.uml_connections ADD COLUMN IF NOT EXISTS timing JSONB;
