# Exportación directa de repositorios QEA

El backend genera SQLite desde una copia de la plantilla base `.qea` mediante
`sql.js`, dependencia existente. No utiliza COM, licencia ni procesos de XMI/QEA.

## Flujo

```mermaid
flowchart LR
  UI[Publish: QEA] --> Save[Guardar diagrama activo]
  Save --> API[JWT + permisos + bloqueo colaborativo]
  API --> XMI[XMI autorizado y extensión EA]
  XMI --> Writer[QeaWriter]
  Base[Plantilla oficial SQLite] --> Writer
  Writer --> Check[Transacción e integrity_check]
  Check --> Download[Descarga .qea]
```

- `GET /api/qea/export/:diagramId`: diagrama actual.
- `GET /api/qea/project/:projectId`: un repositorio con un paquete por diagrama.
- Permisos de lectura y restricciones multiusuario equivalentes a XMI. Si un diagrama
  falla, no se entrega una exportación parcial del proyecto.
- No persiste datos ni cambia IDs en PostgreSQL. Los identificadores internos de XMI/QEA son
  los del documento XMI generado; los IDs enteros de SQLite se asignan en la copia.
- El frontend bloquea solicitudes repetidas, informa del inicio y resultado, y aborta
  si no puede guardar el documento activo antes de solicitar el archivo.

## Datos materializados

Paquetes y objetos asociados; nodos y estereotipos simples; atributos, operaciones y
parámetros presentes en XMI; conexiones y multiplicidades; diagramas, colores,
rectángulos, estilos y rutas; mensajes con sus campos privados y conexión principal.
Las coordenadas verticales de `t_diagramobjects` se almacenan negativas, como EA.
Los mensajes de comunicación usan `SourceIsAggregate` para referenciar el conector
principal, según el repositorio de ejemplo. Los valores SQL siempre se enlazan.

## Alcance y límites

Es un escritor del XMI interno, no un importador general de repositorios externos.
Hereda el alcance del exportador XMI (por ejemplo, notas flotantes excluidas allí).
No exporta usuarios, permisos del sistema, chat, auditoría, imágenes incrustadas ni
configuración de tecnologías MDG/perfiles avanzados de XMI/QEA. El proyecto se organiza
por diagrama; no fusiona objetos homónimos de diagramas distintos. La lectura de
varios diagramas es secuencial, no un snapshot transaccional global de PostgreSQL.

Los tests verifican SQLite, referencias, geometría, miembros, Unicode, aislamiento de
exportaciones y errores de autorización. Esto no certifica compatibilidad visual con
EA: la apertura, guardado y edición en una instalación de XMI/QEA siguen pendientes.
La generación ocurre en memoria; proyectos muy grandes podrían requerir un worker
para evitar ocupar el hilo de Node durante la escritura.

## Reporte de verificación de implementación

- Backend: 28 suites, 232 pruebas aprobadas; compilación Nest correcta.
- Frontend: 36 suites, 237 pruebas aprobadas; comprobación de fronteras correcta.
- Prueba del servicio compilado con el XMI de control de miembros: SQLite íntegro,
  1 diagrama, 23 conectores, 20 mensajes enlazados y ninguna referencia de extremo
  huérfana. Archivo diagnóstico: `/tmp/uml-studio-qea-smoke.qea` (no versionado).
- Las advertencias de reconexión en los tests del puente de conversaciones son esperadas.
- Pendiente: abrir y revisar el resultado en XMI/QEA. No se afirma una prueba visual real.

## Identidades de paquetes en proyectos mixtos

EA referencia un paquete como `EAPK_…` y a su objeto gráfico como `EAID_…`.
El escritor registra el alias explícito `model.package2` sobre el mismo `Object_ID`,
para resolver tanto conexiones como elementos gráficos. No crea objetos duplicados
ni acepta alias inferidos para referencias desconocidas. Las referencias realmente
inválidas siguen cancelando el archivo completo; el error incluye el índice del
documento y los IDs de la conexión y extremos faltantes, sin incluir su contenido.
La prueba de regresión combina clases y paquetes conectados en un mismo repositorio.

## Importación QEA (lector y reporte de implementación)

En **Archivo / Proyecto → Importar modelo → Importar QEA**, seleccionar un `.qea`,
revisar el inventario y marcar los diagramas. La confirmación crea copias nuevas en el
proyecto actual. No reemplaza el documento abierto ni requiere EA instalado.

### Flujo

