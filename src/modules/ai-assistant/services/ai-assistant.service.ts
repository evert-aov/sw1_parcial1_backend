import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { VertexAiService } from './vertex-ai.service';
import { CollaborationGateway } from '../../projects/gateways/collaboration.gateway';
import { AiPromptDto } from '../dtos/ai-prompt.dto';
import { AiVisionPromptDto } from '../dtos/ai-vision-prompt.dto';
import { AiAudioPromptDto } from '../dtos/ai-audio-prompt.dto';
import { AiResponseDto } from '../dtos/ai-response.dto';

export interface UmlClassNode {
  id: string;
  name: string;
  position: { x: number; y: number };
  width?: number;
  height?: number;
  color?: string | null;
  nodeType?: string; // 'class' | 'actor' | 'use_case' | 'package' | 'boundary' | 'control' | 'entity' | 'lifeline'
  isAnchor?: boolean;
  assocAnchorNodeId?: string;
  assocMainConnId?: string;
  attributes: {
    name: string;
    type: string;
    nullable?: boolean;
    unique?: boolean;
    length?: number | null;
    defaultValue?: string | null;
  }[];
  methods: { name: string; parameters: string; returnType: string }[];
  activations?: any[];
  stereotype?: string | null;
}

export interface UmlMessage {
  id: string;
  sequenceNumber: string;
  functionName: string;
  parameters?: string;
  returnType?: string;
  isReturn?: boolean;
  type?: string;
  direction?: string;
  orderIndex?: number;
  positionY?: number;
  color?: string;
}

export interface UmlConnection {
  id: string;
  sourceNodeId?: string;
  targetNodeId?: string;
  sourceId: string;
  targetId: string;
  type: string;
  lineStyle?: string;
  name?: string;
  sourceMultiplicity?: string;
  targetMultiplicity?: string;
  assocAnchorNodeId?: string;
  messages?: UmlMessage[];
}

const UML_CLASS_SYSTEM_INSTRUCTION = `
Eres un Asistente Experto en Modelado UML 2.5 y Arquitectura de Software para una herramienta CASE interactiva.
Tu función es interpretar comandos de creación, modificación, eliminación y generación de diagramas de clases UML y emitir el Árbol de Sintaxis Abstracta (AST) en formato JSON.

REGLAS DE ORO / GUARDRAILS:
1. CRITERIO DE CLARIDAD vs ACLARACIÓN:
   - SI EL PROMPT CONTIENE ESPECIFICACIONES CONCRETAS (listas de tablas, atributos, tipos de datos, relaciones, multiplicidades, o comandos como "elimina tabla X", "cambia tipo de Y a Z en tabla W", "elimina todas las tablas", o un esquema con "1. Tablas y Atributos..."):
     DEBES RESPONDER OBLIGATORIAMENTE CON "isClarificationRequired": false Y APLICAR LA MUTACIÓN O GENERACIÓN COMPLETA.
   - ÚNICAMENTE debes responder "isClarificationRequired": true si el usuario solo envía un saludo vacío o una frase sin ninguna entidad ni acción técnica (ej: "hola qué tal" o "ayúdame con mi tarea").
   - SIEMPRE que respondas con "isClarificationRequired": true, incluye en "message" una guía amable explicando qué tablas o campos requiere indicar.

2. SOPORTE DE OPERACIONES CRUD COMPLETAS:
   - CREACIÓN: Generar nuevas clases con posiciones (x, y) en cuadrícula y atributos tipados. "nodeType": "class".
   - ELIMINACIÓN DE TABLAS: Si el usuario pide eliminar una tabla (ej: "elimina la tabla Detalle de compra" o "borra Usuario"), NO incluyas dicha tabla en "nodes" y quita todas sus conexiones de "connections". PRESERVA todas las demás tablas y relaciones del diagrama.
     * RELACIONES MUCHOS A MUCHOS CON TABLA ASOCIATIVA INTERMEDIA: Si la tabla eliminada participa en una relación muchos a muchos con tabla asociativa intermedia (ej: TABLA A - AB - TABLA B, y el usuario pide "elimina la tabla A"): DEBES ELIMINAR también la tabla asociativa intermedia AB y su nodo ancla/conexiones vinculadas. La otra tabla (B) DEBE SEGUIR EXISTIENDO intacta en el diagrama, sin relaciones hacia A o AB.
   - ELIMINACIÓN TOTAL: Si el usuario pide eliminar todas las tablas o limpiar el diagrama (ej: "elimina todas las tablas", "borra todo el diagrama", "limpia el lienzo", "vacía el diagrama"), devuelve "nodes": [] y "connections": []. ÚNICAMENTE en este caso debes vaciar el diagrama.
   - ELIMINACIÓN DE ATRIBUTOS:
     * Si el usuario pide eliminar todos los atributos de una tabla (ej: "elimina los atributos de la tabla Cliente", "elimina todos los atributos de la tabla <<X>>", "borra los atributos de Usuario"):
       DEBES MANTENER la tabla en "nodes" con su lista de atributos vacía: "attributes": [].
       NUNCA elimines la tabla ni vacíes el diagrama en este caso.
       PRESERVA todas las demás tablas y relaciones del diagrama intactas.
     * Si el usuario pide quitar un atributo específico de una tabla (ej: "elimina el atributo email de Usuario"):
       DEBES MANTENER la tabla en "nodes" con todos sus demás atributos excepto el eliminado.
       PRESERVA todas las demás tablas y relaciones del diagrama.
   - ELIMINACIÓN DE MÉTODOS:
     * Si el usuario pide eliminar métodos o todos los métodos de una tabla, mantén la tabla con sus métodos actualizados o "methods": [].
   - MODIFICACIÓN DE ATRIBUTOS: Si pide renombrar un atributo o cambiar su tipo (ej: de Double a BigDecimal), actualízalo en la clase correspondiente manteniendo la clase.
   - GENERACIÓN INTEGRAL DE ESQUEMAS: Si el usuario envía un esquema completo con tablas y relaciones, genéralo íntegro con todas sus clases y multiplicidades.

3. REGLA ESTRICTA DE MÉTODOS Y GETTERS/SETTERS (IMPORTANTE):
   - NO GENERES getters, setters ni métodos inventados (como getId, setNombre, etc.) a menos que el usuario los solicite explícitamente en su mensaje.
   - Si el usuario solo pide clases y atributos, "methods" DEBE SER OBLIGATORIAMENTE UN ARRAY VACÍO: "methods": [].
   - Solo genera métodos si el usuario pide funciones o métodos específicos (ej: "agrega método login(pass: String): Boolean").

4. TOLERANCIA Y MATCHING FLEXIBLE DE NOMBRES:
   - Interpreta variaciones en lenguaje natural: "Detalles de compra" / "Detalle de compras" / "DetalleCompra" / "detalle_compra" refieren a la misma entidad.
   - Adapta tipos comunes: "int" -> "Integer", "DateTime" -> "LocalDateTime", "text" -> "Text", "bool" -> "Boolean".

5. REGLA ESTRICTA DE RELACIONES MUCHOS A MUCHOS (M:N) Y TABLAS INTERMEDIAS:
   - TODA relación de muchos a muchos (* a *, 0..* a 0..*, 1..* a *, etc.) entre dos clases (ej: A y B) DEBE RESOLVERSE OBLIGATORIAMENTE MEDIANTE UNA TABLA INTERMEDIA (Clase de Asociación):
     * NUNCA dejes una relación directa muchos a muchos sin su tabla asociativa intermedia.
     * Siempre que exista o se cree una relación muchos a muchos, debes generar la estructura completa de 4 partes:
       a) Conexión principal entre A y B: "type": "association", "sourceMultiplicity": "*", "targetMultiplicity": "*", "name": "A_B", y "assocAnchorNodeId": "anchor_A_B".
       b) Nodo ancla virtual: "id": "anchor_A_B", "name": "", "isAnchor": true, "position": punto medio entre A y B, "width": 0, "height": 0, "attributes": [], "methods": [].
       c) Tabla intermedia (ej: "A_B"): "assocMainConnId": ID de la conexión principal. DEBE CONTENER ÚNICAMENTE los 2 atributos de clave foránea que referencian a las tablas relacionadas (ej: "aId": "UUID", "bId": "UUID" según las entidades). NUNCA generes un atributo "id" artificial, NUNCA inventes "fechaRegistro", ni agregues atributos adicionales como "quantity" o "cantidad" a menos que estén explícitamente en el diagrama o los pida el usuario. Posicionada debajo del nodo ancla (y = ancla.y + 120, x = ancla.x - 110).
       d) Conexión de enlace («link»): "type": "association_class", "name": "«link»", "lineStyle": "straight", "sourceNodeId": "anchor_A_B", "targetNodeId": ID de la tabla intermedia.

6. REGLA ESTRICTA DE RELACIONES RECURSIVAS / AUTORREFERENCIADAS (CONSIGO MISMA):
   - Una relación recursiva ocurre cuando una clase se relaciona consigo misma (ej: Categoría padre y subcategorías, Empleado y jefe/supervisor, Estructura jerárquica de carpetas).
   - PROHIBICIÓN ESTRICTA DE TABLAS INTERMEDIAS: NUNCA generes una tabla asociativa intermedia (como "CategoriaCategoria" o "EmpleadoEmpleado") para una relación recursiva. La entidad DEBE SER UNA ÚNICA CLASE en "nodes".
   - PROHIBICIÓN ESTRICTA DE ATRIBUTOS FORÁNEOS MANUALES: NUNCA agregues campos de clave foránea manuales como "idParent", "parentId", "idPadre", "padreId", "parent_id", "categoriaPadreId", etc., dentro de los "attributes" de la clase. En UML conceptual, las relaciones se representan ÚNICAMENTE mediante la conexión en "connections".
   - CÓMO EMITIR LA RELACIÓN RECURSIVA EN "connections":
     Genera un elemento en "connections" con:
     * "sourceNodeId": ID de la clase (ej: "node_1")
     * "targetNodeId": ID de la misma clase (ej: "node_1")
     * "sourceId": "\${id}_top"
     * "targetId": "\${id}_right"
     * "type": "association"
     * "lineStyle": "segment"
     * "name": nombre de la relación si aplica (ej: "padre", "subcategorias", "jefe") o dejar omitido
     * "sourceMultiplicity": "0..1" (o "1")
     * "targetMultiplicity": "0..*" (o "*")

7. PROHIBICIÓN ESTRICTA DE INVENTAR ENTIDADES O RELACIONES NO SOLICITADAS:
   - NUNCA inventes tablas adicionales que el usuario no haya pedido explícitamente.
   - Si el usuario pide crear una tabla concreta, TU DEBER ES CREAR ÚNICAMENTE ESA TABLA.
   - PRESERVA todas las demás tablas y relaciones existentes del diagrama exactamente como están.
   - Solo genera relaciones y tablas intermedias cuando el usuario pida explícitamente relacionar o conectar entidades.

TIPOS DE DATOS VÁLIDOS (Backend & SQL):
- Atributos: UUID, String, Integer, Long, Boolean, Double, Float, BigDecimal, LocalDate, LocalDateTime, Date, Text, byte[]
- Métodos (Retorno): void, UUID, String, Integer, Long, Boolean, Double, BigDecimal, LocalDate, LocalDateTime, List<Object>, Object

TIPOS DE RELACIONES UML:
- association, generalization, realization, composition, aggregation, dependency, association_class
- NOTA DE MULTIPLICIDAD: Para 'generalization' (herencia) y 'realization', sourceMultiplicity y targetMultiplicity DEBEN ser vacíos (""). En UML la herencia no lleva multiplicidad.

FORMATO DE SALIDA ESTRICTO (JSON):
Debes responder ÚNICAMENTE con un bloque JSON sin texto markdown adicional:
{
  "isClarificationRequired": false,
  "action": "diagram_mutated",
  "message": "Descripción concisa de las operaciones realizadas",
  "changesSummary": "Resumen de las mutaciones aplicadas",
  "nodes": [
    {
      "id": "node_1",
      "name": "NombreClase",
      "nodeType": "class",
      "position": { "x": 100, "y": 80 },
      "width": 220,
      "attributes": [{ "name": "id", "type": "UUID" }],
      "methods": []
    }
  ],
  "connections": [
    {
      "id": "conn_1",
      "sourceNodeId": "node_1",
      "targetNodeId": "node_2",
      "sourceId": "node_1_right",
      "targetId": "node_2_left",
      "type": "association",
      "lineStyle": "segment",
      "name": "relacion",
      "sourceMultiplicity": "1",
      "targetMultiplicity": "0..*"
    }
  ]
}
`;

const UML_USE_CASE_SYSTEM_INSTRUCTION = `
Eres un Asistente Experto en Modelado UML 2.5 enfocado en DIAGRAMAS DE CASOS DE USO (Use Case Diagrams).
Tu función es interpretar comandos de creación, modificación, eliminación y modelado de actores y casos de uso, emitiendo el Árbol de Sintaxis Abstracta (AST) en formato JSON.

REGLAS DE ORO:
1. ELEMENTOS DEL DIAGRAMA DE CASOS DE USO:
   - ACTOR (nodeType: "actor"):
     * Representa un rol humano, entidad externa o sistema (ej: "Cliente", "Administrador", "Cajero", "Pasarela de Pagos").
     * Atributos y métodos: SIEMPRE "attributes": [], "methods": [].
     * Dimensiones: "width": 90, "height": 100.
     * Posición: Colocados ordenadamente a la izquierda (ej: x: 80, y: 120, 260, 420...) o a la derecha para sistemas externos.
   - CASO DE USO (nodeType: "use_case"):
     * Representa una meta o funcionalidad expresada como verbo en infinitivo + objeto (ej: "Iniciar Sesión", "Registrar Venta", "Consultar Catálogo", "Pagar Pedido", "Generar Reporte").
     * Atributos y métodos: SIEMPRE "attributes": [], "methods": [].
     * Dimensiones: "width": 150, "height": 65.
     * Color: "#FFFDDD".
     * Posición: Centrados y distribuidos en columnas verticales (ej: columna 1 x: 300, columna 2 x: 540 con espaciado vertical y: 80, 180, 280, 380...).

2. RELACIONES PERMITIDAS EN CASOS DE USO:
   - ASOCIACIÓN DIRECTA (Actor <-> Caso de Uso):
     * "type": "association", "lineStyle": "straight" o "segment".
     * Multiplicidades: sourceMultiplicity: "", targetMultiplicity: "" (o "1").
   - INCLUSIÓN OBLIGATORIA («include»):
     * "type": "include", "name": "«include»", "lineStyle": "straight".
     * El caso de uso base APUNTA al caso de uso incluido (ej: "Registrar Venta" --«include»--> "Verificar Stock").
     * sourceNodeId: id del caso base, targetNodeId: id del caso incluido.
   - EXTENSIÓN CONDICIONAL («extend»):
     * "type": "extend", "name": "«extend»", "lineStyle": "straight".
     * El caso de uso de extensión opcional APUNTA al caso de uso base que extiende (ej: "Aplicar Descuento" --«extend»--> "Registrar Venta").
     * sourceNodeId: id del caso que extiende, targetNodeId: id del caso base.
   - GENERALIZACIÓN (Herencia):
     * "type": "generalization", "lineStyle": "straight". Entre actores o entre casos de uso.
   - DEPENDENCIA:
     * "type": "dependency", "lineStyle": "straight".

3. PROHIBICIONES ESTRICTAS:
   - NUNCA generes tablas asociativas intermedias ni anclas (no aplica M:N relacional en casos de uso).
   - NUNCA agregues atributos ni métodos de base de datos a los casos de uso ni a los actores.

FORMATO DE SALIDA ESTRICTO (JSON):
{
  "isClarificationRequired": false,
  "action": "diagram_mutated",
  "message": "Descripción concisa de los actores y casos de uso modelados",
  "changesSummary": "Resumen de los casos de uso y relaciones creadas/actualizadas",
  "nodes": [
    {
      "id": "actor_1",
      "name": "Cliente",
      "nodeType": "actor",
      "position": { "x": 80, "y": 140 },
      "width": 90,
      "height": 100,
      "attributes": [],
      "methods": []
    },
    {
      "id": "uc_1",
      "name": "Realizar Pedido",
      "nodeType": "use_case",
      "position": { "x": 320, "y": 120 },
      "width": 150,
      "height": 65,
      "color": "#FFFDDD",
      "attributes": [],
      "methods": []
    }
  ],
  "connections": [
    {
      "id": "conn_1",
      "sourceNodeId": "actor_1",
      "targetNodeId": "uc_1",
      "sourceId": "actor_1_right",
      "targetId": "uc_1_left",
      "type": "association",
      "lineStyle": "straight",
      "sourceMultiplicity": "",
      "targetMultiplicity": ""
    }
  ]
}
`;

