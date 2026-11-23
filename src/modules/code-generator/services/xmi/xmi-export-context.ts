import { XmiCommunicationLayout } from './xmi-communication-layout';
import { DiagramAstData, UmlConnectionData, UmlNodeData, ProfileApplication, PackageTextNote } from './xmi-shared.types';
import { XmiUtils } from './xmi-utils';

export class XmiExportContext {
  readonly pkgGuid: string;
  readonly diagramGuid: string;
  readonly packageName: string;
  readonly now: string;

  readonly nodeEaIdMap = new Map<string, string>();
  readonly sequenceLifelineIdMap = new Map<string, string>();
  readonly nodeDuidMap = new Map<string, string>();
  readonly nodeLocalIdMap = new Map<string, number>();
  readonly connEaIdMap = new Map<string, string>();

  readonly assocNodeToMainConn = new Map<string, string>();
  readonly mainConnToAssocNode = new Map<string, string>();

  readonly visibleNodes: UmlNodeData[];
  readonly validConnections: UmlConnectionData[];
  readonly profileApplications: ProfileApplication[] = [];
  readonly packageTextNotes: PackageTextNote[] = [];
  readonly communicationMessages: Array<{
    msg: any;
    conn: UmlConnectionData;
    msgEaId: string;
    sendNodeId: string;
    recvNodeId: string;
    localId: number;
    seqNo: number;
    geometry: string;
  }> = [];
  readonly sequenceMessages: Array<{
    conn: UmlConnectionData;
    msg?: any;
    connEaId: string;
    sendNodeId: string;
    recvNodeId: string;
    slot: number;
    seqNo: number;
    visualSeqNo: number;
    messageY: number;
    sequenceNumber?: string;
    isReply: boolean;
    messageSort: 'reply' | 'synchCall' | 'asynchCall' | 'createMessage';
    geometry: string;
    sequencePoints: string;
    stateFlags: string;
    lineColor: number;
    name: string;
    functionName: string;
    parameters: string;
    returnType: string;
    sendEventId: string;
    recvEventId: string;
  }> = [];

  constructor(readonly diagram: DiagramAstData) {
    this.pkgGuid = XmiUtils.generateGuid();
    this.diagramGuid = XmiUtils.generateGuid();
    this.packageName = diagram.name || 'Diagrama_Principal';
    this.now = new Date().toISOString().replace('T', ' ').substring(0, 19);

    this.resolveAssociationClasses();
    this.visibleNodes = (diagram.nodes || []).filter(
      (n) => !n.isAnchor && (n.nodeType || '').toLowerCase().trim() !== 'note',
    );
    this.initNodeMappings();
    this.validConnections = this.resolveValidConnections();
    this.initConnectionMappings();
    this.initCommunicationMessages();
    this.initSequenceMessages();
  }

