# 06 — Chat grupal y puente de inteligencia artificial

[Volver al índice](README.md)

## Propiedad de cada responsabilidad

NestJS autoriza usuarios y documentos; FastAPI conserva conversación, turnos, contexto,
medios y proveedores bajo la identidad **Kanon**. Por cada diagrama existen dos ámbitos:
**Grupal** (`roomId = diagramId`) y **Personal** (UUIDv5 determinista derivado en servidor desde
`personal:${diagramId}:${userId}` en `conversation-room.util.ts`). El namespace `/conversations`
coordina además la señalización WebRTC P2P en malla para la llamada grupal con permiso individual
de escucha hacia Kanon. Las respuestas habladas selectivas se sintetizan con Edge TTS en FastAPI.

| Archivo en `src/modules/conversations/` | Responsabilidad |
| --- | --- |
| `conversation.controller.ts` | Rutas públicas autenticadas (`scope=group\|personal`, sugerencias y audio). |
| `conversation.dto.ts` | Entrada del navegador y contratos de conversación y sugerencias. |
| `conversation-room.util.ts` | Derivación determinista RFC 4122 UUIDv5 para salas privadas por usuario y diagrama. |
| `conversation.service.ts` | Autorización, resolución de sala, snapshot sin notas flotantes, aplicación y confirmación. |
| `ai-service.client.ts` | Transporte interno con token y timeout. |
| `proposal-ast.adapter.ts` | Conversión limitada y validación canónica del AST. |
| `conversations.module.ts` | Composición de dependencias. |
| `conversation-events.service.ts` | Conexión SSE interna única, reconexión y distribución de avisos. |
| `conversation.gateway.ts` | Suscripciones Socket.IO con JWT, avisos por ámbito y señalización WebRTC (`call_join`, `call_update_state`, `call_leave`, `call_signal`). |

## Rutas públicas

Todas requieren JWT. Las rutas de sala revalidan acceso al diagrama y aceptan `?scope=personal` cuando se opera sobre el chat privado con Kanon.

| Método y ruta, bajo `/api/conversations` | Operación |
| --- | --- |
| `GET /models` | Catálogo de proveedores/capacidades. |
| `GET /:diagramId/messages?before=...&scope=...` | Página de historial grupal o personal, hasta 100 mensajes. |
| `POST /:diagramId/messages` | Publicar en ámbito grupal o personal, incluyendo turnos de voz o llamada. |
| `POST /:diagramId/messages/:messageId/retry?scope=...` | Reintentar el turno original del autor. |
| `GET /:diagramId/messages/:messageId/attachment?scope=...` | Descargar medio privado. |
| `POST /:diagramId/proposals/:proposalId/apply?scope=...` | Aplicar propuesta revisada. |
| `POST /:diagramId/suggestions` | Solicitar evaluación proactiva de Kanon sobre hallazgos estructurales. |
| `POST /:diagramId/suggestions/accept` | Sembrar sugerencia aceptada en el chat personal del usuario. |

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
`{"voice":"marcelo"}` o `{}`, revalida acceso al diagrama antes de contactar a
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

Los avisos revalidan cuenta activa, expiración JWT y permisos. `DiagramService.authorizeRead`
consulta solo metadatos de diagrama/proyecto, conservando la política de acceso sin materializar
nodos, métodos, atributos ni conexiones. Una lectura interna de historial por evento se comparte
entre sus destinatarios; `conversation_changed` incluye `{diagramId, scope, revision, snapshot}`.
Los cambios privados solo se entregan a conexiones del usuario cuya sala derivada coincide.

Un `reset` emite un aviso sin revisión para recuperar pérdidas. Si falla la lectura de snapshot,
se conserva el aviso de revisión. Las ráfagas se agrupan durante autorización; permisos revocados
retiran la suscripción y emiten `conversation_unavailable`. El snapshot sí contiene mensajes y
propuestas de la sala autorizada, nunca binarios de adjuntos ni credenciales.

El frontend aplica push inmediatamente y conserva REST como recuperación/respaldo cada 30 segundos.
Los eventos siguen siendo efímeros y locales al proceso FastAPI; varios workers requieren un bus.
No existe garantía de entrega exactamente una vez ni sincronización de relojes de dispositivos.

`POST :diagramId/messages/:messageId/speech-playback` autoriza el ámbito y reenvía el paquete de
audio Base64 más marcas temporales. La voz admitida es únicamente `marcelo`; la ruta binaria
`/speech` se conserva. Ambas tienen espera de 40 segundos, `no-store` y token interno independiente
del JWT. NestJS sigue sin credenciales de proveedores ni MongoDB.

La señalización de llamada conserva `type: offer | answer | ice` y `data`; los pares deben usar
el mismo contrato. Ver [reporte de Kanon](../../ia/docs/kanon-realtime/README.md).

## Puente Gemini Live

`LiveSessionClient` abre un WebSocket interno a FastAPI mediante `ws`. Solo lee `AI_SERVICE_URL`
y `AI_SERVICE_TOKEN`; no recibe ni almacena una clave Google. `ConversationGateway` conserva
autenticación, permisos y distribución por sala.

| Evento `/conversations` | Contrato y efecto |
| --- | --- |
| `live_start` | `{diagramId, language}`; requiere pertenecer a la llamada y consentimiento `aiConsent`. |
| `live_audio` | `{data}`; PCM mono 16 kHz, 16 bits little-endian en Base64. |
| `live_stop` | Cierra únicamente la sesión del emisor. |
| `live_event` | `{type, diagramId, sourceSocketId, ...}`; tipos `ready`, `message`, `audio`, `interrupted`, `turn_complete`, `error`, `closed`. |

Al iniciar, NestJS obtiene identidad, permisos y snapshot autorizado; el navegador no proporciona
`sender`, revisión ni AST al puente Live. Cada socket tiene como máximo una sesión. Al revocar
consentimiento, salir o desconectar se libera el puente. Silenciar impide nuevos frames y envía
fin de entrada a Gemini. Se revalidan permisos del emisor cada 5 segundos; su autorización vence
como máximo a los 10 segundos si la verificación no completa. La expiración JWT nunca se extiende.

El texto incremental se distribuye a observadores autorizados del chat grupal. PCM e interrupciones
solo se envían a participantes de la llamada. La autorización de destinatarios se comparte y
cachea durante 5 segundos para evitar una consulta SQL por fragmento. Por ello una revocación de
lectura puede tardar hasta ese intervalo en reflejarse; colgar y retirar consentimiento son inmediatos.

Los frames entrantes admiten hasta 16000 bytes PCM y 96000 bytes/segundo por sesión. El puente
acota el buffer de envío a 128000 bytes, los paquetes recibidos a 262144 bytes, conexión a 10 s
y espera de `ready` a 20 s. Si el transporte del destinatario está bloqueado se descarta audio,
sin acumular una cola sin límite. No se promete sincronía exacta entre dispositivos.

Live no permite editar el AST ni eludir revisión/aplicación de propuestas. El estado de sockets
es local al proceso; varios servidores requieren afinidad y un diseño de distribución adicional.
Ver [arquitectura y validación real](../../ia/docs/gemini-live/README.md).