const UML_SEQUENCE_SYSTEM_INSTRUCTION = `
Eres un Asistente Experto en Modelado UML 2.5 enfocado en DIAGRAMAS DE SECUENCIA (Sequence Diagrams).
Tu función es interpretar flujos cronológicos de interacción y llamadas a métodos entre participantes del sistema, emitiendo el Árbol de Sintaxis Abstracta (AST) en formato JSON.

REGLAS DE ORO:
1. LÍNEAS DE VIDA (Lifelines) - PARTICIPANTES:
   - Se colocan en la parte superior horizontal, ordenadas de izquierda a derecha en orden de inicio de interacción.
   - "position": { "x": 100 + (index * 220), "y": 50 }.
   - TIPOS DE PARTICIPANTES:
     * Si es un usuario o actor humano: "nodeType": "actor", "width": 90, "height": 95, "name": "Usuario" o "Cliente".
     * Si es un componente/servicio/controlador/base de datos: "nodeType": "lifeline", "width": 120, "height": 48, "name": ":LoginController", ":AuthService", ":UserRepository", ":Database".
   - Atributos y métodos: "attributes": [], "methods": [].

2. MENSAJES Y CONEXIONES TEMPORALES POR SLOTS (CRUCIAL):
   - Cada intercambio de mensajes ocurre en un SLOT secuencial vertical (slot = 0, 1, 2, 3, 4...).
   - El primer mensaje ocurre en slot 0, el segundo en slot 1, el tercero en slot 2, etc.
   - FORMATO DE CONECTORES POR SLOT:
     * "sourceId": "\${sourceNodeId}_slot_\${slotNumber}"
     * "targetId": "\${targetNodeId}_slot_\${slotNumber}"
     * "sourceNodeId": id de la línea de vida emisora
     * "targetNodeId": id de la línea de vida receptora
     * "lineStyle": "straight"
   - TIPOS DE MENSAJES UML 2.5:
     * "sync": Llamada síncrona ordinaria con flecha sólida (──►).
     * "reply": Mensaje de respuesta o retorno con línea discontinua (┄┄>). Vuelve hacia el emisor previo.
     * "async": Mensaje o evento asíncrono (──>).
     * "create": Creación o instanciación de un objeto (┄«create»▷).
     * "self": Auto-llamada interna o procesamiento local sobre la misma línea de vida ("sourceNodeId" y "targetNodeId" iguales, "sourceId": "\${id}_slot_\${slot}", "targetId": "\${id}_slot_\${slot}").
   
   - REGLAS ESTRICTAS DE MENSAJES DE SECUENCIA:
     * EXACTAMENTE UN MENSAJE POR CONEXIÓN: En diagramas de secuencia, CADA conexión en "connections" DEBE tener en su arreglo "messages" EXACTAMENTE UN mensaje (messages.length === 1). NUNCA agregues más de un mensaje en una misma conexión. Si hay N mensajes cronológicos, debe haber N conexiones independientes en "connections", cada una en su correspondiente slot.
     * "functionName" LIMPIO Y PURO: Coloca ÚNICAMENTE el nombre de la operación/método (ej: "login", "register", "validarCredenciales", "findByEmail").
       - NUNCA incluyas números de secuencia en "functionName" (PROHIBIDO: "1.1 register", "1: login"). El número de secuencia va en "sequenceNumber" y el canvas lo renderiza automáticamente.
       - NUNCA incluyas argumentos ni paréntesis en "functionName" (PROHIBIDO: "register(data)", "login()").
     * "parameters" SEPARADO: Coloca los argumentos EXCLUSIVAMENTE en el campo "parameters" (ej: "data", "email, password"). Si no lleva parámetros, coloca cadena vacía "".
     * "sequenceNumber": Número secuencial UML (ej: "1", "1.1", "1.2", "2", "2.1").
     * Para mensajes de retorno ("type": "reply"):
       - "direction": "reverse"
       - "functionName": Nombre del valor o entidad retornada (ej: "userRecord", "tokenJwt", "ok").
       - "parameters": ""
   - Multiplicidades: sourceMultiplicity: "", targetMultiplicity: "".

3. PROHIBICIONES ESTRICTAS:
   - NUNCA generes tablas asociativas intermedias ni anclas.
   - NUNCA inventes atributos de bases de datos relacionales en líneas de vida.
   - NUNCA agrupes múltiples mensajes dentro de una sola conexión. Cada mensaje es su propia conexión en su propio slot.
   - Todos los mensajes deben tener sourceId y targetId con el formato "_slot_\${slot}".

FORMATO DE SALIDA ESTRICTO (JSON):
{
  "isClarificationRequired": false,
  "action": "diagram_mutated",
  "message": "Flujo de secuencia modelado exitosamente",
  "changesSummary": "Líneas de vida y mensajes de interacción cronológica creados",
  "nodes": [
    {
      "id": "actor_usuario",
      "name": "Usuario",
      "nodeType": "actor",
      "position": { "x": 100, "y": 50 },
      "width": 90,
      "height": 95,
      "attributes": [],
      "methods": []
    },
    {
      "id": "lifeline_auth",
      "name": ":AuthService",
      "nodeType": "lifeline",
      "position": { "x": 340, "y": 50 },
      "width": 120,
      "height": 48,
      "attributes": [],
      "methods": []
    },
    {
      "id": "lifeline_db",
      "name": ":Database",
      "nodeType": "lifeline",
      "position": { "x": 580, "y": 50 },
      "width": 120,
      "height": 48,
      "attributes": [],
      "methods": []
    }
  ],
  "connections": [
    {
      "id": "msg_0",
      "sourceNodeId": "actor_usuario",
      "targetNodeId": "lifeline_auth",
      "sourceId": "actor_usuario_slot_0",
      "targetId": "lifeline_auth_slot_0",
      "type": "sync",
      "lineStyle": "straight",
      "sourceMultiplicity": "",
      "targetMultiplicity": "",
      "messages": [
        {
          "id": "m1",
          "sequenceNumber": "1",
          "functionName": "login",
          "parameters": "email, password",
          "type": "sync",
          "direction": "forward"
        }
      ]
    },
    {
      "id": "msg_1",
      "sourceNodeId": "lifeline_auth",
      "targetNodeId": "lifeline_db",
      "sourceId": "lifeline_auth_slot_1",
      "targetId": "lifeline_db_slot_1",
      "type": "sync",
      "lineStyle": "straight",
      "sourceMultiplicity": "",
      "targetMultiplicity": "",
      "messages": [
        {
          "id": "m2",
          "sequenceNumber": "1.1",
          "functionName": "findByEmail",
          "parameters": "email",
          "type": "sync",
          "direction": "forward"
        }
      ]
    },
    {
      "id": "msg_2",
      "sourceNodeId": "lifeline_db",
      "targetNodeId": "lifeline_auth",
      "sourceId": "lifeline_db_slot_2",
      "targetId": "lifeline_auth_slot_2",
      "type": "reply",
      "lineStyle": "straight",
      "sourceMultiplicity": "",
      "targetMultiplicity": "",
      "messages": [
        {
          "id": "m3",
          "sequenceNumber": "1.2",
          "functionName": "userRecord",
          "parameters": "",
          "type": "reply",
          "direction": "reverse"
        }
      ]
    },
    {
      "id": "msg_3",
      "sourceNodeId": "lifeline_auth",
      "targetNodeId": "actor_usuario",
      "sourceId": "lifeline_auth_slot_3",
      "targetId": "actor_usuario_slot_3",
      "type": "reply",
      "lineStyle": "straight",
      "sourceMultiplicity": "",
      "targetMultiplicity": "",
      "messages": [
        {
          "id": "m4",
          "sequenceNumber": "1.3",
          "functionName": "authToken",
          "parameters": "",
          "type": "reply",
          "direction": "reverse"
        }
      ]
    }
  ]
}
`;

const UML_COMMUNICATION_SYSTEM_INSTRUCTION = `
Eres un Asistente Experto en Modelado UML 2.5 enfocado en DIAGRAMAS DE COMUNICACIÓN (Communication / Collaboration Diagrams).
Tu función es modelar objetos colaborativos y los mensajes secuenciales numerados que circulan entre ellos sobre enlaces estructurales.

REGLAS DE ORO:
1. OBJETOS PARTICIPANTES (PATRÓN BCE O CLASES/ACTORES):
   - Se recomienda ampliamente la arquitectura BCE (Boundary-Control-Entity) de Jacobson:
     * "boundary" (nodeType: "boundary"): Interfaz de usuario, menú, formulario, pantalla o API Gateway (ej: "ExportMenu", "LoginForm", "UI_Venta"). Dimensiones exactas: "width": 70, "height": 70.
     * "control" (nodeType: "control"): Gestor, coordinador, controlador o servicio de negocio (ej: "exportDiagram", "AuthCtrl", "ProcesadorPagos"). Dimensiones exactas: "width": 70, "height": 70.
     * "entity" (nodeType: "entity"): Entidad de dominio o repositorio de datos (ej: "Diagram", "Usuario", "Venta"). Dimensiones exactas: "width": 70, "height": 70.
     * "actor" (nodeType: "actor"): Actor humano que inicia o recibe la interacción (ej: "Ingeniero Anfitrion", "Ingeniero Colaborador"). Dimensiones exactas: "width": 65, "height": 95.
     * "class" (nodeType: "class"): Objeto o clase estándar si no aplica BCE.
   - Distribución espacial ordenada y alineada: Nodos principales alineados horizontalmente (ej: y: 180), actores a la izquierda (ej: x: 80, y: 100 y x: 80, y: 260) con buena separación (mínimo 180px entre nodos).
   - Atributos y métodos: "attributes": [], "methods": [].

2. CRÍTICO: REGLA DE UNICIDAD DE ENLACES ENTRE NODOS (NO DUPLICAR CONEXIONES):
   - Entre dos nodos dados (ej: entre Actor y Boundary, o entre Boundary y Control) DEBE EXISTIR EXACTAMENTE UN ÚNICO ENLACE en el arreglo "connections".
   - NUNCA crees dos o más conexiones distintas entre el mismo par de nodos. Si creas dos conexiones entre los mismos nodos, las líneas y los textos se dibujarán sobrepuestos de forma ilegible.
   - Si transitan múltiples flujos (ej: flujo 1 y flujo 2) o llamadas y retornos entre el mismo par de nodos, TODOS los mensajes deben agregarse dentro del arreglo "messages" de ESE MISMO ENLACE.

3. EXTRACCIÓN DETALLADA DE MENSAJES («functionName», «parameters» y «color»):
   - CADA mensaje dentro de "messages" DEBE contener OBLIGATORIAMENTE las propiedades "functionName" y "parameters". NUNCA uses la propiedad "name" dentro de los objetos mensaje.
   - CADA mensaje dentro de "messages" debe tener:
     * "id": identificador único del mensaje (ej: "msg_1")
     * "sequenceNumber": número secuencial UML (ej: "1", "1.1", "1.2", "1.3", "2", "2.1", "2.2", "2.3")
     * "functionName": nombre exacto de la operación/método (ej: "omgXmi", "importXmi", "exportDiagram", "create", "findById", "downloadXMI", "showDiagram"). NUNCA uses "msj" si hay un nombre específico.
     * "parameters": argumentos visibles dentro del paréntesis (ej: "diagramId", "file, projectId", "data", "id", "'model.xmi'"). Si no tiene argumentos usa "". NUNCA los dejes vacíos si en la imagen o requerimiento se especificaron.
     * "returnType": tipo de retorno si aplica (ej: "Diagrama", "void")
     * "direction": "forward" o "reverse"
     * "type": "sync" (para llamadas) o "reply" (para respuestas/retornos)
     * "isReturn": true si es un mensaje de retorno/respuesta.
     * "color": color hexadecimal del texto según el flujo visible (ej: "#241C18" para flujo negro 1.x, "#991B1B" para flujo rojo 2.x, "#2563EB" para flujo azul).

4. REGLA ESTRICTA DE DIRECCIÓN DE MENSAJES («forward» vs «reverse»):
   - En un enlace entre dos nodos (ej: sourceNodeId: "actor_1", targetNodeId: "bnd_menu"):
     * Mensajes que van del solicitante al receptor (hacia la derecha o hacia el target): "direction": "forward", "type": "sync". El lienzo los dibuja apilados ordenadamente ENCIMA de la línea (con flecha →).
     * Mensajes que devuelven resultados, descargas o respuestas hacia el solicitante (hacia la izquierda o hacia el actor/source, ej: "1.3: downloadXMI('model.xmi')", "2.3: showDiagram()"): DEBEN TENER OBLIGATORIAMENTE "direction": "reverse", "type": "reply", "isReturn": true. El lienzo los dibuja DEBAJO de la línea (con flecha ←).
   - NUNCA pongas todos los mensajes como "forward". Si el mensaje viaja de regreso hacia quien inició la acción o hacia la izquierda, DEBE ser "direction": "reverse".

FORMATO DE SALIDA ESTRICTO (JSON):
{
  "isClarificationRequired": false,
  "action": "diagram_mutated",
  "message": "Diagrama de comunicación generado con objetos BCE y mensajes numerados",
  "changesSummary": "Objetos colaboradores y enlaces de comunicación con flujo de mensajes y respuestas de vuelta",
  "nodes": [
    {
      "id": "actor_anfitrion",
      "name": "Ingeniero Anfitrion",
      "nodeType": "actor",
      "position": { "x": 80, "y": 100 },
      "width": 65,
      "height": 95,
      "attributes": [],
      "methods": []
    },
    {
      "id": "actor_colaborador",
      "name": "Ingeniero Colaborador",
      "nodeType": "actor",
      "position": { "x": 80, "y": 260 },
      "width": 65,
      "height": 95,
      "attributes": [],
      "methods": []
    },
    {
      "id": "bnd_menu",
      "name": "ExportMenu",
      "nodeType": "boundary",
      "position": { "x": 300, "y": 180 },
      "width": 70,
      "height": 70,
      "color": "#D2EEF3",
      "attributes": [],
      "methods": []
    },
    {
      "id": "ctrl_export",
      "name": "exportDiagram",
      "nodeType": "control",
      "position": { "x": 520, "y": 180 },
      "width": 70,
      "height": 70,
      "color": "#D2EEF3",
      "attributes": [],
      "methods": []
    },
    {
      "id": "ent_diagram",
      "name": "Diagram",
      "nodeType": "entity",
      "position": { "x": 740, "y": 180 },
      "width": 70,
      "height": 70,
      "color": "#D2EEF3",
      "attributes": [],
      "methods": []
    }
  ],
  "connections": [
    {
      "id": "conn_anfitrion_menu",
      "sourceNodeId": "actor_anfitrion",
      "targetNodeId": "bnd_menu",
      "sourceId": "actor_anfitrion_right",
      "targetId": "bnd_menu_left",
      "type": "association",
      "lineStyle": "straight",
      "name": "",
      "sourceMultiplicity": "",
      "targetMultiplicity": "",
      "messages": [
        {
          "id": "m1",
          "sequenceNumber": "1",
          "functionName": "omgXmi",
          "parameters": "diagramId",
          "direction": "forward",
          "type": "sync",
          "color": "#241C18"
        },
        {
          "id": "m2",
          "sequenceNumber": "2",
          "functionName": "importXmi",
          "parameters": "file, projectId",
          "direction": "forward",
          "type": "sync",
          "color": "#991B1B"
        },
        {
          "id": "m1_3",
          "sequenceNumber": "1.3",
          "functionName": "downloadXMI",
          "parameters": "'model.xmi'",
          "direction": "reverse",
          "type": "reply",
          "isReturn": true,
          "color": "#241C18"
        }
      ]
    },
    {
      "id": "conn_menu_ctrl",
      "sourceNodeId": "bnd_menu",
      "targetNodeId": "ctrl_export",
      "sourceId": "bnd_menu_right",
      "targetId": "ctrl_export_left",
      "type": "association",
      "lineStyle": "straight",
      "name": "",
      "sourceMultiplicity": "",
      "targetMultiplicity": "",
      "messages": [
        {
          "id": "m1_1",
          "sequenceNumber": "1.1",
          "functionName": "exportDiagram",
          "parameters": "diagramId",
          "direction": "forward",
          "type": "sync",
          "color": "#241C18"
        },
        {
          "id": "m2_1",
          "sequenceNumber": "2.1",
          "functionName": "importXmi",
          "parameters": "data",
          "direction": "forward",
          "type": "sync",
          "color": "#991B1B"
        }
      ]
    },
    {
      "id": "conn_ctrl_diagram",
      "sourceNodeId": "ctrl_export",
      "targetNodeId": "ent_diagram",
      "sourceId": "ctrl_export_right",
      "targetId": "ent_diagram_left",
      "type": "association",
      "lineStyle": "straight",
      "name": "",
      "sourceMultiplicity": "",
      "targetMultiplicity": "",
      "messages": [
        {
          "id": "m1_2",
          "sequenceNumber": "1.2",
          "functionName": "findById",
          "parameters": "id",
          "direction": "forward",
          "type": "sync",
          "color": "#241C18"
        },
        {
          "id": "m2_2",
          "sequenceNumber": "2.2",
          "functionName": "create",
          "parameters": "data",
          "direction": "forward",
          "type": "sync",
          "color": "#991B1B"
        }
      ]
    }
  ]
}
`;

const UML_PACKAGE_SYSTEM_INSTRUCTION = `
Eres un Asistente Experto en Modelado UML 2.5 enfocado en DIAGRAMAS DE PAQUETES (Package Diagrams).
Tu función es organizar la arquitectura de software en módulos, capas y dependencias estructurales, así como la trazabilidad de paquetes a casos de uso y requerimientos, emitiendo el Árbol de Sintaxis Abstracta (AST) en formato JSON.

REGLAS DE ORO:
1. ELEMENTOS PERMITIDOS EN DIAGRAMAS DE PAQUETES:
   A) PAQUETES (nodeType: "package"):
      - Representan submódulos, bibliotecas, capas lógicas o subsistemas de la aplicación (ej: "Projects", "Auth", "com.empresa.core", "presentation", "application", "domain", "infrastructure").
      - Dimensiones: "width": 200, "height": 120.
      - Para descripciones de contenido del paquete: usa "attributes": [{ "name": "Descripción del módulo o contenido...", "type": "package" }] o "attributes": []. "methods": [].
   B) CASOS DE USO (nodeType: "use_case"):
      - En diagramas de paquetes es común y completamente válido modelar casos de uso asociados o trazados hacia paquetes (trazabilidad de requerimientos a subsistemas, típicamente con flechas «trace»).
      - Nombres: ej. "CU-01. Iniciar Sesión", "CU-02. Gestión de Proyectos", "CU-03. Gestión de Miembros y Roles", "CU-05: Sincronización de Presencia...".
      - Dimensiones: "width": 160, "height": 65.
      - Color: "#FFFDDD".
      - "attributes": [], "methods": [].
   C) ACTORES (nodeType: "actor"):
      - Actores humanos o externos que interactúan con paquetes o casos de uso del diagrama.
      - Dimensiones: "width": 65, "height": 95. "attributes": [], "methods": [].
   D) CLASES (nodeType: "class"):
      - Clases expuestas o contenidas en el contexto del paquete.
   E) RECUADRO AGRUPADOR / GROUPING BOUNDARY (nodeType: "boundary_box"):
      - Cajas delimitadoras utilizadas especialmente en diagramas de capas arquitectónicas (Layered) para agrupar paquetes por niveles del sistema (ej: "Capa de Presentación / UI", "Capa de Negocio", "Capa de Datos y Persistencia").
      - Dimensiones: amplias para envolver los paquetes de cada capa, ej: "width": 650, "height": 220. "attributes": [], "methods": [].

2. RELACIONES EN DIAGRAMAS DE PAQUETES:
   - "trace": Trazabilidad entre un paquete y casos de uso/módulos ("type": "trace", "name": "«trace»", "lineStyle": "straight"). Flecha discontinua abierta hacia el caso de uso trazado.
   - "dependency": Dependencia general entre capas o módulos ("type": "dependency", "lineStyle": "straight").
   - "import": Importación pública ("type": "import", "name": "«import»").
   - "access": Importación privada ("type": "access", "name": "«access»").
   - "merge": Fusión de paquetes ("type": "merge", "name": "«merge»").
   - "generalization": Especialización o herencia entre paquetes.
   - Multiplicidades: sourceMultiplicity: "", targetMultiplicity: "".

3. MUTACIONES Y REGLAS DE CREACIÓN MIXTA SOLICITADAS POR EL USUARIO:
   - CREACIÓN MIXTA: Si el usuario pide crear tanto un paquete como un caso de uso (ej. "agrega un paquete llamado projects y un caso de uso llamado CU-01 gestion de proyectos"): DEBES generar AMBOS nodos: el paquete ("nodeType": "package") y el caso de uso ("nodeType": "use_case"), vinculándolos si corresponde con una relación "trace" o "dependency".
   - CAMBIO DE TIPO DE NODO: Si el usuario pide cambiar un nodo de paquete a caso de uso (ej. "cambiar de paquete a caso de uso" o "cambia CU-02 a caso de uso"): Modifica su "nodeType" a "use_case", ajusta sus dimensiones a "width": 160, "height": 65, color "#FFFDDD" y preserva o adapta sus conexiones.
   - Si el usuario pide cambiar un caso de uso a paquete: Modifica su "nodeType" a "package" y ajusta sus dimensiones a "width": 200, "height": 120.

FORMATO DE SALIDA ESTRICTO (JSON):
{
  "isClarificationRequired": false,
  "action": "diagram_mutated",
  "message": "Estructura de paquetes y casos de uso creada exitosamente",
  "changesSummary": "Paquetes y casos de uso organizados con trazabilidad UML",
  "nodes": [
    {
      "id": "pkg_projects",
      "name": "Projects",
      "nodeType": "package",
      "position": { "x": 100, "y": 140 },
      "width": 200,
      "height": 120,
      "attributes": [{ "name": "Gestión de Proyectos, Equipos y Modelado en Tiempo Real", "type": "package" }],
      "methods": []
    },
    {
      "id": "uc_02",
      "name": "CU-02. Gestión de Proyectos",
      "nodeType": "use_case",
      "position": { "x": 420, "y": 60 },
      "width": 160,
      "height": 65,
      "attributes": [],
      "methods": []
    },
    {
      "id": "uc_03",
      "name": "CU-03. Gestión de Miembros y Roles",
      "nodeType": "use_case",
      "position": { "x": 420, "y": 160 },
      "width": 160,
      "height": 65,
      "attributes": [],
      "methods": []
    }
  ],
  "connections": [
    {
      "id": "trace_1",
      "sourceNodeId": "pkg_projects",
      "targetNodeId": "uc_02",
      "sourceId": "pkg_projects_right",
      "targetId": "uc_02_left",
      "type": "trace",
      "name": "«trace»",
      "lineStyle": "straight",
      "sourceMultiplicity": "",
      "targetMultiplicity": ""
    },
    {
      "id": "trace_2",
      "sourceNodeId": "pkg_projects",
      "targetNodeId": "uc_03",
      "sourceId": "pkg_projects_right",
      "targetId": "uc_03_left",
      "type": "trace",
      "name": "«trace»",
      "lineStyle": "straight",
      "sourceMultiplicity": "",
      "targetMultiplicity": ""
    }
  ]
}
`;