  private resolveAssociationClasses(): void {
    // 1. Nodos que ya tienen assocMainConnId directo
    for (const node of this.diagram.nodes || []) {
      if (!node.isAnchor && node.assocMainConnId) {
        this.assocNodeToMainConn.set(node.id, node.assocMainConnId);
        this.mainConnToAssocNode.set(node.assocMainConnId, node.id);
      }
    }

    // 2. Conexiones que referencian assocAnchorNodeId
    for (const conn of this.diagram.connections || []) {
      if (conn.assocAnchorNodeId) {
        const anchorId = conn.assocAnchorNodeId;
        const dashed = (this.diagram.connections || []).find(
          (c) =>
            c.type === 'association_class' &&
            (c.sourceNodeId === anchorId ||
              c.targetNodeId === anchorId ||
              c.sourceId?.startsWith(anchorId) ||
              c.targetId?.startsWith(anchorId)),
        );
        if (dashed) {
          const s = dashed.sourceNodeId || dashed.sourceId?.replace(/_(top|bottom|left|right)$/, '');
          const t = dashed.targetNodeId || dashed.targetId?.replace(/_(top|bottom|left|right)$/, '');
          const intermediateId = s === anchorId ? t : s;
          if (intermediateId) {
            this.assocNodeToMainConn.set(intermediateId, conn.id);
            this.mainConnToAssocNode.set(conn.id, intermediateId);
          }
        }
      }
    }

    // 3. Conexiones de tipo association_class entre anchor y tabla intermedia
    for (const conn of this.diagram.connections || []) {
      if (conn.type === 'association_class') {
        const s = conn.sourceNodeId || conn.sourceId?.replace(/_(top|bottom|left|right)$/, '');
        const t = conn.targetNodeId || conn.targetId?.replace(/_(top|bottom|left|right)$/, '');
        const sNode = (this.diagram.nodes || []).find((n) => n.id === s);
        const tNode = (this.diagram.nodes || []).find((n) => n.id === t);
        const anchor = sNode?.isAnchor ? sNode : tNode?.isAnchor ? tNode : null;
        const assoc = !sNode?.isAnchor ? sNode : !tNode?.isAnchor ? tNode : null;
        if (anchor && assoc && !this.assocNodeToMainConn.has(assoc.id)) {
          const mainC = (this.diagram.connections || []).find((c) => c.assocAnchorNodeId === anchor.id);
          if (mainC) {
            this.assocNodeToMainConn.set(assoc.id, mainC.id);
            this.mainConnToAssocNode.set(mainC.id, assoc.id);
          }
        }
      }
    }

    // 4. Fallback final si quedó algún assocMainConnId sin mapear
    for (const node of this.diagram.nodes || []) {
      if (node.assocMainConnId && !this.assocNodeToMainConn.has(node.id)) {
        this.assocNodeToMainConn.set(node.id, node.assocMainConnId);
        this.mainConnToAssocNode.set(node.assocMainConnId, node.id);
      }
    }
  }

  private initNodeMappings(): void {
    let localIdSeq = 1370;
    for (const node of this.visibleNodes) {
      const eaId = `EAID_${XmiUtils.generateGuid()}`;
      const duid = XmiUtils.generateDuid(node.id);
      this.nodeEaIdMap.set(node.id, eaId);
      if (this.diagram.diagramType === 'sequence') {
        this.sequenceLifelineIdMap.set(node.id, this.isActor(node) ? eaId.replace('EAID_', 'EAID_LL_') : eaId);
      }
      this.nodeDuidMap.set(node.id, duid);
      this.nodeLocalIdMap.set(node.id, localIdSeq++);

      if (this.isPackage(node) && node.attributes && node.attributes.length > 0) {
        const pkgLeft = Math.max(20, Math.round(node.position?.x || 50));
        const pkgTop = Math.max(20, Math.round(node.position?.y || 50));
        const pkgWidth = Math.max(120, Math.round(node.width || 200));
        const pkgHeight = Math.max(80, Math.round(node.height || 120));

        node.attributes.forEach((attr, idx) => {
          const textContent = (attr.name || '').trim();
          if (!textContent) return;

          const textEaId = `EAID_${XmiUtils.generateGuid()}`;
          const textDuid = XmiUtils.generateDuid(`${node.id}_text_${idx}`);
          const textLocalId = localIdSeq++;

          const textLeft = pkgLeft + 10;
          const textTop = pkgTop + 25 + idx * 25;
          const textRight = pkgLeft + pkgWidth - 10;
          const textBottom = Math.min(pkgTop + pkgHeight - 10, textTop + 40);

          this.packageTextNotes.push({
            id: `${node.id}_text_${idx}`,
            packageNodeId: node.id,
            eaId: textEaId,
            duid: textDuid,
            localId: textLocalId,
            text: textContent,
            left: textLeft,
            top: textTop,
            right: textRight,
            bottom: textBottom,
          });
        });
      }
    }
  }

  isActor(node: UmlNodeData): boolean {
    return node.nodeType === 'actor' || (!node.nodeType && node.id.startsWith('actor_'));
  }

  isPackage(node: UmlNodeData): boolean {
    return (
      node.nodeType === 'package' ||
      (!node.nodeType && (node.id.startsWith('package_') || node.id.startsWith('pkg_')))
    );
  }

  /** Conserva los tipos físicos UML al intercambiar despliegues con XMI 2.1. */
  deploymentType(node: UmlNodeData): string | undefined {
    return ({ node: 'Node', device: 'Device', executionEnvironment: 'ExecutionEnvironment' } as Record<string, string>)[node.nodeType || ''];
  }

