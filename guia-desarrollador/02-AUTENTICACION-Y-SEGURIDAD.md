# 02 — Autenticación, autorización y contratos HTTP

[Volver al índice](README.md)

## Identidad

El [controlador de autenticación](../src/modules/auth/controllers/auth.controller.ts) expone:

| Método y ruta | Acceso |
| --- | --- |
| `POST /api/auth/register` | Público; registro validado. |
| `POST /api/auth/login` | Público; devuelve la sesión JWT. |
| `GET /api/auth/me` | Usuario autenticado. |
| `PATCH /api/auth/me` | Actualización del perfil autenticado. |

La estrategia Passport valida el bearer token y resuelve al usuario. Las contraseñas se
procesan con bcrypt; los DTO de respuesta no deben exponer su hash.
El guard global permite excepciones declaradas con `@Public()`; los controladores obtienen
identidad con `@CurrentUser()`. Un ID enviado en el cuerpo no reemplaza al usuario del JWT.

## Permisos

Los roles de membresía son `OWNER`, `EDITOR` y `VIEWER`, definidos en
[project-role.enum.ts](../src/modules/projects/entities/project-role.enum.ts).
La propiedad del proyecto y los permisos de escritura se resuelven en servicios de dominio.
Autenticación válida no implica acceso a cualquier `diagramId`.

Revalidar acceso antes de historial, adjuntos y operaciones de chat. Una propuesta requiere
además permiso de escritura, ausencia de bloqueos ajenos y revisión vigente del documento.
El servicio interno FastAPI confía en NestJS para esa autorización; no recibe el JWT del navegador.

## Validación y respuestas

La `ValidationPipe` global transforma DTO, aplica whitelist y rechaza propiedades desconocidas.
Para entradas externas usar DTO explícitos; no ampliar usos heredados de `any`.

Las respuestas JSON ordinarias usan
[TransformInterceptor](../src/common/interceptors/transform.interceptor.ts):

```json
{"statusCode": 200, "data": {}, "timestamp": "2026-10-22T00:00:00.000Z"}
```

Los errores usan [HttpExceptionFilter](../src/common/filters/http-exception.filter.ts), con
`statusCode`, `timestamp`, `path`, `method` y `error`. Los detalles estructurados de una propuesta
inválida están en `error.code` y `error.issues`; no asumir que llegan en la raíz.
Las descargas que escriben directamente la respuesta HTTP entregan bytes, no esta envoltura JSON.

## Separación de secretos

- `JWT_SECRET`: solo NestJS, autentica usuarios.
- `AI_SERVICE_TOKEN`: compartido con FastAPI, autentica el puente interno.
- Credenciales Google/Ollama y MongoDB: configuración del microservicio de IA.

No registrar tokens, adjuntos ni respuestas privadas de proveedores al diagnosticar errores.
CORS se comparte entre HTTP y Socket.IO; una lista de orígenes no sustituye autenticación ni permisos.
