# 04 — Diagramas y persistencia del AST

[Volver al índice](README.md)

## API del documento

El [controlador](../src/modules/diagrams/controllers/diagram.controller.ts) ofrece:

| Método y ruta | Responsabilidad |
| --- | --- |
| `POST /api/diagrams` | Crear diagrama. |
| `GET /api/diagrams/project/:projectId` | Listar diagramas autorizados. |
| `GET /api/diagrams/:id` | Recuperar documento. |
| `PUT /api/diagrams/:id/ast` | Guardar nodos y conexiones. |
| `PATCH /api/diagrams/:id` | Actualizar metadatos. |
| `DELETE /api/diagrams/:id` | Eliminar con autorización. |

La respuesta se construye con DTO de documento; no usar directamente entidades ORM como
contrato del frontend. El modelo de persistencia contiene detalles que el cliente no necesita.

## Contrato canónico

[SaveDiagramAstDto](../src/modules/diagrams/dtos/save-diagram-ast.dto.ts) define el formato de
nodos, atributos, métodos, conexiones y opciones de línea. Conservar IDs y referencias
`sourceNodeId`/`targetNodeId`. Las multiplicidades usan `sourceMultiplicity` y
`targetMultiplicity` como cadenas, por ejemplo `"1"` y `"0..*"`.

El backend soporta normalización específica de diagramas; la regla de core sin ramas por
node type es un límite del microkernel Angular, no una prohibición de validar semántica en el servidor.
No mover reglas de dominio al renderer para evitar validación del backend.

## Guardado transaccional

`DiagramService.saveAst` valida acceso de escritura, serializa modificaciones del diagrama y
reemplaza su grafo dentro de una transacción. También resuelve colisiones de IDs persistidos
entre diagramas según la implementación existente. Mantener orden de atributos y métodos y
no alterar IDs para ocultar errores de referencias.

Al aplicar una propuesta se proporcionan `expectedRevision` y `proposalId`. Un documento
modificado desde la generación produce conflicto `409`; no forzar su sobreescritura automáticamente.
El recibo SQL se guarda en la misma transacción que el AST y permite reintentar la confirmación.

## Entrada de propuestas

[parseProposalAst](../src/modules/conversations/proposal-ast.adapter.ts) es el adaptador de
salida de IA hacia el DTO canónico. Admite únicamente los alias conocidos
`sourceCardinality` y `targetCardinality`; rechaza valores incompatibles o alias contradictorios.
No elimina silenciosamente propiedades desconocidas para hacer pasar una propuesta.

Verifica hasta 500 nodos y 2000 conexiones, unicidad de identificadores, referencias y DTO anidados.
Un rechazo devuelve `400`, código `INVALID_PROPOSAL_AST` y rutas/reglas de validación acotadas,
sin publicar el contenido privado de la propuesta. Este adaptador también permite aplicar
propuestas históricas que contienen los alias sin reescribir primero MongoDB.

Para extender el contrato, actualizar juntos DTO, adaptadores, pruebas y consumidores Angular/FastAPI;
ver [flujo completo de IA](06-ASISTENTE-INTELIGENCIA-ARTIFICIAL.md).
