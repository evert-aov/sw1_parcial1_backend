import { Injectable, Logger, Optional } from '@nestjs/common';
import { UmlClassNode, UmlConnection } from './ai-assistant.service';
import { AiLayoutCalculatorService } from './ai-layout-calculator.service';

@Injectable()
export class AiAstMutationService {
  private readonly logger = new Logger(AiAstMutationService.name);

  constructor(
    @Optional() private readonly layoutCalculator: AiLayoutCalculatorService = new AiLayoutCalculatorService(),
  ) {}

  /**
   * Normalizador de texto palabra por palabra para matching difuso (stems, stopwords, camelCase).
   */
  normalizeForFuzzy(text: string): string {
    if (!text) return '';

    const spacedCamel = text.replace(/([a-z])([A-Z])/g, '$1 $2');

    const stopwords = new Set([
      'de', 'la', 'el', 'los', 'las', 'del', 'un', 'una', 'unos', 'unas',
      'tabla', 'tablas', 'clase', 'clases', 'entidad', 'entidades', 'nodo', 'nodos',
    ]);

    const words = spacedCamel
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .split(/[^a-z0-9]+/);

    const stemmedWords = words
      .filter((w) => w.length > 0 && !stopwords.has(w))
      .map((w) => {
        if (/[aeiou]s$/i.test(w) && w.length > 3) return w.slice(0, -1);
        if (w.endsWith('es') && w.length > 4) return w.slice(0, -2);
        return w;
      });

    return stemmedWords.join('');
  }

  /**
   * Busca un nodo en la lista por coincidencia exacta de ID, nombre normalizado o raíz de palabra (tolerancia <= 2 chars).
   */
  findNodeFuzzy(nodes: UmlClassNode[], query: string): UmlClassNode | undefined {
    if (!query) return undefined;
    const cleanQuery = this.normalizeForFuzzy(query);
    if (!cleanQuery) return undefined;

    // 1. Coincidencia por ID
    const byId = nodes.find((n) => n.id.toLowerCase() === query.toLowerCase().trim());
    if (byId) return byId;

    // 2. Coincidencia exacta normalizada
    const byNormalized = nodes.find((n) => this.normalizeForFuzzy(n.name) === cleanQuery);
    if (byNormalized) return byNormalized;

    // 3. Coincidencia por prefijo/raíz con longitud mínima
    return nodes.find((n) => {
      const nodeNorm = this.normalizeForFuzzy(n.name);
      if (nodeNorm.length < 3 || cleanQuery.length < 3) return false;
      const lenDiff = Math.abs(nodeNorm.length - cleanQuery.length);
      return lenDiff <= 2 && (nodeNorm.startsWith(cleanQuery) || cleanQuery.startsWith(nodeNorm));
    });
  }

  /**
   * Limpia y parsea respuestas JSON devueltas por modelos LLM, eliminando bloques Markdown ```json.
   */
  cleanAndParseJson(text: string): any {
    let clean = text.trim();
    if (clean.startsWith('```json')) {
      clean = clean.replace(/^```json\n/, '').replace(/\n```$/, '');
    } else if (clean.startsWith('```')) {
      clean = clean.replace(/^```\n/, '').replace(/\n```$/, '');
    }
    return JSON.parse(clean);
  }

  /**
   * Sanitiza y normaliza la lista de nodos generada por IA, deduplicando atributos y métodos,
   * asignando IDs seguros y ajustando dimensiones por estereotipo/tipo de nodo.
   */
  sanitizeNodes(nodes: any[], currentNodes?: UmlClassNode[]): { nodes: UmlClassNode[]; idRemap: Map<string, string> } {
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
      return validTypes.find((t) => t.toLowerCase() === clean) || 'String';
    };

    const seenIds = new Set<string>();
    const idRemap = new Map<string, string>();