```mermaid
sequenceDiagram
    participant UI as Plug-in XMI
    participant API as QeaController
    participant Reader as QeaReader / SQL.js
    participant SQL as DiagramService / PostgreSQL
    UI->>API: POST /qea/preview (multipart file)
    API->>Reader: Abrir copia en memoria y revisar esquema
    Reader-->>UI: Inventario, compatibilidad y advertencias
    UI->>API: POST /qea/import (file, projectId, diagramIds)
    API->>SQL: Comprobar permiso de escritura
    API->>Reader: Reconstruir selección y validar todos los AST
    API->>SQL: Crear lote en una sola transacción
    SQL-->>UI: IDs y nombres nuevos
    UI->>UI: Actualizar explorador, conservar lienzo activo
```

Ambas rutas requieren JWT. `diagramIds` es un array JSON de enteros positivos únicos
serializado como campo multipart; `projectId` debe ser UUID. Máximo 30 MiB por archivo,
500 diagramas en el inventario, 100 seleccionados y 2000 objetos por diagrama.
Las consultas usan nombres constantes y parámetros enlazados. Se exige cabecera SQLite,
tablas reales (no vistas), esquema QEA y `quick_check`; se activa `query_only` y se cierra
la base en `finally`. El archivo original nunca se modifica ni se escribe en disco.

`QeaReader` transforma objetos, rectángulos, colores BGR, atributos, operaciones y
parámetros. Reutiliza el extractor semántico XMI para relaciones y mensajes. Las rutas
`Mode`/`TREE` se interpretan por diagrama, incluyendo los estilos laterales y ortogonales.
Se excluyen relaciones ocultas; las relaciones con extremos no visibles se reportan.
Se conservan colores de mensajes cuando existe su conector de comunicación de origen.

Los IDs persistidos tienen forma `<nuevo-diagrama-UUID>:<identidad-EA>`: es una copia
independiente, no una regeneración para corregir errores de validación. Todos los extremos,
puertos y referencias asociativas usan el mismo espacio de nombres. El GUID de XMI/QEA permanece
en el sufijo. Un objeto compartido en XMI/QEA se convierte en una copia por diagrama; el editor
no implementa objetos semánticos compartidos entre documentos.

`DiagramService.persistAst` es la escritura común del guardado y la importación.
`importDiagrams` crea todos los diagramas dentro de la misma transacción; un fallo revierte
el lote. El modal impide reenviar mientras procesa y después de un éxito, incluso si falla
la recarga del explorador. Si se pierde la respuesta HTTP después del commit, revisar el
explorador antes de repetir: no existe todavía una clave de idempotencia de importación.

### Compatibilidad y límites

- Tipos EA: Logical, Use Case, Sequence, Collaboration, Package, Component y Deployment.
  El análisis se reconoce por los estereotipos UI, Controller. y Entity.
- Los tipos de objeto no compatibles se advierten y omiten. Diagramas con tipos o
  estereotipos no admitidos no son seleccionables. Se revisan antes de persistir.
- No se importan MDG, imágenes, fuentes, usuarios, auditoría ni configuración del repositorio.
  El editor calcula rutas y mensajes; no reproduce los puntos y posiciones manuales de XMI/QEA.
  El nombre del paquete aparece en la vista previa; no se recrea la jerarquía de paquetes
  como carpetas de proyecto. Los paquetes que son nodos visibles sí se importan.
- La cabecera de lifeline conserva el contrato de 60 px. Las apariencias que no existen
  en el AST (tipografías y bordes individuales, entre otras) no pueden conservarse.
- SQL.js procesa en el proceso NestJS. Los límites acotan archivos, pero no sustituyen
  aislamiento mediante workers y cuotas de CPU para cargas hostiles o muchos usuarios.

### Verificación

Las pruebas cubren reconstrucción de geometría, miembros y mensajes, todos los modos de
línea, negro como color válido, relaciones ocultas, selección inválida, permisos y archivos
incorrectos. Una prueba SQL.js con entidades reales comprueba referencias entre copias y
rollback de un lote; no demuestra concurrencia PostgreSQL.
El modal prueba selección explícita, envío único, errores y actualización del explorador.
Se leyó `docs/parcial.qea` sin modificarlo: 53 diagramas, 51 seleccionables y advertencias
en cinco. La inspección automatizada no equivale a validación visual de todos sus diagramas.

### Corrección de despliegues

El tipo explícito `deployment` se exporta como `Deployment`, incluso si contiene componentes.
Los nodos físicos conservan `Node`, `Device` y `ExecutionEnvironment`, sus dimensiones y
color. El lector también reconoce la variante nativa de XMI/QEA `Node` con estereotipo
`executionEnvironment` o `device`. Los componentes y artefactos contenidos conservan su tipo.
Las pruebas de ida y vuelta cubren un despliegue mixto y ambas representaciones de entornos.

Los QEA generados antes de esta corrección podían declarar `Component` y serializar nodos
físicos como clases. Volver a exportar desde el diagrama original y luego importar el archivo
nuevo: no se adivina el tipo a partir del nombre ni se modifican diagramas ya persistidos.
