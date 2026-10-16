# 📖 Guía Integral del Desarrollador - Backend (NestJS + PostgreSQL + WebSockets)

Bienvenido a la **Guía Integral del Desarrollador del Backend**. Este compendio ha sido redactado por el Arquitecto de Software para que cualquier desarrollador o desarrolladora que se incorpore al proyecto comprenda con exactitud matemática y conceptual cómo está estructurado, implementado y cómo extender cada uno de los subsistemas del backend.

---

## 🗺️ Mapa de Contenidos

Esta guía está organizada modularmente en **7 capítulos exhaustivos**:

| Capítulo | Documento | Descripción Temática |
| :--- | :--- | :--- |
| **00** | [Arquitectura y Configuración](file:///mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/backend/guia-desarrollador/00-ARQUITECTURA-Y-CONFIGURACION.md) | Visión holística, stack tecnológico, Capas PUDS, ciclo de peticiones, arranque local y variables `.env`. |
| **01** | [Base de Datos y Modelo Relacional](file:///mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/backend/guia-desarrollador/01-BASE-DE-DATOS-Y-MODELO-RELACIONAL.md) | Las 10 tablas oficiales en PostgreSQL, claves UUID, constraints, pool de conexiones y transacciones. |
| **02** | [Autenticación y Seguridad](file:///mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/backend/guia-desarrollador/02-AUTENTICACION-Y-SEGURIDAD.md) | JWT, Bcrypt, guards globales (`JwtAuthGuard`), decoradores `@CurrentUser` y `@Public`, filtros e interceptores. |
| **03** | [Proyectos y Colaboración en Tiempo Real](file:///mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/backend/guia-desarrollador/03-PROYECTOS-Y-COLABORACION-TIEMPO-REAL.md) | Gestión de proyectos, roles de miembros, rooms en Socket.IO, eventos WebSocket, bloqueos de nodos y sincronización Yjs. |
| **04** | [Diagramas y Persistencia AST](file:///mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/backend/guia-desarrollador/04-DIAGRAMAS-Y-PERSISTENCIA-AST.md) | Árbol de Sintaxis Abstracta (AST) de 7 diagramas UML, versionado incremental y persistencia atómica en base de datos. |
| **05** | [Interoperabilidad XMI y Generación de Código](file:///mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/backend/guia-desarrollador/05-INTEROPERABILIDAD-XMI-Y-GENERACION-CODIGO.md) | Parser y exportador de XMI 2.1 (Enterprise Architect), plantillas Mustache para Spring Boot 3 y Flutter. |
| **06** | [Asistente de Inteligencia Artificial](file:///mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/backend/guia-desarrollador/06-ASISTENTE-INTELIGENCIA-ARTIFICIAL.md) | Integración con Google Gemini 2.0, prompts especializados en ingeniería de software y visión computacional sobre bocetos. |

---

## ⚡ Guía de Inicio Rápido (Onboarding)

### 1. Prerrequisitos de Entorno
* **Node.js**: `v20.x` o superior (LTS recomendado).
* **NPM**: `v10.x` o superior.
* **PostgreSQL**: `v15.x` o `v16.x` en ejecución local o en contenedor Docker.

### 2. Configuración de Variables de Entorno
Copia el archivo de ejemplo y configura tus credenciales locales:
```bash
cp .env.example .env
```

Variables mínimas requeridas en `.env`:
```env
PORT=3000
NODE_ENV=development

# Base de Datos
DB_HOST=localhost
DB_PORT=5432
DB_USERNAME=postgres
DB_PASSWORD=tu_password
DB_DATABASE=sw1_parcial1

# Seguridad JWT
JWT_SECRET=tu_clave_secreta_super_segura_jwt_2026
JWT_EXPIRATION=7d

# Google Gemini AI (Opcional para Asistente)
GEMINI_API_KEY=tu_api_key_de_google_ai_studio
```

### 3. Cargar el Esquema de Base de Datos
Ejecuta el script SQL oficial ubicado en la raíz del backend:
```bash
psql -U postgres -d sw1_parcial1 -f schema.sql
```

### 4. Instalación y Ejecución en Desarrollo
```bash
# Instalar dependencias
npm install

# Levantar servidor en modo desarrollo (recarga en caliente con swc)
npm run start:dev

# Ejecutar las 191 pruebas unitarias automatizadas con Jest
npm test
```

---

## 📐 Principios de Diseño que Rigen este Backend
1. **Separación de Responsabilidades (SoC)**: Los controladores solo reciben peticiones HTTP o mensajes WebSocket y delegan inmediatamente la lógica a los servicios.
2. **Bajo Acoplamiento y Alta Cohesión**: Cada módulo en `src/modules/` encapsula sus propias entidades, DTOs, controladores y repositorios.
3. **Mapeo Tipado Estricto**: Todo payload entrante está validado mediante `class-validator` y `class-transformer`.
4. **Respuestas Canónicas Unificadas**: `TransformInterceptor` garantiza que todas las respuestas HTTP tengan la forma `{ success: true, data: ..., timestamp: ... }`.
