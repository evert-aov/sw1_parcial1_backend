# 05 - Interoperabilidad XMI y Generación de Código

## 1. Visión General
El módulo [`backend/src/modules/code-generator/`](file:///mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/backend/src/modules/code-generator/) es el motor de ingeniería de software del sistema. Cumple dos funciones fundamentales:
1. **Interoperabilidad XMI 2.1 / UML 2.5**: Compatibilidad bidireccional estricta con herramientas CASE como **Enterprise Architect (Sparx Systems)**.
2. **Generación Automática de Código**: Transformación del AST de diagramas de clases a proyectos ejecutables completos de **Spring Boot 3 (Java 17/21)** y aplicaciones **Flutter (Dart 3)**.

---

## 2. Subsistema XMI (XML Metadata Interchange)

Implementado en:
- [`XmiParserService`](file:///mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/backend/src/modules/code-generator/services/xmi-parser.service.ts)
- [`XmiExporterService`](file:///mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/backend/src/modules/code-generator/services/xmi-exporter.service.ts)
- [`XmiInteropService`](file:///mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/backend/src/modules/code-generator/services/xmi-interop.service.ts)

### 1. Parser XMI 2.1
- Analiza archivos XML exportados desde Enterprise Architect y otras herramientas UML.
- Utiliza `fast-xml-parser` para procesar etiquetas jerárquicas:
  - `<uml:Model>` y `<packagedElement xmi:type="uml:Class">`.
  - Atributos (`<ownedAttribute>`), visibilidad (`public`, `private`, `protected`), tipos de datos y multiplicidades.
  - Métodos y operaciones (`<ownedOperation>`) con parámetros de entrada y retorno.
  - Relaciones: Generalización (`<generalization>`), Asociación (`<ownedAttribute association="...">`), Dependencia y Realización.
- Convierte el árbol XML al AST canónico JSON del sistema (`DiagramAst`).

### 2. Exporter XMI 2.1
- Convierte el AST JSON a un documento XML conforme a la especificación OMG XMI 2.1 con extensiones `xmi:Extension extender="Enterprise Architect"` para asegurar que al importar el archivo en Enterprise Architect, el diagrama se renderice con sus coordenadas espaciales, colores y estilos de líneas exactos.

---

## 3. Motor de Generación de Código con Mustache

El sistema desacopla la lógica de negocio de la sintaxis del lenguaje destino mediante plantillas declarativas **Mustache**:

```
┌──────────────────┐
│   AST Diagrama   │
│ (Clases y Rels)  │
└────────┬─────────┘
         │
         ▼
┌──────────────────┐       ┌────────────────────────┐
│ Context Builder  │──────>│ Plantillas Mustache    │
│  (Data mapping)  │       │ (.mustache)            │
└──────────────────┘       └───────────┬────────────┘
                                       │
                                       ▼
                           ┌────────────────────────┐
                           │ Generador de Proyecto  │
                           │   (ZIP compresor)      │
                           └────────────────────────┘
```

### 1. Generador Spring Boot 3 (`SpringTemplateEngineService`)
Genera una arquitectura limpia por capas:
- **`Entity`**: Clases `@Entity` `@Table` con anotaciones JPA de Jakarta (`@Id`, `@GeneratedValue`, `@Column`, `@ManyToOne`, `@OneToMany`).
- **`Repository`**: Interfaces que extienden `JpaRepository<T, ID>`.
- **`Service`**: Servicios con lógica de negocio y `@Transactional`.
- **`Controller`**: Controladores REST con `@RestController`, `@RequestMapping`, `@GetMapping`, `@PostMapping`, etc.
- **`DTOs`**: Clases Request y Response inmutables.
- **`pom.xml`**: Archivo de configuración Maven con dependencias de Spring Data JPA, PostgreSQL Driver, Lombok y Spring Web.

### 2. Generador Flutter (`FlutterTemplateEngineService`)
Genera la arquitectura de cliente para móviles y escritorio:
- **`Models`**: Clases Dart con métodos de serialización `fromJson()` y `toJson()`.
- **`Services`**: Clientes HTTP asíncronos con manejo de estados.
- **`Views / Pages`**: Pantallas con widgets de listado, formularios y detalle.
- **`pubspec.yaml`**: Archivo de configuración de dependencias de Flutter.

---

## 4. Endpoints REST de Generación de Código

| Método | Endpoint | Entrada | Salida |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/code-generator/xmi/parse` | Archivo XML (`multipart/form-data`) | AST en JSON listo para el lienzo |
| `POST` | `/api/code-generator/xmi/export` | AST en JSON | Archivo XML XMI 2.1 descargable |
| `POST` | `/api/code-generator/preview` | AST en JSON + opciones (`target: 'spring' \| 'flutter'`) | Árbol de archivos y vista previa de código en tiempo real |
| `POST` | `/api/code-generator/download-zip` | AST en JSON + opciones | Archivo binario ZIP (`application/zip`) con el proyecto completo |