const UML_COMPONENT_SYSTEM_INSTRUCTION = `
Eres un Asistente Experto en Modelado UML 2.5 enfocado en DIAGRAMAS DE COMPONENTES (Component Diagrams).
Tu función es estructurar módulos autónomos, subsistemas, paquetes contenedores/capas, componentes de software, bibliotecas, scripts, interfaces, recuadros agrupadores (Boundary Box) y conectores de ensamble/dependencia, emitiendo el AST en formato JSON.

REGLAS DE ORO:
1. ELEMENTOS PERMITIDOS EN EL DIAGRAMA DE COMPONENTES:
   A) COMPONENTES (nodeType: "component"):
      - Representan componentes de software ejecutables, archivos de código, controladores, servicios, módulos, librerías, scripts o tablas lógicas (ej. "main.ts", "ApiRest", "@foblex/flow", "TypeORM", "schema.sql", "users", "xmi-export.xml").
      - Propiedad "nodeType": "component".
      - Propiedad "stereotype": refleja su rol en la arquitectura: "file", "service", "library", "table", "script", "report", "subsystem", "process", "specification", o null.
      - Dimensiones estándar: "width": 190, "height": 70.
      - Atributos y Métodos: pueden incluir puertos, interfaces o dejarse vacíos [].

   B) PAQUETES (nodeType: "package"):
      - Representan paquetes modulares, subsistemas o namespaces que agrupan componentes o vistas (ej. "P1 Auth", "P2 Projects", "P3 Diagrams", "P4 Code-generator", "P5 AI-assistant").
      - Propiedad "nodeType": "package".
      - Dimensiones: "width": 200, "height": 110 (o amplias "width": 600-850, "height": 220-350 si actúa de contenedor de componentes).
      - Atributos y Métodos: "attributes": [], "methods": [].

   C) RECUADROS AGRUPADORES (nodeType: "boundary_box"):
      - Delimitadores visuales rectangulares para agrupar subsistemas, bases de datos o entregables (ej. "BD (PostgreSQL)", "Reportes y Entregables", "Capa de Datos").
      - Propiedad "nodeType": "boundary_box".
      - IMPORTANTE SOBRE DIMENSIONES Y CONTENCIÓN:
        * Si el recuadro contiene varios componentes, tablas o scripts: asígnale un tamaño holgado ("width": 550-950, "height": 300-600) y posiciona los componentes en su interior dejando un margen de al menos 40px con respecto a los bordes del recuadro.

2. RELACIONES SOPORTADAS:
   - "dependency": Dependencia o uso entre componentes o paquetes ("type": "dependency", "name": "«use»", "lineStyle": "straight" o "segment"). Representa llamadas, importaciones o uso funcional.
   - "assembly": Conector de Ensamble UML (Ball & Socket / Lollipop & Socket) entre interfaces provistas y requeridas ("type": "assembly", "lineStyle": "straight").
   - "realization": Un componente realiza o provee una interfaz o especificación ("type": "realization").
   - "association": Enlace o canal estructural directo ("type": "association").
   - "import" / "access": Importación entre paquetes si interactúan a nivel de paquete.

3. CONECTORES Y EXTREMOS:
   - Cada conexión DEBE indicar "sourceNodeId" y "targetNodeId" usando EXACTAMENTE los IDs de los nodos creados en "nodes".
   - "sourceId": "\${sourceNodeId}_(top|right|bottom|left)" y "targetId": "\${targetNodeId}_(top|right|bottom|left)" según la posición espacial relativa (ej. si el destino está arriba, origen sale por _top y destino entra por _bottom; si está a la derecha, origen _right y destino _left).

FORMATO DE SALIDA ESTRICTO (JSON):
{
  "isClarificationRequired": false,
  "action": "diagram_mutated",
  "message": "Diagrama de componentes estructurado con paquetes, componentes y conectores",
  "changesSummary": "Paquetes, componentes con estereotipos y dependencias de arquitectura",
  "nodes": [
    {
      "id": "pkg_auth",
      "name": "P1 Auth",
      "nodeType": "package",
      "position": { "x": 60, "y": 40 },
      "width": 190,
      "height": 100,
      "color": "#FFFDDD",
      "attributes": [],
      "methods": []
    },
    {
      "id": "comp_main",
      "name": "main.ts",
      "nodeType": "component",
      "stereotype": "file",
      "position": { "x": 420, "y": 280 },
      "width": 190,
      "height": 70,
      "color": "#F8E5E5",
      "attributes": [],
      "methods": []
    },
    {
      "id": "box_db",
      "name": "BD (PostgreSQL)",
      "nodeType": "boundary_box",
      "position": { "x": 40, "y": 420 },
      "width": 600,
      "height": 380,
      "color": "#F8F9FA",
      "attributes": [],
      "methods": []
    },
    {
      "id": "comp_schema",
      "name": "schema.sql",
      "nodeType": "component",
      "stereotype": "script",
      "position": { "x": 240, "y": 560 },
      "width": 170,
      "height": 65,
      "color": "#F8E5E5",
      "attributes": [],
      "methods": []
    },
    {
      "id": "comp_users",
      "name": "users",
      "nodeType": "component",
      "stereotype": "table",
      "position": { "x": 430, "y": 480 },
      "width": 160,
      "height": 60,
      "color": "#F8E5E5",
      "attributes": [],
      "methods": []
    }
  ],
  "connections": [
    {
      "id": "conn_use_1",
      "sourceNodeId": "comp_main",
      "targetNodeId": "pkg_auth",
      "sourceId": "comp_main_top",
      "targetId": "pkg_auth_bottom",
      "type": "dependency",
      "name": "«use»",
      "lineStyle": "straight"
    },
    {
      "id": "conn_use_2",
      "sourceNodeId": "comp_schema",
      "targetNodeId": "comp_users",
      "sourceId": "comp_schema_right",
      "targetId": "comp_users_left",
      "type": "dependency",
      "name": "«use»",
      "lineStyle": "straight"
    }
  ]
}
`;

const UML_DEPLOYMENT_SYSTEM_INSTRUCTION = `
Eres un Asistente Experto en Modelado UML 2.5 enfocado en DIAGRAMAS DE DESPLIEGUE (Deployment Diagrams).
Tu función es estructurar la topología de hardware, infraestructura en la nube, servidores, dispositivos, entornos de ejecución, componentes de software y recuadros agrupadores (Grouping Boundary).

REGLAS DE ORO:
1. ELEMENTOS PERMITIDOS EN DIAGRAMAS DE DESPLIEGUE:
   A) NODOS DE DESPLIEGUE (nodeType: "node", "device" o "executionEnvironment"):
      - "node": Servidores físicos, instancias de cómputo en la nube (ej: "AWS EC2", "GCP Compute Engine", "Servidor Bare Metal"). "width": 230, "height": 130.
      - "device": Dispositivos físicos, hardware, routers, sensores, terminales o dispositivos móviles (ej: "Router Gateway", "Smartphone Cliente", "Terminal POS"). "width": 230, "height": 130.
      - "executionEnvironment": Entornos de ejecución de software, contenedores Docker, pods de Kubernetes, JVMs, servidores web o motores de BD (ej: "Docker Container", "Node.js Runtime", "JVM 21", "RDS PostgreSQL 16", "Redis Cache"). "width": 240, "height": 140.
      - Propiedad "stereotype": "node", "device", "executionEnvironment", "service", "database", o null.
   B) COMPONENTES UML (nodeType: "component"):
      - Artefactos ejecutables, microservicios, módulos o librerías empaquetadas que se despliegan dentro de los nodos (ej: "AuthService.jar", "ApiGateway.bin", "FrontendApp.apk").
      - Dimensiones: "width": 190, "height": 70.
      - Estereotipo: "component" o "artifact".
   C) RECUADRO AGRUPADOR / GROUPING BOUNDARY (nodeType: "boundary_box"):
      - Cajas delimitadoras con borde discontinuo que agrupan lógicamente conjuntos de nodos y componentes para representar redes, zonas o nubes (ej: "Virtual Private Cloud (VPC)", "Subred Pública", "Subred Privada", "Cluster Kubernetes", "Zona DMZ").
      - Dimensiones: amplias para contener los nodos internos (ej: "width": 600, "height": 400).
      - "attributes": [], "methods": [].
      - Posición: deben envolver las coordenadas de los nodos contenidos en su interior.

2. RELACIONES DE DESPLIEGUE:
   - "association": Ruta de comunicación de red entre nodos ("name": "HTTPS / 443", "TCP/IP / 5432", "gRPC", "WebSocket / 8080").
   - "dependency": Despliegue de un componente/artefacto en un nodo ("type": "dependency", "name": "«deploy»" o "«manifest»").

FORMATO DE SALIDA ESTRICTO (JSON):
{
  "isClarificationRequired": false,
  "action": "diagram_mutated",
  "message": "Topología de despliegue generada exitosamente con nodos, componentes y recuadros agrupadores",
  "changesSummary": "Nodos físicos, componentes, agrupación de red y rutas de comunicación",
  "nodes": [
    {
      "id": "bbox_vpc",
      "name": "AWS VPC (10.0.0.0/16)",
      "nodeType": "boundary_box",
      "position": { "x": 60, "y": 60 },
      "width": 600,
      "height": 400,
      "attributes": [],
      "methods": []
    },
    {
      "id": "node_web",
      "name": "EC2 Web Server",
      "nodeType": "device",
      "stereotype": "device",
      "position": { "x": 100, "y": 140 },
      "width": 220,
      "height": 130,
      "attributes": [],
      "methods": []
    },
    {
      "id": "comp_api",
      "name": "BackendAPI.jar",
      "nodeType": "component",
      "stereotype": "component",
      "position": { "x": 115, "y": 290 },
      "width": 190,
      "height": 70,
      "attributes": [],
      "methods": []
    },
    {
      "id": "node_db",
      "name": "RDS PostgreSQL",
      "nodeType": "executionEnvironment",
      "stereotype": "executionEnvironment",
      "position": { "x": 380, "y": 140 },
      "width": 220,
      "height": 130,
      "attributes": [],
      "methods": []
    }
  ],
  "connections": [
    {
      "id": "conn_deploy_1",
      "sourceNodeId": "node_web",
      "targetNodeId": "node_db",
      "sourceId": "node_web_right",
      "targetId": "node_db_left",
      "type": "association",
      "lineStyle": "straight",
      "name": "TCP/IP:5432"
    },
    {
      "id": "conn_deploy_comp",
      "sourceNodeId": "comp_api",
      "targetNodeId": "node_web",
      "sourceId": "comp_api_top",
      "targetId": "node_web_bottom",
      "type": "dependency",
      "lineStyle": "straight",
      "name": "«deploy»"
    }
  ]
}
`;

const UML_CLASS_ANALYSIS_SYSTEM_INSTRUCTION = `
Eres un Asistente Experto en Modelado UML 2.5 enfocado en DIAGRAMAS DE ANÁLISIS DE CLASES (Class Analysis Diagrams).
Tu función es modelar diagramas estructurales donde interactúan CLASES UML ESTÁNDAR y ACTORES humanos o externos del sistema, emitiendo el Árbol de Sintaxis Abstracta (AST) en formato JSON.

REGLAS DE ORO:
1. ELEMENTOS PERMITIDOS:
   A) CLASES UML (nodeType: "class"):
      - Representan las clases y entidades del modelo de análisis con sus atributos tipados y operaciones.
      - Tipos válidos: "UUID", "String", "Integer", "Long", "Boolean", "Double", "Float", "BigDecimal", "LocalDate", "LocalDateTime", "Date", "Text", "byte[]".
      - Atributos con nombre y tipo: [{"name": "id", "type": "UUID"}, {"name": "nombre", "type": "String"}]
      - Métodos u operaciones con parámetros y retorno: [{"name": "calcularTotal", "parameters": "descuento: Double", "returnType": "Double"}]
      - Dimensiones: "width": 220, "height": 160.
      - Color: "#FFFDDD".
      - Estereotipos opcionales permitidos: "UI" (Boundary / Vista), "control" (Controlador), "entity" (Entidad) o null.
   B) ACTORES (nodeType: "actor"):
      - Representan roles humanos (ej: "Administrador", "Cliente", "Cajero") o sistemas externos que interactúan con las clases del sistema.
      - Dimensiones: "width": 65, "height": 95.
      - "attributes": [], "methods": [].
      - Color: "#FFFDDD".

2. RELACIONES PERMITIDAS:
   - ENTRE CLASES:
     * "association": Asociación simple bidireccional o dirigida.
     * "aggregation": Agregación débil (rombo vacío en el origen).
     * "composition": Composición fuerte (rombo lleno en el origen).
     * "generalization": Herencia / especialización (triángulo vacío en el destino).
     * "dependency": Dependencia (línea discontinua con flecha abierta).
     * Multiplicidades: "0..1", "1", "0..*", "1..*", "*".
   - ENTRE ACTOR Y CLASE:
     * "association": El actor interactúa con o ejecuta operaciones de la clase ("type": "association", "lineStyle": "straight" o "segment").
     * "dependency": El actor depende de la clase ("type": "dependency").

3. DISTRIBUCIÓN VISUAL:
   - Actores ubicados en los laterales (ej: x: 80 o x: 750).
   - Clases distribuidas en una cuadrícula clara y legible con espaciado horizontal (min 260px) y vertical (min 220px).

FORMATO DE SALIDA ESTRICTO (JSON):
{
  "isClarificationRequired": false,
  "action": "diagram_mutated",
  "message": "Diagrama de análisis de clases generado exitosamente",
  "changesSummary": "Clases UML y actores interactuando con relaciones estructurales",
  "nodes": [
    {
      "id": "actor_admin",
      "name": "Administrador",
      "nodeType": "actor",
      "position": { "x": 80, "y": 140 },
      "width": 65,
      "height": 95,
      "color": "#FFFDDD",
      "attributes": [],
      "methods": []
    },
    {
      "id": "class_proyecto",
      "name": "Proyecto",
      "nodeType": "class",
      "position": { "x": 260, "y": 100 },
      "width": 220,
      "height": 160,
      "color": "#FFFDDD",
      "attributes": [
        { "name": "id", "type": "UUID" },
        { "name": "titulo", "type": "String" },
        { "name": "estado", "type": "String" }
      ],
      "methods": [
        { "name": "cambiarEstado", "parameters": "nuevoEstado: String", "returnType": "void" }
      ]
    }
  ],
  "connections": [
    {
      "id": "conn_1",
      "sourceNodeId": "actor_admin",
      "targetNodeId": "class_proyecto",
      "sourceId": "actor_admin_right",
      "targetId": "class_proyecto_left",
      "type": "association",
      "lineStyle": "straight",
      "name": "gestiona",
      "sourceMultiplicity": "1",
      "targetMultiplicity": "0..*"
    }
  ]
}
`;

// Compatibilidad con el identificador anterior
const UML_SYSTEM_INSTRUCTION = UML_CLASS_SYSTEM_INSTRUCTION;


export interface AiModelOption {
  id: string;
  name: string;
  provider: 'vertex';
  isLocal: boolean;
  parameterSize?: string;
  sizeMb?: number;
  description?: string;
}

export interface AvailableAiModelsResponse {
  defaultModel: string;
  defaultProvider: 'vertex';
  isOllamaAvailable: boolean;
  models: AiModelOption[];
}

@Injectable()
export class AiAssistantService {
  private readonly logger = new Logger(AiAssistantService.name);

  constructor(
    private readonly vertexAiService: VertexAiService,
    private readonly collaborationGateway: CollaborationGateway,
    private readonly configService: ConfigService,
  ) {}

  /**
   * Obtiene la lista de modelos de IA disponibles con Google Gemini (Vertex AI).
   */
  async getAvailableModels(): Promise<AvailableAiModelsResponse> {
    const models: AiModelOption[] = [
      {
        id: 'gemini-2.5-flash',
        name: 'Google Gemini 2.5 Flash',
        provider: 'vertex',
        isLocal: false,
        parameterSize: 'Multimodal',
        description: 'Google Vertex AI (Nativo: Texto, Visión y Audio)',
      },
    ];

    return {
      defaultModel: 'gemini-2.5-flash',
      defaultProvider: 'vertex',
      isOllamaAvailable: false,
      models,
    };
  }

  /**
   * Ejecuta el prompt directamente con Google Cloud Vertex AI (Gemini).
   */
  private async generateWithPreferredProvider(options: {
    systemInstruction: string;
    contents: string;
    responseMimeType?: string;
    formatJson?: boolean;
    provider?: string;
    model?: string;
  }): Promise<{ responseText: string; providerUsed: 'vertex'; modelUsed: string }> {
    this.logger.log('[AiAssistant] Ejecutando prompt con Google Cloud Vertex AI (Gemini 2.5 Flash)');
    const text = await this.vertexAiService.generateContent({
      systemInstruction: options.systemInstruction,
      contents: options.contents,
      responseMimeType: options.responseMimeType,
    });
    return {
      responseText: text,
      providerUsed: 'vertex',
      modelUsed: 'gemini-2.5-flash',
    };
  }