  isComponent(node: UmlNodeData): boolean {
    return (
      node.nodeType === 'component' ||
      (!node.nodeType && (node.id.startsWith('comp_') || node.id.startsWith('component_'))) ||
      (node.stereotype || '').toLowerCase() === 'component'
    );
  }

  isBoundaryBox(node: UmlNodeData): boolean {
    return (
      node.nodeType === 'boundary_box' ||
      (!node.nodeType && (node.id.startsWith('boundary_box_') || node.id.startsWith('bbox_')))
    );
  }

  sequenceNodeBounds(node: UmlNodeData): { left: number; top: number; right: number; bottom: number } {
    const left = Math.max(0, Math.round(node.position?.x ?? 50));
    const width = this.isActor(node) ? 100 : Math.max(90, Math.round(node.width || 110));
    const creation = this.sequenceMessages.find((m) => m.recvNodeId === node.id && m.messageSort === 'createMessage');
    const top = creation ? creation.messageY - 25 : 50;
    const lastY = this.sequenceMessages.at(-1)?.messageY || 100;
    return { left, top, right: left + width, bottom: Math.max(765, lastY + 90) };
  }

  private resolveValidConnections(): UmlConnectionData[] {
    return (this.diagram.connections || []).filter((c) => {
      if (c.type === 'association_class') return false;
      const s = c.sourceNodeId || c.sourceId?.replace(/_(top|bottom|left|right|slot_\d+)$/, '');
      const t = c.targetNodeId || c.targetId?.replace(/_(top|bottom|left|right|slot_\d+)$/, '');
      return this.nodeEaIdMap.has(s) && this.nodeEaIdMap.has(t);
    });
  }

  private initConnectionMappings(): void {
    for (const conn of this.validConnections) {
      const connEaId = `EAID_${XmiUtils.generateGuid()}`;
      this.connEaIdMap.set(conn.id, connEaId);
    }
  }

  private initCommunicationMessages(): void {
    const isComm =
      this.diagram.diagramType === 'communication' ||
      this.diagram.diagramType === 'collaboration';

    if (!isComm) return;

    // 1. Collect all messages from all valid connections
    const rawItems: Array<{
      msg: any;
      conn: UmlConnectionData;
      sNodeId: string;
      tNodeId: string;
      isRev: boolean;
    }> = [];

    for (const conn of this.validConnections) {
      if (conn.messages && conn.messages.length > 0) {
        const s = conn.sourceNodeId || conn.sourceId?.replace(/_(top|bottom|left|right)$/, '');
        const t = conn.targetNodeId || conn.targetId?.replace(/_(top|bottom|left|right)$/, '');
        for (const m of conn.messages) {
          const isRev = m.direction === 'reverse' || m.isReturn;
          rawItems.push({
            msg: m,
            conn,
            sNodeId: s!,
            tNodeId: t!,
            isRev,
          });
        }
      }
    }

    // 2. Sort ALL messages globally by their hierarchical sequence number (1, 1.1, 1.2, 1.3, 2, 2.1, 2.2, 3...)
    rawItems.sort((a, b) =>
      XmiUtils.compareSequenceNumbers(a.msg.sequenceNumber, b.msg.sequenceNumber),
    );

    // 3. Track visual stacking indices per connection (forward and reverse)
    const forwardTotals = new Map<string, number>();
    for (const item of rawItems) {
      if (!item.isRev) forwardTotals.set(item.conn.id, (forwardTotals.get(item.conn.id) || 0) + 1);
    }
    const connForwardCount = new Map<string, number>();
    const connReverseCount = new Map<string, number>();

    let msgLocalId = 2000;
    let globalSeqNo = 6;

    for (const item of rawItems) {
      const connId = item.conn.id;
      const sendNodeId = item.isRev ? item.tNodeId : item.sNodeId;
      const recvNodeId = item.isRev ? item.sNodeId : item.tNodeId;

      let geometry: string;
      if (!item.isRev) {
        const count = connForwardCount.get(connId) || 0;
        connForwardCount.set(connId, count + 1);
        const sy = 18 + count * 22;
        const ey = sy;
        const sx = -25;
        const ex = 15;
        geometry = `SX=${sx};SY=${sy};EX=${ex};EY=${ey};EDGE=2;`;
      } else {
        const count = connReverseCount.get(connId) || 0;
        connReverseCount.set(connId, count + 1);
        const sy = -48 - count * 27;
        const ey = sy;
        const sx = 30;
        const ex = 30;
        geometry = `SX=${sx};SY=${sy};EX=${ex};EY=${ey};EDGE=4;`;
      }

      const { tree } = XmiUtils.mapLineStyleToEaMode(item.conn.lineStyle || this.diagram.defaultLineStyle);
      const source = this.visibleNodes.find(node => node.id === item.sNodeId);
      const target = this.visibleNodes.find(node => node.id === item.tNodeId);
      if (source && target && (tree === 'LH' || tree === 'LV')) {
        const count = (item.isRev ? connReverseCount : connForwardCount).get(connId)! - 1;
        const forwardCount = forwardTotals.get(connId) || 0;
        geometry = XmiCommunicationLayout.message(source, target, item.isRev, count, forwardCount);
      }

      const msgEaId = `EAID_${XmiUtils.generateGuid()}`;
      this.communicationMessages.push({
        msg: item.msg,
        conn: item.conn,
        msgEaId,
        sendNodeId,
        recvNodeId,
        localId: msgLocalId++,
        seqNo: globalSeqNo++,
        geometry,
      });
    }
  }

