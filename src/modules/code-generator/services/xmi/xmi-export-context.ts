import { DiagramAstData, UmlConnectionData, UmlNodeData, ProfileApplication } from './xmi-shared.types';
import { XmiUtils } from './xmi-utils';

export class XmiExportContext {
  readonly pkgGuid: string;
  readonly diagramGuid: string;
  readonly packageName: string;
  readonly now: string;

  readonly nodeEaIdMap = new Map<string, string>();
  readonly nodeDuidMap = new Map<string, string>();
  readonly nodeLocalIdMap = new Map<string, number>();
  readonly connEaIdMap = new Map<string, string>();

  readonly assocNodeToMainConn = new Map<string, string>();
  readonly mainConnToAssocNode = new Map<string, string>();

  readonly visibleNodes: UmlNodeData[];
  readonly validConnections: UmlConnectionData[];
  readonly profileApplications: ProfileApplication[] = [];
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
    isReply: boolean;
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
    this.visibleNodes = (diagram.nodes || []).filter((n) => !n.isAnchor);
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
      this.nodeDuidMap.set(node.id, duid);
      this.nodeLocalIdMap.set(node.id, localIdSeq++);
    }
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

    // Extraer slot para cada conexión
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
      const isReply =
        c.type === 'reply' ||
        !!msg?.isReturn ||
        msg?.type === 'reply';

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
        isReply,
        sendNodeId: sNodeId,
        recvNodeId: tNodeId,
        functionName,
        parameters,
        returnType,
        formattedName,
      };
    });

    // Ordenar cronológicamente por slot
    mapped.sort((a, b) => a.slot - b.slot);

    let order = 1;
    for (const item of mapped) {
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
        seqNo: order++,
        isReply: item.isReply,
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