    const sanitizedList: UmlClassNode[] = nodes.map((node, index) => {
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

      const rawId = node.id && typeof node.id === 'string' ? node.id.trim() : '';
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

      const defaultWidth =
        nodeType === 'actor' ? 65
          : nodeType === 'use_case' ? 150
            : nodeType === 'package' ? 200
              : nodeType === 'component' ? 190
                : nodeType === 'node' || nodeType === 'device' || nodeType === 'executionEnvironment' ? 220
                  : nodeType === 'lifeline' ? 120
                    : nodeType === 'boundary' || nodeType === 'control' || nodeType === 'entity' ? 70
                      : nodeType === 'boundary_box' ? 380
                        : 220;

      const defaultHeight =
        nodeType === 'actor' ? 95
          : nodeType === 'use_case' ? 65
            : nodeType === 'package' ? 110
              : nodeType === 'component' ? 70
                : nodeType === 'node' || nodeType === 'device' || nodeType === 'executionEnvironment' ? 120
                  : nodeType === 'lifeline' ? 48
                    : nodeType === 'boundary' || nodeType === 'control' || nodeType === 'entity' ? 70
                      : nodeType === 'boundary_box' ? 250
                        : undefined;

      const posX = typeof node.position?.x === 'number' ? node.position.x : 120 + ((index * 260) % 780);
      const posY =
        typeof node.position?.y === 'number'
          ? node.position.y
          : nodeType === 'lifeline'
            ? 50
            : 80 + Math.floor((index * 260) / 780) * 220;

      const isBce = nodeType === 'boundary' || nodeType === 'control' || nodeType === 'entity';

      const defaultColor =
        nodeType === 'device' ? '#FFFDF8'
          : nodeType === 'executionEnvironment' ? '#CDE6F7'
            : nodeType === 'component' ? '#F8E5E5'
              : nodeType === 'node' ? '#D2E8F9'
                : nodeType === 'boundary_box' ? '#F8F9FA'
                  : isBce ? '#D2EEF3'
                    : nodeType === 'lifeline' ? '#D2EEF3'
                      : '#FFFDDD';

      let nodeColor = node.color;
      if (
        !nodeColor ||
        (nodeColor === '#FFFDDD' &&
          [
            'device',
            'executionEnvironment',
            'component',
            'node',
            'boundary_box',
            'boundary',
            'control',
            'entity',
            'lifeline',
          ].includes(nodeType))
      ) {
        nodeColor = defaultColor;
      }

      return {
        id: safeId,
        name: node.isAnchor ? node.name || '' : node.name || `Node${index + 1}`,
        nodeType,
        stereotype: node.stereotype || null,
        color: nodeColor,
        position: { x: posX, y: posY },
        width: node.isAnchor ? 0 : isBce ? 70 : node.width || node.position?.width || defaultWidth,
        height: node.isAnchor ? 0 : isBce ? 70 : node.height || defaultHeight,
        isAnchor: node.isAnchor || false,
        assocAnchorNodeId: node.assocAnchorNodeId || undefined,
        assocMainConnId: node.assocMainConnId || undefined,
        attributes: dedupedAttributes,
        methods: dedupedMethods,
        activations: node.activations || [],
      };
    });

    this.layoutCalculator.adjustBoundaryBoxes(sanitizedList);

