# 🚀 UML/ER Studio - Backend API

Servicio backend de alto rendimiento desarrollado con **NestJS**, **TypeORM**, **PostgreSQL** y **Socket.io**. Proporciona la infraestructura REST y en tiempo real para el modelado colaborativo de **9 tipos de diagramas UML** (Clases, Casos de Uso, Secuencia, Comunicación, Paquetes, Análisis de Clases BCE, Capas Arquitectónicas, Componentes y Despliegue), soporte extensible para **estereotipos UML**, integración con modelos de lenguaje multimodal (**Google Gemini** y **Ollama**), interoperabilidad con suites CASE tradicionales (**Enterprise Architect XMI 2.1**) y compilación automática de diagramas a código fuente fullstack (**Spring Boot 3 + PostgreSQL** y **Flutter**).

> 📘 **Documentación Oficial para Desarrolladores**: Para consultar la arquitectura técnica detallada, base de datos, websockets, persistencia AST y generación de código, revisa la [**Guía Integral del Desarrollador del Backend**](file:///mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/backend/guia-desarrollador/README.md).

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

* **Autenticación & Autorización Segura**: JWT con Bcrypt, guardias globales y decorador `@Public()` para rutas públicas. Soporte para IDs polimórficos (`Long`, `Integer`, `UUID`, `String`) en los tokens y claims.
* **Persistencia Relacional Avanzada**: Esquema relacional en PostgreSQL mapeando el Abstract Syntax Tree (AST) de clases y nodos UML (nodos, atributos, métodos, tipos de datos, multiplicidades, estereotipos y relaciones).
* **Colaboración en Tiempo Real de Alto Rendimiento (WebSockets)**:
  * Sincronización multiusuario por salas con **Socket.io** (cursores remotos, arrastre de nodos en vivo, bloqueo concurrente `lock_node` y chat integrado).
  * **Deduplicación de Broadcasts (`getBroadcastTarget` & `getServerBroadcastTarget`)**: Optimización de tráfico de red y consumo de memoria RAM/CPU en el servidor, encadenando selectores de destino para evitar envíos duplicados a clientes suscritos simultáneamente a la sala del proyecto y al canal del diagrama.
  * Persistencia en tiempo real de propiedades cromáticas personalizadas de nodos (`color`, `backgroundColor`, `borderColor`).
* **Asistente de Inteligencia Artificial Híbrido Multidiagrama (Local & Cloud)**:
  * **Arquitectura Desacoplada de Servicios**:
    * `AiAssistantService`: Orquestador central y selector dinámico de proveedor (`AI_PROVIDER`).
    * `AiAstMutationService`: Deserialización, validación semántica transaccional y aplicación atómica de mutaciones al AST.
    * `AiLayoutCalculatorService`: Cálculo algorítmico de distribución geométrica sin solapamiento para nuevos nodos.
  * **Prompts de Sistema Especializados por Diagrama (`uml-system-instructions.ts`)**:
    * `UML_CLASS_SYSTEM_INSTRUCTION`: Generación y mutación de clases, herencias, interfaces y miembros tipados.
    * `UML_USE_CASE_SYSTEM_INSTRUCTION`: Modelado de actores y casos de uso con relaciones `«include»` y `«extend»`.
    * `UML_SEQUENCE_SYSTEM_INSTRUCTION`: Generación de interacciones temporales, participantes y mensajes numerados.
    * `UML_COMMUNICATION_SYSTEM_INSTRUCTION`: Creación de redes de comunicación entre objetos y mensajes secuenciales.
    * `UML_COMPONENT_SYSTEM_INSTRUCTION`: Generación asistida de subsistemas, servicios y componentes con relaciones de ensamble y dependencias.
    * `UML_DEPLOYMENT_SYSTEM_INSTRUCTION`: Generación de topologías de nube (AWS, GCP, on-premise), servidores, contenedores y bases de datos con nodos 3D y entornos de ejecución.
  * **Inferencia Local Soberana con Ollama (`qwen2.5:3b`)**: Ejecución de comandos de lenguaje natural para mutación estructural en caliente del diagrama mediante un servidor Ollama local (`http://localhost:11434`), garantizando privacidad absoluta sin salida de datos a la red externa.
  * **Cloud Multimodal de Respaldo con Google Gemini (`gemini-2.5-flash`)**: Análisis de visión artificial (Webcam / Bocetos) para digitalizar diagramas dibujados a mano y fallback cloud vía Google Cloud Vertex AI / Google AI Studio.
* **Generador de Código Fullstack Automatizado**:
  * **Spring Boot 3+ (Java 17/21)**: Arquitectura en capas limpia con servicios directos (`@Service`), entidades JPA con relaciones (`@OneToMany`, `@ManyToOne`, `@ManyToMany`), repositorios `JpaRepository`, DTOs y Mappers, controladores REST, scripts Flyway (`V1__create_tables.sql`) con soporte automático para claves primarias `BIGSERIAL` y `UUID` nativo (`pgcrypto`), configuración dual de Docker Compose (desarrollo local y despliegue autónomo con PostgreSQL 18).
  * **Flutter Móvil (Dart)**: Clean Architecture en capas (Data, Domain, Presentation), gestión de estado reactiva con **BLoC**, persistencia de sesión segura en `TokenStorageService`, pantalla de perfil con visualización del usuario conectado, y **Asistente IA On-Device Autónomo** que descarga automáticamente el modelo **Qwen 2.5 GGUF** (`qwen2.5-0.5b-instruct-q4_k_m.gguf` desde Hugging Face) ejecutando inferencia local vía `llama.cpp` en el propio dispositivo sin depender de servidores externos, complementado con un procesador semántico nativo para comandos CRUD y dictado por voz Speech-to-Text.
  * Previsualización de archivos en memoria y descarga empaquetada en formato `.zip` mediante `archiver`/`jszip`.
* **Interoperabilidad XMI 2.1**:
  * Exportación e importación bidireccional de esquemas XMI compatibles con **Enterprise Architect v17** integrada en el módulo de generación de código.
  * Versionado histórico de diagramas con capacidad de restauración de estados previos.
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

El backend está diseñado bajo una arquitectura modular y limpia en 5 capas:

```text
┌─────────────────────────────────────────────────────────────┐
│                    API Gateway & WebSockets                 │
│         - REST Controllers (Pipes de Validación & Swagger)  │
│         - Socket.io Gateways (Salas de Colaboración en vivo)│
└──────────────────────────────┬──────────────────────────────┘
                               │
┌──────────────────────────────▼──────────────────────────────┐
│                      Capa de Servicios                      │
│     - Lógica de Negocio      - Orquestador Gemini & Ollama  │
│     - Parser AST / XMI 2.1   - Generadores Spring & Flutter │
└──────────────────────────────┬──────────────────────────────┘
                               │
┌──────────────────────────────▼──────────────────────────────┐
│                    Capa de Repositorios                     │
│               - TypeORM Custom Repositories                 │
└──────────────────────────────┬──────────────────────────────┘
                               │
┌──────────────────────────────▼──────────────────────────────┐
│                   Persistencia & Base de Datos              │
│               - PostgreSQL (Entidades Relacionales)         │
└─────────────────────────────────────────────────────────────┘
```

---

## 🧩 Módulos del Backend

Ubicados en `src/modules/`:

| Módulo | Descripción |
| :--- | :--- |
| **`auth/`** | Registro, login, emisión de tokens JWT, hashing con Bcrypt, soporte para IDs polimórficos (`Long`, `UUID`, etc.) y gestión de perfiles. |
| **`projects/`** | Administración de proyectos colaborativos, control de miembros y roles (`OWNER`, `EDITOR`, `VIEWER`), junto con el **WebSocket Gateway de Colaboración** (`/collaboration`) para cursores en vivo, bloqueo de nodos (`NodeLock`) y chat de sala. |
| **`diagrams/`** | CRUD optimizado y sincronización en tiempo real del AST para los **9 tipos de diagramas UML**, con soporte completo para estereotipos de nodos (`stereotype`), atributos tipados, operaciones, relaciones y multiplicidades. |
| **`ai-assistant/`** | Orquestador de IA multimodal y conversacional con prompts especializados por tipo de diagrama (Clases, Secuencia, Componentes, Despliegue, etc.) para análisis de imágenes de bocetos y mutación semántica del AST en lenguaje natural. |
| **`code-generator/`** | Generación de arquitecturas completas en Spring Boot 3 y Flutter Móvil, empaquetado en ZIP, almacenamiento en Amazon S3 (URLs prefirmadas) y conversión bidireccional XMI 2.1 con Enterprise Architect. |

---

## 📋 Requisitos Previos

* **Node.js**: Versión `20.x` o `22.x` recomendada.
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

# Proveedor de Inteligencia Artificial ('ollama' para Qwen local, 'vertex' para Google Cloud Gemini)
AI_PROVIDER=ollama
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=qwen2.5:3b
OLLAMA_TIMEOUT_MS=120000

# Proveedor Cloud de Respaldo / Multimodal (Google Cloud Vertex AI)
GCP_PROJECT_ID=tu_gcp_project_id
GCP_LOCATION=us-central1
GEMINI_MODEL=gemini-2.5-flash
GEMINI_API_KEY=tu_api_key_de_google_ai_studio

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
│       ├── ai-assistant/          # Copilot Google Gemini & Ollama (texto y visión)
│       │   ├── prompts/           # Prompts de sistema desacoplados y modularizados por diagrama
│       │   │   └── uml-system-instructions.ts # Instrucciones semánticas para los 9 tipos de diagramas
│       │   ├── controllers/
│       │   └── services/          # AiAssistantService, AiAstMutationService y AiLayoutCalculatorService
│       ├── auth/                  # JWT auth, contraseñas BCrypt, soporte ID polimórfico
│       ├── code-generator/        # Generador Spring Boot 3, Flutter móvil y XMI 2.1
│       │   ├── templates/         # Plantillas Mustache para Java y Dart
│       │   └── xmi/               # Conversor bidireccional Enterprise Architect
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