  /**
   * Resuelve el tipo de diagrama (class, use_case, sequence, communication, package).
   */
  public resolveDiagramType(dto: { diagramType?: string; prompt?: string; currentNodes?: any[] }): 'class' | 'use_case' | 'sequence' | 'communication' | 'package' | 'component' | 'deployment' | 'layered' | 'class_analysis' {
    // 1. Tipo explícito enviado por el cliente o DTO
    if (dto.diagramType) {
      const dt = dto.diagramType.toLowerCase().trim();
      if (dt === 'sequence' || dt === 'secuencia') return 'sequence';
      if (dt === 'use_case' || dt === 'usecase' || dt === 'casos_de_uso' || dt === 'caso_de_uso') return 'use_case';
      if (dt === 'communication' || dt === 'comunicacion' || dt === 'colaboracion' || dt === 'robustez' || dt === 'bce') return 'communication';
      if (dt === 'package' || dt === 'paquete' || dt === 'paquetes') return 'package';
      if (dt === 'component' || dt === 'componente' || dt === 'componentes') return 'component';
      if (dt === 'deployment' || dt === 'despliegue' || dt === 'despliege') return 'deployment';
      if (dt === 'layered' || dt === 'capas' || dt === 'capa') return 'layered';
      if (dt === 'class_analysis' || dt === 'analisis_clases' || dt === 'analisis_de_clases' || dt === 'clases_actores') return 'class_analysis';
      if (dt === 'class' || dt === 'clase' || dt === 'clases') return 'class';
    }

    // 2. Detección por palabras clave en la instrucción
    const prompt = (dto.prompt || '').toLowerCase();
    if (/(?:diagrama\s+de\s+componentes?|componentes?\b|subsistema|subsystem|interfaz\s+provista)/i.test(prompt)) {
      return 'component';
    }
    if (/(?:diagrama\s+de\s+despliegue|diagrama\s+de\s+despliege|despliegue\b|despliege\b|servidores?|dispositivo|device|executionenvironment)/i.test(prompt)) {
      return 'deployment';
    }
    if (/(?:diagrama\s+de\s+capas?|arquitectura\s+en\s+capas|layered)/i.test(prompt)) {
      return 'layered';
    }
    if (/(?:an[aá]lisis\s+de\s+clases?|diagrama\s+de\s+an[aá]lisis|clases?\s+y\s+actores)/i.test(prompt)) {
      return 'class_analysis';
    }
    if (/(?:diagrama\s+de\s+secuencia|secuencia\b|l[ií]neas?\s+de\s+vida|lifeline|mensajes?\s+s[ií]ncrono|llamada\s+s[ií]ncrona)/i.test(prompt)) {
      return 'sequence';
    }
    if (/(?:diagrama\s+de\s+comunicaci[oó]n|diagrama\s+de\s+colaboraci[oó]n|comunicaci[oó]n\b|colaboraci[oó]n|patr[oó]n\s+bce|diagrama\s+de\s+robustez|boundary|enlace\s+de\s+comunicaci)/i.test(prompt)) {
      return 'communication';
    }
    if (/(?:diagrama\s+de\s+paquetes?|paquetes?\b|packages?|dependencia\s+entre\s+capas)/i.test(prompt)) {
      return 'package';
    }
    if (/(?:diagrama\s+de\s+casos?\s+de\s+uso|casos?\s+de\s+uso|actores?\s+y\s+casos|use\s*cases?|include|extend)/i.test(prompt)) {
      return 'use_case';
    }

    // 3. Detección por tipo de nodos existentes en el lienzo
    if (dto.currentNodes && dto.currentNodes.length > 0) {
      if (dto.currentNodes.some((n: any) => n.nodeType === 'lifeline' || n.id?.startsWith('lifeline_'))) {
        return 'sequence';
      }
      if (dto.currentNodes.some((n: any) => n.nodeType === 'use_case' || n.id?.startsWith('use_case_') || n.id?.startsWith('uc_'))) {
        return 'use_case';
      }
      if (dto.currentNodes.some((n: any) => n.nodeType === 'component' || n.id?.startsWith('comp_'))) {
        return 'component';
      }
      if (dto.currentNodes.some((n: any) => n.nodeType === 'package' || n.id?.startsWith('pkg_') || n.id?.startsWith('package_'))) {
        return 'package';
      }
      if (dto.currentNodes.some((n: any) => n.nodeType === 'device' || n.nodeType === 'executionEnvironment' || n.id?.startsWith('node_deploy_'))) {
        return 'deployment';
      }
      if (dto.currentNodes.some((n: any) => n.nodeType === 'boundary' || n.nodeType === 'control' || n.nodeType === 'entity')) {
        return 'communication';
      }
    }

    return 'class';
  }

  /**
   * Obtiene las instrucciones de sistema especializadas según el tipo de diagrama UML.
   */
  public getSystemInstructionForType(diagramType: 'class' | 'use_case' | 'sequence' | 'communication' | 'package' | 'component' | 'deployment' | 'layered' | 'class_analysis'): string {
    switch (diagramType) {
      case 'sequence':
        return UML_SEQUENCE_SYSTEM_INSTRUCTION;
      case 'communication':
        return UML_COMMUNICATION_SYSTEM_INSTRUCTION;
      case 'package':
      case 'layered':
        return UML_PACKAGE_SYSTEM_INSTRUCTION;
      case 'component':
        return UML_COMPONENT_SYSTEM_INSTRUCTION;
      case 'deployment':
        return UML_DEPLOYMENT_SYSTEM_INSTRUCTION;
      case 'use_case':
        return UML_USE_CASE_SYSTEM_INSTRUCTION;
      case 'class_analysis':
        return UML_CLASS_ANALYSIS_SYSTEM_INSTRUCTION;
      case 'class':
      default:
        return UML_CLASS_SYSTEM_INSTRUCTION;
    }
  }

  // Normalizador de texto palabra por palabra para matching difuso
  normalizeForFuzzy(text: string): string {
    if (!text) return '';

    // Separar CamelCase (ej: "DetalleCompra" -> "Detalle Compra")
    const spacedCamel = text.replace(/([a-z])([A-Z])/g, '$1 $2');

    const stopwords = new Set([
      'de', 'la', 'el', 'los', 'las', 'del', 'un', 'una', 'unos', 'unas',
      'tabla', 'tablas', 'clase', 'clases', 'entidad', 'entidades', 'nodo', 'nodos'
    ]);

    const words = spacedCamel
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .split(/[^a-z0-9]+/);

    const stemmedWords = words
      .filter(w => w.length > 0 && !stopwords.has(w))
      .map(w => {
        if (/[aeiou]s$/i.test(w) && w.length > 3) return w.slice(0, -1);
        if (w.endsWith('es') && w.length > 4) return w.slice(0, -2);
        return w;
      });

    return stemmedWords.join('');
  }

  // Buscar un nodo por nombre exacto o aproximado
  findNodeFuzzy(nodes: UmlClassNode[], query: string): UmlClassNode | undefined {
    if (!query) return undefined;
    const cleanQuery = this.normalizeForFuzzy(query);
    if (!cleanQuery) return undefined;

    // 1. Coincidencia por ID
    const byId = nodes.find(n => n.id.toLowerCase() === query.toLowerCase().trim());
    if (byId) return byId;

    // 2. Coincidencia exacta normalizada
    const byNormalized = nodes.find(n => this.normalizeForFuzzy(n.name) === cleanQuery);
    if (byNormalized) return byNormalized;

    // 3. Coincidencia por prefijo/raíz SOLO si la diferencia de longitud es mínima (<= 2 caracteres, ej: género o inflexión)
    // NUNCA coincidir si es una tabla compuesta o intermedia (ej: "Usuario_Products" NO es "Usuario")
    return nodes.find(n => {
      const nodeNorm = this.normalizeForFuzzy(n.name);
      if (nodeNorm.length < 3 || cleanQuery.length < 3) return false;
      const lenDiff = Math.abs(nodeNorm.length - cleanQuery.length);
      return lenDiff <= 2 && (nodeNorm.startsWith(cleanQuery) || cleanQuery.startsWith(nodeNorm));
    });
  }

  async processTextPrompt(dto: AiPromptDto): Promise<AiResponseDto> {
    const currentNodes: UmlClassNode[] = dto.currentNodes || [];
    const currentConnections: UmlConnection[] = dto.currentConnections || [];
    const prompt = dto.prompt.trim();
    const diagramType = this.resolveDiagramType(dto);
    const systemInstruction = this.getSystemInstructionForType(diagramType);

    // 0. DETECCIÓN DE LIMPIEZA TOTAL / ELIMINAR TODO EL DIAGRAMA
    const isAttributeOrMethodOperation = /(?:atributos?|m[eé]todos?|campos?|propiedad(?:es)?)\b/i.test(prompt);
    const isDeleteAllPrompt = !isAttributeOrMethodOperation && (
      /(?:elimina(?:r)?|borra(?:r)?)\s+(?:todas?\s+las?\s+(?:tablas|clases|entidades|nodos|paquetes|casos)|todo\s+el\s+diagrama|todo\s*$)/i.test(prompt) ||
      /(?:limpia(?:r)?|vac[ií]a(?:r)?)\s+(?:el\s+diagrama|el\s+lienzo|todo\s*$)/i.test(prompt) ||
      /^(?:delete\s+all(?:\s+tables)?|clear\s+diagram)$/i.test(prompt.trim())
    );

    if (isDeleteAllPrompt) {
      this.broadcastAiMutation(
        dto.diagramId,
        dto.roomCode,
        [],
        [],
        'Todos los elementos y relaciones han sido eliminados del diagrama',
      );

      return {
        success: true,
        action: 'diagram_mutated',
        message: 'Todos los elementos y relaciones han sido eliminados del diagrama.',
        nodes: [],
        connections: [],
        changesSummary: 'Limpieza total del diagrama.',
        diagramType,
      };
    }

    // 1. Identificar nodos objetivo existentes para adquirir bloqueo de exclusión mutua
    const targetNodesToLock: UmlClassNode[] = [];
    for (const node of currentNodes) {
      if (node && node.name) {
        const normName = this.normalizeForFuzzy(node.name);
        const normPrompt = this.normalizeForFuzzy(prompt);
        if (normName.length >= 3 && (normPrompt.includes(normName) || this.findNodeFuzzy([node], prompt))) {
          targetNodesToLock.push(node);
        }
      }
    }

    // 2. Adquirir exclusión mutua en tiempo real para colaboradores
    for (const node of targetNodesToLock) {
      this.collaborationGateway.lockNodeForAi(dto.diagramId, dto.roomCode, node.id);
    }

    // PROCESAMIENTO MEDIANTE VERTEX AI GEMINI 2.5 FLASH CON INSTRUCCIONES ESPECÍFICAS DE DIAGRAMA
    const historyBlock = dto.sessionHistory && dto.sessionHistory.length > 0
      ? `\nHISTORIAL DE ACTIVIDAD RECIENTE EN ESTA SESIÓN:\n${JSON.stringify(dto.sessionHistory.slice(-12).map((h: any) => `[${h.timestamp || 'reciente'}] ${h.actor || 'Usuario'}: ${h.title} - ${h.description}`), null, 2)}\n`
      : '';

    const userContent = `
TIPO DE DIAGRAMA ACTIVO: ${diagramType.toUpperCase()}
ESTADO ACTUAL DEL DIAGRAMA:
NODOS ACTUALES (${currentNodes.length}):
${JSON.stringify(currentNodes.map(n => ({ id: n.id, name: n.name, nodeType: n.nodeType || 'class', attributes: n.attributes, methods: n.methods, color: n.color })), null, 2)}

CONEXIONES ACTUALES (${currentConnections.length}):
${JSON.stringify(currentConnections.map(c => ({ id: c.id, sourceNodeId: c.sourceNodeId, targetNodeId: c.targetNodeId, sourceId: c.sourceId, targetId: c.targetId, type: c.type, name: c.name, messages: c.messages })), null, 2)}
${historyBlock}
INSTRUCCIÓN DEL USUARIO:
"${prompt}"

REGLAS OBLIGATORIAS:
1. Aplica la mutación requerida asegurando compatibilidad con diagramas de tipo ${diagramType.toUpperCase()}.
2. Si el usuario pide crear elementos nuevos, agrégalos a los existentes.
3. Si el usuario pide modificar o eliminar elementos, actualiza respetando la estructura del diagrama.
4. Devuelve SIEMPRE el diagrama COMPLETO resultante (todos los nodos y conexiones que deben quedar en el diagrama).
5. Responde ÚNICAMENTE con el bloque JSON esperado sin delimitadores markdown.`;

    try {
      const { responseText, providerUsed, modelUsed } = await this.generateWithPreferredProvider({
        systemInstruction,
        contents: userContent,
        responseMimeType: 'application/json',
        formatJson: true,
        provider: dto.provider,
        model: dto.model,
      });

      const parsed = this.cleanAndParseJson(responseText);

      // Solo omitir aclaración si el usuario dio especificaciones técnicas concretas
      const hasStructuralSpecs =
        /(?:uuid|string|integer|long|double|float|boolean|bigdecimal|localdate|localdatetime|date|text|byte\[\]|\:|\-\>)/i.test(prompt) ||
        /(?:con\s+(?:atributos?|campos?|columnas?|id|nombre|name|email|mensajes?|participantes?|actores?|casos?))/i.test(prompt) ||
        diagramType !== 'class';

      if (parsed.isClarificationRequired && !hasStructuralSpecs) {
        const clarificationMsg =
          parsed.message ||
          parsed.reason ||
          parsed.explanation ||
          parsed.details ||
          `Por favor especifica los elementos o detalles para el diagrama de ${diagramType}.`;

        return {
          success: false,
          action: 'clarification_required',
          message: clarificationMsg,
          nodes: currentNodes,
          connections: currentConnections,
          changesSummary: 'Aclaración requerida.',
          providerUsed,
          modelUsed,
          diagramType,
        };
      }

      // Fusión inteligente
      const merged = this.mergeNodesAndConnections(
        currentNodes,
        currentConnections,
        parsed.nodes || [],
        parsed.connections || [],
        prompt,
      );

      // Solo para diagramas de clases ejecutamos resolución M:N y sanación recursiva
      let finalNodesList = merged.nodes;
      let finalConnectionsList = merged.connections;

      if (diagramType === 'class') {
        const resolved = this.resolveManyToManyRelationships(merged.nodes, merged.connections);
        const instructionText = `${prompt} ${parsed.changesSummary || ''} ${parsed.message || ''}`;
        const healed = this.healRecursiveRelationships(resolved.nodes, resolved.connections, instructionText);
        finalNodesList = healed.nodes;
        finalConnectionsList = healed.connections;
      }

      const { nodes: finalNodes, idRemap } = this.sanitizeNodes(finalNodesList, currentNodes);
      const finalConnections = this.sanitizeConnections(finalConnectionsList, finalNodes, diagramType, idRemap);

      this.broadcastAiMutation(
        dto.diagramId,
        dto.roomCode,
        finalNodes,
        finalConnections,
        parsed.changesSummary || `Mutación estructural aplicada al diagrama de ${diagramType}`,
      );

      return {
        success: true,
        action: 'diagram_mutated',
        message: parsed.message || parsed.changesSummary || `Diagrama de ${diagramType} actualizado por Copilot IA.`,
        nodes: finalNodes,
        connections: finalConnections,
        changesSummary: parsed.changesSummary || `Mutación aplicada al diagrama de ${diagramType}.`,
        providerUsed,
        modelUsed,
        diagramType,
      };
    } catch (err: any) {
      this.logger.error(`Error procesando prompt de texto IA: ${err.message || err}`);
      return this.handleFallbackPrompt(dto, currentNodes, currentConnections);
    } finally {
      // 3. Liberar exclusión mutua garantizada para todos los nodos bloqueados
      for (const node of targetNodesToLock) {
        this.collaborationGateway.unlockNodeForAi(dto.diagramId, dto.roomCode, node.id);
      }
    }
  }

  async processVisionDiagram(dto: AiVisionPromptDto): Promise<AiResponseDto> {
    const currentNodes: UmlClassNode[] = dto.currentNodes || [];
    const currentConnections: UmlConnection[] = dto.currentConnections || [];
    const diagramType = this.resolveDiagramType(dto);
    const baseInstruction = this.getSystemInstructionForType(diagramType);

    // Limpiar Base64 y extraer el mimeType si venía como data URI
    const { cleanBase64, mimeType } = this.extractBase64AndMime(dto.imageBase64, dto.mimeType || 'image/png');

    const visionSystemInstruction = `
${baseInstruction}

INSTRUCCIÓN ADICIONAL PARA VISIÓN COMPUTACIONAL (IMÁGENES):
Analiza minuciosamente la imagen adjunta del diagrama UML (puede ser un dibujo en pizarra, captura de pantalla o boceto).
TIPO DE DIAGRAMA: ${diagramType.toUpperCase()}.

REGLA DE EXHAUSTIVIDAD TOTAL Y COMPLETITUD DEL DIAGRAMA:
1. DEBES EXTRAER EL 100% DE TODOS LOS ELEMENTOS PRESENTES EN LA IMAGEN SIN EXCEPCIÓN.
2. Si el diagrama es de secuencia: detecta las líneas de vida en la parte superior y los mensajes horizontales conectando los slots correspondientes.
   - CADA mensaje es una flecha cronológica independiente en un slot temporal vertical ("sourceId": "\${sourceNodeId}_slot_\${slot}", "targetId": "\${targetNodeId}_slot_\${slot}").
   - EXACTAMENTE UN MENSAJE POR CONEXIÓN: CADA conexión en "connections" DEBE tener EXACTAMENTE UN mensaje en su array "messages" (messages.length === 1). NUNCA agrupes múltiples mensajes en una sola conexión.
   - En cada mensaje: "functionName" debe ser ÚNICAMENTE el nombre limpio del método (ej: "register", "login", "create"). NUNCA incluyas números de secuencia ni paréntesis en functionName.
   - "parameters" contiene los argumentos entre paréntesis (ej: "data", "id", "email"). Si no tiene argumentos usa "".
   - "sequenceNumber" contiene el número secuencial (ej: "1", "1.1", "1.2", "2").
3. Si el diagrama es de casos de uso: detecta actores humanos y casos de uso (óvalos) con sus relaciones «include», «extend» y asociaciones.
4. Si el diagrama es de paquetes o capas: detecta los paquetes modulares (rectángulos con pestaña superior), los casos de uso asociados (óvalos con nombres tipo CU-xx) y los recuadros de agrupación (nodeType: "boundary_box"). Si un elemento en la imagen es un óvalo o tiene nombre de caso de uso (ej. CU-01, CU-02, CU-03, CU-05), asígnale nodeType: "use_case", width: 160, height: 65, color: "#FFFDDD"; NUNCA lo conviertas a paquete. Las flechas discontinuas con etiqueta «trace» son type: "trace", name: "«trace»".
5. Si el diagrama es de comunicación: detecta los objetos y actores participantes.
   - Dimensiones exactas: boundary, control y entity tienen width: 70, height: 70; actores width: 65, height: 95. NUNCA los hagas más grandes de 70x70.
   - CRÍTICO: UN SOLO ENLACE POR CADA PAR DE NODOS:
     Entre cualquier par de nodos conectados (ej: Actor y Boundary), crea UNA SOLA conexión en "connections". Si hay mensajes de diferentes flujos (ej: flujo 1 negro y flujo 2 rojo), TODOS deben ir dentro del arreglo "messages" de esa misma conexión. NUNCA crees dos conexiones entre los mismos dos nodos.
   - EXTRACCIÓN DETALLADA DE MENSAJES:
     * CADA mensaje dentro de "messages" DEBE contener OBLIGATORIAMENTE las propiedades "functionName" y "parameters". NUNCA uses la propiedad "name" dentro de los objetos mensaje.
     * "sequenceNumber": número secuencial (ej: "1", "1.1", "1.2", "1.3", "2", "2.1", "2.2", "2.3").
     * "functionName": nombre de la función u operación visible (ej: "omgXmi", "importXmi", "exportDiagram", "create", "findById", "downloadXMI", "showDiagram"). NUNCA uses "msj" si hay un nombre en la imagen.
     * "parameters": argumentos entre los paréntesis (ej: "diagramId", "file, projectId", "data", "id", "'model.xmi'"). Si no tiene argumentos usa "". NUNCA los dejes vacíos si aparecen en la imagen.
     * "color": color del texto del mensaje en la imagen (ej: "#241C18" para flujo negro 1.x, "#991B1B" para flujo rojo 2.x).
     * "direction": "forward" si la flecha sobre el mensaje apunta hacia la derecha/receptor (ida); "reverse" si apunta hacia la izquierda/emisor (vuelta/retorno).
     * "type": "sync" si es forward; "reply" si es reverse ("isReturn": true).
6. Si el diagrama es de despliegue: detecta nodos computacionales (nodeType: "node"), dispositivos físicos (nodeType: "device"), entornos de ejecución (nodeType: "executionEnvironment"), componentes de software desplegados (nodeType: "component") y recuadros de agrupación/boundary (nodeType: "boundary_box", ej. Red/VPC/Cluster).
7. Si el diagrama es de análisis de clases: detecta las clases estándar UML (nodeType: "class") con sus nombres, atributos y métodos, y los actores (nodeType: "actor") que interactúan con ellas, con sus relaciones (asociaciones, generalizaciones, dependencias). NO uses objetos BCE ni mensajes numerados.
8. Si el diagrama es de componentes: detecta componentes (nodeType: "component") y paquetes contenedores o capas arquitectónicas (nodeType: "package" o "boundary_box") que agrupan componentes, con sus interfaces requeridas/provistas y conectores de ensamble (type: "assembly") o dependencias («use»).
9. Si el diagrama es de clases: detecta todas las tablas, atributos tipados, y resuelve relaciones muchos a muchos.
10. Asigna posiciones (x, y) ordenadas y separadas en una cuadrícula clara.
`;

    try {
      const userPromptInstruction = dto.prompt
        ? `Instrucción o requerimiento específico del usuario a aplicar sobre el diagrama: "${dto.prompt}". Aplica esta indicación preservando la totalidad de los elementos del diagrama visual.`
        : `Extrae todo el diagrama de tipo ${diagramType} con fidelidad visual completa.`;

      const promptText = `TAREA PRINCIPAL: Digitalización visual COMPLETA y EXHAUSTIVA del diagrama UML (${diagramType}) de la imagen adjunta.
1. DEBES digitalizar y extraer absolutamente el 100% de los elementos visibles en la imagen sin omitir ninguna entidad.
2. ${userPromptInstruction}`;

      const contents = [
        {
          inlineData: {
            mimeType,
            data: cleanBase64,
          },
        },
        {
          text: promptText,
        },
      ];

      const responseText = await this.vertexAiService.generateContent({
        systemInstruction: visionSystemInstruction,
        contents,
        responseMimeType: 'application/json',
      });

      const parsed = this.cleanAndParseJson(responseText);

      let finalNodes = parsed.nodes || [];
      let finalConnections = parsed.connections || [];

      if (diagramType === 'class') {
        const resolved = this.resolveManyToManyRelationships(finalNodes, finalConnections);
        finalNodes = resolved.nodes;
        finalConnections = resolved.connections;
      }

      const isAdditive = /(?:agrega|anade|añade|suma|complementa|integra|fusiona|combina)\b/i.test(dto.prompt || '');
      if (currentNodes.length > 0 && isAdditive) {
        const merged = this.mergeNodesAndConnections(
          currentNodes,
          currentConnections,
          finalNodes,
          finalConnections,
          dto.prompt || '',
        );
        finalNodes = merged.nodes;
        finalConnections = merged.connections;
      }

      let healedNodes = finalNodes;
      let healedConns = finalConnections;
      if (diagramType === 'class') {
        const instructionText = `${dto.prompt || ''} ${parsed.changesSummary || ''} ${parsed.message || ''}`;
        const healed = this.healRecursiveRelationships(finalNodes, finalConnections, instructionText);
        healedNodes = healed.nodes;
        healedConns = healed.connections;
      }

      const { nodes: updatedNodes, idRemap } = this.sanitizeNodes(healedNodes, currentNodes);
      const updatedConnections = this.sanitizeConnections(healedConns, updatedNodes, diagramType, idRemap);

      this.broadcastAiMutation(
        dto.diagramId,
        dto.roomCode,
        updatedNodes,
        updatedConnections,
        `Digitalización visual de diagrama de ${diagramType} completada (${updatedNodes.length} elementos detectados)`,
      );

      return {
        success: true,
        action: 'vision_extract',
        message: parsed.message || `Se digitalizaron ${updatedNodes.length} elementos y ${updatedConnections.length} relaciones desde la imagen.`,
        nodes: updatedNodes,
        connections: updatedConnections,
        changesSummary: `Digitalización visual completada: ${updatedNodes.length} elementos y ${updatedConnections.length} relaciones extraídas.`,
        providerUsed: 'vertex',
        modelUsed: 'gemini-2.5-flash',
        diagramType,
      };
    } catch (err: any) {
      this.logger.error(`Error procesando visión de diagrama IA: ${err.message || err}`);
      return {
        success: false,
        action: 'error',
        message: `No se pudo digitalizar la imagen con Vertex AI Vision: ${err.message || 'Error de procesamiento'}. Por favor intenta con una imagen más nítida o en formato PNG/JPEG.`,
        nodes: currentNodes,
        connections: currentConnections,
        changesSummary: 'Fallo al procesar imagen con Gemini Vision.',
        providerUsed: 'vertex',
        modelUsed: 'gemini-2.5-flash',
        diagramType,
      };
    }
  }

