# 🤖 AGENTS.md - Directivas para Agentes de IA en el Backend

Este archivo es leído por los agentes de IA que operen dentro del workspace del **Backend**.

---

## 🎯 Skill Obligatoria: `sw1-fullstack-architect`

Lee y aplica estrictamente la skill del proyecto:
👉 [**`.agents/skills/sw1-fullstack-architect/SKILL.md`**](file:///backend/.agents/skills/sw1-fullstack-architect/SKILL.md)

---

## ⚙️ Reglas del Dev Senior Backend (NestJS + PostgreSQL)

1. **Estructura Modular**: Cada funcionalidad reside en `src/modules/<modulo>/` con sus propios controllers, services, dtos, entities y repositories.
2. **Esquema de Base de Datos**: Respeta las 10 tablas de [`schema.sql`](file:///backend/schema.sql). Claves primarias siempre en `UUID v4`.
3. **Transaccionalidad**: Usa `withTransaction()` para operaciones atómicas multi-tabla.
4. **Seguridad**: Todas las rutas requieren JWT salvo que se marquen con `@Public()`. Obtén el usuario con `@CurrentUser()`.
5. **Colaboración WebSockets**: Conexiones aisladas en salas `project_${projectId}` en `CollaborationGateway`. Respeta el protocolo de candados de nodo (*Node Locking*).
6. **Consultar la Guía**: Antes de modificar código, consulta [`guia-desarrollador/README.md`](file:///backend/guia-desarrollador/README.md).
7. **Verificación**: Siempre ejecuta `npm test` antes de finalizar.
