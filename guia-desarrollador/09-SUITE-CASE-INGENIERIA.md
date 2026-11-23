# 09 — Suite CASE de Ingeniería Integrada (I-CASE)

[Volver al índice](README.md)

El módulo [CaseEngineeringModule](../src/modules/case-engineering/case-engineering.module.ts) implementa los 8 pilares de un entorno CASE integrado (*Rajib Mall, Fundamentals of Software Engineering, Cap. 12*) sobre la ruta autenticada `/api/projects/:projectId/case/*`:

## 1. Repositorio Central y OMS (`ModelRepositoryService`)
- **Entidad canónica única**: [project-model-element.entity.ts](../src/modules/case-engineering/entities/project-model-element.entity.ts) (`project_model_elements`) almacena cada entidad lógica una sola vez por proyecto (`name`, `nodeType`, `stereotype`, `description`, `attributesJson`, `methodsJson`).
- **Vistas vinculadas**: `uml_nodes.model_element_id` enlaza las vistas en cada diagrama con su entidad del Repositorio Central.
- **Reconciliación automática**: al ejecutar `DiagramService.saveAst`, `reconcileDiagramViews()` preserva `modelElementId`, actualiza la entidad canónica y propaga cambios de nombre, estereotipo, atributos y métodos a las demás vistas vinculadas, notificando a los editores conectados vía `CollaborationGateway`.
- **Separación de borrado**: eliminar un nodo en el lienzo elimina solo su vista (`uml_nodes`); `DELETE /case/repository/elements/:elementId` elimina la entidad global y todas sus vistas/relaciones incidentes.
- **Reutilización**: `POST /case/repository/elements/:elementId/instantiate` inserta una nueva vista vinculada en el diagrama indicado.

## 2. Diccionario de Datos, Consultas e Impacto (`DataDictionaryService`)
- `GET /case/dictionary`: sincroniza el repositorio y admite lenguaje de consulta estructurado (`refs>=2`, `attrs>0`, `type:class`, `stereotype:entity` y búsqueda libre).
- `GET /case/dictionary/impact?entityName=...`: calcula riesgo (`low | medium | high`), diagramas afectados y entidades acopladas.
- `POST /case/dictionary/rename` y `PUT /case/repository/elements/:elementId`: propagan cambios a todos los diagramas.

## 3. Verificador de Consistencia y Motor de Reglas (`ConsistencyCheckerService`)
- Entidad [project-rule-config.entity.ts](../src/modules/case-engineering/entities/project-rule-config.entity.ts) (`project_rule_configs`).
- `POST /case/consistency/check`: ejecuta 9 reglas UML/cruzadas integradas (participantes y métodos de Secuencia contra Clases, nombres duplicados, clases vacías, nodos aislados, ciclos de herencia, multiplicidades, reglas BCE y diagramas vacíos) más reglas personalizadas por proyecto (`naming_regex`, `require_attributes`, `require_methods`, `max_attributes`, `require_stereotype`, `forbid_connection`).
- `GET / PUT /case/rules`: habilita/deshabilita la verificación automática, reglas integradas y reglas personalizadas.

## 4. Gestión de Configuración / Líneas Base (`BaselineService`)
- Entidad [project-baseline.entity.ts](../src/modules/case-engineering/entities/project-baseline.entity.ts) (`project_baselines`).
- `GET / POST / DELETE /case/baselines`, `GET /case/baselines/:id/diff` y `POST /case/baselines/:id/restore`.

## 5. Ingeniería Inversa Determinista (`ReverseEngineeringService`)
- `POST /case/reverse-engineer`: parsea de forma determinista **SQL DDL**, **TypeScript**, **Java** y **Python** a Diagramas de Clases / Tablas UML (con opción `createDiagram: true` para persistir el diagrama en el proyecto).

## 6. Documentación Formal SRS/SDD (`DocumentationGeneratorService`)
- `GET /case/documentation`: compila el entregable SRS/SDD en **Markdown** y **HTML imprimible/PDF** con catálogo de diagramas, Casos de Uso, Diccionario de Datos y hallazgos de consistencia.

## 7. Generador de Casos de Prueba (`TestCaseGeneratorService`)
- `GET /case/test-cases`: genera pruebas de Requisitos (Casos de Uso y extensiones), Diseño (persistencia y operaciones), Frontera (`NOT NULL`, `UNIQUE`) y Transiciones de Estado, incluyendo reporte **ASCII (`.txt`)** importable a un Plan de Pruebas.

## 8. Gestión de Proyectos (`ProjectManagementService`) y Prototipado UI (`PrototypeGeneratorService`)
- Entidades [project-task.entity.ts](../src/modules/case-engineering/entities/project-task.entity.ts) (`project_tasks`) y [project-review.entity.ts](../src/modules/case-engineering/entities/project-review.entity.ts) (`project_reviews`).
- `GET /case/pm/summary`, `POST/PUT/DELETE /case/pm/tasks`, `POST/DELETE /case/pm/reviews`.
- `GET /case/prototype`: deriva pantallas interactivas, controles tipados y enlaces de navegación directamente desde el Diccionario de Datos.