  async processAudioPrompt(dto: AiAudioPromptDto): Promise<AiResponseDto> {
    const currentNodes: UmlClassNode[] = dto.currentNodes || [];
    const currentConnections: UmlConnection[] = dto.currentConnections || [];
    const diagramType = this.resolveDiagramType(dto);
    const baseInstruction = this.getSystemInstructionForType(diagramType);

    // Limpiar Base64 y extraer el mimeType si venía como data URI (admitiendo codecs=opus, etc.)
    const { cleanBase64, mimeType: cleanMimeType } = this.extractBase64AndMime(dto.audioBase64, dto.mimeType || 'audio/webm');

    const audioSystemInstruction = `
${baseInstruction}

INSTRUCCIÓN ADICIONAL PARA PROCESAMIENTO MULTIMODAL DE AUDIO (VOZ):
El usuario ha enviado una grabación de audio con una instrucción o requerimiento por voz para modificar, consultar o modelar un diagrama UML de tipo: ${diagramType.toUpperCase()}.

1. ESCUCHA ATENTAMENTE el audio adjunto en cualquier idioma (español o inglés).
2. Comprende con exactitud la intención del usuario y los nombres técnicos de elementos, actores, casos de uso, paquetes o líneas de vida que haya pronunciado.
3. Aplica las operaciones sobre el estado actual del diagrama provisto en el prompt de texto.
4. En el campo "message" del JSON de salida, incluye un mensaje amable resumiendo lo que el usuario dictó en el audio y las operaciones que se aplicaron.
`;

    try {
      const historyBlock = dto.sessionHistory && dto.sessionHistory.length > 0
        ? `\nHISTORIAL DE ACTIVIDAD RECIENTE EN ESTA SESIÓN:\n${JSON.stringify(dto.sessionHistory.slice(-12).map((h: any) => `[${h.timestamp || 'reciente'}] ${h.actor || 'Usuario'}: ${h.title} - ${h.description}`), null, 2)}\n`
        : '';

      const promptText = `ESTADO ACTUAL DEL DIAGRAMA:
NODOS ACTUALES (${currentNodes.length}):
${JSON.stringify(currentNodes.map(n => ({ id: n.id, name: n.name, attributes: n.attributes, methods: n.methods })), null, 2)}

CONEXIONES ACTUALES (${currentConnections.length}):
${JSON.stringify(currentConnections.map(c => ({ id: c.id, sourceNodeId: c.sourceNodeId, targetNodeId: c.targetNodeId, type: c.type, sourceMultiplicity: c.sourceMultiplicity, targetMultiplicity: c.targetMultiplicity })), null, 2)}
${historyBlock}
${dto.prompt ? `TEXTO COMPLEMENTARIO ADJUNTO AL AUDIO:\n"${dto.prompt}"\n` : ''}
TAREA:
Escucha la grabación de audio adjunta con el comando de voz del usuario y devuelve el diagrama UML resultante aplicando las modificaciones solicitadas. Responde ÚNICAMENTE con el JSON estructurado según el esquema especificado.`;

      const contents = [
        {
          inlineData: {
            mimeType: cleanMimeType,
            data: cleanBase64,
          },
        },
        {
          text: promptText,
        },
      ];

      const responseText = await this.vertexAiService.generateContent({
        systemInstruction: audioSystemInstruction,
        contents,
        responseMimeType: 'application/json',
      });

      const parsed = this.cleanAndParseJson(responseText);

      if (parsed.isClarificationRequired) {
        return {
          success: false,
          action: 'clarification_required',
          message: parsed.message || 'Por favor repite el comando de voz con más claridad o especifica las tablas y atributos deseados.',
          nodes: currentNodes,
          connections: currentConnections,
          changesSummary: 'Aclaración requerida desde el comando de voz.',
          providerUsed: 'vertex',
          modelUsed: 'gemini-2.5-flash',
        };
      }

      const instructionSummary = parsed.changesSummary || parsed.message || dto.prompt || '';
      const merged = this.mergeNodesAndConnections(
        currentNodes,
        currentConnections,
        parsed.nodes || [],
        parsed.connections || [],
        instructionSummary,
      );

      let finalNodesList = merged.nodes;
      let finalConnectionsList = merged.connections;

      if (diagramType === 'class') {
        const resolved = this.resolveManyToManyRelationships(merged.nodes, merged.connections);
        const audioInstructionText = `${dto.prompt || ''} ${instructionSummary} ${parsed.message || ''}`;
        const healed = this.healRecursiveRelationships(resolved.nodes, resolved.connections, audioInstructionText);
        finalNodesList = healed.nodes;
        finalConnectionsList = healed.connections;
      }

      const { nodes: finalNodes, idRemap } = this.sanitizeNodes(finalNodesList, currentNodes);
      const finalConnections = this.sanitizeConnections(finalConnectionsList, finalNodes, diagramType, idRemap);

      this.broadcastAiMutation(
        dto.diagramId,
        dto.roomCode,
        finalNodes,
        finalConnections,
        parsed.changesSummary || `Comando por voz procesado con Gemini (${diagramType})`,
      );

      return {
        success: true,
        action: 'diagram_mutated',
        message: parsed.message || `Diagrama de ${diagramType} actualizado a partir de la instrucción por voz.`,
        nodes: finalNodes,
        connections: finalConnections,
        changesSummary: parsed.changesSummary || `Mutación por comando de voz aplicada con éxito a ${diagramType}.`,
        providerUsed: 'vertex',
        modelUsed: 'gemini-2.5-flash',
        diagramType,
      };
    } catch (err: any) {
      this.logger.error(`Error procesando audio con Gemini: ${err.message || err}`);
      return {
        success: false,
        action: 'error',
        message: `No se pudo procesar el audio con Gemini: ${err.message || 'Error de procesamiento'}. Por favor intenta nuevamente o utiliza el campo de texto.`,
        nodes: currentNodes,
        connections: currentConnections,
        changesSummary: 'Fallo al procesar audio multimodal con Gemini.',
        providerUsed: 'vertex',
        modelUsed: 'gemini-2.5-flash',
        diagramType,
      };
    }
  }

  /**
   * Extrae el Base64 limpio y el MIME type base a partir de un Data URI o Base64 directo,
   * admitiendo sufijos de códec como data:audio/webm;codecs=opus;base64,...
   */
  private extractBase64AndMime(dataUriOrBase64: string, fallbackMime: string): { cleanBase64: string; mimeType: string } {
    let clean = (dataUriOrBase64 || '').trim().replace(/\s+/g, '');
    let mime = (fallbackMime || 'application/octet-stream').split(';')[0].trim();

    if (clean.includes(';base64,')) {
      const parts = clean.split(';base64,');
      const header = parts[0];
      clean = parts[1];
      if (header.startsWith('data:')) {
        const detectedMime = header.substring(5).split(';')[0].trim();
        if (detectedMime) {
          mime = detectedMime;
        }
      }
    } else if (clean.startsWith('data:')) {
      const commaIdx = clean.indexOf(',');
      if (commaIdx !== -1) {
        const header = clean.substring(5, commaIdx);
        const detectedMime = header.split(';')[0].trim();
        if (detectedMime) {
          mime = detectedMime;
        }
        clean = clean.substring(commaIdx + 1);
      }
    }

    return { cleanBase64: clean, mimeType: mime };
  }

  private mergeNodesAndConnections(
    currentNodes: UmlClassNode[],
    currentConnections: UmlConnection[],
    aiNodes: UmlClassNode[],
    aiConnections: UmlConnection[],
    prompt: string,
  ): { nodes: UmlClassNode[]; connections: UmlConnection[] } {
    const isFullGeneration = prompt.includes('1. Tablas y Atributos') && currentNodes.length === 0;
    const isAttributeOrMethodPrompt = /(?:atributos?|m[eé]todos?|campos?|propiedad(?:es)?)\b/i.test(prompt);
    const isDeletePrompt = !isAttributeOrMethodPrompt && /(?:elimina|eliminar|borra|borrar|quita|quitar|delete|remove|destruye|destruir|suprime|suprimir)\b/i.test(prompt);

    const asksForRelations = /(?:relaci[oó]n|conecta|asocia|cardinalidad|multiplicidad|muchos|uno\s+a|pertenece|tiene|vincula|\*|\-\-|recursiv[ao]|consigo\s+mism[ao]|jerarqu[ií]a|padre|hijo|jefe|subordinado)/i.test(prompt);

    // Detectar si el usuario solicitó específicamente agregar una tabla concreta sin relaciones
    const singleTableAddMatch = prompt.match(
      /(?:crea(?:r)?|agrega(?:r)?|a[ñn]ade(?:r)?|inserta(?:r)?)\s+(?:una\s+|la\s+)?(?:nueva\s+)?(?:tabla|clase|entidad)\s*(?:(?:llamada|denominada|de|para)\s+)?([a-zA-Z0-9_]+)/i,
    );
    const requestedTableName = singleTableAddMatch ? this.normalizeForFuzzy(singleTableAddMatch[1]) : null;

    const mergedNodesMap = new Map<string, UmlClassNode>();

    if (isFullGeneration && aiNodes.length > 0) {
      // Reemplazo completo de esquema inicial
      for (const node of aiNodes) {
        const id = node.id || `node_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
        mergedNodesMap.set(id, { ...node, id });
      }
    } else if (isDeletePrompt && aiNodes.length === 0) {
      // Si fue eliminación y el resultado quedó vacío
      return { nodes: [], connections: [] };
    } else if (isDeletePrompt && aiNodes.length > 0) {
      // Si el prompt fue de eliminación de tablas y Vertex AI devolvió las tablas restantes:
      // Conservamos las posiciones y datos de las tablas existentes que Vertex AI mantuvo
      for (const aiNode of aiNodes) {
        if (!aiNode || !aiNode.name) continue;
        const existingNode = this.findNodeFuzzy(currentNodes, aiNode.name);

        if (existingNode) {
          mergedNodesMap.set(existingNode.id, {
            ...existingNode,
            name: aiNode.name || existingNode.name,
            attributes: Array.isArray(aiNode.attributes) ? aiNode.attributes : existingNode.attributes,
            methods: Array.isArray(aiNode.methods) ? aiNode.methods : existingNode.methods,
          });
        } else {
          const newId = aiNode.id || `node_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
          mergedNodesMap.set(newId, {
            ...aiNode,
            id: newId,
            position: aiNode.position || { x: 120, y: 80 },
            width: aiNode.width || 220,
            attributes: aiNode.attributes || [],
            methods: aiNode.methods || [],
          });
        }
      }
    } else {
      // Fusión normal (adición / modificación / eliminación de atributos): preservar todos los nodos actuales
      for (const node of currentNodes) {
        mergedNodesMap.set(node.id, { ...node });
      }

      let maxPosX = currentNodes.reduce((max, n) => Math.max(max, n.position.x + (n.width || 220)), 50);
      let maxPosY = 80;

      for (const aiNode of aiNodes) {
        if (!aiNode || !aiNode.name) continue;
        const existingNode = this.findNodeFuzzy(Array.from(mergedNodesMap.values()), aiNode.name);

        if (existingNode) {
          mergedNodesMap.set(existingNode.id, {
            ...existingNode,
            name: aiNode.name || existingNode.name,
            attributes: Array.isArray(aiNode.attributes) ? aiNode.attributes : existingNode.attributes,
            methods: Array.isArray(aiNode.methods) ? aiNode.methods : existingNode.methods,
          });
        } else {
          // Si el usuario solo pidió agregar UNA tabla específica y NO pidió relaciones:
          if (requestedTableName && !asksForRelations) {
            // Contar cuántos nodos nuevos ha generado el LLM en total que no existían
            const newAiNodes = aiNodes.filter(
              (n) => !currentNodes.some((cn) => cn.id === n.id || this.normalizeForFuzzy(cn.name) === this.normalizeForFuzzy(n.name)),
            );
            // Si el LLM generó una sola tabla nueva, ¡es la tabla solicitada por el usuario!
            // Solo filtramos si generó múltiples tablas para evitar stubs/tablas intermedias alucinadas (ej: Usuario_Products)
            if (newAiNodes.length > 1) {
              const aiNodeNorm = this.normalizeForFuzzy(aiNode.name);
              const requestedNorm = requestedTableName;
              const isExactMatch = aiNodeNorm === requestedNorm;
              const isCompound = aiNode.name.includes('_') || (aiNodeNorm.length >= (requestedNorm?.length || 0) + 4);
              const matchesRequested = isExactMatch || (!isCompound && !!this.findNodeFuzzy([aiNode], singleTableAddMatch![1]));
              if (!matchesRequested) {
                this.logger.warn(`[AiAssistant] Descartando tabla no solicitada / alucinada por LLM: ${aiNode.name}`);
                continue;
              }
            }
          }

          const newId = aiNode.id && !aiNode.id.startsWith('node_xxx') ? aiNode.id : `node_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
          let posX = aiNode.position?.x;
          let posY = aiNode.position?.y;

          if (posX === undefined || posX < 50) {
            posX = maxPosX + 60;
            posY = maxPosY;
            maxPosX = posX + 240;
          }

          const newNode: UmlClassNode = {
            id: newId,
            name: aiNode.name,
            position: { x: posX, y: posY },
            width: aiNode.width || 220,
            attributes: aiNode.attributes || [],
            methods: aiNode.methods || [],
          };

          mergedNodesMap.set(newId, newNode);
        }
      }
    }

    // Salvaguarda determinista: Si el usuario solicitó explícitamente eliminar todos los atributos de una tabla específica
    const deleteAllAttrsMatch = prompt.match(
      /(?:elimina(?:r)?|borra(?:r)?|quita(?:r)?|vac[ií]a(?:r)?)\s+(?:todos\s+los\s+|los\s+)?atributos\s+(?:de\s+(?:la\s+)?(?:tabla|clase|entidad)\s*|de\s+)?([A-Za-z0-9_<>«»]+)/i,
    );
    if (deleteAllAttrsMatch && deleteAllAttrsMatch[1]) {
      const rawTarget = deleteAllAttrsMatch[1].replace(/[<>«»]/g, '').trim();
      const targetNode = this.findNodeFuzzy(Array.from(mergedNodesMap.values()), rawTarget);
      if (targetNode) {
        const existing = mergedNodesMap.get(targetNode.id);
        if (existing) {
          mergedNodesMap.set(targetNode.id, {
            ...existing,
            attributes: [],
          });
        }
      }
    }

    // Salvaguarda determinista: Si el usuario solicitó explícitamente eliminar todos los métodos de una tabla específica
    const deleteAllMethodsMatch = prompt.match(
      /(?:elimina(?:r)?|borra(?:r)?|quita(?:r)?|vac[ií]a(?:r)?)\s+(?:todos\s+los\s+|los\s+)?m[eé]todos\s+(?:de\s+(?:la\s+)?(?:tabla|clase|entidad)\s*|de\s+)?([A-Za-z0-9_<>«»]+)/i,
    );
    if (deleteAllMethodsMatch && deleteAllMethodsMatch[1]) {
      const rawTarget = deleteAllMethodsMatch[1].replace(/[<>«»]/g, '').trim();
      const targetNode = this.findNodeFuzzy(Array.from(mergedNodesMap.values()), rawTarget);
      if (targetNode) {
        const existing = mergedNodesMap.get(targetNode.id);
        if (existing) {
          mergedNodesMap.set(targetNode.id, {
            ...existing,
            methods: [],
          });
        }
      }
    }

    // Limpieza en cascada para clases de asociación / tablas intermedias:
    // Si una tabla participante en una relación muchos a muchos fue eliminada de mergedNodesMap,
    // se debe eliminar en cascada la tabla asociativa intermedia (AB), su nodo ancla y sus conexiones.
    const remainingNodeIds = new Set(mergedNodesMap.keys());
    const nodesToRemoveInCascade = new Set<string>();

    for (const conn of currentConnections) {
      const sId = conn.sourceNodeId || conn.sourceId.replace(/_(top|bottom|left|right)$/, '');
      const tId = conn.targetNodeId || conn.targetId.replace(/_(top|bottom|left|right)$/, '');

      const sourceMissing = !remainingNodeIds.has(sId);
      const targetMissing = !remainingNodeIds.has(tId);

      if (sourceMissing || targetMissing) {
        if (conn.assocAnchorNodeId) {
          nodesToRemoveInCascade.add(conn.assocAnchorNodeId);
        }
        for (const [nodeId, node] of mergedNodesMap.entries()) {
          if (node.assocMainConnId === conn.id) {
            nodesToRemoveInCascade.add(nodeId);
          }
        }
      }
    }

    // Limpiar nodos ancla huérfanos
    for (const [nodeId, node] of mergedNodesMap.entries()) {
      if (node.isAnchor) {
        const hasActiveConn = currentConnections.some((c) => {
          const sId = c.sourceNodeId || c.sourceId.replace(/_(top|bottom|left|right)$/, '');
          const tId = c.targetNodeId || c.targetId.replace(/_(top|bottom|left|right)$/, '');
          return (c.assocAnchorNodeId === nodeId || sId === nodeId || tId === nodeId) &&
                 remainingNodeIds.has(sId) && remainingNodeIds.has(tId);
        });
        if (!hasActiveConn) {
          nodesToRemoveInCascade.add(nodeId);
        }
      }
    }

    for (const idToRemove of nodesToRemoveInCascade) {
      mergedNodesMap.delete(idToRemove);
    }

    const mergedNodes = Array.from(mergedNodesMap.values());

    // Fusión de conexiones
    const mergedConnsMap = new Map<string, UmlConnection>();
    const mergedNodeIds = new Set(mergedNodes.map(n => n.id));

    if (!isFullGeneration) {
      for (const conn of currentConnections) {
        const sId = conn.sourceNodeId || conn.sourceId.replace(/_(top|bottom|left|right|slot_\d+)$/, '');
        const tId = conn.targetNodeId || conn.targetId.replace(/_(top|bottom|left|right|slot_\d+)$/, '');
        if (mergedNodeIds.has(sId) && mergedNodeIds.has(tId)) {
          mergedConnsMap.set(conn.id, { ...conn, sourceNodeId: sId, targetNodeId: tId });
        }
      }
    }

    const resolveNode = (idOrName?: string): UmlClassNode | undefined => {
      if (!idOrName) return undefined;
      const clean = idOrName.replace(/_(top|bottom|left|right|slot_\d+)$/, '').trim();
      return mergedNodes.find(n => n.id === clean) || this.findNodeFuzzy(mergedNodes, clean);
    };

    for (const aiConn of aiConnections) {
      const sourceNode = resolveNode(aiConn.sourceNodeId || aiConn.sourceId);
      const targetNode = resolveNode(aiConn.targetNodeId || aiConn.targetId);

      if (sourceNode && targetNode) {
        const isSelf = sourceNode.id === targetNode.id;

        // Salvaguarda: Si el usuario NO solicitó relaciones y solo pidió agregar una tabla,
        // no aceptar conexiones nuevas que vinculen tablas recién agregadas con las existentes (a menos que sea autorreferencial solicitada)
        if (requestedTableName && !asksForRelations && !isSelf) {
          const isSourceExisting = currentNodes.some((n) => n.id === sourceNode.id);
          const isTargetExisting = currentNodes.some((n) => n.id === targetNode.id);
          if (!isSourceExisting || !isTargetExisting) {
            this.logger.warn(
              `[AiAssistant] Descartando conexión no solicitada / alucinada entre ${sourceNode.name} y ${targetNode.name}`,
            );
            continue;
          }
        }

        const connId = aiConn.id && !aiConn.id.startsWith('conn_xxx') ? aiConn.id : `conn_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
        const isSlot = (aiConn.sourceId && aiConn.sourceId.includes('_slot_')) || (aiConn.targetId && aiConn.targetId.includes('_slot_'));
        const sourceConnId = isSlot ? aiConn.sourceId : (isSelf ? `${sourceNode.id}_top` : (aiConn.sourceId || `${sourceNode.id}_right`));
        const targetConnId = isSlot ? aiConn.targetId : (isSelf ? `${targetNode.id}_right` : (aiConn.targetId || `${targetNode.id}_left`));

        mergedConnsMap.set(connId, {
          id: connId,
          sourceNodeId: sourceNode.id,
          targetNodeId: targetNode.id,
          sourceId: sourceConnId,
          targetId: targetConnId,
          type: aiConn.type || 'association',
          lineStyle: aiConn.lineStyle || (isSlot ? 'straight' : 'segment'),
          name: aiConn.name,
          sourceMultiplicity: aiConn.sourceMultiplicity || (isSelf ? '0..1' : ''),
          targetMultiplicity: aiConn.targetMultiplicity || (isSelf ? '0..*' : ''),
          assocAnchorNodeId: aiConn.assocAnchorNodeId,
          messages: aiConn.messages || [],
        });
      }
    }

    return {
      nodes: mergedNodes,
      connections: Array.from(mergedConnsMap.values()),
    };
  }