  private initSequenceMessages(): void {
    const isSeq = this.diagram.diagramType === 'sequence';
    if (!isSeq) return;

    // Conexiones que forman parte del diagrama de secuencia
    const seqConns = this.validConnections.filter((c) => {
      const isSeqRelType = ['sync', 'reply', 'async', 'create', 'self'].includes(c.type as any);
      const hasSlot = (c.sourceId && c.sourceId.includes('_slot_')) || (c.targetId && c.targetId.includes('_slot_'));
      return isSeqRelType || hasSlot || isSeq;
    });

    // El slot se conserva como fallback para AST anteriores al orden persistido.
    const mapped = seqConns.map((c) => {
      const sSlotMatch = c.sourceId?.match(/_slot_(\d+)$/);
      const tSlotMatch = c.targetId?.match(/_slot_(\d+)$/);
      let slot = 0;
      if (sSlotMatch) {
        slot = parseInt(sSlotMatch[1], 10);
      } else if (tSlotMatch) {
        slot = parseInt(tSlotMatch[1], 10);
      }

      const msg = c.messages && c.messages.length > 0 ? c.messages[0] : undefined;
      const orderIndex =
        Number.isSafeInteger(msg?.orderIndex) && msg.orderIndex >= 0
          ? msg.orderIndex
          : slot;
      const sequenceNumber =
        typeof msg?.sequenceNumber === 'string' && msg.sequenceNumber.trim()
          ? msg.sequenceNumber.trim()
          : undefined;
      const isReply =
        c.type === 'reply' ||
        !!msg?.isReturn ||
        msg?.type === 'reply';

      const messageType = ['sync', 'async', 'create', 'self'].includes(msg?.type) ? msg.type : c.type;
      const messageSort: 'reply' | 'synchCall' | 'asynchCall' | 'createMessage' = isReply
        ? 'reply'
        : messageType === 'async' ? 'asynchCall'
        : messageType === 'create' ? 'createMessage' : 'synchCall';

      const sNodeId = c.sourceNodeId || c.sourceId?.replace(/_(top|bottom|left|right|slot_\d+)$/, '') || '';
      const tNodeId = c.targetNodeId || c.targetId?.replace(/_(top|bottom|left|right|slot_\d+)$/, '') || '';

      let functionName = '';
      let parameters = '';
      let returnType = msg?.returnType || '';

      if (msg?.functionName) {
        functionName = msg.functionName.trim();
        parameters = msg.parameters ? msg.parameters.trim() : '';
      } else if (c.name) {
        const rawName = c.name.trim();
        const pMatch = rawName.match(/^([^(]+)\((.*)\)$/);
        if (pMatch) {
          functionName = pMatch[1].trim();
          parameters = pMatch[2].trim();
        } else {
          functionName = rawName;
        }
      } else {
        functionName = isReply ? 'return' : 'call';
      }

      const formattedName = parameters ? `${functionName}(${parameters})` : (isReply && !functionName.includes('(') ? `${functionName}()` : functionName);

      return {
        conn: c,
        msg,
        slot,
        orderIndex,
        sequenceNumber,
        isReply,
        messageSort,
        sendNodeId: sNodeId,
        recvNodeId: tNodeId,
        functionName,
        parameters,
        returnType,
        formattedName,
      };
    });

    // orderIndex es global y 0-based; sequenceNumber es una etiqueta, no una clave de orden.
    // AST legacy puede tener índices locales repetidos (todos 0); desempatar por slot.
    mapped.sort((a, b) => a.orderIndex - b.orderIndex || a.slot - b.slot);

    let order = 1;
    let visualSeqNo = 0;
    let initiationInset = 0;
    const initiatedActors = new Set<string>();
    for (const item of mapped) {
      // EA reserva una fila adicional antes de cada retorno; no es appearance.seqno.
      visualSeqNo += item.isReply ? 2 : 1;
      const source = this.visibleNodes.find((n) => n.id === item.sendNodeId)!;
      const target = this.visibleNodes.find((n) => n.id === item.recvNodeId)!;
      const initiates = !item.isReply && this.isActor(source) && initiatedActors.has(source.id);
      if (!item.isReply && this.isActor(source)) initiatedActors.add(source.id);
      const sy = item.isReply ? -35 : initiates ? 1 : 0;
      const isSelf = source.id === target.id;
      const sourceBounds = this.sequenceNodeBounds(source);
      const targetBounds = this.sequenceNodeBounds(target);
      const sourceCenter = Math.floor((sourceBounds.left + sourceBounds.right) / 2);
      const targetCenter = Math.floor((targetBounds.left + targetBounds.right) / 2);
      const direction = targetCenter >= sourceCenter ? 1 : -1;
      const startX = sourceCenter + direction * 5;
      const endX = targetCenter + (isSelf ? 5 : -direction * 5);
      // Initiate desplaza un píxel toda la secuencia posterior; SY del reply no es su Y absoluta.
      if (initiates) initiationInset++;
      const y = -(100 + visualSeqNo * 35 - initiationInset);
      const geometry = `SX=0;SY=${sy};EX=0;EY=${isSelf ? -20 : 0};SeqNo=${visualSeqNo};$LLB=;LLT=;LMT=;LMB=;LRT=;LRB=;IRHS=;ILHS=;`;
      const sequencePoints = `PtStartX=${startX};PtStartY=${y};PtEndX=${endX};PtEndY=${y - (isSelf ? 20 : 0)};`;
      const stateFlags = `IsReturn=${item.isReply};Activation=0;${initiates ? 'Initiate=1;ForceActivation=0;ExtendActivationUp=0;' : !item.isReply && this.isActor(source) ? 'ExtendActivationUp=0;' : ''}`;
      const connEaId = this.connEaIdMap.get(item.conn.id) || `EAID_${XmiUtils.generateGuid()}`;
      this.connEaIdMap.set(item.conn.id, connEaId);

      const sGuid = XmiUtils.generateGuid();
      const rGuid = XmiUtils.generateGuid();

      this.sequenceMessages.push({
        conn: item.conn,
        msg: item.msg,
        connEaId,
        sendNodeId: item.sendNodeId,
        recvNodeId: item.recvNodeId,
        slot: item.slot,
        // EA requiere un ordinal entero 1-based, independiente de la numeración jerárquica.
        seqNo: order++,
        visualSeqNo,
        messageY: -y,
        sequenceNumber: item.sequenceNumber,
        isReply: item.isReply,
        messageSort: item.messageSort,
        geometry,
        sequencePoints,
        stateFlags,
        lineColor: item.sequenceNumber ? XmiUtils.hexToEaColor(XmiUtils.getGroupColor(item.sequenceNumber)) : -1,
        name: item.formattedName,
        functionName: item.functionName,
        parameters: item.parameters,
        returnType: item.returnType,
        sendEventId: `EAID_FR${sGuid}`,
        recvEventId: `EAID_FR${rGuid}`,
      });
    }
  }
}

