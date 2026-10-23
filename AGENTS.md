# AGENTS.md — Backend NestJS 12

Aplicar la skill [sw1-fullstack-architect](.agents/skills/sw1-fullstack-architect/SKILL.md)
y consultar la [guía del desarrollador](guia-desarrollador/README.md) antes de modificar
contratos o persistencia. Las instrucciones explícitas del usuario prevalecen.

## Reglas del backend

1. **Módulos por dominio**: controladores delgados, servicios de aplicación, DTO validados y repositorios. Mantener la estructura existente sin crear capas vacías.
2. **Versiones**: NestJS 12 según `package.json`; comprobar paquetes instalados y engines antes de actualizar APIs.
3. **Persistencia**: entidades registradas en `src/config/database.config.ts` y migraciones vigentes. No imponer diez tablas ni UUID a todos los IDs del grafo.
4. **Transacciones**: conservar guardado atómico con `dataSource.transaction(...)`, revisión y recibos de propuestas. SQL.js no demuestra concurrencia PostgreSQL.
5. **Seguridad**: JWT salvo `@Public()`, identidad mediante `@CurrentUser()` y autorización por recurso en el servidor.
6. **Colaboración**: namespace `/collaboration`, salas `diagram_${diagramId}`, sesiones y bloqueos. No confundirlo con sincronización del historial de chat.
7. **IA**: `conversations/` es un puente HTTP autorizado a FastAPI. Credenciales Google/Ollama y MongoDB permanecen en `ia/.env`; el token interno no reutiliza JWT.
8. **AST**: respetar IDs y DTO canónico. Normalizar únicamente alias conocidos; rechazar conflictos, referencias inválidas y campos desconocidos.
9. **Documentación**: código en inglés, métodos y guías documentados en español. Actualizar el capítulo y consumidores afectados; no incluir secretos.
10. **Verificación**: ejecutar `npm test -- --runInBand` antes de finalizar y `npm run build` para cambios de código. Ejecutar suites de consumidores si cambia una frontera.

Eliminar directorios vacíos que resulten de reorganizaciones. No sobrescribir cambios ajenos
ni crear commits salvo solicitud. Reportar advertencias y límites de verificación por separado.
