# 06 — Chat grupal y puente de inteligencia artificial

[Volver al índice](README.md)

## Propiedad de cada responsabilidad

NestJS autoriza usuarios y documentos; FastAPI conserva conversación, turnos, contexto,
medios y proveedores. El panel Angular muestra el historial compartido y permite revisar
propuestas antes de aplicarlas. Se admiten texto, imágenes y clips de voz. Las llamadas
continuas y WebRTC están fuera de la implementación actual. Las respuestas habladas opcionales
se sintetizan con Edge TTS en FastAPI.

| Archivo en `src/modules/conversations/` | Responsabilidad |
| --- | --- |
| `conversation.controller.ts` | Rutas públicas autenticadas. |
| `conversation.dto.ts` | Entrada del navegador y contratos de conversación. |
| `conversation.service.ts` | Autorización, snapshot, aplicación y confirmación. |
| `ai-service.client.ts` | Transporte interno con token y timeout. |
| `proposal-ast.adapter.ts` | Conversión limitada y validación canónica del AST. |
| `conversations.module.ts` | Composición de dependencias. |
| `conversation-events.service.ts` | Conexión SSE interna única, reconexión y distribución de avisos. |
| `conversation.gateway.ts` | Suscripciones Socket.IO con JWT, permiso de sala y revalidación antes de avisar. |

## Rutas públicas

Todas requieren JWT. Las rutas de sala revalidan acceso al diagrama.

| Método y ruta, bajo `/api/conversations` | Operación |
| --- | --- |
| `GET /models` | Catálogo de proveedores/capacidades. |
| `GET /:diagramId/messages?before=...` | Página de historial, hasta 100 mensajes. |
| `POST /:diagramId/messages` | Publicar y, si corresponde, solicitar IA. |
| `POST /:diagramId/messages/:messageId/retry` | Reintentar el turno original del autor. |
| `GET /:diagramId/messages/:messageId/attachment` | Descargar medio privado. |
| `POST /:diagramId/proposals/:proposalId/apply` | Aplicar propuesta revisada. |

El navegador envía contenido, proveedor, intención de consultar y adjunto opcional.
`ConversationService.submit` obtiene identidad del JWT, completa autoguardados y lee el
AST persistido con su revisión. El cliente no decide el historial ni la identidad del remitente
que FastAPI usará como contexto autorizado.

`AiServiceClient` usa `AI_SERVICE_URL`, `x-ai-service-token` y un timeout de 15 segundos.
No reintenta mutaciones automáticamente. La inferencia se ejecuta después en el worker FastAPI;
el timeout HTTP del puente no es el timeout del modelo.

## Aplicación idempotente de una propuesta

```mermaid
sequenceDiagram
  participant UI as Panel Angular
  participant N as NestJS
  participant F as FastAPI
  participant SQL as PostgreSQL
  UI->>N: Aplicar proposalId
  N->>F: Obtener propuesta
  N->>N: Autorizar y validar AST
  N->>N: Completar autoguardado y revisar bloqueos
  N->>SQL: Guardar AST y recibo en transacción
  SQL-->>N: Documento aplicado o recibo existente
  N-->>UI: document_invalidated por Socket.IO
  N->>F: Confirmar applied
  N-->>UI: Resultado HTTP
```

No hay transacción distribuida PostgreSQL–MongoDB. Si falla la confirmación después de guardar
el documento, reintentar reconoce el recibo SQL y vuelve a confirmar sin duplicar la aplicación.
No marcar la propuesta aplicada antes de persistir el AST.

## Diagnóstico

| Resultado | Interpretación y acción |
| --- | --- |
| `400 / INVALID_PROPOSAL_AST` | Revisar `error.issues`; la salida no cumple el contrato. |
| `403` | Comprobar permisos de escritura actuales. |
| `409` | Revisar cambios posteriores o bloqueos ajenos; no forzar sobrescritura. |
| `503` del puente | Comprobar proceso, URL, token y conectividad FastAPI; no implica por sí solo un fallo de Vertex. |
| Muchas peticiones de catálogo | Revisar ciclo reactivo y temporizadores del frontend; abrir el panel no debe generar un bucle de peticiones. |

FastAPI valida estructura mínima y normaliza los alias de multiplicidad; NestJS mantiene
la validación autoritativa del DTO. La especificación operativa está en la
[guía de IA](../../ia/guia-desarrollador/README.md) y el
[reporte del chat](../../frontend/docs/chat-grupal/README.md).

## Voz opcional de una respuesta

`POST /api/conversations/:diagramId/messages/:messageId/speech`, con cuerpo
`{"voice":"sofia"}` o `{"voice":"marcelo"}`, revalida acceso al diagrama antes de contactar a
FastAPI. El DTO rechaza voces desconocidas y campos adicionales como `text`, `sender` o URLs.
La respuesta es binaria `audio/mpeg` (HTTP 200) sin envoltura JSON ni caché HTTP pública.

El puente concede 40 segundos únicamente a esta descarga; FastAPI limita síntesis a 35 como
máximo (30 por defecto). Las otras peticiones conservan 15 segundos. Los códigos 404/422/429
se preservan; errores internos se convierten a 503 sin propagar mensajes del proveedor.
No se reenvía `Retry-After` desde el puente actual; el cliente requiere un reintento explícito.
NestJS no incorpora credenciales Microsoft, dependencia edge-tts ni persistencia de audio.
Consultar el [reporte del modo voz](../../ia/docs/voice-mode/README.md).

## Notificaciones de conversación

El namespace Socket.IO `/conversations` comparte el servidor de tiempo real existente y
exige autorización de suscripción propia. `watch_conversation` recibe `{diagramId}` y el
JWT se obtiene de `socket.handshake.auth.token`; no se acepta identidad del cuerpo. Se valida
firma/caducidad, cuenta activa y acceso al diagrama con proyecto. El ACK es `{success: boolean}`.
Cada conexión observa una sola sala; cambiarla o desconectar cancela incluso altas aún pendientes.

NestJS consume una conexión `GET /internal/conversation-events` por proceso con el token de
servicio. No hay consultas de historial por panel dentro de ese flujo. `ConversationEventsService`
reconecta con espera de 1 a 30 segundos. `AiServiceClient.events` limita el búfer a 64 KiB y
aborta tras 45 segundos sin recibir datos; los latidos de FastAPI son de 15 segundos.

Los avisos se revalidan contra la cuenta activa, expiración JWT y permisos vigentes antes de
emitir `conversation_changed` con `{diagramId, revision}`. Un `reset` del flujo interno emite
el mismo aviso sin revisión, para recuperar posibles pérdidas. Las ráfagas se agrupan durante
la autorización. Si el acceso deja de ser válido se retira la suscripción y se emite
`conversation_unavailable`. Los avisos nunca incluyen mensajes, adjuntos, AST ni secretos.

El frontend consulta REST al recibir avisos y mantiene un respaldo cada 30 segundos. No existe
entrega exactamente una vez ni cola durable de eventos; MongoDB sigue siendo la fuente del
historial. Para despliegues con varios procesos FastAPI, leer los
[límites de distribución y operación](../../ia/docs/chat-notifications/README.md).