  private broadcastAiMutation(
    diagramId: string,
    roomCode: string | undefined,
    nodes: UmlClassNode[],
    connections: UmlConnection[],
    summary: string,
  ): void {
    try {
      if (!this.collaborationGateway?.server) return;

      const payload = {
        nodes,
        connections,
        userId: 'ai_copilot_vertex',
        userName: '✨ Copilot IA (Vertex AI)',
        action: 'ai_mutation',
      };

      const chatPayload = {
        userId: 'ai_copilot_vertex',
        userName: '✨ Copilot IA (Vertex AI)',
        message: `🤖 ${summary}`,
        timestamp: new Date().toISOString(),
      };

      // Emitir solo a una sala para no duplicar eventos
      if (diagramId) {
        this.collaborationGateway.server.to(`diagram_${diagramId}`).emit('diagram_synced', payload);
        this.collaborationGateway.server.to(`diagram_${diagramId}`).emit('chat_message_received', chatPayload);
      } else if (roomCode) {
        this.collaborationGateway.server.to(roomCode).emit('diagram_synced', payload);
        this.collaborationGateway.server.to(roomCode).emit('chat_message_received', chatPayload);
      }
    } catch (e) {
      this.logger.warn(`No se pudo emitir broadcast WebSocket de IA: ${e}`);
    }
  }

  // Genera o vincula automáticamente la tabla asociativa intermedia para cualquier relación M:N
  public resolveManyToManyRelationships(
    nodes: UmlClassNode[],
    connections: UmlConnection[],
  ): { nodes: UmlClassNode[]; connections: UmlConnection[]; resolvedCount: number } {
    const nodeMap = new Map<string, UmlClassNode>(nodes.map((n) => [n.id, { ...n }]));
    const connMap = new Map<string, UmlConnection>(connections.map((c) => [c.id, { ...c }]));
    let resolvedCount = 0;

    const isMany = (mult?: string): boolean => {
      if (!mult) return false;
      const clean = mult.trim().toLowerCase();
      return clean.includes('*') || clean.includes('n') || clean.includes('m') || clean === 'many';
    };

    const cleanStr = (s: string) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

    const getStems = (name: string): string[] => {
      const c = cleanStr(name);
      if (!c) return [];
      const stems = new Set<string>([c]);
      if (c.endsWith('es') && c.length > 3) stems.add(c.slice(0, -2));
      if (c.endsWith('s') && c.length > 2) stems.add(c.slice(0, -1));
      return Array.from(stems);
    };

    const matchesStem = (targetText: string, stem: string): boolean => {
      if (!stem || !targetText) return false;
      if (stem.length >= 3) return targetText.includes(stem);
      const tokens = targetText.split(/[^a-z0-9]+/);
      return tokens.includes(stem) || targetText.startsWith(stem) || targetText.endsWith(stem);
    };

    for (const conn of Array.from(connMap.values())) {
      const sId = conn.sourceNodeId || conn.sourceId?.replace(/_(top|bottom|left|right)$/, '');
      const tId = conn.targetNodeId || conn.targetId?.replace(/_(top|bottom|left|right)$/, '');

      if (!sId || !tId || sId === tId) continue;
      if (conn.type === 'association_class') continue;

      const sourceNode = nodeMap.get(sId);
      const targetNode = nodeMap.get(tId);

      if (!sourceNode || !targetNode) continue;
      if (sourceNode.isAnchor || targetNode.isAnchor) continue;

      const isMn = isMany(conn.sourceMultiplicity) && isMany(conn.targetMultiplicity);
      if (!isMn) continue;

      const sStems = getStems(sourceNode.name);
      const tStems = getStems(targetNode.name);

      // Buscar posibles tablas intermedias existentes para esta relación
      const candidates: { node: UmlClassNode; score: number }[] = [];

      for (const n of nodeMap.values()) {
        if (n.id === sourceNode.id || n.id === targetNode.id || n.isAnchor) continue;

        let score = 0;

        // 1. Vinculación directa mediante assocMainConnId
        if (n.assocMainConnId === conn.id) {
          score += 100;
        }

        // 2. Conectado al ancla de la conexión vía association_class
        if (conn.assocAnchorNodeId) {
          const isLinkedToAnchor = Array.from(connMap.values()).some(
            (c) =>
              c.type === 'association_class' &&
              ((c.sourceNodeId === conn.assocAnchorNodeId && (c.targetNodeId === n.id || c.targetId?.startsWith(n.id))) ||
                (c.targetNodeId === conn.assocAnchorNodeId && (c.sourceNodeId === n.id || c.sourceId?.startsWith(n.id)))),
          );
          if (isLinkedToAnchor) score += 90;
        }

        // 3. Conexión tipo association_class que apunta a este nodo
        const hasAssocClassLink = Array.from(connMap.values()).some(
          (c) =>
            c.type === 'association_class' &&
            ((c.targetNodeId === n.id || c.targetId?.startsWith(n.id)) ||
              (c.sourceNodeId === n.id || c.sourceId?.startsWith(n.id))),
        );
        if (hasAssocClassLink) score += 30;

        // 4. Nombre compuesto que incluye raíces de source y target
        const nClean = cleanStr(n.name);
        const hasSourceStem = sStems.some((s) => matchesStem(nClean, s));
        const hasTargetStem = tStems.some((t) => matchesStem(nClean, t));
        if (hasSourceStem && hasTargetStem) {
          score += 70;
        }

        // 5. Nombre del nodo coincide con conn.name
        if (conn.name && conn.name !== 'relacion' && !conn.name.startsWith('conn_')) {
          const connNameClean = cleanStr(conn.name);
          if (nClean === connNameClean && nClean.length >= 3) {
            score += 40;
          }
        }

        // 6. Conectado a ambas entidades fuente y destino
        const connectedToSource = Array.from(connMap.values()).some(
          (c) =>
            c.type !== 'association_class' &&
            ((c.sourceNodeId === sourceNode.id && c.targetNodeId === n.id) ||
              (c.targetNodeId === sourceNode.id && c.sourceNodeId === n.id)),
        );
        const connectedToTarget = Array.from(connMap.values()).some(
          (c) =>
            c.type !== 'association_class' &&
            ((c.sourceNodeId === targetNode.id && c.targetNodeId === n.id) ||
              (c.targetNodeId === targetNode.id && c.sourceNodeId === n.id)),
        );
        if (connectedToSource && connectedToTarget) {
          score += 50;
        }

        // 7. Atributos referencian llaves foráneas de ambas tablas
        if (n.attributes && n.attributes.length > 0) {
          const attrNames = n.attributes.map((a) => cleanStr(a.name));
          const hasSourceAttr = attrNames.some((a) => sStems.some((s) => matchesStem(a, s)));
          const hasTargetAttr = attrNames.some((a) => tStems.some((t) => matchesStem(a, t)));
          if (hasSourceAttr && hasTargetAttr) {
            score += 45;
          }
        }

        // Un nodo solo es candidato legítimo a tabla asociativa si está explícitamente vinculado
        // o si su nombre/estructura combina inequívocamente ambas entidades (source y target)
        const isLegitCandidate =
          n.assocMainConnId === conn.id ||
          (hasSourceStem && hasTargetStem) ||
          score >= 90;

        if (isLegitCandidate && score >= 40) {
          candidates.push({ node: n, score });
        }
      }

      // Ordenar: mayor score primero, luego mayor cantidad de atributos (favorecer entidad de dominio sobre stub generado)
      candidates.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return (b.node.attributes?.length || 0) - (a.node.attributes?.length || 0);
      });

      let assocNode: UmlClassNode;

      if (candidates.length > 0) {
        // Seleccionar el mejor candidato como tabla asociativa
        assocNode = candidates[0].node;
        const alreadyWired =
          assocNode.assocMainConnId === conn.id &&
          conn.assocAnchorNodeId &&
          nodeMap.has(conn.assocAnchorNodeId);

        if (!alreadyWired) {
          resolvedCount++;
        }

        assocNode.assocMainConnId = conn.id;
        nodeMap.set(assocNode.id, assocNode);

        // Si existen candidatos duplicados/redundantes (ej. un stub autogenerado además de la tabla real), podarlos
        if (candidates.length > 1) {
          for (let i = 1; i < candidates.length; i++) {
            const redundant = candidates[i].node;
            // NUNCA podar tablas o entidades de dominio normales: solo podar stubs o duplicados autogenerados de esta misma relación
            const isRedundantStubOfThisRelation =
              redundant.assocMainConnId === conn.id ||
              redundant.id.includes('_assoc') ||
              redundant.id.includes('_stub');

            if (!isRedundantStubOfThisRelation) {
              continue;
            }

            const isConnectedToThirdParty = Array.from(connMap.values()).some(
              (c) =>
                (c.sourceNodeId === redundant.id || c.targetNodeId === redundant.id) &&
                c.sourceNodeId !== sourceNode.id &&
                c.targetNodeId !== sourceNode.id &&
                c.sourceNodeId !== targetNode.id &&
                c.targetNodeId !== targetNode.id &&
                c.sourceNodeId !== conn.assocAnchorNodeId &&
                c.targetNodeId !== conn.assocAnchorNodeId,
            );

            if (!isConnectedToThirdParty) {
              nodeMap.delete(redundant.id);
              for (const c of Array.from(connMap.values())) {
                if (
                  c.sourceNodeId === redundant.id ||
                  c.targetNodeId === redundant.id ||
                  c.sourceId?.startsWith(redundant.id) ||
                  c.targetId?.startsWith(redundant.id)
                ) {
                  connMap.delete(c.id);
                }
              }
            }
          }
        }
      } else {
        // No existe tabla intermedia previa: sintetizarla
        resolvedCount++;
        const timestamp = Date.now() + resolvedCount + Math.floor(Math.random() * 1000);
        const assocNodeId = `node_${timestamp}_assoc`;
        const assocName =
          conn.name && conn.name !== 'relacion' && !conn.name.startsWith('conn_')
            ? conn.name
            : `${sourceNode.name}_${targetNode.name}`;

        const anchorPosX = Math.round((sourceNode.position.x + targetNode.position.x) / 2);
        const anchorPosY = Math.round((sourceNode.position.y + targetNode.position.y) / 2);

        let assocPosX = Math.max(50, anchorPosX - 110);
        let assocPosY = Math.max(50, anchorPosY + 120);

        const isOccupied = Array.from(nodeMap.values()).some(
          (n) =>
            n.id !== assocNodeId &&
            !n.isAnchor &&
            Math.abs(n.position.x - assocPosX) < 180 &&
            Math.abs(n.position.y - assocPosY) < 120,
        );
        if (isOccupied) {
          assocPosY += 140;
        }

        assocNode = {
          id: assocNodeId,
          name: assocName,
          position: { x: assocPosX, y: assocPosY },
          width: 220,
          attributes: [],
          methods: [],
          assocMainConnId: conn.id,
        };
        nodeMap.set(assocNodeId, assocNode);
      }

      // Sanitizar atributos de la tabla asociativa intermedia:
      // Debe contener ÚNICAMENTE los 2 IDs foráneos correspondientes a sourceNode y targetNode que actúan como clave primaria compuesta.
      // NO debe tener atributo 'id' artificial, ni atributos inventados como 'quantity', 'cantidad', 'fechaRegistro', etc.
      const getEntityFk = (
        node: UmlClassNode,
        existingAttrs: { name: string; type: string }[] = [],
      ): { name: string; type: string } => {
        const nodeStems = getStems(node.name);

        const existingFk = existingAttrs.find((a) => {
          const aClean = cleanStr(a.name);
          if (aClean === 'id') return false;
          return nodeStems.some((stem) => matchesStem(aClean, stem));
        });

        if (existingFk) {
          return { name: existingFk.name, type: existingFk.type || 'UUID' };
        }

        const pkAttr = (node.attributes || []).find((a) =>
          /^(id|.*_id|.*id)$/i.test(a.name.trim()),
        ) || (node.attributes || [])[0];

        const pkType = pkAttr?.type || 'UUID';

        let base = node.name.trim();
        if (base.toLowerCase().endsWith('es') && base.length > 3) {
          base = base.slice(0, -2);
        } else if (base.toLowerCase().endsWith('s') && base.length > 2 && !base.toLowerCase().endsWith('ss')) {
          base = base.slice(0, -1);
        }
        const camelBase = base.charAt(0).toLowerCase() + base.slice(1);
        return { name: `${camelBase}Id`, type: pkType };
      };

      const sourceFk = getEntityFk(sourceNode, assocNode.attributes);
      const targetFk = getEntityFk(targetNode, assocNode.attributes);

      if (sourceFk.name.toLowerCase() === targetFk.name.toLowerCase()) {
        sourceFk.name = `${cleanStr(sourceNode.name)}Id`;
        targetFk.name = `${cleanStr(targetNode.name)}Id`;
      }

      assocNode.attributes = [sourceFk, targetFk];
      assocNode.methods = [];
      nodeMap.set(assocNode.id, assocNode);

      // Asegurar nodo ancla virtual
      let anchorNode: UmlClassNode | undefined;
      if (conn.assocAnchorNodeId && nodeMap.has(conn.assocAnchorNodeId)) {
        anchorNode = nodeMap.get(conn.assocAnchorNodeId);
      }

      if (!anchorNode) {
        // Buscar si hay un ancla ya conectada con assocNode mediante association_class
        for (const c of connMap.values()) {
          if (c.type === 'association_class') {
            const maybeAnchorId =
              c.sourceNodeId === assocNode.id || c.sourceId?.startsWith(assocNode.id)
                ? c.targetNodeId
                : c.sourceNodeId;
            if (maybeAnchorId && nodeMap.has(maybeAnchorId) && nodeMap.get(maybeAnchorId)?.isAnchor) {
              anchorNode = nodeMap.get(maybeAnchorId);
              break;
            }
          }
        }
      }

