# 03 — Proyectos y colaboración en tiempo real

[Volver al índice](README.md)

## Proyectos y participantes

`ProjectsModule` reúne proyecto, membresía, sesiones y gateway. Los controladores se encuentran en
[src/modules/projects/controllers/](../src/modules/projects/controllers/).

| Recurso | Operaciones principales |
| --- | --- |
| `/api/projects` | Crear y listar proyectos accesibles. |
| `/api/projects/:id` | Consultar, actualizar y eliminar según permisos. |
| `/api/projects/:id/members` | Listar y agregar miembros. |
| `/api/projects/:id/members/:userId` | Cambiar rol o retirar un miembro. |
| `/api/collaboration/sessions/join` | Entrar o crear sesión de diagrama. |
| `/api/collaboration/sessions/diagram/:diagramId` | Consultar sesión activa. |

`YjsSyncService` gestiona sesiones y participantes persistidos. Su nombre no implica que
todo el protocolo de edición sea una integración CRDT/Yjs: revisar el gateway y sus payloads
antes de introducir formatos binarios o asumir resolución automática de conflictos.

## Protocolo Socket.IO

[CollaborationGateway](../src/modules/projects/gateways/collaboration.gateway.ts) usa el namespace
`/collaboration`. La sala principal es `diagram_${diagramId}`; puede existir además un código
de sala. No usar salas `project_${projectId}` como contrato del editor.

| Evento | Propósito |
| --- | --- |
| `join_room`, `leave_room` | Ciclo de participación en el diagrama. |
| `cursor_move` | Posición del cursor compartida. |
| `lock_node`, `unlock_node` | Exclusión de edición de nodos. |
| `node_drag` | Movimiento colaborativo. |
| `diagram_sync` | Entrada de cambios del documento. |
| `diagram_synced` | Difusión del cambio aceptado. |
| `diagram_saved` | Notificación de persistencia del autoguardado. |
| `document_invalidated` | Solicitud de recarga tras aplicar una propuesta. |

El guardado REST `PUT /api/diagrams/:id/ast` también publica `document_invalidated` después
de persistir. Esto permite que herramientas autorizadas, incluido el MCP de
[`mcp/`](../../mcp/README.md), actualicen el AST mediante el contrato REST y refresquen los
editores que ya tienen abierto el diagrama. Cada escritura conserva la autorización JWT de
`DiagramController`; los cambios sin guardar del cliente no se sustituyen automáticamente.

```mermaid
sequenceDiagram
  participant A as Editor A
  participant G as Gateway
  participant D as DiagramService
  participant B as Editor B
  A->>G: join_room con diagramId
  G->>G: Crear o recuperar sesión
  A->>G: lock_node / diagram_sync
  G-->>B: Estado colaborativo
  G->>D: Autoguardado del AST
  G-->>A: diagram_saved
  G-->>B: diagram_saved
```

El guard JWT de REST no autentica automáticamente el transporte Socket.IO. En el gateway
actual, `join_room` valida el formato del diagrama, pero toma `userId` y `userName` del payload;
no verifica un JWT en el handshake ni comprueba membresía al entrar. Los controladores REST de
sesiones tienen guard JWT, pero delegan a un servicio que tampoco valida pertenencia al proyecto.
Estas son limitaciones vigentes, no garantías de autorización. Vincular identidad autenticada y
acceso por recurso en ambos caminos es trabajo pendiente; esta actualización documental no lo implementa.

Los permisos del guardado del AST se comprueban en `DiagramService` cuando se proporciona
usuario; la identidad declarada por un socket no equivale a identidad autenticada.
Antes de capturar contexto o aplicar IA, `flushAutoSave(diagramId)` completa cambios pendientes.
La aplicación se rechaza si existen bloqueos de otros usuarios.

## Límites operativos

Los mapas de conexiones, bloqueos y autoguardados son estado del proceso. No asumir que
varias instancias NestJS coordinan esos mapas por disponer de Socket.IO. Un despliegue horizontal
necesita una estrategia explícita de coordinación y pruebas de concurrencia.

El chat grupal usa avisos del namespace autenticado `/conversations` y recupera los mensajes
mediante HTTP paginado hacia FastAPI. No añade historial a `CollaborationGateway`; el nuevo
canal autoriza sus propias suscripciones. Ver [puente IA](06-ASISTENTE-INTELIGENCIA-ARTIFICIAL.md).
