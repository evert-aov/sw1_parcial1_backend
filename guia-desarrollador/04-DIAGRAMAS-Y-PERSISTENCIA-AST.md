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

En diagramas de secuencia, `height` de una línea de vida conserva la longitud manual solicitada. Si se omite, se guarda el valor histórico de 60 px. El editor calcula el espacio adicional necesario para los mensajes al dibujar.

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

## Asociaciones calificadas, clasificadores UML 2.5.1 y casos de uso

Los extremos de asociación guardan las declaraciones de sus calificadores en `sourceQualifiers` y `targetQualifiers`, así como la navegabilidad por extremo en `sourceNavigability` y `targetNavigability` (`unspecified`, `navigable`, `non_navigable`). Las generalizaciones admiten metadatos `generalizationSet` (`name`, `isCovering`, `isDisjoint`, `powertype`). Los nodos del diagrama de clases admiten `class`, `interface`, `data_type`, `primitive_type` y `enumeration`, junto con las propiedades opcionales `receptions`, `internalStructure` y `literals` en `element_properties`. Cada punto de extensión del nodo tiene un ID local estable y un nombre. Una relación `extend` conserva los IDs elegidos en orden en `extensionLocationIds`. El guardado transaccional valida que pertenezcan al destino. En instalaciones PostgreSQL con sincronización desactivada, aplicar [20261121_uml_notation.sql](../docs/migrations/20261121_uml_notation.sql) y [20261205_class_diagram_uml251.sql](../docs/migrations/20261205_class_diagram_uml251.sql) antes de actualizar el servicio.

El guardado HTTP y el autoguardado colaborativo conservan por separado el sentido de envío y el tipo de mensaje. Una llamada asíncrona en sentido inverso sigue siendo asíncrona al volver a abrir el diagrama.

En dependencias (`dependency`, `usage`, `substitution`), realizaciones (`realization`, `interface_realization`) y generalizaciones, la API entrega ambos extremos con multiplicidad vacía. El guardado manual, el colaborativo y la importación aplican esta regla al persistir el diagrama.

Los tipos `object`, `composite_structure`, `profile`, `activity`, `state_machine`, `interaction_overview`, `timing` se crean con el mismo contrato REST. Los nodos conservan las expresiones de notación en `properties`, una columna JSONB opcional compartida por REST y el autoguardado de colaboración. En PostgreSQL con sincronización desactivada, aplicar [la migración aditiva](../docs/migrations/20261121_uml_diagram_types.sql) antes de actualizar la API.