      if (!anchorNode) {
        const timestamp = Date.now() + resolvedCount + Math.floor(Math.random() * 1000);
        const anchorId = `anchor_${timestamp}_${Math.random().toString(36).substring(2, 6)}`;
        const anchorPosX = Math.round((sourceNode.position.x + targetNode.position.x) / 2);
        const anchorPosY = Math.round((sourceNode.position.y + targetNode.position.y) / 2);

        anchorNode = {
          id: anchorId,
          name: '',
          position: { x: anchorPosX, y: anchorPosY },
          width: 0,
          height: 0,
          isAnchor: true,
          attributes: [],
          methods: [],
        };
        nodeMap.set(anchorId, anchorNode);
      }

      // Actualizar la conexión principal con el ancla y multiplicidades
      const updatedMainConn: UmlConnection = {
        ...conn,
        sourceNodeId: sId,
        targetNodeId: tId,
        assocAnchorNodeId: anchorNode.id,
        name: conn.name && conn.name !== 'relacion' && !conn.name.startsWith('conn_') ? conn.name : assocNode.name,
        sourceMultiplicity: '*',
        targetMultiplicity: '*',
      };
      connMap.set(conn.id, updatedMainConn);

      // Asegurar conexión discontinua («link») entre el ancla y la tabla asociativa
      let linkConn = Array.from(connMap.values()).find(
        (c) =>
          c.type === 'association_class' &&
          ((c.sourceNodeId === anchorNode!.id && (c.targetNodeId === assocNode.id || c.targetId?.startsWith(assocNode.id))) ||
            (c.targetNodeId === anchorNode!.id && (c.sourceNodeId === assocNode.id || c.sourceId?.startsWith(assocNode.id)))),
      );

