# 04 - Diagramas y Persistencia AST

## 1. Visión General
El módulo de diagramas en [`backend/src/modules/diagrams/`](file:///mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/backend/src/modules/diagrams/) gestiona el ciclo de vida y almacenamiento de los modelos UML mediante un **Árbol de Sintaxis Abstracta (AST)** normalizado en formato JSON serializado (`jsonb`).

---

## 2. Tipos de Diagramas Soportados

El backend da soporte canónico a 7 categorías de diagramas:

1. **`CLASS` / `CLASS_ANALYSIS`**: Diagrama de Clases UML y Análisis de Clases (Estereotipos BCE: `<<boundary>>`, `<<control>>`, `<<entity>>`).
2. **`USE_CASE`**: Diagrama de Casos de Uso (Actores, Casos de Uso, `<<include>>`, `<<extend>>`, generalizaciones y asociaciones).
3. **`SEQUENCE`**: Diagrama de Secuencia (Líneas de vida, mensajes síncronos, asíncronos, retornos y fragmentos combinados).
4. **`COMMUNICATION`**: Diagrama de Comunicación (Objetos de colaboración, mensajes numerados direccionales).
5. **`PACKAGE`**: Diagrama de Paquetes (Agrupadores jerárquicos y dependencias).
6. **`LAYERED`**: Diagrama de Capas (Capa Específica, General, Middleware, Software Base conforme a PUDS).
7. **`COMPONENT`**: Diagrama de Componentes (Componentes, interfaces provistas y requeridas, puertos).
8. **`DEPLOYMENT`**: Diagrama de Despliegue (Nodos, dispositivos físicos, entornos de ejecución y artefactos).

---

## 3. Estructura del Árbol de Sintaxis Abstracta (AST)

El contenido de un diagrama se valida mediante el DTO [`SaveDiagramAstDto`](file:///mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/backend/src/modules/diagrams/dtos/save-diagram-ast.dto.ts):

```typescript
export interface DiagramAst {
  nodes: UmlNodeAst[];
  connections: UmlConnectionAst[];
  viewport?: {
    zoom: number;
    x: number;
    y: number;
  };
  metadata?: Record<string, any>;
}
```

### 1. Definición de Nodo (`UmlNodeAst`)
```json
{
  "id": "node_usr_1",
  "type": "class",
  "name": "Usuario",
  "stereotype": "entity",
  "position": { "x": 250, "y": 140 },
  "size": { "width": 220, "height": 180 },
  "attributes": [
    { "id": "attr_1", "name": "id", "type": "UUID", "visibility": "private", "isPrimaryKey": true },
    { "id": "attr_2", "name": "email", "type": "String", "visibility": "private" }
  ],
  "methods": [
    { "id": "meth_1", "name": "validarPassword", "returnType": "Boolean", "visibility": "public", "parameters": [{ "name": "pass", "type": "String" }] }
  ],
  "parentId": null,
  "style": { "fill": "#ffffff", "stroke": "#2563eb" }
}
```

### 2. Definición de Conexión (`UmlConnectionAst`)
```json
{
  "id": "conn_1_2",
  "source": "node_usr_1",
  "target": "node_ped_2",
  "type": "association",
  "name": "posee",
  "sourceMultiplicity": "1",
  "targetMultiplicity": "0..*",
  "lineStyle": "adaptive-curve",
  "points": [
    { "x": 470, "y": 200 },
    { "x": 620, "y": 200 }
  ]
}
```

---

## 4. Versionado Incremental de Diagramas

Cada vez que el usuario guarda cambios en el editor, el servicio ejecuta una operación transaccional:

1. **Incremento Correlativo**: Lee la versión actual del diagrama e incrementa `version = version + 1`.
2. **Actualización de la Tabla `diagrams`**: Actualiza el campo `content` (JSONB) y `updated_at`.
3. **Snapshot en `diagram_versions`**: Inserta una fila inmutable con:
   ```sql
   INSERT INTO diagram_versions (id, diagram_id, version_number, content, change_description, created_by)
   VALUES (gen_random_uuid(), $1, $2, $3, $4, $5);
   ```
4. **Reversión de Versiones (`POST /api/diagrams/:id/revert/:versionNumber`)**:
   - Permite recuperar cualquier versión anterior sin perder el histórico acumulado.

---

## 5. Endpoints REST de Diagramas

| Método | Endpoint | Descripción |
| :--- | :--- | :--- |
| `GET` | `/api/diagrams/project/:projectId` | Lista todos los diagramas de un proyecto |
| `POST` | `/api/diagrams` | Crea un nuevo diagrama en blanco |
| `GET` | `/api/diagrams/:id` | Obtiene el AST completo y metadatos de un diagrama |
| `PUT` | `/api/diagrams/:id` | Guarda cambios en el AST y crea una nueva versión |
| `DELETE` | `/api/diagrams/:id` | Elimina un diagrama (con eliminación en cascada de versiones) |
| `GET` | `/api/diagrams/:id/versions` | Lista el historial de versiones inmutables |
| `POST` | `/api/diagrams/:id/revert/:versionNumber` | Restaura el AST a una versión histórica previa |
