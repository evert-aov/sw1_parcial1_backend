-- ==============================================================================
-- SISTEMA DE MODELADO Y GENERACIÓN DE CÓDIGO FULLSTACK (UML STUDIO)
-- BASE DE DATOS: PostgreSQL (Compatible con v14+)
-- ESQUEMA DDL COMPLETO DE ENTIDADES (10 TABLAS)
-- ==============================================================================

-- 1. EXTENSIÓN PARA GENERACIÓN DE IDENTIFICADORES UUID
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 2. TIPOS PERSONALIZADOS (ENUMS)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'project_members_role_enum') THEN
        CREATE TYPE public.project_members_role_enum AS ENUM ('OWNER', 'EDITOR', 'VIEWER');
    END IF;
END$$;

-- ==============================================================================
-- TABLA: users (CU-01: Gestión de Autenticación y Sesión de Usuario)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.users (
    id UUID DEFAULT public.uuid_generate_v4() PRIMARY KEY,
    full_name VARCHAR(100) NOT NULL,
    email VARCHAR(150) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    is_active BOOLEAN DEFAULT TRUE NOT NULL,
    created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT NOW() NOT NULL
);

-- ==============================================================================
-- TABLA: projects (CU-02: Gestión de Proyectos)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.projects (
    id UUID DEFAULT public.uuid_generate_v4() PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    description TEXT,
    base_package VARCHAR(150) DEFAULT 'com.example.app' NOT NULL,
    java_version INTEGER DEFAULT 21 NOT NULL,
    spring_boot_version VARCHAR(20) DEFAULT '3.3.0' NOT NULL,
    created_by UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT NOW() NOT NULL
);

-- ==============================================================================
-- TABLA: project_members (CU-03: Gestión de Miembros y Roles)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.project_members (
    id UUID DEFAULT public.uuid_generate_v4() PRIMARY KEY,
    project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    role public.project_members_role_enum DEFAULT 'EDITOR' NOT NULL,
    joined_at TIMESTAMP WITHOUT TIME ZONE DEFAULT NOW() NOT NULL,
    CONSTRAINT uq_project_members_project_user UNIQUE (project_id, user_id)
);

-- ==============================================================================
-- TABLA: diagrams (CU-04 / CU-07 / CU-08: Diagramas UML y Generación de Código)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.diagrams (
    id UUID DEFAULT public.uuid_generate_v4() PRIMARY KEY,
    project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
    name VARCHAR(150) DEFAULT 'UML Class Diagram' NOT NULL,
    type VARCHAR(30) DEFAULT 'class' NOT NULL,
    version VARCHAR(20) DEFAULT '1.0.0' NOT NULL,
    default_line_style VARCHAR(30) DEFAULT 'segment' NOT NULL,
    yjs_binary_state BYTEA,
    updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT NOW() NOT NULL,
    created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT NOW() NOT NULL
);

-- ==============================================================================
-- TABLA: collaboration_sessions (CU-05: Presencia y Colaboración en Tiempo Real)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.collaboration_sessions (
    id UUID DEFAULT public.uuid_generate_v4() PRIMARY KEY,
    diagram_id UUID NOT NULL REFERENCES public.diagrams(id) ON DELETE CASCADE,
    room_code VARCHAR(50) NOT NULL UNIQUE,
    is_active BOOLEAN DEFAULT TRUE NOT NULL,
    started_at TIMESTAMP WITHOUT TIME ZONE DEFAULT NOW() NOT NULL
);

