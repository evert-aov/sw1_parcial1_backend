# 01 - Base de Datos y Modelo Relacional (PostgreSQL)

## 1. Visión General del Modelo Relacional
El sistema persiste de forma persistente y atómica toda la información sobre un esquema relacional normalizado compuesto exactamente por **10 tablas** en **PostgreSQL**, definido en [`backend/schema.sql`](file:///mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/backend/schema.sql).

Todas las claves primarias utilizan identificadores universales únicos **UUID v4** (`gen_random_uuid()`), lo que garantiza la ausencia de colisiones y simplifica la replicación y sincronización offline/online.

---

## 2. Diagrama Entidad-Relación de las 10 Tablas

```mermaid
erDiagram
    users ||--o{ projects : "crea (owner)"
    users ||--o{ project_members : "participa como miembro"
    users ||--o{ invitations : "recibe invitación"
    users ||--o{ diagram_locks : "mantiene bloqueo"
    projects ||--o{ project_members : "tiene miembros"
    projects ||--o{ diagrams : "contiene diagramas"
    projects ||--o{ invitations : "emite invitaciones"
    projects ||--o{ project_backups : "genera respaldos"
    diagrams ||--o{ diagram_versions : "guarda versiones históricas"
    diagrams ||--o{ diagram_locks : "bloqueos de edición"

    users {
        uuid id PK
        varchar full_name
        varchar email UK
        varchar password_hash
        varchar avatar_url
        timestamp created_at
        timestamp updated_at
    }

    projects {
        uuid id PK
        varchar name
        text description
        uuid owner_id FK
        boolean is_active
        timestamp created_at
        timestamp updated_at
    }

    project_members {
        uuid id PK
        uuid project_id FK
        uuid user_id FK
        varchar role "OWNER, EDITOR, VIEWER"
        timestamp joined_at
    }

    diagrams {
        uuid id PK
        uuid project_id FK
        varchar name
        varchar diagram_type "CLASS, USE_CASE, SEQUENCE, etc."
        jsonb content "AST de nodos y conexiones"
        integer version
        timestamp created_at
        timestamp updated_at
    }

    diagram_versions {
        uuid id PK
        uuid diagram_id FK
        integer version_number
        jsonb content
        varchar change_description
        uuid created_by FK
        timestamp created_at
    }

    diagram_locks {
        uuid id PK
        uuid diagram_id FK
        varchar node_id
        uuid user_id FK
        timestamp acquired_at
        timestamp expires_at
    }

    invitations {
        uuid id PK
        uuid project_id FK
        varchar email
        varchar role
        varchar token UK
        varchar status "PENDING, ACCEPTED, REJECTED"
        timestamp expires_at
        timestamp created_at
    }

    project_backups {
        uuid id PK
        uuid project_id FK
        varchar backup_name
        jsonb snapshot_data
        timestamp created_at
    }

    app_logs {
        uuid id PK
        varchar level "INFO, WARN, ERROR"
        varchar module
        text message
        jsonb context
        timestamp created_at
    }

    app_settings {
        varchar key PK
        jsonb value
        text description
        timestamp updated_at
    }
```

---

## 3. Especificación Detallada de Tablas

### 1. `users`
Almacena las cuentas de usuario registradas.
- **`id`** (`UUID`, PK): Generado automáticamente mediante `gen_random_uuid()`.
- **`email`** (`VARCHAR(150)`, UNIQUE, NOT NULL): Correo electrónico en minúsculas, indexado para búsquedas rápidas durante autenticación.
- **`password_hash`** (`VARCHAR(255)`, NOT NULL): Hash cifrado con **Bcrypt** con costo de sal (salt rounds = 10).
- **`full_name`** (`VARCHAR(100)`, NOT NULL): Nombre completo del usuario.
- **`avatar_url`** (`VARCHAR(255)`): URL del avatar o foto de perfil.

### 2. `projects`
Contenedor principal de los diagramas y el espacio de trabajo colaborativo.
- **`owner_id`** (`UUID`, FK hacia `users.id`, ON DELETE CASCADE).
- **`is_active`** (`BOOLEAN`, DEFAULT true): Borrado lógico de proyectos.

### 3. `project_members`
Matriz de acceso y membresía a proyectos multiusuario.
- Constraint UNIQUE sobre `(project_id, user_id)`: Un usuario no puede estar duplicado en un mismo proyecto.
- **`role`**: `OWNER` (Propietario total), `EDITOR` (Edición de diagramas y generación de código), `VIEWER` (Solo lectura de diagramas).

### 4. `diagrams`
Entidad principal del modelo UML.
- **`diagram_type`**: Tipo canónico de diagrama:
  - `CLASS`: Diagrama de Clases UML 2.5
  - `CLASS_ANALYSIS`: Análisis de Clases (Estereotipos BCE: Boundary, Control, Entity)
  - `USE_CASE`: Diagrama de Casos de Uso
  - `SEQUENCE`: Diagrama de Secuencia
  - `COMMUNICATION`: Diagrama de Comunicación
  - `PACKAGE`: Diagrama de Paquetes
  - `LAYERED`: Diagrama de Capas (Arquitectura de Software)
  - `COMPONENT`: Diagrama de Componentes
  - `DEPLOYMENT`: Diagrama de Despliegue
- **`content`** (`JSONB`): Almacena la estructura completa del Árbol de Sintaxis Abstracta (AST) de nodos, posiciones, conexiones, estereotipos y atributos.

### 5. `diagram_versions`
Historial de versiones inmutables (Snapshot pattern).
- Cada vez que se realiza un guardado manual o exportación, se almacena una copia inmutable del `content` con su número correlativo de versión (`version_number`) y la descripción del cambio (`change_description`). Permite revertir a versiones anteriores en cualquier momento.

### 6. `diagram_locks`
Control de concurrencia y exclusión mutua distribuida para colaboración en tiempo real.
- Bloquea un elemento (`node_id`) dentro de un diagrama para que solo un usuario a la vez pueda manipularlo, previniendo condiciones de carrera y sobrescrituras destructivas. Incluye `expires_at` para expiración automática si el cliente se desconecta abruptamente.

### 7. `invitations`
Invitaciones de acceso a proyectos mediante tokens criptográficos únicos.

### 8. `project_backups`
Copias de seguridad completas de un proyecto con todos sus diagramas y versiones asociadas.

### 9. `app_logs`
Bitácora de auditoría de eventos de sistema, generación de código y errores no controlados.

### 10. `app_settings`
Configuraciones clave-valor a nivel de aplicación (ej. límites de IA, banderas de funcionalidad).

---

## 4. Pool de Conexiones y Helpers Transaccionales

La capa de base de datos en [`backend/src/config/database.config.ts`](file:///mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/backend/src/config/database.config.ts) y [`backend/src/config/database.helper.ts`](file:///mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/backend/src/config/database.helper.ts) implementa:

1. **Pool de Conexiones PostgreSQL**:
   - `max: 20`: Hasta 20 clientes concurrentes en el pool.
   - `idleTimeoutMillis: 30000`: Cierre automático de conexiones ociosas.
   - `connectionTimeoutMillis: 2000`: Límite de tiempo para adquisición de conexión.
2. **Helper Transaccional `withTransaction`**:
   - Ejecuta bloques de operaciones dentro de un `BEGIN ... COMMIT`, ejecutando automáticamente un `ROLLBACK` seguro si cualquier operación arroja una excepción.
