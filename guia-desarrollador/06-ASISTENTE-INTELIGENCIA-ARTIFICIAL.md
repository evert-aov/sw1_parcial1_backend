# 06 — Chat grupal y puente de inteligencia artificial

[Volver al índice](README.md)

## Propiedad de cada responsabilidad

NestJS autoriza usuarios y documentos; FastAPI conserva conversación, turnos, contexto,
medios y proveedores. El panel Angular muestra el historial compartido y permite revisar
propuestas antes de aplicarlas. Se admiten texto, imágenes y clips de voz. Las llamadas
continuas, WebRTC y edge-tts están fuera de la implementación actual.

| Archivo en `src/modules/conversations/` | Responsabilidad |
| --- | --- |
| `conversation.controller.ts` | Rutas públicas autenticadas. |
| `conversation.dto.ts` | Entrada del navegador y contratos de conversación. |
| `conversation.service.ts` | Autorización, snapshot, aplicación y confirmación. |
| `ai-service.client.ts` | Transporte interno con token y timeout. |
| `proposal-ast.adapter.ts` | Conversión limitada y validación canónica del AST. |
| `conversations.module.ts` | Composición de dependencias. |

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
