# 07 — Mapa de directorios y flujos

[Volver al índice](README.md)

## Dónde vive cada responsabilidad

| Ruta desde `backend/` | Responsabilidad |
| --- | --- |
| `src/main.ts`, `src/app.module.ts` | Arranque HTTP y composición de módulos. |
| `src/common/decorators/` | Declaración de rutas públicas y extracción del usuario. |
| `src/common/guards/` | Autenticación global. |
| `src/common/filters/`, `interceptors/` | Errores y formato transversal de respuestas. |
| `src/config/` | Base de datos, JWT, CORS y diferencias entre motores SQL. |
| `src/modules/auth/` | Identidad, contraseña, JWT y perfil. |
| `src/modules/projects/` | Proyectos, roles, sesiones y colaboración Socket.IO. |
| `src/modules/diagrams/` | AST, entidades de grafo, transacciones y recibos. |
| `src/modules/code-generator/` | XMI, motores, plantillas y artefactos. |
| `src/modules/conversations/` | Puente autorizado con FastAPI y aplicación de propuestas. |
| `test/` | Configuración y pruebas de integración/e2e existentes. |
| `docs/` | Reportes, referencias históricas y migraciones SQL. |
| `guia-desarrollador/` | Documentación de la implementación vigente. |
| `.agents/skills/` | Instrucciones de trabajo específicas del backend. |

Dentro de los módulos grandes, `controllers/` adapta el transporte, `dtos/` define fronteras,
`services/` contiene casos de uso, `repositories/` encapsula consultas y `entities/` modela
persistencia. `conversations/` mantiene actualmente estos archivos en un paquete plano;
no crear capas vacías para reproducir una estructura nominal.

## Flujo HTTP ordinario

```mermaid
flowchart TD
  Request[Petición REST] --> Guard[JWT y usuario]
  Guard --> Validation[DTO y ValidationPipe]
  Validation --> Controller[Controlador]
  Controller --> Service[Servicio: permisos y caso de uso]
  Service --> Repository[Repositorio / transacción]
  Repository --> DB[(PostgreSQL)]
  Service --> Response[DTO de respuesta]
  Response --> Interceptor[Envoltura HTTP]
```

Las descargas y WebSockets tienen sus propios adaptadores de salida. El filtro de errores
uniforma excepciones HTTP; no copiar su envoltura a los contratos internos de FastAPI.

## Criterio para extender

Una regla del documento se implementa en diagramas; una regla de membresía, en proyectos;
la selección o invocación de un modelo, en FastAPI. Un nuevo tipo de nodo visual corresponde
a un plug-in del frontend y puede requerir ampliar el contrato persistente de forma coordinada.
Reutilizar servicios públicos del dominio y evitar que un controlador acceda a detalles de otro
controlador. No importar código TypeScript del frontend ni módulos Python para compartir contratos.