    return { nodes: sanitizedList, idRemap };
  }

  /**
   * Normaliza y extrae minuciosamente sequenceNumber, functionName, parameters y color de un mensaje UML.
   */
  normalizeUmlMessage(m: any, defaultSeq = '1'): any {
    let seq = String(m.sequenceNumber || '').trim();
    let fn = String(m.functionName || '').trim();
    let params = String(m.parameters ?? '').trim();
    let returnType = m.returnType ? String(m.returnType).trim() : undefined;
    const rawText = String(m.name || m.text || m.label || '').trim();

    if (fn) {
      const fnSeqMatch = fn.match(/^(\d+(?:\.\d+)*)\s*[:.\s-]\s*(.*)$/);
      if (fnSeqMatch) {
        if (!seq) seq = fnSeqMatch[1];
        fn = fnSeqMatch[2].trim();
      } else if (/^\d+(\.\d+)*$/.test(fn)) {
        if (!seq) seq = fn;
        fn = '';
      }

      const fnRetMatch = fn.match(/^(.*?)\s*:\s*([a-zA-Z0-9_\[\]<>]+)$/);
      if (fnRetMatch) {
        fn = fnRetMatch[1].trim();
        if (!returnType) returnType = fnRetMatch[2].trim();
      }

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

    if (!fn || fn.toLowerCase() === 'msj' || fn.toLowerCase() === 'mensaje') {
      const fallbackName =
        m.name && m.name !== 'msj' && m.name !== 'mensaje()' && m.name !== 'mensaje'
          ? m.name.replace(/\(\)/g, '').replace(/^(\d+(?:\.\d+)*)\s*[:.\s-]\s*/, '').trim()
          : '';
      fn = fallbackName || 'msj';
    }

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

  /**
   * Sanitiza y normaliza las conexiones, asignando puertos geométricos óptimos,
   * desempacando mensajes de secuencia y agregando slots no solapados.
   */
  sanitizeConnections(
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
      const sourceNodeId = resolveNodeId(rawConn.sourceNodeId || rawConn.sourceId);
      const targetNodeId = resolveNodeId(rawConn.targetNodeId || rawConn.targetId);

      if (!sourceNodeId || !targetNodeId || !nodeMap.has(sourceNodeId) || !nodeMap.has(targetNodeId)) {
        continue;
      }

      const relType = rawConn.type || 'association';
      const isSequenceRel =
        isSeqDiagram ||
        ['sync', 'reply', 'async', 'create', 'self'].includes(relType) ||
        (rawConn.sourceId && rawConn.sourceId.includes('_slot_')) ||
        (rawConn.targetId && rawConn.targetId.includes('_slot_'));

      if (isSequenceRel) {
        const rawMsgs =
          rawConn.messages && rawConn.messages.length > 0
            ? rawConn.messages
            : rawConn.name
              ? [{ name: rawConn.name, type: rawConn.type }]
              : [{ functionName: 'msj', type: rawConn.type || 'sync' }];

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
            id:
              rawMsgs.length === 1 && rawConn.id
                ? rawConn.id
                : `msg_${Date.now()}_${seqConns.length}_${Math.random().toString(36).substring(2, 5)}`,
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
        const pairKey = [sourceNodeId, targetNodeId].sort().join('___');
        const rawMsgs =
          rawConn.messages && rawConn.messages.length > 0
            ? rawConn.messages
            : rawConn.name?.includes('(')
              ? [{ name: rawConn.name }]
              : [];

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
              (em: any) => em.sequenceNumber === nm.sequenceNumber && em.functionName === nm.functionName,
            );
            if (!exists) {
              existing.messages.push(nm);
            }
          }
        } else {
          const normalizedMsgs = rawMsgs.map((m: any, mIdx: number) =>
            this.normalizeUmlMessage(m, `${mIdx + 1}`),
          );

          commMergedMap.set(pairKey, {
            ...rawConn,
            sourceNodeId,
            targetNodeId,
            messages: normalizedMsgs,
          });
        }
      } else {
        cleanConns.push({
          ...rawConn,
          sourceNodeId,
          targetNodeId,
        });
      }
    }

    const usedSlots = new Set<number>();
    let nextFreeSlot = 0;

    const normalizedSeqConns = seqConns.map((conn) => {
      const sMatch = conn.sourceId?.match(/_slot_(\d+)$/);
      const tMatch = conn.targetId?.match(/_slot_(\d+)$/);
      let slot = sMatch ? parseInt(sMatch[1], 10) : tMatch ? parseInt(tMatch[1], 10) : -1;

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

    const normalizedCommConns = Array.from(commMergedMap.values()).map((conn, index) => {
      const sourceNodeId = conn.sourceNodeId;
      const targetNodeId = conn.targetNodeId;
      const isRecursive = sourceNodeId === targetNodeId;
      const sourceNode = nodeMap.get(sourceNodeId);
      const targetNode = nodeMap.get(targetNodeId);
      const optimal = this.layoutCalculator.getOptimalConnectorSides(sourceNode, targetNode);

      const sSideMatch = conn.sourceId?.match(/_(top|right|bottom|left)$/);
      const tSideMatch = conn.targetId?.match(/_(top|right|bottom|left)$/);
      const sSide = isRecursive ? 'top' : sSideMatch ? sSideMatch[1] : optimal.sourceSide;
      const tSide = isRecursive ? 'right' : tSideMatch ? tSideMatch[1] : optimal.targetSide;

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
        name: sortedMessages.length > 0 ? undefined : conn.name || undefined,
        sourceMultiplicity: conn.sourceMultiplicity || '',
        targetMultiplicity: conn.targetMultiplicity || '',
        assocAnchorNodeId: conn.assocAnchorNodeId || undefined,
        messages: sortedMessages,
      };
    });

    const normalizedOtherConns = cleanConns.map((conn, index) => {
      const sourceNodeId = conn.sourceNodeId;
      const targetNodeId = conn.targetNodeId;
      const isRecursive = sourceNodeId === targetNodeId;
      const relType = conn.type || 'association';
      const isInheritance = relType === 'generalization' || relType === 'realization';

      const sourceNode = nodeMap.get(sourceNodeId);
      const targetNode = nodeMap.get(targetNodeId);
      const optimal = this.layoutCalculator.getOptimalConnectorSides(sourceNode, targetNode);

      const sSideMatch = conn.sourceId?.match(/_(top|right|bottom|left)$/);
      const tSideMatch = conn.targetId?.match(/_(top|right|bottom|left)$/);
      const sSide = isRecursive ? 'top' : sSideMatch ? sSideMatch[1] : optimal.sourceSide;
      const tSide = isRecursive ? 'right' : tSideMatch ? tSideMatch[1] : optimal.targetSide;

      return {
        id: conn.id || `conn_${Date.now()}_${index}_${Math.random().toString(36).substring(2, 5)}`,
        sourceNodeId,
        targetNodeId,
        sourceId: `${sourceNodeId}_${sSide}`,
        targetId: `${targetNodeId}_${tSide}`,
        type: relType,
        lineStyle: conn.lineStyle || (relType === 'dependency' || relType === 'assembly' ? 'straight' : 'segment'),
        name: conn.name || undefined,
        sourceMultiplicity: isInheritance ? '' : conn.sourceMultiplicity || (isRecursive ? '0..1' : ''),
        targetMultiplicity: isInheritance ? '' : conn.targetMultiplicity || (isRecursive ? '0..*' : ''),
        assocAnchorNodeId:
          conn.assocAnchorNodeId && idRemap?.has(conn.assocAnchorNodeId)
            ? idRemap.get(conn.assocAnchorNodeId)
            : conn.assocAnchorNodeId || undefined,
        messages: conn.messages || [],
      };
    });

    return [...finalSeqConns, ...normalizedCommConns, ...normalizedOtherConns];
  }

  /**
   * Fusiona el diagrama existente con las mutaciones sugeridas por la IA, manejando de forma determinista
   * peticiones de adición, modificación y eliminación en cascada de nodos y conexiones.
   */
  mergeNodesAndConnections(
    currentNodes: UmlClassNode[],
    currentConnections: UmlConnection[],
    aiNodes: UmlClassNode[],
    aiConnections: UmlConnection[],
    prompt: string,
  ): { nodes: UmlClassNode[]; connections: UmlConnection[] } {
    const isFullGeneration = prompt.includes('1. Tablas y Atributos') && currentNodes.length === 0;
    const isAttributeOrMethodPrompt = /(?:atributos?|m[eé]todos?|campos?|propiedad(?:es)?)\b/i.test(prompt);
    const isDeletePrompt =
      !isAttributeOrMethodPrompt &&
      /(?:elimina|eliminar|borra|borrar|quita|quitar|delete|remove|destruye|destruir|suprime|suprimir)\b/i.test(prompt);

    const asksForRelations =
      /(?:relaci[oó]n|conecta|asocia|cardinalidad|multiplicidad|muchos|uno\s+a|pertenece|tiene|vincula|\*|\-\-|recursiv[ao]|consigo\s+mism[ao]|jerarqu[ií]a|padre|hijo|jefe|subordinado)/i.test(
        prompt,
      );

    const singleTableAddMatch = prompt.match(
      /(?:crea(?:r)?|agrega(?:r)?|a[ñn]ade(?:r)?|inserta(?:r)?)\s+(?:una\s+|la\s+)?(?:nueva\s+)?(?:tabla|clase|entidad)\s*(?:(?:llamada|denominada|de|para)\s+)?([a-zA-Z0-9_]+)/i,
    );
    const requestedTableName = singleTableAddMatch ? this.normalizeForFuzzy(singleTableAddMatch[1]) : null;

    const mergedNodesMap = new Map<string, UmlClassNode>();

    if (isFullGeneration && aiNodes.length > 0) {
      for (const node of aiNodes) {
        const id = node.id || `node_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
        mergedNodesMap.set(id, { ...node, id });
      }
    } else if (isDeletePrompt && aiNodes.length === 0) {
      return { nodes: [], connections: [] };
    } else if (isDeletePrompt && aiNodes.length > 0) {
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
      for (const node of currentNodes) {
        mergedNodesMap.set(node.id, { ...node });
      }

      let maxPosX = currentNodes.reduce((max, n) => Math.max(max, n.position.x + (n.width || 220)), 50);
      const maxPosY = 80;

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
          if (requestedTableName && !asksForRelations) {
            const newAiNodes = aiNodes.filter(
              (n) =>
                !currentNodes.some(
                  (cn) => cn.id === n.id || this.normalizeForFuzzy(cn.name) === this.normalizeForFuzzy(n.name),
                ),
            );
            if (newAiNodes.length > 1) {
              const aiNodeNorm = this.normalizeForFuzzy(aiNode.name);
              const requestedNorm = requestedTableName;
              const isExactMatch = aiNodeNorm === requestedNorm;
              const isCompound = aiNode.name.includes('_') || aiNodeNorm.length >= (requestedNorm?.length || 0) + 4;
              const matchesRequested = isExactMatch || (!isCompound && !!this.findNodeFuzzy([aiNode], singleTableAddMatch![1]));
              if (!matchesRequested) {
                this.logger.warn(`[AiAssistant] Descartando tabla no solicitada / alucinada por LLM: ${aiNode.name}`);
                continue;
              }
            }
          }

          const newId =
            aiNode.id && !aiNode.id.startsWith('node_xxx')
              ? aiNode.id
              : `node_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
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

    for (const [nodeId, node] of mergedNodesMap.entries()) {
      if (node.isAnchor) {
        const hasActiveConn = currentConnections.some((c) => {
          const sId = c.sourceNodeId || c.sourceId.replace(/_(top|bottom|left|right)$/, '');
          const tId = c.targetNodeId || c.targetId.replace(/_(top|bottom|left|right)$/, '');
          return (
            (c.assocAnchorNodeId === nodeId || sId === nodeId || tId === nodeId) &&
            remainingNodeIds.has(sId) &&
            remainingNodeIds.has(tId)
          );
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

    const mergedConnsMap = new Map<string, UmlConnection>();
    const mergedNodeIds = new Set(mergedNodes.map((n) => n.id));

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
      return mergedNodes.find((n) => n.id === clean) || this.findNodeFuzzy(mergedNodes, clean);
    };

    for (const aiConn of aiConnections) {
      const sourceNode = resolveNode(aiConn.sourceNodeId || aiConn.sourceId);
      const targetNode = resolveNode(aiConn.targetNodeId || aiConn.targetId);

      if (sourceNode && targetNode) {
        const isSelf = sourceNode.id === targetNode.id;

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

        const connId =
          aiConn.id && !aiConn.id.startsWith('conn_xxx')
            ? aiConn.id
            : `conn_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
        const isSlot =
          (aiConn.sourceId && aiConn.sourceId.includes('_slot_')) ||
          (aiConn.targetId && aiConn.targetId.includes('_slot_'));
        const sourceConnId = isSlot
          ? aiConn.sourceId
          : isSelf
            ? `${sourceNode.id}_top`
            : aiConn.sourceId || `${sourceNode.id}_right`;
        const targetConnId = isSlot
          ? aiConn.targetId
          : isSelf
            ? `${targetNode.id}_right`
            : aiConn.targetId || `${targetNode.id}_left`;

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

  /**
   * Reconstruye o sintetiza clases de asociación intermedias para relaciones muchos a muchos (*..*),
   * vinculando el nodo ancla virtual y el enlace discontinuo correspondiente.
   */
  resolveManyToManyRelationships(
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

      const candidates: { node: UmlClassNode; score: number }[] = [];

      for (const n of nodeMap.values()) {
        if (n.id === sourceNode.id || n.id === targetNode.id || n.isAnchor) continue;

        let score = 0;

        if (n.assocMainConnId === conn.id) {
          score += 100;
        }

        if (conn.assocAnchorNodeId) {
          const isLinkedToAnchor = Array.from(connMap.values()).some(
            (c) =>
              c.type === 'association_class' &&
              ((c.sourceNodeId === conn.assocAnchorNodeId &&
                (c.targetNodeId === n.id || c.targetId?.startsWith(n.id))) ||
                (c.targetNodeId === conn.assocAnchorNodeId &&
                  (c.sourceNodeId === n.id || c.sourceId?.startsWith(n.id)))),
          );
          if (isLinkedToAnchor) score += 90;
        }

        const hasAssocClassLink = Array.from(connMap.values()).some(
          (c) =>
            c.type === 'association_class' &&
            (c.targetNodeId === n.id ||
              c.targetId?.startsWith(n.id) ||
              c.sourceNodeId === n.id ||
              c.sourceId?.startsWith(n.id)),
        );
        if (hasAssocClassLink) score += 30;

        const nClean = cleanStr(n.name);
        const hasSourceStem = sStems.some((s) => matchesStem(nClean, s));
        const hasTargetStem = tStems.some((t) => matchesStem(nClean, t));
        if (hasSourceStem && hasTargetStem) {
          score += 70;
        }

        if (conn.name && conn.name !== 'relacion' && !conn.name.startsWith('conn_')) {
          const connNameClean = cleanStr(conn.name);
          if (nClean === connNameClean && nClean.length >= 3) {
            score += 40;
          }
        }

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

        if (n.attributes && n.attributes.length > 0) {
          const attrNames = n.attributes.map((a) => cleanStr(a.name));
          const hasSourceAttr = attrNames.some((a) => sStems.some((s) => matchesStem(a, s)));
          const hasTargetAttr = attrNames.some((a) => tStems.some((t) => matchesStem(a, t)));
          if (hasSourceAttr && hasTargetAttr) {
            score += 45;
          }
        }

        const isLegitCandidate =
          n.assocMainConnId === conn.id || (hasSourceStem && hasTargetStem) || score >= 90;

        if (isLegitCandidate && score >= 40) {
          candidates.push({ node: n, score });
        }
      }

      candidates.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return (b.node.attributes?.length || 0) - (a.node.attributes?.length || 0);
      });

      let assocNode: UmlClassNode;

      if (candidates.length > 0) {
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

        if (candidates.length > 1) {
          for (let i = 1; i < candidates.length; i++) {
            const redundant = candidates[i].node;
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

        const pkAttr =
          (node.attributes || []).find((a) => /^(id|.*_id|.*id)$/i.test(a.name.trim())) ||
          (node.attributes || [])[0];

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

      let anchorNode: UmlClassNode | undefined;
      if (conn.assocAnchorNodeId && nodeMap.has(conn.assocAnchorNodeId)) {
        anchorNode = nodeMap.get(conn.assocAnchorNodeId);
      }

      if (!anchorNode) {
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
        const anchorPos = this.layoutCalculator.calculateAnchorPosition(sourceNode, targetNode);

        anchorNode = {
          id: anchorId,
          name: '',
          position: anchorPos,
          width: 0,
          height: 0,
          isAnchor: true,
          attributes: [],
          methods: [],
        };
        nodeMap.set(anchorId, anchorNode);
      }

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

  /**
   * Normaliza y asegura que las relaciones autorreferenciadas / recursivas queden perfectamente representadas
   * sin tablas intermedias duplicadas y con bucles ortogonales directos.
   */
  healRecursiveRelationships(
    nodes: UmlClassNode[],
    connections: UmlConnection[],
    promptOrSummary?: string,
  ): { nodes: UmlClassNode[]; connections: UmlConnection[] } {
    let currentNodes = [...nodes];
    let currentConns = [...connections];

    const isAnchor = (n: UmlClassNode) => !!n.isAnchor;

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

    const parentAttrRegex =
      /^(id_?parent|parent_?id|id_?padre|padre_?id|id_?jefe|jefe_?id|id_?superior|superior_?id|.*padre_?id|.*parent_?id)$/i;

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
          }) || connsToAdd.some((c) => c.sourceNodeId === n.id && c.targetNodeId === n.id);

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

    if (
      promptOrSummary &&
      /(?:recursiv|consigo\s+mism|jerarqu[ií]a|padre\s+e\s+hijo|jefe\s+y\s+subordinado)/i.test(promptOrSummary)
    ) {
      const nonAnchor = currentNodes.filter((n) => !isAnchor(n));
      for (const node of nonAnchor) {
        const isMentioned = nonAnchor.length === 1 || new RegExp(`\\b${node.name}\\b`, 'i').test(promptOrSummary);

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
}
