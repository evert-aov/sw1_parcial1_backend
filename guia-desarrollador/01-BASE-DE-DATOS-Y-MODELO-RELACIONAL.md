# 01 — Base de datos y modelo relacional

[Volver al índice](README.md)

PostgreSQL conserva identidad, permisos y documentos. El listado vigente de entidades está en
[ALL_ENTITIES](../src/config/database.config.ts); no hay una regla de “diez tablas” ni de
“todos los IDs son UUID”. MongoDB pertenece exclusivamente al servicio de IA.

## Entidades

| Área | Tablas | Responsabilidad |
| --- | --- | --- |
| Identidad | `users` | Credenciales y perfil. |
| Acceso | `projects`, `project_members` | Propiedad y roles de participación. |
| Documento | `diagrams` | Tipo, metadatos y revisión temporal del diagrama. |
| Grafo | `uml_nodes`, `uml_attributes`, `uml_methods`, `uml_connections` | Contenido y relaciones del AST. |
| Colaboración | `collaboration_sessions`, `session_participants` | Sesiones y presencia persistida. |
| Aplicación IA | `diagram_proposal_receipts` | Recibo duradero de una propuesta aplicada. |

```mermaid
erDiagram
  users ||--o{ projects : posee
  users ||--o{ project_members : participa
  projects ||--o{ project_members : autoriza
  projects ||--o{ diagrams : contiene
  diagrams ||--o{ uml_nodes : contiene
  uml_nodes ||--o{ uml_attributes : declara
  uml_nodes ||--o{ uml_methods : declara
  diagrams ||--o{ uml_connections : conecta
  diagrams ||--o{ collaboration_sessions : agrupa
  collaboration_sessions ||--o{ session_participants : registra
  diagrams ||--o{ diagram_proposal_receipts : confirma
```

El gráfico resume relaciones de dominio; revisar las entidades para claves, cascadas e índices exactos.
Los nodos y conexiones usan IDs de texto del AST, con columnas de hasta 100 caracteres.
No convertirlos automáticamente a UUID ni regenerarlos al serializar. Los identificadores de
conectores tienen su propio contrato. Usuarios, proyectos y diagramas sí usan UUID.

## Guardado y concurrencia

[DiagramService](../src/modules/diagrams/services/diagram.service.ts) utiliza
`dataSource.transaction(...)` para guardar el grafo y, al aplicar IA, el recibo de propuesta.
En PostgreSQL serializa la modificación por diagrama con un advisory lock transaccional.
La comparación de `expectedRevision` usa `updatedAt` serializado como ISO.

El recibo permite reconocer una aplicación previa sin volver a sobrescribir el documento,
aunque haya fallado posteriormente la confirmación en MongoDB. No sustituirlo por un mapa
en memoria ni por una marca escrita después de la transacción.

## Evolución del esquema

[El esquema histórico](../schema.sql) y entidades no son fuentes intercambiables:
`schema.sql` no incluye necesariamente cada incorporación posterior. Para el recibo existe
[20261022_conversation_proposal_receipts.sql](../docs/migrations/20261022_conversation_proposal_receipts.sql).
Preparar y revisar la migración del entorno antes de desplegar cambios persistentes.

La configuración actual activa `synchronize` en PostgreSQL fuera de producción, o cuando
`DB_SYNCHRONIZE=true`. En producción sin esa opción, el esquema debe estar preparado previamente.
SQL.js activa sincronización y guardado en archivo; sirve para escenarios locales y pruebas,
pero no demuestra el comportamiento de bloqueos concurrentes en PostgreSQL.