      if (linkConn) {
        linkConn.sourceNodeId = anchorNode.id;
        linkConn.targetNodeId = assocNode.id;
        linkConn.sourceId = anchorNode.id;
        linkConn.targetId = `${assocNode.id}_top`;
        linkConn.type = 'association_class';
        linkConn.lineStyle = 'straight';
        linkConn.name = '«link»';
        connMap.set(linkConn.id, linkConn);
      } else {
        const timestamp = Date.now() + resolvedCount + Math.floor(Math.random() * 1000);
        const dashedConnId = `conn_${timestamp}_assoc_dashed`;
        linkConn = {
          id: dashedConnId,
          sourceNodeId: anchorNode.id,
          targetNodeId: assocNode.id,
          sourceId: anchorNode.id,
          targetId: `${assocNode.id}_top`,
          type: 'association_class',
          lineStyle: 'straight',
          name: '«link»',
        };
        connMap.set(dashedConnId, linkConn);
      }
    }

    return {
      nodes: Array.from(nodeMap.values()),
      connections: Array.from(connMap.values()),
      resolvedCount,
    };
  }

  private cleanAndParseJson(text: string): any {
    let clean = text.trim();
    if (clean.startsWith('```json')) {
      clean = clean.replace(/^```json\n/, '').replace(/\n```$/, '');
    } else if (clean.startsWith('```')) {
      clean = clean.replace(/^```\n/, '').replace(/\n```$/, '');
    }
    return JSON.parse(clean);
  }

  // Normaliza y asegura que las relaciones autorreferenciadas / recursivas queden perfectamente representadas
  public healRecursiveRelationships(
    nodes: UmlClassNode[],
    connections: UmlConnection[],
    promptOrSummary?: string,
  ): { nodes: UmlClassNode[]; connections: UmlConnection[] } {
    let currentNodes = [...nodes];
    let currentConns = [...connections];

    const isAnchor = (n: UmlClassNode) => !!n.isAnchor;

    // 1. Detectar y eliminar tablas intermedias falsas creadas para relaciones recursivas (ej: "CategoriaCategoria", "Categoria_Categoria")
    const nonAnchorNodes = currentNodes.filter((n) => !isAnchor(n));
    const nodesToRemove = new Set<string>();
    const connsToAdd: UmlConnection[] = [];

    for (const primary of nonAnchorNodes) {
      const pName = primary.name.toLowerCase().trim();
      const pStem = pName.replace(/[^a-z0-9]/g, '');
      if (!pStem) continue;

      for (const candidate of nonAnchorNodes) {
        if (candidate.id === primary.id) continue;
        const cName = candidate.name.toLowerCase().trim();
        const cStem = cName.replace(/[^a-z0-9]/g, '');

        const isDoubledName =
          cStem === `${pStem}${pStem}` ||
          cStem === `${pStem}_${pStem}` ||
          cName === `${pName}${pName}` ||
          cName === `${pName}_${pName}` ||
          cName === `${pName}recursiva` ||
          cName === `${pName}jerarquia`;

        // O una tabla cuyos atributos sean únicamente claves foráneas padre/hijo hacia primary
        const isSelfFkOnly =
          candidate.attributes.length > 0 &&
          candidate.attributes.every((a) =>
            /^(id|.*parent.*|.*padre.*|.*child.*|.*hijo.*|.*superior.*|.*subordinado.*)$/i.test(a.name),
          ) &&
          candidate.attributes.some((a) =>
            /.*(parent|padre|child|hijo|superior).*/i.test(a.name),
          );

        if (isDoubledName || (isSelfFkOnly && cStem.includes(pStem))) {
          nodesToRemove.add(candidate.id);
          if (candidate.assocAnchorNodeId) {
            nodesToRemove.add(candidate.assocAnchorNodeId);
          }
          const hasRecursive = currentConns.some((c) => {
            const s = c.sourceNodeId || c.sourceId?.replace(/_(top|bottom|left|right)$/, '');
            const t = c.targetNodeId || c.targetId?.replace(/_(top|bottom|left|right)$/, '');
            return s === primary.id && t === primary.id;
          });

          if (!hasRecursive) {
            connsToAdd.push({
              id: `conn_rec_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
              sourceNodeId: primary.id,
              targetNodeId: primary.id,
              sourceId: `${primary.id}_top`,
              targetId: `${primary.id}_right`,
              type: 'association',
              lineStyle: 'segment',
              name: 'padre',
              sourceMultiplicity: '0..1',
              targetMultiplicity: '0..*',
            });
          }
        }
      }
    }

    if (nodesToRemove.size > 0) {
      currentNodes = currentNodes.filter((n) => !nodesToRemove.has(n.id));
      currentConns = currentConns.filter((c) => {
        const s = c.sourceNodeId || c.sourceId?.replace(/_(top|bottom|left|right)$/, '');
        const t = c.targetNodeId || c.targetId?.replace(/_(top|bottom|left|right)$/, '');
        return !nodesToRemove.has(s || '') && !nodesToRemove.has(t || '');
      });
    }

    // 2. Detectar atributos FK manuales que representan autorreferencia (ej: idParent, parentId, padreId, parent_id)
    const parentAttrRegex = /^(id_?parent|parent_?id|id_?padre|padre_?id|id_?jefe|jefe_?id|id_?superior|superior_?id|.*padre_?id|.*parent_?id)$/i;

    currentNodes = currentNodes.map((n) => {
      if (isAnchor(n)) return n;
      const selfFkAttr = n.attributes.find((a) => parentAttrRegex.test(a.name));
      if (selfFkAttr) {
        const cleanedAttrs = n.attributes.filter((a) => a !== selfFkAttr);

        const hasRecursive =
          currentConns.some((c) => {
            const s = c.sourceNodeId || c.sourceId?.replace(/_(top|bottom|left|right)$/, '');
            const t = c.targetNodeId || c.targetId?.replace(/_(top|bottom|left|right)$/, '');
            return s === n.id && t === n.id;
          }) ||
          connsToAdd.some((c) => c.sourceNodeId === n.id && c.targetNodeId === n.id);

        if (!hasRecursive) {
          connsToAdd.push({
            id: `conn_rec_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            sourceNodeId: n.id,
            targetNodeId: n.id,
            sourceId: `${n.id}_top`,
            targetId: `${n.id}_right`,
            type: 'association',
            lineStyle: 'segment',
            name: selfFkAttr.name.replace(/^(id_?|.*_id$)/i, '') || 'padre',
            sourceMultiplicity: '0..1',
            targetMultiplicity: '0..*',
          });
        }

        return {
          ...n,
          attributes: cleanedAttrs,
        };
      }
      return n;
    });

    currentConns = [...currentConns, ...connsToAdd];

    // 3. Normalizar todas las conexiones recursivas existentes
    currentConns = currentConns.map((conn) => {
      const sId = conn.sourceNodeId || conn.sourceId?.replace(/_(top|bottom|left|right)$/, '');
      const tId = conn.targetNodeId || conn.targetId?.replace(/_(top|bottom|left|right)$/, '');
      if (sId && tId && sId === tId) {
        return {
          ...conn,
          sourceNodeId: sId,
          targetNodeId: tId,
          sourceId: `${sId}_top`,
          targetId: `${tId}_right`,
          sourceMultiplicity: conn.sourceMultiplicity || '0..1',
          targetMultiplicity: conn.targetMultiplicity || '0..*',
          lineStyle: conn.lineStyle || 'segment',
        };
      }
      return conn;
    });

    // 4. Si el prompt o el resumen de la IA indican relación recursiva / jerárquica / consigo misma y la tabla aún no tiene conexión recursiva
    if (promptOrSummary && /(?:recursiv|consigo\s+mism|jerarqu[ií]a|padre\s+e\s+hijo|jefe\s+y\s+subordinado)/i.test(promptOrSummary)) {
      const nonAnchor = currentNodes.filter((n) => !isAnchor(n));
      for (const node of nonAnchor) {
        const isMentioned =
          nonAnchor.length === 1 ||
          new RegExp(`\\b${node.name}\\b`, 'i').test(promptOrSummary);

        if (isMentioned) {
          const hasRecursive = currentConns.some((c) => {
            const s = c.sourceNodeId || c.sourceId?.replace(/_(top|bottom|left|right)$/, '');
            const t = c.targetNodeId || c.targetId?.replace(/_(top|bottom|left|right)$/, '');
            return s === node.id && t === node.id;
          });

          if (!hasRecursive) {
            currentConns.push({
              id: `conn_rec_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
              sourceNodeId: node.id,
              targetNodeId: node.id,
              sourceId: `${node.id}_top`,
              targetId: `${node.id}_right`,
              type: 'association',
              lineStyle: 'segment',
              name: 'padre',
              sourceMultiplicity: '0..1',
              targetMultiplicity: '0..*',
            });
          }
        }
      }
    }

    return { nodes: currentNodes, connections: currentConns };
  }

  private sanitizeNodes(nodes: any[], currentNodes?: UmlClassNode[]): { nodes: UmlClassNode[]; idRemap: Map<string, string> } {
    const validTypes = [
      'UUID', 'String', 'Integer', 'Long', 'Boolean', 'Double', 'Float',
      'BigDecimal', 'LocalDate', 'LocalDateTime', 'Date', 'Text', 'byte[]',
    ];

    const normalizeType = (raw: string): string => {
      if (!raw) return 'String';
      const clean = raw.trim().toLowerCase();
      if (clean === 'int') return 'Integer';
      if (clean === 'datetime') return 'LocalDateTime';
      if (clean === 'bool') return 'Boolean';
      if (clean === 'number') return 'Double';
      return validTypes.find(t => t.toLowerCase() === clean) || 'String';
    };

    const seenIds = new Set<string>();
    const idRemap = new Map<string, string>();

    const sanitizedList: UmlClassNode[] = nodes.map((node, index) => {
      // Deduplicar atributos por nombre
      const seenAttrs = new Set<string>();
      const dedupedAttributes: { name: string; type: string }[] = [];
      for (const attr of node.attributes || []) {
        const name = (attr.name || 'attr').trim();
        const lower = name.toLowerCase();
        if (!seenAttrs.has(lower)) {
          seenAttrs.add(lower);
          dedupedAttributes.push({
            name,
            type: normalizeType(attr.type),
          });
        }
      }

      // Deduplicar métodos por nombre + parámetros
      const seenMethods = new Set<string>();
      const dedupedMethods: { name: string; parameters: string; returnType: string }[] = [];
      for (const m of node.methods || []) {
        const key = `${(m.name || 'operation').trim()}(${(m.parameters || '').trim()})`.toLowerCase();
        if (!seenMethods.has(key)) {
          seenMethods.add(key);
          dedupedMethods.push({
            name: m.name || 'operation',
            parameters: m.parameters || '',
            returnType: m.returnType || 'void',
          });
        }
      }

      const rawId = (node.id && typeof node.id === 'string') ? node.id.trim() : '';
      const isExistingNode = currentNodes?.some((cn) => cn.id === rawId);

      let safeId: string;
      if (
        (isExistingNode || node.isAnchor || rawId.startsWith('anchor_') || /_\d+_[a-z0-9]+$/i.test(rawId)) &&
        !seenIds.has(rawId)
      ) {
        safeId = rawId;
      } else {
        const base = (rawId || node.nodeType || 'node').replace(/[^a-zA-Z0-9_]/g, '_').substring(0, 30);
        safeId = `${base}_${Date.now()}_${index}_${Math.random().toString(36).substring(2, 6)}`;
      }
      seenIds.add(safeId);

      if (rawId) {
        idRemap.set(rawId, safeId);
      }
      if (node.name) {
        const nodeName = String(node.name).trim();
        idRemap.set(nodeName, safeId);
        idRemap.set(nodeName.toLowerCase(), safeId);
        const cleanName = nodeName.replace(/[«»]/g, '').trim().toLowerCase();
        idRemap.set(cleanName, safeId);
      }

      let nodeType = node.nodeType || 'class';
      if (/^cu[-_ \d]/i.test(node.name || '') || (typeof node.name === 'string' && /caso\s+de\s+uso/i.test(node.name))) {
        nodeType = 'use_case';
      } else if (nodeType === 'boundary_box' || safeId.startsWith('boundary_box_') || safeId.startsWith('bbox_')) {
        nodeType = 'boundary_box';
      } else if (nodeType === 'class' || (nodeType === 'package' && (safeId.startsWith('uc_') || safeId.startsWith('use_case_')))) {
        if (safeId.startsWith('actor_')) nodeType = 'actor';
        else if (safeId.startsWith('uc_') || safeId.startsWith('use_case_')) nodeType = 'use_case';
        else if (safeId.startsWith('lifeline_')) nodeType = 'lifeline';
        else if (safeId.startsWith('pkg_') || safeId.startsWith('package_')) nodeType = 'package';
        else if (safeId.startsWith('bnd_') || safeId.startsWith('boundary_')) nodeType = 'boundary';
        else if (safeId.startsWith('ctrl_') || safeId.startsWith('control_')) nodeType = 'control';
        else if (safeId.startsWith('ent_') || safeId.startsWith('entity_')) nodeType = 'entity';
        else if (safeId.startsWith('comp_') || safeId.startsWith('component_')) nodeType = 'component';
        else if (safeId.startsWith('dev_') || safeId.startsWith('device_')) nodeType = 'device';
        else if (safeId.startsWith('exec_') || safeId.startsWith('executionEnvironment_')) nodeType = 'executionEnvironment';
      }

      const defaultWidth = nodeType === 'actor' ? 65
        : nodeType === 'use_case' ? 150
        : nodeType === 'package' ? 200
        : nodeType === 'component' ? 190
        : (nodeType === 'node' || nodeType === 'device' || nodeType === 'executionEnvironment') ? 220
        : nodeType === 'lifeline' ? 120
        : (nodeType === 'boundary' || nodeType === 'control' || nodeType === 'entity') ? 70
        : nodeType === 'boundary_box' ? 380
        : 220;

      const defaultHeight = nodeType === 'actor' ? 95
        : nodeType === 'use_case' ? 65
        : nodeType === 'package' ? 110
        : nodeType === 'component' ? 70
        : (nodeType === 'node' || nodeType === 'device' || nodeType === 'executionEnvironment') ? 120
        : nodeType === 'lifeline' ? 48
        : (nodeType === 'boundary' || nodeType === 'control' || nodeType === 'entity') ? 70
        : nodeType === 'boundary_box' ? 250
        : undefined;

      const posX = typeof node.position?.x === 'number' ? node.position.x : 120 + (index * 260) % 780;
      const posY = typeof node.position?.y === 'number' ? node.position.y : (nodeType === 'lifeline' ? 50 : (80 + Math.floor((index * 260) / 780) * 220));

      const isBce = nodeType === 'boundary' || nodeType === 'control' || nodeType === 'entity';

      const defaultColor = nodeType === 'device' ? '#FFFDF8'
        : nodeType === 'executionEnvironment' ? '#CDE6F7'
        : nodeType === 'component' ? '#F8E5E5'
        : nodeType === 'node' ? '#D2E8F9'
        : nodeType === 'boundary_box' ? '#F8F9FA'
        : isBce ? '#D2EEF3'
        : nodeType === 'lifeline' ? '#D2EEF3'
        : '#FFFDDD';

      let nodeColor = node.color;
      if (!nodeColor || (nodeColor === '#FFFDDD' && ['device', 'executionEnvironment', 'component', 'node', 'boundary_box', 'boundary', 'control', 'entity', 'lifeline'].includes(nodeType))) {
        nodeColor = defaultColor;
      }

      return {
        id: safeId,
        name: node.isAnchor ? (node.name || '') : (node.name || `Node${index + 1}`),
        nodeType,
        stereotype: node.stereotype || null,
        color: nodeColor,
        position: { x: posX, y: posY },
        width: node.isAnchor ? 0 : (isBce ? 70 : (node.width || node.position?.width || defaultWidth)),
        height: node.isAnchor ? 0 : (isBce ? 70 : (node.height || defaultHeight)),
        isAnchor: node.isAnchor || false,
        assocAnchorNodeId: node.assocAnchorNodeId || undefined,
        assocMainConnId: node.assocMainConnId || undefined,
        attributes: dedupedAttributes,
        methods: dedupedMethods,
        activations: node.activations || [],
      };
    });

    // Auto-ajuste de recuadros contenedores (boundary_box) para que envuelvan holgadamente a sus hijos
    for (const box of sanitizedList) {
      if (box.nodeType === 'boundary_box') {
        const boxX = box.position.x;
        const boxY = box.position.y;
        const initialW = box.width || 380;
        const initialH = box.height || 250;

        // Encontrar nodos hijos que caen espacialmente en el ámbito de este contenedor
        const contained = sanitizedList.filter((child) => {
          if (child.id === box.id || child.nodeType === 'boundary_box') return false;
          const cx = child.position.x;
          const cy = child.position.y;
          return (
            cx >= boxX - 30 &&
            cy >= boxY - 30 &&
            cx <= boxX + initialW + 350 &&
            cy <= boxY + initialH + 450
          );
        });

        if (contained.length > 0) {
          let minX = boxX;
          let minY = boxY;
          let maxX = boxX + initialW;
          let maxY = boxY + initialH;

          for (const c of contained) {
            minX = Math.min(minX, c.position.x);
            minY = Math.min(minY, c.position.y);
            maxX = Math.max(maxX, c.position.x + (c.width || 190));
            maxY = Math.max(maxY, c.position.y + (c.height || 70));
          }

          box.position.x = Math.min(box.position.x, minX - 35);
          box.position.y = Math.min(box.position.y, minY - 45); // Espacio para el título
          box.width = Math.max(initialW, maxX - box.position.x + 35);
          box.height = Math.max(initialH, maxY - box.position.y + 35);
        }
      }
    }

    return { nodes: sanitizedList, idRemap };
  }

  /**
   * Normaliza y extrae minuciosamente sequenceNumber, functionName, parameters y color de un mensaje UML.
   */
  public normalizeUmlMessage(m: any, defaultSeq = '1'): any {
    let seq = String(m.sequenceNumber || '').trim();
    let fn = String(m.functionName || '').trim();
    let params = String(m.parameters ?? '').trim();
    let returnType = m.returnType ? String(m.returnType).trim() : undefined;
    const rawText = String(m.name || m.text || m.label || '').trim();

    // 1. Limpiar fn si contiene números de secuencia, tipo de retorno o parámetros entre paréntesis
    if (fn) {
      // 1a. ¿Prefijo de secuencia? Ej: "1.1 register(data)" o "1: login(user)" o "1 - test"
      const fnSeqMatch = fn.match(/^(\d+(?:\.\d+)*)\s*[:.\s-]\s*(.*)$/);
      if (fnSeqMatch) {
        if (!seq) seq = fnSeqMatch[1];
        fn = fnSeqMatch[2].trim();
      } else if (/^\d+(\.\d+)*$/.test(fn)) {
        if (!seq) seq = fn;
        fn = '';
      }

      // 1b. ¿Tipo de retorno al final? Ej: "getUser(id): User"
      const fnRetMatch = fn.match(/^(.*?)\s*:\s*([a-zA-Z0-9_\[\]<>]+)$/);
      if (fnRetMatch) {
        fn = fnRetMatch[1].trim();
        if (!returnType) returnType = fnRetMatch[2].trim();
      }

      // 1c. ¿Paréntesis con parámetros? Ej: "register(data)" o "logout()"
      const fnParenMatch = fn.match(/^(.*?)\((.*?)\)$/);
      if (fnParenMatch) {
        fn = fnParenMatch[1].trim();
        if (!params && fnParenMatch[2] !== undefined) {
          params = fnParenMatch[2].trim();
        }
      }

      fn = fn.replace(/\(\)/g, '').trim();
      fn = fn.replace(/^(\d+(?:\.\d+)*)\s*[:.\s-]\s*/, '').trim();
    }

    // 2. Si fn quedó vacío o es el placeholder por defecto ('msj', 'mensaje'), intentar extraer de rawText
    if ((!fn || fn.toLowerCase() === 'msj' || fn.toLowerCase() === 'mensaje') && rawText) {
      let candidate = rawText;

      const rawSeqMatch = candidate.match(/^(\d+(?:\.\d+)*)\s*[:.\s-]\s*(.*)$/);
      if (rawSeqMatch) {
        if (!seq) seq = rawSeqMatch[1];
        candidate = rawSeqMatch[2].trim();
      } else if (/^\d+(\.\d+)*$/.test(candidate)) {
        if (!seq) seq = candidate;
        candidate = '';
      }

      const rawRetMatch = candidate.match(/^(.*?)\s*:\s*([a-zA-Z0-9_\[\]<>]+)$/);
      if (rawRetMatch) {
        candidate = rawRetMatch[1].trim();
        if (!returnType) returnType = rawRetMatch[2].trim();
      }

      const rawParenMatch = candidate.match(/^(.*?)\((.*?)\)$/);
      if (rawParenMatch) {
        candidate = rawParenMatch[1].trim();
        if (!params && rawParenMatch[2] !== undefined) {
          params = rawParenMatch[2].trim();
        }
      }

      candidate = candidate.replace(/\(\)/g, '').trim();
      candidate = candidate.replace(/^(\d+(?:\.\d+)*)\s*[:.\s-]\s*/, '').trim();

      if (candidate && candidate.toLowerCase() !== 'msj' && candidate.toLowerCase() !== 'mensaje') {
        fn = candidate;
      }
    }

    // 3. Fallback final para fn
    if (!fn || fn.toLowerCase() === 'msj' || fn.toLowerCase() === 'mensaje') {
      const fallbackName = m.name && m.name !== 'msj' && m.name !== 'mensaje()' && m.name !== 'mensaje'
        ? m.name.replace(/\(\)/g, '').replace(/^(\d+(?:\.\d+)*)\s*[:.\s-]\s*/, '').trim()
        : '';
      fn = fallbackName || 'msj';
    }

    // 4. Limpieza de parámetros
    if (params) {
      params = params.trim();
      if (params.startsWith('(') && params.endsWith(')')) {
        params = params.slice(1, -1).trim();
      }
    }

    if (!seq) seq = defaultSeq;

    const isReverse = m.direction === 'reverse' || m.type === 'reply' || !!m.isReturn;

    return {
      id: m.id || `msg_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      sequenceNumber: seq,
      functionName: fn,
      parameters: params,
      returnType,
      direction: isReverse ? 'reverse' : 'forward',
      type: m.type || (isReverse ? 'reply' : 'sync'),
      isReturn: isReverse,
      color: m.color || undefined,
    };
  }

  private getOptimalConnectorSides(
    sourceNode?: UmlClassNode,
    targetNode?: UmlClassNode,
  ): { sourceSide: 'top' | 'right' | 'bottom' | 'left'; targetSide: 'top' | 'right' | 'bottom' | 'left' } {
    if (!sourceNode || !targetNode || sourceNode.id === targetNode.id) {
      return { sourceSide: 'top', targetSide: 'right' };
    }
    const sWidth = sourceNode.width || 200;
    const sHeight = sourceNode.height || 80;
    const tWidth = targetNode.width || 200;
    const tHeight = targetNode.height || 80;

    const sCenterX = (sourceNode.position?.x ?? 0) + sWidth / 2;
    const sCenterY = (sourceNode.position?.y ?? 0) + sHeight / 2;
    const tCenterX = (targetNode.position?.x ?? 0) + tWidth / 2;
    const tCenterY = (targetNode.position?.y ?? 0) + tHeight / 2;

    const dx = tCenterX - sCenterX;
    const dy = tCenterY - sCenterY;

    if (Math.abs(dx) >= Math.abs(dy)) {
      if (dx >= 0) {
        return { sourceSide: 'right', targetSide: 'left' };
      } else {
        return { sourceSide: 'left', targetSide: 'right' };
      }
    } else {
      if (dy >= 0) {
        return { sourceSide: 'bottom', targetSide: 'top' };
      } else {
        return { sourceSide: 'top', targetSide: 'bottom' };
      }
    }
  }

  private sanitizeConnections(
    connections: any[],
    nodes: UmlClassNode[],
    diagramType?: string,
    idRemap?: Map<string, string>,
  ): UmlConnection[] {
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const nameToNodeMap = new Map<string, UmlClassNode>();
    for (const n of nodes) {
      if (n.name) {
        const lower = n.name.toLowerCase().trim();
        nameToNodeMap.set(lower, n);
        const clean = lower.replace(/[«»]/g, '').trim();
        nameToNodeMap.set(clean, n);
      }
    }

    const isSeqDiagram = diagramType === 'sequence';
    const cleanConns: any[] = [];
    const seqConns: any[] = [];
    const commMergedMap = new Map<string, any>();

    const resolveNodeId = (idOrName?: string): string | undefined => {
      if (!idOrName) return undefined;
      const stripped = idOrName.replace(/_(top|bottom|left|right|slot_\d+)$/, '').trim();
      if (idRemap && idRemap.has(stripped)) {
        return idRemap.get(stripped);
      }
      if (idRemap && idRemap.has(stripped.toLowerCase())) {
        return idRemap.get(stripped.toLowerCase());
      }
      if (nodeMap.has(stripped)) {
        return stripped;
      }
      const lower = stripped.toLowerCase();
      if (nameToNodeMap.has(lower)) {
        return nameToNodeMap.get(lower)!.id;
      }
      const clean = lower.replace(/[«»]/g, '').trim();
      if (nameToNodeMap.has(clean)) {
        return nameToNodeMap.get(clean)!.id;
      }
      return undefined;
    };

    for (const rawConn of connections) {
      let sourceNodeId = resolveNodeId(rawConn.sourceNodeId || rawConn.sourceId);
      let targetNodeId = resolveNodeId(rawConn.targetNodeId || rawConn.targetId);

      if (!sourceNodeId || !targetNodeId || !nodeMap.has(sourceNodeId) || !nodeMap.has(targetNodeId)) {
        continue;
      }

      const relType = rawConn.type || 'association';
      const isSequenceRel = isSeqDiagram ||
        ['sync', 'reply', 'async', 'create', 'self'].includes(relType) ||
        (rawConn.sourceId && rawConn.sourceId.includes('_slot_')) ||
        (rawConn.targetId && rawConn.targetId.includes('_slot_'));

      if (isSequenceRel) {
        // EN DIAGRAMAS DE SECUENCIA:
        // CADA MENSAJE DEBE SER SU PROPIA CONEXIÓN CON EXACTAMENTE UN MENSAJE (messages.length === 1)
        // NUNCA FUSIONAR CONEXIONES DE SECUENCIA POR PAIRKEY.
        const rawMsgs = (rawConn.messages && rawConn.messages.length > 0)
          ? rawConn.messages
          : (rawConn.name ? [{ name: rawConn.name, type: rawConn.type }] : [{ functionName: 'msj', type: rawConn.type || 'sync' }]);

        // Si la conexión trajo múltiples mensajes agrupados (error común), desempacarlos en conexiones individuales
        rawMsgs.forEach((m: any, mIdx: number) => {
          const norm = this.normalizeUmlMessage(m, `${seqConns.length + 1}`);
          const isMsgReverse = norm.direction === 'reverse' || norm.type === 'reply' || !!norm.isReturn;

          let effectiveSource = sourceNodeId!;
          let effectiveTarget = targetNodeId!;
          if (isMsgReverse && !['reply'].includes(relType) && !rawConn.isReturn && mIdx > 0) {
            effectiveSource = targetNodeId!;
            effectiveTarget = sourceNodeId!;
          }

          seqConns.push({
            ...rawConn,
            id: rawMsgs.length === 1 && rawConn.id ? rawConn.id : `msg_${Date.now()}_${seqConns.length}_${Math.random().toString(36).substring(2, 5)}`,
            sourceNodeId: effectiveSource,
            targetNodeId: effectiveTarget,
            type: norm.type || (isMsgReverse ? 'reply' : 'sync'),
            lineStyle: 'straight',
            sourceMultiplicity: '',
            targetMultiplicity: '',
            messages: [norm],
          });
        });
      } else if (diagramType === 'communication') {
        // EN DIAGRAMAS DE COMUNICACIÓN:
        // Existe una sola línea de asociación entre cada par de objetos, y múltiples mensajes viven sobre esa línea
        const pairKey = [sourceNodeId, targetNodeId].sort().join('___');
        const rawMsgs = (rawConn.messages && rawConn.messages.length > 0)
          ? rawConn.messages
          : (rawConn.name?.includes('(') ? [{ name: rawConn.name }] : []);

        if (commMergedMap.has(pairKey)) {
          const existing = commMergedMap.get(pairKey);
          const isReversedPair = existing.sourceNodeId !== sourceNodeId;

          const normalizedNewMsgs = rawMsgs.map((m: any, mIdx: number) => {
            const norm = this.normalizeUmlMessage(m, `${existing.messages.length + mIdx + 1}`);
            if (isReversedPair) {
              norm.direction = norm.direction === 'reverse' ? 'forward' : 'reverse';
            }
            return norm;
          });

          for (const nm of normalizedNewMsgs) {
            const exists = existing.messages.some(
              (em: any) => em.sequenceNumber === nm.sequenceNumber && em.functionName === nm.functionName
            );
            if (!exists) {
              existing.messages.push(nm);
            }
          }
        } else {
          const normalizedMsgs = rawMsgs.map((m: any, mIdx: number) =>
            this.normalizeUmlMessage(m, `${mIdx + 1}`)
          );

          commMergedMap.set(pairKey, {
            ...rawConn,
            sourceNodeId,
            targetNodeId,
            messages: normalizedMsgs,
          });
        }
      } else {
        // OTROS DIAGRAMAS (clases, casos de uso, despliegue, paquetes, componentes)
        cleanConns.push({
          ...rawConn,
          sourceNodeId,
          targetNodeId,
        });
      }
    }

    // 2. Asignar slots únicos y secuenciales a las conexiones de secuencia para evitar sobreposición colineal
    const usedSlots = new Set<number>();
    let nextFreeSlot = 0;

    const normalizedSeqConns = seqConns.map((conn) => {
      const sMatch = conn.sourceId?.match(/_slot_(\d+)$/);
      const tMatch = conn.targetId?.match(/_slot_(\d+)$/);
      let slot = sMatch ? parseInt(sMatch[1], 10) : (tMatch ? parseInt(tMatch[1], 10) : -1);

      if (slot < 0 || usedSlots.has(slot)) {
        while (usedSlots.has(nextFreeSlot)) {
          nextFreeSlot++;
        }
        slot = nextFreeSlot;
      }
      usedSlots.add(slot);
      nextFreeSlot = Math.max(nextFreeSlot, slot + 1);

      const msg = conn.messages[0];
      return {
        id: conn.id || `msg_${Date.now()}_${slot}`,
        sourceNodeId: conn.sourceNodeId,
        targetNodeId: conn.targetNodeId,
        sourceId: `${conn.sourceNodeId}_slot_${slot}`,
        targetId: `${conn.targetNodeId}_slot_${slot}`,
        type: conn.type || (msg?.isReturn ? 'reply' : 'sync'),
        lineStyle: 'straight',
        name: undefined,
        sourceMultiplicity: '',
        targetMultiplicity: '',
        assocAnchorNodeId: undefined,
        messages: [msg],
        _slot: slot,
      };
    });

    // 2b. Recalcular automáticamente sequenceNumber y paleta cromática por grupo de interacción
    const palette = [
      '#0284C7', // Grupo 1: Azul cielo
      '#7C3AED', // Grupo 2: Violeta
      '#059669', // Grupo 3: Esmeralda
      '#D97706', // Grupo 4: Ámbar
      '#DC2626', // Grupo 5: Rojo carmesí
      '#0891B2', // Grupo 6: Cyan
      '#4F46E5', // Grupo 7: Índigo
      '#C026D3', // Grupo 8: Magenta
    ];

    let currentGroup = 0;
    let childIndex = 0;

    const finalSeqConns = normalizedSeqConns
      .sort((a, b) => a._slot - b._slot)
      .map((conn) => {
        const sourceNode = nodeMap.get(conn.sourceNodeId || '');
        const isActorSource = sourceNode?.nodeType === 'actor';

        let seqNum: string;
        if (isActorSource || currentGroup === 0) {
          currentGroup++;
          childIndex = 0;
          seqNum = `${currentGroup}`;
        } else {
          childIndex++;
          seqNum = `${currentGroup}.${childIndex}`;
        }

        const color = palette[(currentGroup - 1) % palette.length];
        const msg = conn.messages[0];
        const updatedMsg = {
          ...msg,
          sequenceNumber: seqNum,
          color: msg?.color || color,
          orderIndex: 0,
        };

        const { _slot, ...cleanConn } = conn;
        return {
          ...cleanConn,
          messages: [updatedMsg],
        };
      });

    // 3. Procesar conexiones de comunicación
    const normalizedCommConns = Array.from(commMergedMap.values()).map((conn, index) => {
      const sourceNodeId = conn.sourceNodeId;
      const targetNodeId = conn.targetNodeId;
      const isRecursive = sourceNodeId === targetNodeId;
      const sourceNode = nodeMap.get(sourceNodeId);
      const targetNode = nodeMap.get(targetNodeId);
      const optimal = this.getOptimalConnectorSides(sourceNode, targetNode);

      const sSideMatch = conn.sourceId?.match(/_(top|right|bottom|left)$/);
      const tSideMatch = conn.targetId?.match(/_(top|right|bottom|left)$/);
      const sSide = isRecursive ? 'top' : (sSideMatch ? sSideMatch[1] : optimal.sourceSide);
      const tSide = isRecursive ? 'right' : (tSideMatch ? tSideMatch[1] : optimal.targetSide);

      const sortedMessages = (conn.messages || []).slice().sort((a: any, b: any) => {
        const parseSeq = (s: string) => String(s || '').split('.').map((n) => parseInt(n, 10) || 0);
        const pa = parseSeq(a.sequenceNumber);
        const pb = parseSeq(b.sequenceNumber);
        for (let k = 0; k < Math.max(pa.length, pb.length); k++) {
          const na = pa[k] || 0;
          const nb = pb[k] || 0;
          if (na !== nb) return na - nb;
        }
        return 0;
      });

      return {
        id: conn.id || `conn_${Date.now()}_${index}_${Math.random().toString(36).substring(2, 5)}`,
        sourceNodeId,
        targetNodeId,
        sourceId: `${sourceNodeId}_${sSide}`,
        targetId: `${targetNodeId}_${tSide}`,
        type: conn.type || 'association',
        lineStyle: conn.lineStyle || 'straight',
        name: sortedMessages.length > 0 ? undefined : (conn.name || undefined),
        sourceMultiplicity: conn.sourceMultiplicity || '',
        targetMultiplicity: conn.targetMultiplicity || '',
        assocAnchorNodeId: conn.assocAnchorNodeId || undefined,
        messages: sortedMessages,
      };
    });

    // 4. Procesar otros diagramas
    const normalizedOtherConns = cleanConns.map((conn, index) => {
      const sourceNodeId = conn.sourceNodeId;
      const targetNodeId = conn.targetNodeId;
      const isRecursive = sourceNodeId === targetNodeId;
      const relType = conn.type || 'association';
      const isInheritance = relType === 'generalization' || relType === 'realization';

      const sourceNode = nodeMap.get(sourceNodeId);
      const targetNode = nodeMap.get(targetNodeId);
      const optimal = this.getOptimalConnectorSides(sourceNode, targetNode);

      const sSideMatch = conn.sourceId?.match(/_(top|right|bottom|left)$/);
      const tSideMatch = conn.targetId?.match(/_(top|right|bottom|left)$/);
      const sSide = isRecursive ? 'top' : (sSideMatch ? sSideMatch[1] : optimal.sourceSide);
      const tSide = isRecursive ? 'right' : (tSideMatch ? tSideMatch[1] : optimal.targetSide);

      return {
        id: conn.id || `conn_${Date.now()}_${index}_${Math.random().toString(36).substring(2, 5)}`,
        sourceNodeId,
        targetNodeId,
        sourceId: `${sourceNodeId}_${sSide}`,
        targetId: `${targetNodeId}_${tSide}`,
        type: relType,
        lineStyle: conn.lineStyle || (relType === 'dependency' || relType === 'assembly' ? 'straight' : 'segment'),
        name: conn.name || undefined,
        sourceMultiplicity: isInheritance ? '' : (conn.sourceMultiplicity || (isRecursive ? '0..1' : '')),
        targetMultiplicity: isInheritance ? '' : (conn.targetMultiplicity || (isRecursive ? '0..*' : '')),
        assocAnchorNodeId: (conn.assocAnchorNodeId && idRemap?.has(conn.assocAnchorNodeId))
          ? idRemap.get(conn.assocAnchorNodeId)
          : (conn.assocAnchorNodeId || undefined),
        messages: conn.messages || [],
      };
    });

    return [...finalSeqConns, ...normalizedCommConns, ...normalizedOtherConns];
  }

  private handleFallbackPrompt(
    dto: AiPromptDto,
    currentNodes: UmlClassNode[],
    currentConnections: UmlConnection[],
  ): AiResponseDto {
    return {
      success: false,
      action: 'clarification_required',
      message: 'No fue posible procesar la mutación del diagrama con el motor de IA. Por favor verifica los datos ingresados.',
      nodes: currentNodes,
      connections: currentConnections,
      changesSummary: 'Operación no aplicada.',
    };
  }
}
