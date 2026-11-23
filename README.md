# 🚀 UML/ER Studio - Backend API

Servicio backend de alto rendimiento desarrollado con **NestJS 12**, **TypeORM**, **PostgreSQL** y **Socket.io**. Proporciona la infraestructura REST y en tiempo real para el modelado colaborativo de **9 tipos de diagramas UML** (Clases, Casos de Uso, Secuencia, Comunicación, Paquetes, Análisis de Clases BCE, Capas Arquitectónicas, Componentes y Despliegue), soporte extensible para **estereotipos UML**, puente HTTP al microservicio **FastAPI**, que concentra conversación y modelos (**Vertex/Gemini** y **Ollama Qwen2.5-Coder 14B**), interoperabilidad con suites CASE tradicionales (**XMI 2.1 2.1**) y compilación automática de diagramas a código fuente fullstack (**Spring Boot 3 + PostgreSQL** y **Flutter**).

> 📘 **Documentación Oficial para Desarrolladores**: Para consultar la arquitectura técnica detallada, base de datos, websockets, persistencia AST y generación de código, revisa la [**Guía Integral del Desarrollador del Backend**](guia-desarrollador/README.md).

---

## 📌 Tabla de Contenidos
1. [Características Principales](#-características-principales)
2. [Tipos de Diagrama y Estereotipos Soportados](#-tipos-de-diagrama-y-estereotipos-soportados)
3. [Arquitectura del Sistema](#-arquitectura-del-sistema)
4. [Módulos del Backend](#-módulos-del-backend)
5. [Requisitos Previos](#-requisitos-previos)
6. [Variables de Entorno](#-variables-de-entorno)
7. [Instalación y Ejecución](#-instalación-y-ejecución)
8. [Documentación de la API (Swagger)](#-documentación-de-la-api-swagger)
9. [Estructura del Código](#-estructura-del-código)
10. [Scripts Disponibles](#-scripts-disponibles)

---

## ✨ Características Principales

* **Soporte Multi-Diagrama Integral (9 Tipos de Diagramas UML)**:
  * **Diagrama de Clases (`class`)**: Modelado estructural de entidades, atributos tipados, visibilidad (`+`, `-`, `#`, `~`), operaciones con parámetros y tipos de retorno, multiplicidades ($0..1$, $1..*$, etc.) y relaciones completas (asociación, agregación, composición, herencia, dependencia, clase de asociación).
  * **Casos de Uso (`use_case`)**: Actores primarios/secundarios, casos de uso ovalados, límites del sistema y relaciones estereotipadas (`«include»`, `«extend»`).
  * **Diagrama de Secuencia (`sequence`)**: Líneas de vida verticales, mensajes síncronos, asíncronos y de respuesta/retorno, cálculo reactivo de barras de activación y persistencia temporal. Las cabeceras de las líneas de vida tienen altura fija `height: 60` y ancho adaptable al nombre; la línea discontinua conserva su longitud dinámica. Al guardar el AST, el backend ordena los mensajes según los puertos `_slot_N` y persiste en `messages` (JSONB) un `orderIndex` global desde 0. Conserva las etiquetas `sequenceNumber` explícitas importadas, tanto planas como jerárquicas; cuando faltan o son inválidas, genera grupos por actor (`1`, `1.1`, `1.2`, `2`, etc.). La exportación XMI utiliza ese orden y conserva la numeración como etiqueta EA. Distingue `appearance.seqno` (ordinal continuo desde 1) del `SeqNo` visual (con espacio antes de los retornos), exporta los puntos y flags de activación/inicio y separa el clasificador Actor de su línea de vida UML. Al importar, la cronología proviene primero de la geometría del diagrama, luego de `privatedata5` y finalmente de `appearance.seqno`, sin confundirla con la etiqueta visible. Si EA trae numeración plana o no incluye etiquetas numéricas, la importación genera grupos por actor (`1`, `1.1`, ..., `2`, `2.1`, ...) incluyendo los retornos dentro de su grupo; las etiquetas jerárquicas explícitas se conservan. Cargar o guardar desde el editor conserva la numeración importada; crear, mover o borrar mensajes recalcula los grupos por actor. Los diagramas antiguos mantienen el fallback por slots (incluidos índices locales todos en 0); basta volver a guardarlos para persistir el orden global, sin migración de tablas.
  * **Diagrama de Comunicación (`communication`)**: Red de interacción entre colaboradores con mensajes numerados secuencialmente ($1.0$, $1.1$, etc.) y flechas directivas de flujo.
  * **Diagrama de Paquetes (`package`)**: Estructuración modular de modelos con paquetes de pestaña y cuerpo, anidamiento jerárquico y dependencias de importación/acceso.
  * **Análisis de Clases / Modelo de Robustez (`class_analysis`)**: Diagramas de análisis de Ivar Jacobson basados en estereotipos BCE (**Boundary / Interfaz**, **Control / Lógica de Negocio**, **Entity / Datos**) y Actores para modelar la separación de responsabilidades y realizar casos de uso.
  * **Diagrama de Capas (`layered`)**: Modelado arquitectónico por niveles de abstracción (Presentación, Aplicación/Negocio, Dominio, Datos/Persistencia) mediante paquetes y cajas de agrupación (*Boundary Boxes*) con relaciones de dependencia controladas.
  * **Diagrama de Componentes (`component`)**: Representación de subsistemas y módulos ejecutables mediante componentes UML (con icono estándar de dos rectángulos incrustados y estereotipo `«component»`), puertos y relaciones de **Ensamble / Ball-and-Socket** (`assembly`), realización y asociación.
  * **Diagrama de Despliegue (`deployment`)**: Topologías de infraestructura física y virtual mediante nodos tridimensionales isométricos:
    * **Nodo de Computación (`node`)**: Servidores físicos y hosts.
    * **Dispositivo de Hardware (`device`)**: Dispositivos periféricos, sensores, terminales y gateways.
    * **Entorno de Ejecución (`executionEnvironment`)**: Servidores de aplicaciones, JVMs, contenedores Docker y gestores de bases de datos.
    * Relaciones de rutas de comunicación (`communication_path`), despliegue de artefactos (`deploy`), manifestación y dependencias de red.

* **Soporte Extensible de Estereotipos UML en Nodos y Relaciones**:
  * Persistencia nativa de la propiedad `stereotype` (por defecto `null`) en la tabla `uml_nodes` de PostgreSQL y en los DTOs de sincronización y persistencia AST.
  * Catálogo de estereotipos estándar soportados: `class`, `entity`, `control`, `view`, `implementation`, `process`, `realization`, `service`, `specification`, `subsystem`, `node`, `device`, `executionEnvironment`, con soporte adicional para cualquier estereotipo personalizado del usuario (`«mi_estereotipo»`).
  * Sincronización en tiempo real vía WebSocket Gateway de los estereotipos de nodos y conexiones.

* **Autenticación & Autorización Segura**: JWT con Bcrypt, guardias globales y decorador `@Public()` para rutas públicas.
* **Persistencia Relacional Avanzada**: Esquema relacional en PostgreSQL mapeando el Abstract Syntax Tree (AST) de clases y nodos UML (nodos, atributos, métodos, tipos de datos, multiplicidades, estereotipos y relaciones).
* **Colaboración en Tiempo Real de Alto Rendimiento (WebSockets)**:
  * Sincronización multiusuario por salas con **Socket.io** (cursores remotos, arrastre de nodos en vivo, bloqueo concurrente `lock_node` y chat integrado).
  * **Deduplicación de Broadcasts (`getBroadcastTarget` & `getServerBroadcastTarget`)**: Optimización de tráfico de red y consumo de memoria RAM/CPU en el servidor, encadenando selectores de destino para evitar envíos duplicados a clientes suscritos simultáneamente a la sala del proyecto y al canal del diagrama.
  * Persistencia en tiempo real de propiedades cromáticas personalizadas de nodos (`color`, `backgroundColor`, `borderColor`).
* **Chat grupal con IA mediante FastAPI**:
  * `ConversationService` valida identidad, permisos y propuestas; `AiServiceClient` comunica con FastAPI.
  * FastAPI mantiene historial en MongoDB y ejecuta Qwen2.5-Coder 14B o Google Vertex/Gemini.
  * Proveedores, modelos y credenciales pertenecen a `ia/.env`; NestJS solo configura el puente interno.
  * Las propuestas se revisan y aplican explícitamente, con revisión y recibo transaccional.
  * Ver [configuración y operación del chat](docs/CHAT-GRUPAL.md).
* **Generador de Código Fullstack Automatizado**:
  * **Spring Boot 3+ (Java 17/21)**: Arquitectura en capas limpia con servicios directos (`@Service`), entidades JPA con relaciones (`@OneToMany`, `@ManyToOne`, `@ManyToMany`), repositorios `JpaRepository`, DTOs y Mappers, controladores REST, scripts Flyway (`V1__create_tables.sql`) con soporte automático para claves primarias `BIGSERIAL` y `UUID` nativo (`pgcrypto`), configuración dual de Docker Compose (desarrollo local y despliegue autónomo con PostgreSQL 18).
  * **Flutter Móvil (Dart)**: Clean Architecture en capas (Data, Domain, Presentation), gestión de estado reactiva con **BLoC**, persistencia de sesión segura en `TokenStorageService`, pantalla de perfil con visualización del usuario conectado, y **Asistente IA On-Device Autónomo** que descarga automáticamente el modelo **Qwen 2.5 GGUF** (`qwen2.5-0.5b-instruct-q4_k_m.gguf` desde Hugging Face) ejecutando inferencia local vía `llama.cpp` en el propio dispositivo sin depender de servidores externos, complementado con un procesador semántico nativo para comandos CRUD y dictado por voz Speech-to-Text.
  * Previsualización de archivos en memoria y descarga empaquetada en formato `.zip` mediante `archiver`/`jszip`.
* **Interoperabilidad XMI 2.1**:
  * Exportación e importación bidireccional de esquemas XMI compatibles con **estándar XMI 2.1** integrada en el módulo de generación de código.
  * Versionado histórico de diagramas con capacidad de restauración de estados previos.
* **Suite CASE de Ingeniería Integrada (`CaseEngineeringModule` — `/api/projects/:projectId/case/*`)**:
  * **Repositorio Central (OMS) y Diccionario de Datos**: entidades canónicas únicas (`project_model_elements`), sincronización automática entre vistas, referencias cruzadas, análisis de impacto, consultas estructuradas, reutilización y eliminación global controlada.
  * **Consistencia y Motor de Reglas**: 9 reglas UML/cruzadas integradas + reglas metodológicas personalizadas por proyecto (`project_rule_configs`).
  * **Líneas Base (Baselines)**: snapshots completos de proyecto (`project_baselines`), comparación Diff y restauración atómica.
  * **Ingeniería Inversa Determinista**: parser multi-lenguaje (SQL DDL, TypeScript, Java y Python) a Diagramas de Clases UML.
  * **Documentación Formal SRS/SDD**, **Generador de Casos de Prueba (ASCII/CSV)**, **Gestión de Proyectos** (`project_tasks`, `project_reviews`) y **Prototipado UI Interactivo**.
* **Almacenamiento y Distribución en la Nube (Amazon S3)**:
  * Integración nativa con **AWS SDK v3** (`@aws-sdk/client-s3` y `@aws-sdk/s3-request-presigner`).
  * Almacenamiento seguro de paquetes `.zip` generados en buckets de **Amazon S3**.
  * Entrega mediante URLs prefirmadas (*Presigned URLs*) temporales y autenticadas con expiración configurable.
  * Soporte de autenticación dual: API keys (`AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY`) o asignación de **IAM Roles** de instancia EC2.

---

## 📐 Tipos de Diagrama y Estereotipos Soportados

### Tipos de Diagramas (`DiagramType` Enum)
| Clave Enum | Nombre del Diagrama | Elementos y Nodos Principales |
| :--- | :--- | :--- |
| `class` | Diagrama de Clases | Clases UML, Clases de Asociación, Atributos, Operaciones |
| `use_case` | Diagrama de Casos de Uso | Actores, Casos de Uso, Límites del Sistema |
| `sequence` | Diagrama de Secuencia | Líneas de Vida, Mensajes Síncronos/Asíncronos, Activaciones |
| `communication` | Diagrama de Comunicación | Colaboradores, Mensajes Secuenciales, Enlaces |
| `package` | Diagrama de Paquetes | Paquetes con pestaña y cuerpo, Dependencias |
| `class_analysis` | Análisis de Clases (BCE) | Boundary (Interfaz), Control (Gestor), Entity (Entidad), Actor |
| `layered` | Diagrama de Capas | Capas Arquitectónicas, Paquetes de Dominio, Cajas de Límite |
| `component` | Diagrama de Componentes | Componentes UML, Puertos, Interfaces, Cajas de Subsistema |
| `deployment` | Diagrama de Despliegue | Nodos 3D (`node`), Dispositivos (`device`), Entornos (`executionEnvironment`) |

### Catálogo de Estereotipos UML Soportados (`stereotype`)
| Estereotipo | Uso / Contexto Típico en el Sistema |
| :--- | :--- |
| `null` | *(Por defecto)* Nodo estándar sin estereotipo explícito |
| `class` | Clase canónica estándar |
| `entity` | Objeto de entidad de negocio o persistencia en el modelo de análisis BCE |
| `control` | Controlador o gestor de lógica de negocio en el modelo de análisis BCE |
| `view` | Interfaz de usuario o pantalla visual en capas de presentación |
| `implementation` | Implementación concreta de interfaz o componente |
| `process` | Hilo de ejecución, proceso en segundo plano o servicio concurrente |
| `realization` | Realización de especificación o interfaz abstracta |
| `service` | Servicio de infraestructura o microservicio de negocio |
| `specification` | Contrato o definición formal de comportamiento |
| `subsystem` | Agrupación modular de componentes que conforman un subsistema |
| `node` | Servidor físico, máquina virtual o nodo de cómputo en despliegue |
| `device` | Dispositivo de hardware, router, sensor o terminal periférico |
| `executionEnvironment` | Contenedor, JVM, servidor de aplicaciones o RDBMS en despliegue |
| *Personalizado* | Cualquier texto libre ingresado por el usuario (`«nombre»`) |

---

## 🏛 Arquitectura del Sistema

El backend organiza controladores, servicios y persistencia por dominio. FastAPI ejecuta
la IA y mantiene su propia base MongoDB; NestJS conserva permisos y escritura del documento.

```mermaid
flowchart LR
  Frontend[Angular 22] -->|REST y Socket.IO| Backend[NestJS 12]
  Backend --> SQL[(PostgreSQL)]
  Backend -->|HTTP interno| AI[FastAPI]
  AI --> Mongo[(MongoDB)]
  AI --> Models[Ollama / Vertex / Gemini]
```

La autenticación REST no se extiende automáticamente a Socket.IO. Consultar las
[limitaciones actuales del gateway](guia-desarrollador/03-PROYECTOS-Y-COLABORACION-TIEMPO-REAL.md).

---

## 🧩 Módulos del Backend

Ubicados en `src/modules/`:

| Módulo | Descripción |
| :--- | :--- |
| **`auth/`** | Registro, login, emisión de tokens JWT, hashing con Bcrypt y gestión de perfiles. |
| **`projects/`** | Administración de proyectos colaborativos, control de miembros y roles (`OWNER`, `EDITOR`, `VIEWER`), junto con el **WebSocket Gateway de Colaboración** (`/collaboration`) para cursores en vivo, bloqueo de nodos (`NodeLock`) y sincronización del documento. El chat se integra mediante `conversations/`. |
| **`diagrams/`** | CRUD optimizado y sincronización en tiempo real del AST para los **9 tipos de diagramas UML**, con soporte completo para estereotipos de nodos (`stereotype`), atributos tipados, operaciones, relaciones y multiplicidades. |
| **`conversations/`** | Autorización del chat, puente HTTP FastAPI, validación y aplicación idempotente de propuestas UML. |
| **`code-generator/`** | Generación de arquitecturas completas en Spring Boot 3 y Flutter Móvil, empaquetado en ZIP, almacenamiento en Amazon S3 (URLs prefirmadas) y conversión bidireccional XMI 2.1 con herramientas CASE (XMI 2.1). |

---

## 📋 Requisitos Previos

* **Node.js**: Comprobar los engines instalados; TypeORM 1.1.0 exige `^20.19.0 || ^22.13.0 || >=24.11.0`. Si se comparte runtime con Angular 22, respetar también sus requisitos más restrictivos.
* **npm**: Versión `10.x` o superior.
* **PostgreSQL**: Versión `15` o `16+` en ejecución.

---

## ⚙️ Variables de Entorno

Crea un archivo `.env` en la raíz del directorio `backend/` con las siguientes variables:

```env
# Puerto del Servidor HTTP
PORT=4000

# Configuración de CORS y Frontend para Producción
FRONTEND_URL=https://evertrodriguez.dev
CORS_ORIGINS=https://evertrodriguez.dev,https://www.evertrodriguez.dev,http://localhost:4200,http://127.0.0.1:4200

# Configuración de Base de Datos PostgreSQL
DB_HOST=localhost
DB_PORT=5432
DB_USER=postgres
DB_PASS=tu_password
DB_NAME=uml_studio_db
DB_SYNCHRONIZE=true
DB_LOGGING=false

# Configuración JWT
JWT_SECRET=super_secret_jwt_key_change_in_production
JWT_EXPIRES_IN=7d



# Almacenamiento en la Nube (Amazon S3)
AWS_REGION=us-east-1
AWS_S3_BUCKET_NAME=uml-studio-artifacts
AWS_ACCESS_KEY_ID=tu_access_key_opcional_si_usas_iam_role
AWS_SECRET_ACCESS_KEY=tu_secret_key_opcional_si_usas_iam_role
AWS_S3_PRESIGNED_EXPIRATION=3600
```

---

## 🚀 Instalación y Ejecución

1. **Instalar dependencias:**
   ```bash
   npm install
   ```

2. **Crear la base de datos en PostgreSQL:**
   ```sql
   CREATE DATABASE uml_studio_db;
   ```

3. **Iniciar en modo desarrollo con recarga en caliente:**
   ```bash
   npm run start:dev
   ```

4. **Compilar para producción:**
   ```bash
   npm run build
   ```

5. **Iniciar en modo producción:**
   ```bash
   npm run start:prod
   ```

---

## 📚 Documentación de la API (Swagger)

Una vez iniciado el servidor, puedes acceder a la interfaz interactiva de Swagger UI con todos los endpoints documentados:

🔗 **URL:** `http://localhost:4000/api/docs`

---

## 📂 Estructura del Código

```text
backend/
├── src/
│   ├── app.module.ts              # Módulo raíz que ensambla todos los submódulos
│   ├── main.ts                    # Punto de entrada (CORS, Swagger, Pipes globales)
│   ├── common/                    # Decoradores, filtros de excepción, guards JWT
│   │   ├── decorators/
│   │   ├── filters/
│   │   ├── guards/
│   │   └── interceptors/
│   ├── config/                    # Configuraciones (database.config.ts, jwt.config.ts)
│   └── modules/                   # Módulos del dominio
│       ├── conversations/         # Puente FastAPI y aplicación de propuestas UML
│       ├── auth/                  # JWT, contraseñas BCrypt y perfil
│       ├── code-generator/        # Generador Spring Boot 3, Flutter móvil y XMI 2.1
│       │   ├── templates/         # Plantillas Mustache para Java y Dart
│       │   └── xmi/               # Conversor bidireccional herramientas CASE (XMI 2.1)
│       ├── diagrams/              # AST del lienzo UML (clases, miembros, relaciones, estereotipos)
│       └── projects/              # Proyectos, miembros y WebSocket CollaborationGateway con CORS seguro
├── test/                          # Tests e2e y configuraciones de prueba
├── tsconfig.json
└── package.json
```

---

## 🛠 Scripts Disponibles

* `npm run start:dev`: Inicia el servidor en modo desarrollo (`watch mode`).
* `npm run build`: Compila la aplicación a JavaScript en `dist/`.
* `npm run start:prod`: Ejecuta el build de producción desde `dist/main.js`.
* `npm run test`: Ejecuta los tests unitarios con Jest (22 test suites, 191 tests pasando).
* `npm run lint`: Ejecuta el linter ultrarrápido con Oxlint.
* `npm run format`: Formatea el código con Prettier.

### Configuración del puente de conversación

En `backend/.env`, definir `AI_SERVICE_URL` y `AI_SERVICE_TOKEN`. El token debe coincidir
con el de FastAPI y no deriva de `JWT_SECRET`. Modelos, credenciales Google y conexión MongoDB
se configuran exclusivamente en `ia/.env`; ver [README de FastAPI](../ia/README.md).

## Guía del desarrollador

La documentación vigente de arquitectura, persistencia, colaboración y puente FastAPI está en
[guia-desarrollador/README.md](guia-desarrollador/README.md).
Las reglas para agentes están en [AGENTS.md](AGENTS.md).

## Modo voz del chat

Respuestas habladas opcionales con Sofía y Marcelo (Bolivia), manteniendo un solo historial.
Consultar [arquitectura, uso y verificación](../ia/docs/voice-mode/README.md).

## Sincronización optimizada del chat

El chat usa avisos Socket.IO autorizados, alimentados por un flujo SSE interno desde FastAPI.
El panel recupera historial ante cambios y mantiene una comprobación de respaldo de 30 segundos
mientras la pestaña está visible. Consultar [contratos, operación y verificación](../ia/docs/chat-notifications/README.md).
