# 05 — Interoperabilidad XMI y generación de código

[Volver al índice](README.md)

`CodeGeneratorModule` transforma documentos autorizados en XMI y artefactos de código.
Estas herramientas del backend se consumen desde capacidades del frontend; no requieren
importar implementaciones de plug-ins Angular en NestJS.

## XMI

| Ruta | Operación |
| --- | --- |
| `GET /api/xmi/export/:diagramId` | Exportar el documento autorizado. |
| `POST /api/xmi/import` | Interpretar y procesar el archivo según el DTO de importación. |

Consultar [XmiController](../src/modules/code-generator/controllers/xmi.controller.ts),
[XmiInteropService](../src/modules/code-generator/services/xmi-interop.service.ts),
el parser y el exportador del mismo módulo.
Los auxiliares de [services/xmi/](../src/modules/code-generator/services/xmi/) separan extracción,
normalización, metadatos y geometría. Preservar IDs y relaciones al modificar el intercambio;
verificar tanto el formato estándar como las extensiones existentes de Enterprise Architect.

La exportación actual produce XMI 2.1 compatible con Enterprise Architect y bytes Windows-1252.
La importación puede devolver el AST o persistirlo cuando se indica diagrama/proyecto según el DTO.
`XmiInteropService` rechaza operaciones sobre un diagrama con dos o más participantes conectados;
un `409` puede corresponder a esa restricción y no a un error de XML.

## Código y artefactos

| Ruta | Operación |
| --- | --- |
| `POST /api/codegen/preview/:diagramId` | Obtener vista previa de la generación. |
| `POST /api/codegen/download/:diagramId` | Descargar artefactos ZIP. |
| `POST /api/codegen/s3-upload/:diagramId` | Publicar artefactos en almacenamiento configurado. |
| `GET /api/codegen/s3-status` | Consultar disponibilidad de almacenamiento. |

[GenerateCodeRequestDto](../src/modules/code-generator/dtos/generate-code-request.dto.ts)
contiene opciones del proyecto y plataforma: `spring-boot`, `flutter` o `all`.
No confundir opciones del código generado con configuración del propio backend.

```mermaid
flowchart LR
  API[Controlador y DTO] --> Service[CodeGeneratorService]
  Service --> AST[Documento autorizado]
  Service --> Spring[Motor Spring Boot]
  Service --> Flutter[Motor Flutter]
  Spring --> Templates[Plantillas Mustache]
  Flutter --> Templates
  Templates --> Output[Vista previa / ZIP / S3]
```

Las plantillas viven en [templates/spring_boot/](../src/modules/code-generator/templates/spring_boot/)
y [templates/flutter/](../src/modules/code-generator/templates/flutter/).
Los motores preparan datos y los renderizadores producen archivos; mantener esa separación
al agregar una plantilla. Las plantillas que generan integración IA para una aplicación Flutter
no implementan el servicio de conversación de UML Studio.

S3 es opcional y se configura mediante las variables AWS del backend.
[S3StorageService](../src/modules/code-generator/services/s3-storage.service.ts) centraliza esa integración.
No incluir credenciales reales en ejemplos, plantillas o ZIP de prueba.

## Verificación

Ejecutar los specs de controladores, motores, XMI y servicio, además de la suite completa.
Probar preservación de relaciones e IDs y contenido relevante de archivos generados;
una compilación exitosa del backend no demuestra que cada proyecto generado compile.
