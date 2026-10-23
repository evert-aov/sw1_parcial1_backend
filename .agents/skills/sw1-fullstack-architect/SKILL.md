---
name: sw1-fullstack-architect
description: >-
  Diseñar, implementar, depurar o revisar el backend de UML Collaborative Studio
  con NestJS 12, PostgreSQL, TypeORM y Socket.IO; mantener autenticación, permisos,
  persistencia AST, generación de artefactos y el puente autorizado con FastAPI.
---

# Arquitectura del backend de UML Collaborative Studio

Aplicar esta skill al backend y sus contratos afectados por la tarea. Las instrucciones
explícitas del usuario prevalecen; no autoriza despliegues, commits ni cambios fuera del encargo.

## Referencias progresivas

Desde esta carpeta, la raíz del backend está tres niveles arriba.

| Área | Referencia |
| --- | --- |
| Arranque, versiones y entorno | [Arquitectura](../../../guia-desarrollador/00-ARQUITECTURA-Y-CONFIGURACION.md), [package.json](../../../package.json). |
| Entidades y transacciones | [Persistencia](../../../guia-desarrollador/01-BASE-DE-DATOS-Y-MODELO-RELACIONAL.md). |
| JWT, roles y HTTP | [Seguridad](../../../guia-desarrollador/02-AUTENTICACION-Y-SEGURIDAD.md). |
| Salas y bloqueos | [Colaboración](../../../guia-desarrollador/03-PROYECTOS-Y-COLABORACION-TIEMPO-REAL.md). |
| DTO del grafo | [AST](../../../guia-desarrollador/04-DIAGRAMAS-Y-PERSISTENCIA-AST.md). |
| XMI, ZIP y plantillas | [Generación](../../../guia-desarrollador/05-INTEROPERABILIDAD-XMI-Y-GENERACION-CODIGO.md). |
| Chat y propuestas | [Puente IA](../../../guia-desarrollador/06-ASISTENTE-INTELIGENCIA-ARTIFICIAL.md), [guía FastAPI](../../../../ia/guia-desarrollador/README.md). |
| Ubicación de código y pruebas | [Mapa](../../../guia-desarrollador/07-MAPA-DE-DIRECTORIOS-Y-FLUJOS.md), [operación](../../../guia-desarrollador/08-PRUEBAS-Y-OPERACION.md). |

Leer solo los capítulos necesarios y contrastarlos con la implementación. Verificar NestJS 12,
TypeORM y engines desde dependencias instaladas; no copiar ejemplos de una versión antigua.

## Límites de implementación

- Mantener controladores como adaptadores HTTP, servicios como casos de uso y repositorios para persistencia.
- Obtener identidad mediante JWT/`@CurrentUser()` y comprobar acceso a cada recurso en servidor. No confiar en roles enviados por el navegador.
- Usar DTO explícitos y conservar la validación global de propiedades desconocidas. No ampliar `any` heredados.
- La base se define por entidades y migraciones vigentes. Los IDs de nodos/conexiones son texto; no imponer UUID ni un número fijo de tablas.
- Conservar transacciones `dataSource.transaction(...)`, serialización por diagrama y recibos idempotentes de propuestas.
- Socket.IO usa `/collaboration` y `diagram_${diagramId}`. El gateway actual acepta identidad del payload sin validar JWT: no afirmar que el guard REST protege sockets. Consultar la limitación documentada antes de extender ese protocolo. Completar autoguardados antes del snapshot/aplicación y respetar bloqueos ajenos.
- Los mapas en memoria del gateway no coordinan automáticamente varias instancias. Documentar cualquier cambio de modelo de concurrencia.

## Puente de IA y aplicación

`conversations/` consume FastAPI por HTTP; no invoca proveedores de modelos ni lee su entorno.
Solo `AI_SERVICE_URL` y `AI_SERVICE_TOKEN` configuran ese puente. Mantener el token separado del JWT.
NestJS obtiene identidad, permisos, snapshot y revisión; FastAPI es dueño del historial.

Normalizar únicamente alias reconocidos en `proposal-ast.adapter.ts`, sin descartar propiedades
para ocultar errores. Validar el DTO completo, referencias, unicidad y límites del grafo.
Una propuesta requiere revisión humana y permiso de escritura; rechazar revisión obsoleta con conflicto.
Guardar AST y recibo SQL en la misma transacción; confirmar en MongoDB después. Un reintento
debe reconocer el recibo sin volver a sobrescribir el documento. No prometer transacción distribuida.

Para errores, conservar códigos/rutas de validación útiles sin publicar adjuntos, claves ni
respuestas privadas de proveedores. Mantener la envoltura HTTP del backend distinta del JSON interno.

## Verificación y entrega

Ejecutar `npm test -- --runInBand`; para código, también `npm run build`.
Si cambia un contrato, probar los consumidores pertinentes y casos de permisos, conflicto,
idempotencia y recuperación. No considerar SQL.js equivalente a PostgreSQL bajo concurrencia.

Documentar métodos y cambios en español, con identificadores/código en inglés. Revisar enlaces
relativos y comandos incluso en tareas solo documentales. Actualizar la guía del dominio,
preservar cambios ajenos y eliminar carpetas vacías generadas por movimientos.
Informar resultados y advertencias reales, sin conteos históricos como requisito de éxito.