-- ==============================================================================
-- TABLA: session_participants (CU-05: Cursores y Presencia de Participantes)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.session_participants (
    id UUID DEFAULT public.uuid_generate_v4() PRIMARY KEY,
    session_id UUID NOT NULL REFERENCES public.collaboration_sessions(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    cursor_color VARCHAR(20) DEFAULT '#007ACC' NOT NULL,
    is_connected BOOLEAN DEFAULT TRUE NOT NULL,
    last_seen_at TIMESTAMP WITHOUT TIME ZONE DEFAULT NOW() NOT NULL,
    CONSTRAINT uq_session_participants_session_user UNIQUE (session_id, user_id)
);

-- ==============================================================================
-- TABLA: uml_nodes (CU-04: Clases UML y Nodos de Lienzo)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.uml_nodes (
    id VARCHAR(100) PRIMARY KEY,
    diagram_id UUID NOT NULL REFERENCES public.diagrams(id) ON DELETE CASCADE,
    name VARCHAR(150) DEFAULT 'ClassName' NOT NULL,
    position_x DOUBLE PRECISION DEFAULT 0 NOT NULL,
    position_y DOUBLE PRECISION DEFAULT 0 NOT NULL,
    width INTEGER DEFAULT 220 NOT NULL,
    height INTEGER,
    color VARCHAR(50) DEFAULT '#FFFDDD',
    is_anchor BOOLEAN DEFAULT FALSE NOT NULL,
    assoc_main_conn_id VARCHAR(100),
    node_type VARCHAR(30) DEFAULT 'class' NOT NULL,
    stereotype VARCHAR(50) DEFAULT NULL,
    activations JSONB DEFAULT '[]' NOT NULL
);

-- ==============================================================================
-- TABLA: uml_attributes (CU-04: Atributos de Clases UML)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.uml_attributes (
    id UUID DEFAULT public.uuid_generate_v4() PRIMARY KEY,
    node_id VARCHAR(100) NOT NULL REFERENCES public.uml_nodes(id) ON DELETE CASCADE,
    name VARCHAR(150) NOT NULL,
    type VARCHAR(100) DEFAULT 'String' NOT NULL,
    order_index INTEGER DEFAULT 0 NOT NULL,
    nullable BOOLEAN DEFAULT TRUE NOT NULL,
    is_unique BOOLEAN DEFAULT FALSE NOT NULL,
    length INTEGER DEFAULT 255,
    default_value VARCHAR(255) DEFAULT NULL
);

-- ==============================================================================
-- TABLA: uml_methods (CU-04: Métodos y Operaciones de Clases UML)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.uml_methods (
    id UUID DEFAULT public.uuid_generate_v4() PRIMARY KEY,
    node_id VARCHAR(100) NOT NULL REFERENCES public.uml_nodes(id) ON DELETE CASCADE,
    name VARCHAR(150) NOT NULL,
    parameters VARCHAR(255) DEFAULT '' NOT NULL,
    return_type VARCHAR(100) DEFAULT 'void' NOT NULL,
    order_index INTEGER DEFAULT 0 NOT NULL
);

-- ==============================================================================
-- TABLA: uml_connections (CU-04: Relaciones de Asociación, Herencia, etc.)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.uml_connections (
    id VARCHAR(100) PRIMARY KEY,
    diagram_id UUID NOT NULL REFERENCES public.diagrams(id) ON DELETE CASCADE,
    source_node_id VARCHAR(100) NOT NULL REFERENCES public.uml_nodes(id) ON DELETE CASCADE,
    target_node_id VARCHAR(100) NOT NULL REFERENCES public.uml_nodes(id) ON DELETE CASCADE,
    source_id VARCHAR(120) NOT NULL,
    target_id VARCHAR(120) NOT NULL,
    type VARCHAR(50) NOT NULL,
    line_style VARCHAR(30) DEFAULT 'segment' NOT NULL,
    name VARCHAR(100),
    source_multiplicity VARCHAR(20) DEFAULT '1' NOT NULL,
    target_multiplicity VARCHAR(20) DEFAULT '0..*' NOT NULL,
    assoc_anchor_node_id VARCHAR(100),
    messages JSONB DEFAULT '[]' NOT NULL
);

-- ==============================================================================
-- ÍNDICES DE RENDIMIENTO (Performance Indexes)
-- ==============================================================================
CREATE INDEX IF NOT EXISTS idx_projects_created_by ON public.projects(created_by);
CREATE INDEX IF NOT EXISTS idx_project_members_user_id ON public.project_members(user_id);
CREATE INDEX IF NOT EXISTS idx_diagrams_project_id ON public.diagrams(project_id);
ALTER TABLE public.uml_nodes ADD COLUMN IF NOT EXISTS element_properties JSONB;
ALTER TABLE public.uml_connections ADD COLUMN IF NOT EXISTS timing JSONB;
ALTER TABLE public.uml_nodes ADD COLUMN IF NOT EXISTS extension_points JSONB;
ALTER TABLE public.uml_connections ADD COLUMN IF NOT EXISTS source_qualifiers JSONB;
ALTER TABLE public.uml_connections ADD COLUMN IF NOT EXISTS target_qualifiers JSONB;
ALTER TABLE public.uml_connections ADD COLUMN IF NOT EXISTS extension_location_ids JSONB;
ALTER TABLE public.uml_connections ADD COLUMN IF NOT EXISTS waypoints JSONB;
ALTER TABLE public.uml_connections ADD COLUMN IF NOT EXISTS label_offset JSONB;

CREATE INDEX IF NOT EXISTS idx_uml_nodes_diagram_id ON public.uml_nodes(diagram_id);
CREATE INDEX IF NOT EXISTS idx_uml_attributes_node_id ON public.uml_attributes(node_id);
CREATE INDEX IF NOT EXISTS idx_uml_methods_node_id ON public.uml_methods(node_id);
CREATE INDEX IF NOT EXISTS idx_uml_connections_diagram_id ON public.uml_connections(diagram_id);
CREATE INDEX IF NOT EXISTS idx_collaboration_sessions_diagram_id ON public.collaboration_sessions(diagram_id);
