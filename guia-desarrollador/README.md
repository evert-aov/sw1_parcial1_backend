# Guía del desarrollador — NestJS 12 y servicios de aplicación

El backend de UML Collaborative Studio autentica usuarios, autoriza proyectos y diagramas,
persiste el AST en PostgreSQL y coordina la colaboración con Socket.IO. Su organización es
modular: controladores, servicios, contratos y persistencia por dominio. La arquitectura
microkernel corresponde al frontend; no convierte cada módulo NestJS en un plug-in.

FastAPI es dueño del chat persistente, contexto y proveedores de IA. NestJS actúa como puerta
de acceso y es la única autoridad para aplicar una propuesta al documento.

## Contenido

| Capítulo | Tema |
| --- | --- |
| [00 — Arquitectura y configuración](00-ARQUITECTURA-Y-CONFIGURACION.md) | Arranque, módulos, entorno y límites entre servicios. |
| [01 — Base de datos](01-BASE-DE-DATOS-Y-MODELO-RELACIONAL.md) | Entidades, identificadores, transacciones y recibos de propuestas. |
| [02 — Autenticación y seguridad](02-AUTENTICACION-Y-SEGURIDAD.md) | JWT, permisos, DTO y respuestas HTTP. |
| [03 — Proyectos y colaboración](03-PROYECTOS-Y-COLABORACION-TIEMPO-REAL.md) | Miembros, sesiones, salas por diagrama y bloqueos. |
| [04 — Diagramas y AST](04-DIAGRAMAS-Y-PERSISTENCIA-AST.md) | Contrato del grafo, persistencia y concurrencia. |
| [05 — XMI y generación](05-INTEROPERABILIDAD-XMI-Y-GENERACION-CODIGO.md) | Interoperabilidad, plantillas, ZIP y S3. |
| [06 — Chat e IA](06-ASISTENTE-INTELIGENCIA-ARTIFICIAL.md) | Puente FastAPI, medios, propuestas y recuperación. |
| [07 — Directorios y flujos](07-MAPA-DE-DIRECTORIOS-Y-FLUJOS.md) | Dónde implementar y cómo circulan las solicitudes. |
| [08 — Pruebas y operación](08-PRUEBAS-Y-OPERACION.md) | Verificación, diagnóstico y límites actuales. |
| [09 — Suite CASE de Ingeniería](09-SUITE-CASE-INGENIERIA.md) | Repositorio Central (OMS), Diccionario, Reglas, Baselines, Ing. Inversa, SRS/SDD, Pruebas, Gestión y Prototipos. |

## Inicio rápido

Desde `backend/`, con PostgreSQL disponible y `.env` configurado:

```sh
npm install
npm run start:dev
```

La API usa `http://localhost:4000/api`; Swagger se publica en `/api/docs`.
Socket.IO usa el namespace `/collaboration`. El chat requiere además MongoDB y FastAPI en
`http://127.0.0.1:8000`. Seguir su [guía de arranque](../../ia/guia-desarrollador/00-ARQUITECTURA-Y-CONFIGURACION.md).

Las versiones y comandos se contrastan con [package.json](../package.json), el lockfile
cuando exista y los paquetes instalados. La línea actual usa NestJS 12; no reutilizar requisitos
de Node o APIs de una guía anterior sin verificar los `engines` de las dependencias instaladas.

## Verificación

```sh
npm test -- --runInBand
npm run build
```

Ejecutar también las suites de los consumidores cuando cambien contratos compartidos.
No fijar un número histórico de pruebas como requisito. Informar errores y advertencias por separado.

## Reglas de contribución

- Alta cohesión por dominio y bajo acoplamiento mediante servicios y DTO explícitos.
- Mantener permisos en el servidor, incluso si el frontend oculta una acción.
- Preservar documentos e identificadores; validar el AST antes de persistirlo.
- Código e identificadores nuevos en inglés; documentación de métodos y guías en español.
- No incorporar credenciales de proveedores ni conexión MongoDB al backend.
- Actualizar el capítulo afectado y la [skill del backend](../.agents/skills/sw1-fullstack-architect/SKILL.md).

Ver también las guías del [frontend](../../frontend/guia-desarrollador/README.md) y de
[FastAPI](../../ia/guia-desarrollador/README.md). Esta guía describe la implementación vigente;
los documentos históricos de `docs/modules/` deben contrastarse con el código antes de reutilizar ejemplos.

La entrega inmediata del chat, la voz fija de Kanon y los subtítulos alineados se describen en
[Kanon: sincronización y reporte](../../ia/docs/kanon-realtime/README.md).
