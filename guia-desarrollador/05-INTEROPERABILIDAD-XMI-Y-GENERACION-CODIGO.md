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
verificar tanto el formato estándar como las extensiones existentes de herramientas CASE (XMI 2.1).

La exportación actual produce XMI 2.1 compatible con herramientas CASE (XMI 2.1) y bytes Windows-1252.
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

## Estilos de línea en herramientas CASE (XMI 2.1)

La exportación resuelve primero `connection.lineStyle` y, si falta, `defaultLineStyle`.
Acepta los nombres canónicos con guiones bajos y los alias históricos con guiones.
El estilo gráfico pertenece a la extensión de XMI/QEA, no al tipo semántico de relación UML.

| Editor | Estilo del elemento del diagrama EA |
| --- | --- |
| `straight` | `Mode=1` |
| `bezier` | `Mode=4` |
| `segment` | `Mode=3` (Custom) |
| `tree_vertical` / `tree_horizontal` | `Mode=3;TREE=V` / `TREE=H` |
| `lateral_vertical` / `lateral_horizontal` | `Mode=3;TREE=LV` / `TREE=LH` |
| `orthogonal_square` | `Mode=3;TREE=OS` |
| `orthogonal_rounded` / `adaptive-curve` | `Mode=3;TREE=OR` |

No confundir `Mode` del XMI con la enumeración `DiagramLink.LineStyle` de la API de XMI/QEA.
El importador del frontend interpreta `TREE` antes que el modo base para conservar estos
estilos al abrir nuevamente el XMI. Los estilos de mensajes de secuencia mantienen su
tratamiento específico. EA calcula el trazado: conservar el tipo de ruta no garantiza
que los puntos de giro coincidan píxel por píxel con Foblex.

Referencias: [estilos de XMI/QEA](https://sparxsystems.com/enterprise_architect_user_guide/17.0/modeling_fundamentals/stylemenusection.html)
y [ejemplo de Mode y TREE en el foro de Sparx](https://sparxsystems.com/forums/smf/index.php?topic=5428.0).
La verificación automatizada cubre el XML generado y el mapeo de importación; la apariencia
final debe comprobarse importando el archivo en herramientas CASE (XMI 2.1).

### Colocación automática de mensajes laterales de comunicación

`XmiCommunicationLayout` escribe el codo de las conexiones laterales con `Path=x:-y$`
y un `EDGE` correspondiente al lado de salida. Usa los centros de los símbolos de
comunicación exportados (50×62; actores 40×80), no las dimensiones del lienzo web.
Se contrastó el formato con `ejemplo_comunicacion.xml` proporcionado desde XMI/QEA: para
el centro de origen (484,104), los destinos superiores e inferiores producen
`Path=484:-42$` y `Path=484:-205$`, respectivamente. El exportador conserva su
margen mínimo de 20 unidades: el nodo superior del ejemplo (Y=11) se exporta en
Y=20, por lo que su codo resulta `Path=484:-51$`.

Para estas conexiones, los mensajes se distribuyen en filas de 24 unidades y flechas
horizontales de 30 unidades; los retornos se separan del bloque de ida. Es una regla
automática inicial, no una copia de las posiciones manuales del ejemplo. El mismo
valor se escribe en `extendedProperties.privatedata5` y en la geometría del elemento
del diagrama. Se conservan destinos, numeración, vínculo semántico y tipos de nodo.
Las rutas no laterales y los mensajes de secuencia conservan su tratamiento anterior.

Verificación: pruebas del XML para ambos codos observados, separación de filas,
longitud de flechas y coincidencia de ambas representaciones. No se ejecuta EA en
estas pruebas; diagramas densos o etiquetas largas pueden requerir ajuste manual allí.

## Repositorios QEA sin herramientas CASE (XMI 2.1)

La descarga QEA usa SQLite directamente en NestJS. Endpoints autenticados:
`GET /api/qea/export/:diagramId` y `GET /api/qea/project/:projectId`.
Reutiliza la autorización y el XMI interno, con una copia aislada de EABase 1558.
No requiere EA ni licencia para generar los bytes. Ver el
[reporte y diseño del escritor QEA](../src/modules/code-generator/services/qea/README.md)
y la [procedencia de la plantilla](../src/modules/code-generator/templates/qea/README.md).
La compatibilidad visual no se considera validada hasta abrir el resultado en XMI/QEA.

### Importación QEA

`POST /api/qea/preview` recibe `file` multipart y presenta el inventario sin persistir.
`POST /api/qea/import` recibe el mismo archivo, `projectId` y `diagramIds` (array JSON).
Se requiere JWT y permiso de escritura para importar. Se crean diagramas nuevos en un lote
transaccional; nunca se sobrescribe el actual. El lector valida SQLite y convierte únicamente
los elementos compatibles. Consultar límites, advertencias, identidad de las copias y
[pruebas del importador](../src/modules/code-generator/services/qea/README.md#importación-qea-lector-y-reporte-de-implementación).

El exportador compartido respeta `deployment → Deployment` antes de inferir tipos por
contenido. Los nodos físicos se serializan como Node, Device y ExecutionEnvironment;
el lector QEA acepta también Node con estereotipo de dispositivo/entorno. Consultar la
[corrección de despliegues](../src/modules/code-generator/services/qea/README.md#corrección-de-despliegues)
para los archivos generados por versiones anteriores.
