# 03 - Proyectos y Colaboración en Tiempo Real

## 1. Visión General
El subsistema de proyectos y colaboración está implementado en [`backend/src/modules/projects/`](file:///mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/backend/src/modules/projects/). Combina dos canales de comunicación concurrentes:
1. **API RESTful**: Para operaciones CRUD sobre proyectos, miembros e invitaciones.
2. **Socket.IO Gateway (`CollaborationGateway`)**: Para sincronización en tiempo real, presencia multiusuario y exclusión mutua de elementos de diagramas.

---

## 2. Gestión de Miembros y Roles

El acceso a proyectos utiliza un esquema de **Control de Acceso Basado en Roles (RBAC)** almacenado en la tabla `project_members`:

| Rol | Permisos |
| :--- | :--- |
| **`OWNER`** | Propietario del proyecto. Puede eliminar el proyecto, transferir la propiedad, invocar invitaciones, cambiar roles de miembros, crear/editar diagramas y generar código. |
| **`EDITOR`** | Colaborador activo. Puede crear, editar y versionar diagramas, bloquear nodos y generar código fuente. No puede expulsar a otros miembros ni borrar el proyecto. |
| **`VIEWER`** | Revisor en modo solo lectura. Puede visualizar diagramas en tiempo real y observar cursores/cambios de otros usuarios, pero no puede modificar nodos ni relaciones. |

---

## 3. Arquitectura del Gateway de Colaboración (`CollaborationGateway`)

Ubicado en [`backend/src/modules/projects/gateways/collaboration.gateway.ts`](file:///mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/backend/src/modules/projects/gateways/collaboration.gateway.ts).

### 1. Sistema de Salas (Rooms)
Cada proyecto conforma una sala aislada de Socket.IO identificada por `project_${projectId}`. Cuando un cliente se conecta, emite el evento `join_project`:
- El Gateway verifica la validez del token JWT del cliente.
- Consulta si el usuario es miembro del proyecto.
- Si es válido, une el socket a la sala `project_${projectId}` y notifica a los demás colaboradores con `user_joined`.

### 2. Eventos WebSocket Bidireccionales

| Evento Cliente -> Servidor | Payload | Acción del Gateway | Evento Servidor -> Sala |
| :--- | :--- | :--- | :--- |
| `join_project` | `{ projectId, userId }` | Autentica, une a la sala y envía lista de usuarios activos | `user_joined` (notifica a los demás) |
| `leave_project` | `{ projectId }` | Remueve el socket de la sala y libera bloqueos activos | `user_left` |
| `cursor_move` | `{ projectId, x, y, userName, color }` | Retransmite la posición del puntero del usuario | `cursor_moved` (a los otros clientes) |
| `node_moved` | `{ projectId, diagramId, nodeId, position }` | Actualiza temporalmente la posición del nodo en memoria y retransmite | `remote_node_moved` |
| `node_lock` | `{ projectId, diagramId, nodeId }` | Intenta adquirir el bloqueo exclusivo en la base de datos | `node_locked` o `lock_rejected` |
| `node_unlock` | `{ projectId, diagramId, nodeId }` | Libera el bloqueo del elemento | `node_unlocked` |
| `diagram_operation`| `{ projectId, diagramId, operation }` | Retransmite creación, edición o eliminación de elementos | `remote_diagram_operation` |

---

## 4. Algoritmo de Exclusión Mutua (Node Locking)

Para prevenir que dos usuarios modifiquen el mismo nodo o clase simultáneamente (produciendo condiciones de carrera destructivas), el backend implementa **Exclusión Mutua Distribuida**:

1. **Solicitud de Bloqueo (`lock_node`)**:
   - El cliente envía la solicitud antes de abrir el modal de edición o arrastrar un nodo.
   - El Gateway realiza una consulta atómica sobre la tabla `diagram_locks`:
     ```sql
     SELECT * FROM diagram_locks
     WHERE diagram_id = $1 AND node_id = $2 AND expires_at > NOW();
     ```
   - Si no está bloqueado (o el bloqueo previo expiró), inserta el nuevo bloqueo con un TTL de **30 segundos** y emite `node_locked` con el nombre y color del usuario que posee el candado.
   - Si ya está bloqueado por otro usuario, emite `lock_rejected` impidiendo la edición concurrente.

2. **Liberación del Bloqueo (`unlock_node` / Desconexión)**:
   - Cuando el usuario finaliza la edición o cierra el modal, se libera el bloqueo y se notifica con `node_unlocked`.
   - Si la conexión WebSocket se cae inesperadamente, el hook `handleDisconnect()` del Gateway limpia automáticamente todos los bloqueos registrados para ese socket.

---

## 5. Sincronización Yjs (`YjsSyncService`)
Ubicado en [`backend/src/modules/projects/services/yjs-sync.service.ts`](file:///mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/backend/src/modules/projects/services/yjs-sync.service.ts):
- Proporciona soporte para estructuras de datos libres de conflictos (**CRDT - Conflict-free Replicated Data Types**) para diagramas de alta concurrencia.
- Aplica actualizaciones delta incrementales (`Y.applyUpdate`) garantizando convergencia matemática eventual sin importar el orden de llegada de los paquetes de red.

---

## 6. Optimización de Tráfico y Deduplicación de Broadcasts

Para mitigar consumos desproporcionados de CPU y memoria RAM con múltiples usuarios concurrentes conectados al mismo proyecto y diagrama:

1. **Prevención de Envíos Duplicados**:
   - Cuando un cliente se unía a la sala del proyecto (`roomCode`) y al canal del diagrama (`diagram_${diagramId}`), las emisiones emitían dos veces hacia el mismo socket destinatario (`cursor_moved`, `node_dragged`, `diagram_synced`, `node_locked`, `node_unlocked`, `chat_message_received`).
   - Esto provocaba una avalancha de eventos duplicados ($2 \times N$ mensajes) ante movimientos rápidos de cursor o arrastre continuo de nodos.

2. **Selectores de Emisión Deduplicados**:
   - En [`CollaborationGateway`](file:///mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/backend/src/modules/projects/gateways/collaboration.gateway.ts), se implementaron los métodos `getBroadcastTarget` y `getServerBroadcastTarget`:
     ```typescript
     private getBroadcastTarget(client: Socket, diagramId?: string, roomCode?: string) {
       if (diagramId && roomCode) {
         return client.to(`diagram_${diagramId}`).to(roomCode);
       }
       if (diagramId) return client.to(`diagram_${diagramId}`);
       if (roomCode) return client.to(roomCode);
       return client.broadcast;
     }
     ```
   - Al encadenar `.to(diagram).to(roomCode)` en una única llamada de Socket.IO, el motor de transporte unifica internamente los sockets destinatarios deduplicando el set de entrega, asegurando que cada cliente reciba exactamente un mensaje por evento y liberando la carga en el bucle de eventos (*Event Loop*) del servidor.

