import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { VertexAiService } from './vertex-ai.service';
import { CollaborationGateway } from '../../projects/gateways/collaboration.gateway';
import { AiPromptDto } from '../dtos/ai-prompt.dto';
import { AiVisionPromptDto } from '../dtos/ai-vision-prompt.dto';
import { AiAudioPromptDto } from '../dtos/ai-audio-prompt.dto';
import { AiResponseDto } from '../dtos/ai-response.dto';
import { AiAstMutationService } from './ai-ast-mutation.service';
import { AiLayoutCalculatorService } from './ai-layout-calculator.service';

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

import {
  UML_CLASS_SYSTEM_INSTRUCTION,
  UML_USE_CASE_SYSTEM_INSTRUCTION,
  UML_SEQUENCE_SYSTEM_INSTRUCTION,
  UML_COMMUNICATION_SYSTEM_INSTRUCTION,
  UML_PACKAGE_SYSTEM_INSTRUCTION,
  UML_COMPONENT_SYSTEM_INSTRUCTION,
  UML_DEPLOYMENT_SYSTEM_INSTRUCTION,
  UML_CLASS_ANALYSIS_SYSTEM_INSTRUCTION,
  UML_SYSTEM_INSTRUCTION,
} from "../prompts/uml-system-instructions";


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
  private readonly astMutation: AiAstMutationService;
  private readonly layoutCalculator: AiLayoutCalculatorService;

  constructor(
    private readonly vertexAiService: VertexAiService,
    private readonly collaborationGateway: CollaborationGateway,
    private readonly configService: ConfigService,
    @Optional() astMutationService?: AiAstMutationService,
    @Optional() layoutCalculatorService?: AiLayoutCalculatorService,
  ) {
    this.layoutCalculator = layoutCalculatorService || new AiLayoutCalculatorService();
    this.astMutation = astMutationService || new AiAstMutationService(this.layoutCalculator);
  }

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

  // Delegaciones de utilidades a AiAstMutationService
  normalizeForFuzzy(text: string): string {
    return this.astMutation.normalizeForFuzzy(text);
  }

  findNodeFuzzy(nodes: UmlClassNode[], query: string): UmlClassNode | undefined {
    return this.astMutation.findNodeFuzzy(nodes, query);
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
    return this.astMutation.mergeNodesAndConnections(
      currentNodes,
      currentConnections,
      aiNodes,
      aiConnections,
      prompt,
    );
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

  // Delegaciones de mutación y layout a AiAstMutationService y AiLayoutCalculatorService
  public resolveManyToManyRelationships(
    nodes: UmlClassNode[],
    connections: UmlConnection[],
  ): { nodes: UmlClassNode[]; connections: UmlConnection[]; resolvedCount: number } {
    return this.astMutation.resolveManyToManyRelationships(nodes, connections);
  }

  cleanAndParseJson(text: string): any {
    return this.astMutation.cleanAndParseJson(text);
  }

  public healRecursiveRelationships(
    nodes: UmlClassNode[],
    connections: UmlConnection[],
    promptOrSummary?: string,
  ): { nodes: UmlClassNode[]; connections: UmlConnection[] } {
    return this.astMutation.healRecursiveRelationships(nodes, connections, promptOrSummary);
  }

  sanitizeNodes(nodes: any[], currentNodes?: UmlClassNode[]): { nodes: UmlClassNode[]; idRemap: Map<string, string> } {
    return this.astMutation.sanitizeNodes(nodes, currentNodes);
  }

  public normalizeUmlMessage(m: any, defaultSeq = '1'): any {
    return this.astMutation.normalizeUmlMessage(m, defaultSeq);
  }

  getOptimalConnectorSides(
    sourceNode?: UmlClassNode,
    targetNode?: UmlClassNode,
  ): { sourceSide: 'top' | 'right' | 'bottom' | 'left'; targetSide: 'top' | 'right' | 'bottom' | 'left' } {
    return this.layoutCalculator.getOptimalConnectorSides(sourceNode, targetNode);
  }

  sanitizeConnections(
    connections: any[],
    nodes: UmlClassNode[],
    diagramType?: string,
    idRemap?: Map<string, string>,
  ): UmlConnection[] {
    return this.astMutation.sanitizeConnections(connections, nodes, diagramType, idRemap);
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
