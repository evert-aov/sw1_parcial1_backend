# 00 - Arquitectura y Configuración del Backend

## 1. Visión General del Sistema
El backend es una API RESTful y Gateway WebSocket en tiempo real construida con **NestJS 11** y **TypeScript**, aplicando los principios de la **Capa General de la Aplicación** del libro de referencia del **Proceso Unificado de Desarrollo de Software (PUDS)**.

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                       CLIENTES (Angular 22 / Electron)                      │
└───────────────────────┬─────────────────────────────┬───────────────────────┘
                        │ HTTP REST (JSON)            │ WebSockets (Socket.IO)
                        ▼                             ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                      NESTJS 11 BACKEND APPLICATION                          │
│                                                                             │
│  ┌───────────────────────┐  ┌─────────────────────────────────────────────┐ │
│  │   PIPELINE GLOBAL     │  │                  MÓDULOS                    │ │
│  │ ├── JwtAuthGuard      │  │ ├── AuthModule        ├── DiagramsModule    │ │
│  │ ├── HttpExceptionFilt │  │ ├── ProjectsModule    ├── CodeGeneratorMod  │ │
│  │ └── TransformIntercep │  │ └── AiAssistantModule                       │ │
│  └───────────────────────┘  └─────────────────────────────────────────────┘ │
│                                       │                                     │
│                                       ▼                                     │
│  ┌────────────────────────────────────────────────────────────────────────┐ │
│  │                 CAPA DE ACCESO A DATOS (TypeORM + pg)                  │ │
│  │       Pool de conexiones persistente con transacciones seguras         │ │
│  └────────────────────────────────────┬───────────────────────────────────┘ │
└───────────────────────────────────────┼─────────────────────────────────────┘
                                        ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                         POSTGRESQL 16 (10 Tablas)                           │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Estructura de Directorios

```
backend/
├── dist/                      # Código compilado para producción
├── src/
│   ├── app.controller.ts      # Endpoint raíz de health check y metadatos
│   ├── app.module.ts          # Módulo raíz que ensambla todas las dependencias
│   ├── app.service.ts         # Métodos utilitarios del módulo raíz
│   ├── main.ts                # Punto de entrada (bootstrap), CORS y prefijo /api
│   ├── common/                # Infraestructura compartida reutilizable
│   │   ├── decorators/        # @CurrentUser(), @Public()
│   │   ├── filters/           # HttpExceptionFilter (captura de errores unificada)
│   │   ├── guards/            # JwtAuthGuard (seguridad por defecto en todas las rutas)
│   │   └── interceptors/      # TransformInterceptor (formato estándar de respuesta)
│   ├── config/                # Configuraciones tipadas del sistema
│   │   ├── cors.config.ts     # Configuración de orígenes permitidos
│   │   ├── database.config.ts # Conexión a PostgreSQL (TypeORM + Pool pg)
│   │   ├── database.helper.ts # Helpers para transacciones y queries dinámicas
│   │   └── jwt.config.ts      # Parámetros del token JWT (secreto, expiración)
│   └── modules/               # Módulos de dominio funcional (Alta Cohesión)
│       ├── auth/              # Registro, Login, Perfil de Usuario
│       ├── projects/          # Proyectos, Colaboradores, WebSockets
│       ├── diagrams/          # CRUD de Diagramas, AST, Versionado
│       ├── code-generator/    # Parser XMI, Mustache Spring/Flutter
│       └── ai-assistant/      # Google Gemini 2.0, prompts y visión
├── test/                      # Tests e2e
├── schema.sql                 # DDL oficial de PostgreSQL (10 tablas)
└── package.json               # Dependencias y scripts de ejecución
```

---

## 3. Ciclo de Vida de una Petición HTTP

Cualquier petición que entra al servidor viaja a través de una canalización estricta:

1. **CORS Middleware (`src/config/cors.config.ts`)**:
   - Valida el origen de la petición (`localhost:4200`, `file://` para Electron o dominios de producción).
2. **Global Auth Guard (`src/common/guards/jwt-auth.guard.ts`)**:
   - Por defecto, **todas las rutas están protegidas** mediante JWT.
   - Si una ruta tiene el decorador `@Public()`, el guard permite el paso sin validar el header `Authorization`.
   - En rutas protegidas, decodifica el token y monta el objeto `UserPayload` en `request.user`.
3. **Pipes de Validación (`ValidationPipe` en `main.ts`)**:
   - Transforma los payloads a instancias de sus clases DTO (`transform: true`).
   - Rechaza propiedades desconocidas que no pertenezcan al contrato (`whitelist: true`, `forbidNonWhitelisted: true`).
4. **Controlador (`@Controller()`)**:
   - Extrae parámetros (`@Param`), cuerpo (`@Body`), consultas (`@Query`) y el usuario actual (`@CurrentUser()`).
5. **Servicio (`@Injectable()`)**:
   - Ejecuta las reglas de negocio, valida restricciones de dominio y realiza consultas transaccionales.
6. **Transform Interceptor (`src/common/interceptors/transform.interceptor.ts`)**:
   - Envuelve cualquier retorno exitoso en una estructura canónica:
     ```json
     {
       "success": true,
       "statusCode": 200,
       "data": { ... },
       "timestamp": "2026-10-15T22:00:00.000Z"
     }
     ```
7. **Http Exception Filter (`src/common/filters/http-exception.filter.ts`)**:
   - Si ocurre un error (`NotFoundException`, `UnauthorizedException`, `BadRequestException` o `Error`), captura la excepción y emite:
     ```json
     {
       "success": false,
       "statusCode": 404,
       "message": "El diagrama solicitado no existe",
       "error": "Not Found",
       "timestamp": "2026-10-15T22:00:00.000Z",
       "path": "/api/diagrams/123"
     }
     ```

---

## 4. Scripts del `package.json`

| Comando | Acción |
| :--- | :--- |
| `npm run start:dev` | Arranca el servidor NestJS en modo desarrollo con recarga automática (`--watch`). |
| `npm run build` | Compila TypeScript a JavaScript estándar en el directorio `dist/` usando el compilador optimizado. |
| `npm run start:prod` | Ejecuta la versión compilada para despliegue en producción (`node dist/main.js`). |
| `npm test` | Ejecuta la suite de pruebas unitarias automatizadas con **Jest** (22 test suites, 191 tests). |
| `npm run test:watch` | Ejecuta Jest en modo interactivo mientras se editan archivos. |
| `npm run test:cov` | Genera un reporte detallado de cobertura de código. |
