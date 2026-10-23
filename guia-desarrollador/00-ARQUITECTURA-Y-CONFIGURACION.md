# 00 — Arquitectura y configuración

[Volver al índice](README.md)

## Responsabilidades y dependencias

```mermaid
flowchart LR
  Browser[Angular 22 / Electron] -->|REST y JWT| Nest[NestJS 12]
  Browser <-->|Socket.IO| Nest
  Nest --> SQL[(PostgreSQL: documento y permisos)]
  Nest -->|HTTP interno autenticado| AI[FastAPI: conversación e IA]
  AI --> Mongo[(MongoDB: historial y turnos)]
  AI --> Providers[Ollama / Vertex / Gemini]
```

El navegador no recibe secretos de proveedores ni se conecta directamente a MongoDB o FastAPI.
Los módulos registrados en [app.module.ts](../src/app.module.ts) son `AuthModule`,
`ProjectsModule`, `DiagramsModule`, `CodeGeneratorModule` y `ConversationsModule`.

[main.ts](../src/main.ts) configura `/api`, validación global, guard JWT, filtro de errores,
interceptor de respuestas, CORS y Swagger. Los controladores traducen HTTP; los servicios
implementan casos de uso y los repositorios encapsulan acceso a entidades.

## Configuración por propietario

| Variables en `backend/.env` | Uso |
| --- | --- |
| `PORT` | Puerto HTTP, 4000 por defecto. |
| `DB_TYPE` | `postgres` por defecto; `sqlite`/`sqljs` seleccionan el adaptador SQL.js. |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASS`, `DB_NAME` | PostgreSQL; puerto 5432 y base `uml_studio_db` por defecto. |
| `DB_SYNCHRONIZE`, `DB_LOGGING`, `NODE_ENV` | Sincronización, diagnóstico y entorno. |
| `SQLITE_PATH` | Archivo usado por SQL.js, `database.sqlite` por defecto. |
| `JWT_SECRET`, `JWT_EXPIRES_IN` | Autenticación de usuarios; expiración predeterminada `7d`. |
| `CORS_ORIGINS`, `FRONTEND_URL` | Orígenes permitidos, añadidos a los orígenes predeterminados del código. |
| `AI_SERVICE_URL` | URL interna de FastAPI, `http://127.0.0.1:8000`. |
| `AI_SERVICE_TOKEN` | Secreto compartido exclusivamente para el puente NestJS–FastAPI. |
| `AWS_REGION`, `AWS_S3_ARTIFACTS_BUCKET`, `AWS_S3_BUCKET_NAME` | Configuración opcional de artefactos S3. |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | Credenciales opcionales de almacenamiento; no son credenciales de IA. |

Consultar [database.config.ts](../src/config/database.config.ts),
[jwt.config.ts](../src/config/jwt.config.ts) y [cors.config.ts](../src/config/cors.config.ts).
Configurar un `JWT_SECRET` propio: el fallback del código no sirve como secreto de despliegue.
El token interno debe coincidir con `ia/.env` y ser independiente del JWT.

Las variables `GEMINI_API_KEY`, `GCP_PROJECT_ID`, `GCP_LOCATION`, `CHAT_*`, `OLLAMA_BASE_URL`
y `MONGODB_*` pertenecen a FastAPI. No restaurar lectura de `backend/.env` desde Python.

## Versiones verificadas

En esta revisión están instalados NestJS Core 12.0.1 y TypeORM 1.1.0. Este último declara
Node `^20.19.0 || ^22.13.0 || >=24.11.0`; no basta con cualquier Node 20 o 22.
Si se comparte runtime con el frontend, comprobar además los engines de Angular CLI.
Estos datos describen la revisión actual y deben revisarse al actualizar dependencias.

## Arranque y compilación

```sh
npm run start:dev
npm run build
npm run start:prod
```

Ejecutar cada comando según la fase necesaria; `start:prod` utiliza el resultado de la compilación.
NestJS escucha en `0.0.0.0`. El binding y los orígenes CORS son decisiones distintas.
El cuerpo HTTP global admite hasta 50 MB, pero los contratos de chat imponen límites menores.
No usar ese máximo global como tamaño permitido de adjuntos.
