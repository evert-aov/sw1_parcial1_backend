import {
  UmlNodeData,
  UmlConnectionData,
  EaConnectorLabel,
} from './xmi-shared.types';
import { XmiUtils } from './xmi-utils';

export class XmiConnectionExtractor {
  extractConnections(
    rawPackagedElements: any[],
    xmiRoot: any,
    nodeMap: Map<string, UmlNodeData>,
    connectorLabelsMap: Map<string, EaConnectorLabel>,
  ): UmlConnectionData[] {
    const connections: UmlConnectionData[] = [];
    const connectionSet = new Set<string>();

    // A) Asociaciones y Generalizaciones desde <uml:Model>
    for (const elem of rawPackagedElements) {
      const type = elem['@_xmi:type'] || elem['@_type'];

      if (type === 'uml:Association' || type === 'Association') {
        const connData = this.parseAssociation(elem, nodeMap, connectorLabelsMap);
        if (connData && !connectionSet.has(connData.id)) {
          connectionSet.add(connData.id);
          connections.push(connData);
        }
      }

      if (type === 'uml:Dependency' || type === 'Dependency') {
        const depConn = this.parseDependency(elem, nodeMap, connectorLabelsMap);
        if (depConn && !connectionSet.has(depConn.id)) {
          connectionSet.add(depConn.id);
          connections.push(depConn);
        }
      }

      if (type === 'uml:Package' || type === 'Package') {
        const pkgConns = this.parsePackageRelationships(elem, nodeMap);
        for (const pc of pkgConns) {
          if (!connectionSet.has(pc.id)) {
            connectionSet.add(pc.id);
            connections.push(pc);
          }
        }
      }

      if (type === 'uml:Class' || type === 'Class') {
        const genConns = this.parseClassGeneralizations(elem, nodeMap);
        for (const gc of genConns) {
          if (!connectionSet.has(gc.id)) {
            connectionSet.add(gc.id);
            connections.push(gc);
          }
        }
      }

      if (type === 'uml:UseCase' || type === 'UseCase') {
        const ucConns = this.parseUseCaseRelationships(elem, nodeMap);
        for (const uc of ucConns) {
          if (!connectionSet.has(uc.id)) {
            connectionSet.add(uc.id);
            connections.push(uc);
          }
        }
      }

      if (type === 'uml:Connector' || type === 'Connector') {
        const cConn = this.parseUmlConnector(elem, nodeMap);
        if (cConn && !connectionSet.has(cConn.id)) {
          connectionSet.add(cConn.id);
          connections.push(cConn);
        }
      }

      if (elem['ownedConnector']) {
        const rawOConns = Array.isArray(elem['ownedConnector'])
          ? elem['ownedConnector']
          : [elem['ownedConnector']];
        for (const oc of rawOConns) {
          const cConn = this.parseUmlConnector(oc, nodeMap);
          if (cConn && !connectionSet.has(cConn.id)) {
            connectionSet.add(cConn.id);
            connections.push(cConn);
          }
        }
      }
    }

    // B) Conectores de la extensión de XMI/QEA (si no se encontraron en <uml:Model> o para enriquecer con mensajes)
    const eaConnectors = this.extractEaExtensionConnectors(xmiRoot, nodeMap, connections);
    for (const ec of eaConnectors) {
      if (!connectionSet.has(ec.id)) {
        connectionSet.add(ec.id);
        connections.push(ec);
      } else {
        const existing = connections.find((c) => c.id === ec.id);
        if (existing) {
          if (ec.messages && ec.messages.length > 0) {
            existing.messages = ec.messages;
          }
          if (!existing.name && ec.name) {
            existing.name = ec.name;
          }
        }
      }
    }

    for (const sequence of this.extractSequenceConnections(rawPackagedElements, xmiRoot, nodeMap)) {
      if (!connectionSet.has(sequence.id)) {
        connectionSet.add(sequence.id);
        connections.push(sequence);
      }
    }

    // C) Reconstruir tablas intermedias / Association Classes (ancla y enlace discontinuo)
    this.resolveAssociationClasses(
      xmiRoot,
      rawPackagedElements,
      nodeMap,
      connections,
      connectionSet,
    );

    return connections;
  }

  private parseAssociation(
    assocElem: any,
    nodeMap: Map<string, UmlNodeData>,
    connectorLabelsMap: Map<string, any>,
  ): UmlConnectionData | null {
    const id =
      assocElem['@_xmi:id'] || assocElem['@_id'] || `conn_${Date.now()}`;
    const name = assocElem['@_name'] || '';

    let ends = assocElem['ownedEnd'];
    if (!ends || (Array.isArray(ends) && ends.length < 2)) {
      ends = assocElem['memberEnd'] || ends;
    }
    if (!ends) return null;

    const rawEnds = (Array.isArray(ends) ? ends : [ends]).filter(
      (e: any) => !!e,
    );
    const endsWithTypes = rawEnds.filter(
      (e: any) => !!e.type || !!e['@_type'],
    );
    const listToUse = endsWithTypes.length >= 2 ? endsWithTypes : rawEnds;

    if (listToUse.length < 2) return null;

    let sourceNodeId = '';
    let targetNodeId = '';
    let sourceMultiplicity = '';
    let targetMultiplicity = '';
    let aggregationType = 'none';

    const end0 = listToUse[0];
    const end1 = listToUse[1];

    const typeId0 = end0.type
      ? end0.type['@_xmi:idref'] ||
        end0.type['@_type'] ||
        (typeof end0.type === 'string' ? end0.type : '')
      : end0['@_type'] || '';
    const typeId1 = end1.type
      ? end1.type['@_xmi:idref'] ||
        end1.type['@_type'] ||
        (typeof end1.type === 'string' ? end1.type : '')
      : end1['@_type'] || '';

    const id0 = (end0['@_xmi:id'] || end0['@_id'] || '').toLowerCase();
    const id1 = (end1['@_xmi:id'] || end1['@_id'] || '').toLowerCase();

    if (id0.includes('src') || id1.includes('dst')) {
      sourceNodeId = typeId0;
      targetNodeId = typeId1;
      sourceMultiplicity = this.extractMultiplicity(end0);
      targetMultiplicity = this.extractMultiplicity(end1);
      if (end0['@_aggregation'] && end0['@_aggregation'] !== 'none')
        aggregationType = end0['@_aggregation'];
      if (end1['@_aggregation'] && end1['@_aggregation'] !== 'none')
        aggregationType = end1['@_aggregation'];
    } else if (id1.includes('src') || id0.includes('dst')) {
      sourceNodeId = typeId1;
      targetNodeId = typeId0;
      sourceMultiplicity = this.extractMultiplicity(end1);
      targetMultiplicity = this.extractMultiplicity(end0);
      if (end1['@_aggregation'] && end1['@_aggregation'] !== 'none')
        aggregationType = end1['@_aggregation'];
      if (end0['@_aggregation'] && end0['@_aggregation'] !== 'none')
        aggregationType = end0['@_aggregation'];
    } else {
      sourceNodeId = typeId0;
      targetNodeId = typeId1;
      sourceMultiplicity = this.extractMultiplicity(end0);
      targetMultiplicity = this.extractMultiplicity(end1);
      if (end0['@_aggregation'] && end0['@_aggregation'] !== 'none')
        aggregationType = end0['@_aggregation'];
      if (end1['@_aggregation'] && end1['@_aggregation'] !== 'none')
        aggregationType = end1['@_aggregation'];
    }

    if (!nodeMap.has(sourceNodeId) || !nodeMap.has(targetNodeId)) {
      return null;
    }

    let type = 'association';
    if (aggregationType === 'composite') {
      type = 'composition';
    } else if (aggregationType === 'shared') {
      type = 'aggregation';
    }

    let rawLabelName = name;
    if (connectorLabelsMap.has(id)) {
      const lbl = connectorLabelsMap.get(id)!;
      if (!sourceMultiplicity && lbl.sMult) sourceMultiplicity = lbl.sMult;
      if (!targetMultiplicity && lbl.tMult) targetMultiplicity = lbl.tMult;
      if (!rawLabelName && lbl.name) rawLabelName = lbl.name;
    }

    const sNode = nodeMap.get(sourceNodeId);
    const tNode = nodeMap.get(targetNodeId);
    const isActorOrUseCase =
      sNode?.nodeType === 'actor' ||
      sNode?.nodeType === 'use_case' ||
      tNode?.nodeType === 'actor' ||
      tNode?.nodeType === 'use_case';

    if (isActorOrUseCase) {
      if (sourceMultiplicity === '1' && !end0['lowerValue'] && !end1['lowerValue']) {
        sourceMultiplicity = '';
      }
      if (targetMultiplicity === '1' && !end0['lowerValue'] && !end1['lowerValue']) {
        targetMultiplicity = '';
      }
    }

    const cleanLabel = XmiUtils.fixUtf8Mojibake(rawLabelName || '');
    const commMsgs = this.parseCommunicationMessages(cleanLabel);

    return {
      id,
      sourceNodeId,
      targetNodeId,
      sourceId: `${sourceNodeId}_right`,
      targetId: `${targetNodeId}_left`,
      type,
      name: commMsgs.length > 0 ? undefined : (cleanLabel || undefined),
      sourceMultiplicity,
      targetMultiplicity,
      lineStyle: 'segment',
      messages: commMsgs.length > 0 ? commMsgs : undefined,
    };
  }

  private parseUseCaseRelationships(
    ucElem: any,
    nodeMap: Map<string, UmlNodeData>,
  ): UmlConnectionData[] {
    const conns: UmlConnectionData[] = [];
    const sourceId = ucElem['@_xmi:id'] || ucElem['@_id'];
    if (!sourceId || !nodeMap.has(sourceId)) return conns;

    // A) Extend: <extend xmi:type="uml:Extend" xmi:id="..." visibility="public" extendedCase="..."/>
    const rawExtends = ucElem['extend'];
    if (rawExtends) {
      const list = Array.isArray(rawExtends) ? rawExtends : [rawExtends];
      for (const ext of list) {
        const targetId = ext['@_extendedCase'];
        if (targetId && nodeMap.has(targetId)) {
          const id = ext['@_xmi:id'] || ext['@_id'] || `ext_${sourceId}_${targetId}`;
          conns.push({
            id,
            sourceNodeId: sourceId,
            targetNodeId: targetId,
            sourceId: `${sourceId}_right`,
            targetId: `${targetId}_left`,
            type: 'extend',
            name: '«extend»',
            lineStyle: 'segment',
          });
        }
      }
    }

    // B) Include: <include xmi:type="uml:Include" xmi:id="..." visibility="public" addition="..."/>
    const rawIncludes = ucElem['include'];
    if (rawIncludes) {
      const list = Array.isArray(rawIncludes) ? rawIncludes : [rawIncludes];
      for (const inc of list) {
        const targetId = inc['@_addition'];
        if (targetId && nodeMap.has(targetId)) {
          const id = inc['@_xmi:id'] || inc['@_id'] || `inc_${sourceId}_${targetId}`;
          conns.push({
            id,
            sourceNodeId: sourceId,
            targetNodeId: targetId,
            sourceId: `${sourceId}_right`,
            targetId: `${targetId}_left`,
            type: 'include',
            name: '«include»',
            lineStyle: 'segment',
          });
        }
      }
    }

    // C) Generalization: <generalization xmi:type="uml:Generalization" xmi:id="..." general="..."/>
    const rawGens = ucElem['generalization'];
    if (rawGens) {
      const list = Array.isArray(rawGens) ? rawGens : [rawGens];
      for (const g of list) {
        const targetId =
          g['@_general'] || (g['general'] && g['general']['@_xmi:idref']);
        if (targetId && nodeMap.has(targetId)) {
          const id = g['@_xmi:id'] || `gen_${sourceId}_${targetId}`;
          conns.push({
            id,
            sourceNodeId: sourceId,
            targetNodeId: targetId,
            sourceId: `${sourceId}_top`,
            targetId: `${targetId}_bottom`,
            type: 'generalization',
            name: undefined,
            lineStyle: 'segment',
          });
        }
      }
    }

    return conns;
  }

  private parseClassGeneralizations(
    classElem: any,
    nodeMap: Map<string, UmlNodeData>,
  ): UmlConnectionData[] {
    const conns: UmlConnectionData[] = [];
    const sourceId = classElem['@_xmi:id'] || classElem['@_id'];
    if (!sourceId || !nodeMap.has(sourceId)) return conns;

    const generalizations = classElem['generalization'];
    if (!generalizations) return conns;

    const rawList = Array.isArray(generalizations)
      ? generalizations
      : [generalizations];
    for (const g of rawList) {
      const targetId =
        g['@_general'] || (g['general'] && g['general']['@_xmi:idref']);
      if (targetId && nodeMap.has(targetId)) {
        const id = g['@_xmi:id'] || `gen_${sourceId}_${targetId}`;
        conns.push({
          id,
          sourceNodeId: sourceId,
          targetNodeId: targetId,
          sourceId: `${sourceId}_top`,
          targetId: `${targetId}_bottom`,
          type: 'generalization',
          lineStyle: 'segment',
          sourceMultiplicity: '',
          targetMultiplicity: '',
        });
      }
    }

    return conns;
  }

  private extractSequenceConnections(
    elements: any[],
    xmiRoot: any,
    nodeMap: Map<string, UmlNodeData>,
  ): UmlConnectionData[] {
    const byId = new Map<string, any>();
    for (const element of elements) {
      const id = element['@_xmi:id'] || element['@_id'];
      if (id) byId.set(id, element);
    }
    const umlMessages = elements.filter((element) =>
      ['uml:Message', 'Message'].includes(element['@_xmi:type'] || element['@_type']) &&
      !element['@_connector'],
    );
    const ext = xmiRoot['xmi:Extension'] || xmiRoot['Extension'];
    const connectors = ext?.connectors?.connector;
    const eaSequences = (Array.isArray(connectors) ? connectors : connectors ? [connectors] : [])
      .filter((connector: any) => connector.properties?.['@_ea_type'] === 'Sequence');
    const diagrams = ext?.diagrams?.diagram;
    const primaryDiagram = Array.isArray(diagrams) ? diagrams[0] : diagrams;
    const diagramElements = primaryDiagram?.elements?.element;
    const geometryById = new Map<string, string>();
    for (const element of Array.isArray(diagramElements) ? diagramElements : diagramElements ? [diagramElements] : []) {
      geometryById.set(element['@_subject'], element['@_geometry'] || '');
    }

    const numericOrder = (value: unknown): number | undefined => {
      if (value === undefined || value === null || String(value).trim() === '') return undefined;
      const number = Number(value);
      return Number.isSafeInteger(number) && number >= 0 ? number : undefined;
    };
    const geometryOrder = (geometry: string): number | undefined =>
      numericOrder(geometry.match(/(?:^|;)SeqNo=(\d+)(?:;|$)/)?.[1]);
    const resolveEvent = (eventId: string): string | undefined => {
      const covered = byId.get(eventId)?.['@_covered'];
      const lifeline = byId.get(covered);
      const property = byId.get(lifeline?.['@_represents']);
      const classifier = property?.type?.['@_xmi:idref'] || property?.['@_type'];
      if (nodeMap.has(covered)) return covered;
      if (classifier && nodeMap.has(classifier)) return classifier;
      return undefined;
    };

    // EA owns directed endpoints and visual order; UML enriches messages by ID.
    // Only use UML endpoints when there are no EA sequence connectors.
    const candidates = (eaSequences.length ? eaSequences : umlMessages).map((connector: any, stableIndex: number) => {
      const id = connector['@_xmi:idref'] || connector['@_xmi:id'] || connector['@_id'];
      const uml = byId.get(id) || {};
      const properties = connector.properties || {};
      const extended = connector.extendedProperties || {};
      const sourceId = eaSequences.length
        ? connector.source?.['@_xmi:idref'] || connector.source?.model?.['@_ea_localid']
        : resolveEvent(uml['@_sendEvent']);
      const targetId = eaSequences.length
        ? connector.target?.['@_xmi:idref'] || connector.target?.model?.['@_ea_localid']
        : resolveEvent(uml['@_receiveEvent']);
      const seqNo = geometryOrder(geometryById.get(id) || '') ??
        geometryOrder(extended['@_privatedata5'] || '') ??
        numericOrder(connector.appearance?.['@_seqno']) ?? stableIndex + 1;
      const label = XmiUtils.fixUtf8Mojibake(connector.labels?.['@_mt'] || '').trim();
      const sequenceNumber = label.match(/^(\d+(?:\.\d+)*)\s*:/)?.[1];
      const name = XmiUtils.fixUtf8Mojibake(
        properties['@_name'] || connector['@_name'] || uml['@_name'] || label.replace(/^\d+(?:\.\d+)*\s*:\s*/, ''),
      ).trim();
      const nameMatch = name.match(/^([^(]+)\((.*)\)$/);
      const umlNameMatch = (uml['@_name'] || '').match(/^([^(]+)\((.*)\)$/);
      const argumentsList = uml.argument || uml.arguments;
      const argumentsArray = Array.isArray(argumentsList) ? argumentsList : argumentsList ? [argumentsList] : [];
      const umlParameters = argumentsArray.map((argument: any) =>
        String(argument['@_value'] ?? argument['@_name'] ?? argument['#text'] ?? '').trim(),
      ).filter(Boolean).join(', ');
      const privateData2 = extended['@_privatedata2'] || '';
      const parameters = privateData2.match(/(?:^|;)paramsDlg=([^;]*)(?:;|$)/)?.[1]?.trim() ??
        (umlParameters || nameMatch?.[2]?.trim() || umlNameMatch?.[2]?.trim() || '');
      const returnValue = privateData2.match(/(?:^|;)retval=([^;]*)(?:;|$)/)?.[1]?.trim();
      const sort = (uml['@_messageSort'] || '').toLowerCase();
      const privateData1 = (extended['@_privatedata1'] || '').toLowerCase();
      const privateData3 = (extended['@_privatedata3'] || '').toLowerCase();
      const isReply = sort === 'reply' || extended['@_privatedata4'] === '1' ||
        (extended['@_stateflags'] || '').includes('IsReturn=true') ||
        privateData1.includes('return') || privateData1.includes('reply') ||
        privateData3.includes('return') || privateData3.includes('reply');
      const type = isReply ? 'reply' :
        sort === 'createmessage' || privateData1.includes('create') || privateData1 === 'new' ||
        privateData3.includes('create') || privateData3 === 'new' ||
        (properties['@_subtype'] || '').toLowerCase() === 'new' ? 'create' :
        sort === 'asynchcall' || sort === 'asynchsignal' ||
        privateData1.includes('asynch') || privateData3.includes('asynch') ? 'async' : 'sync';
      return {
        id, sourceId, targetId, seqNo, stableIndex, sequenceNumber,
        functionName: nameMatch?.[1]?.trim() || name,
        parameters, returnType: returnValue && returnValue !== 'void' ? returnValue : undefined,
        type, isReply,
      };
    }).filter((item) => item.id && nodeMap.has(item.sourceId) && nodeMap.has(item.targetId));

    candidates.sort((a, b) => a.seqNo - b.seqNo || a.stableIndex - b.stableIndex);
    const hasHierarchicalLabels = candidates.some((item) => item.sequenceNumber?.includes('.'));
    let group = 0;
    let child = 0;
    return candidates.map((item, index) => {
      if (group === 0 || (!item.isReply && nodeMap.get(item.sourceId)?.nodeType === 'actor')) {
        group++;
        child = 0;
      } else {
        child++;
      }
      // Los ordinales planos de XMI/QEA no representan grupos de interacción.
      const groupedNumber = child === 0 ? `${group}` : `${group}.${child}`;
      const sequenceNumber = hasHierarchicalLabels ? item.sequenceNumber ?? groupedNumber : groupedNumber;
      return {
        id: item.id,
        sourceNodeId: item.sourceId,
        targetNodeId: item.targetId,
        sourceId: `${item.sourceId}_slot_${index}`,
        targetId: `${item.targetId}_slot_${index}`,
        type: item.type,
        lineStyle: 'straight',
        messages: [{
          id: `msg_${item.id}`,
          sequenceNumber,
          functionName: item.functionName,
          parameters: item.parameters || undefined,
          returnType: item.returnType,
          isReturn: item.isReply,
          type: item.type,
          direction: 'forward',
          orderIndex: index,
          color: XmiUtils.getGroupColor(sequenceNumber),
        }],
      };
    });
  }

  private extractEaExtensionConnectors(
    xmiRoot: any,
    nodeMap: Map<string, UmlNodeData>,
    existingConnections: UmlConnectionData[] = [],
  ): UmlConnectionData[] {
    const conns: UmlConnectionData[] = [];
    const ext = xmiRoot['xmi:Extension'] || xmiRoot['Extension'];
    if (!ext) return conns;

    const connectorsContainer = ext['connectors'];
    if (!connectorsContainer) return conns;

    const connectorList = connectorsContainer['connector'];
    if (!connectorList) return conns;

    const rawList = Array.isArray(connectorList)
      ? connectorList
      : [connectorList];
    const collaborationMsgList: Array<{
      targetConnId: string;
      sourceId: string;
      targetId: string;
      rawLabel: string;
      isReturn: boolean;
      seqNum?: string;
    }> = [];

    for (const c of rawList) {
      const id =
        c['@_xmi:id'] ||
        c['@_xmi:idref'] ||
        c['@_id'] ||
        `conn_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
      const source = c['source'];
      const target = c['target'];
      if (!source || !target) continue;

      const rawSourceId =
        source['@_xmi:idref'] ||
        (source['model'] && source['model']['@_ea_localid']);
      const rawTargetId =
        target['@_xmi:idref'] ||
        (target['model'] && target['model']['@_ea_localid']);

      const sourceId = this.resolveNodeId(rawSourceId, nodeMap);
      const targetId = this.resolveNodeId(rawTargetId, nodeMap);

      if (!sourceId || !targetId || sourceId === targetId)
        continue;

      const eaProps = c['properties'] || {};
      const eaType = eaProps['@_ea_type'] || 'Association';
      const eaSubtype = (eaProps['@_subtype'] || '').toLowerCase();
      const eaStereo = (eaProps['@_stereotype'] || '').toLowerCase();
      const labels = c['labels'] || {};
      const mbText = (labels['@_mb'] || '').toLowerCase();
      const extProps = c['extendedProperties'] || {};
      const messageLink = extProps['@_message_link'];

      if (eaType === 'Collaboration' && messageLink) {
        const rawLabel = labels['@_lt'] || c['@_name'] || '';
        const stateflags = extProps['@_stateflags'] || '';
        const isReturn = stateflags.includes('IsReturn=true');
        const seqNum = extProps['@_privatedata4'];
        collaborationMsgList.push({
          targetConnId: messageLink,
          sourceId,
          targetId,
          rawLabel,
          isReturn,
          seqNum,
        });
        continue;
      }

      if (eaType === 'Sequence') continue;

      let type = 'association';
      let connName = labels['@_mb'] || undefined;

      if (eaType === 'UseCase') {
        if (
          eaSubtype === 'extends' ||
          eaStereo === 'extend' ||
          mbText.includes('extend')
        ) {
          type = 'extend';
          connName = '«extend»';
        } else if (
          eaSubtype === 'includes' ||
          eaStereo === 'include' ||
          mbText.includes('include')
        ) {
          type = 'include';
          connName = '«include»';
        }
      } else if (eaType === 'Generalization') {
        type = 'generalization';
      } else if (eaType === 'Realisation') {
        type = 'realization';
      } else if (eaType === 'Dependency') {
        type = 'dependency';
        if (eaStereo === 'import' || mbText.includes('import')) {
          type = 'import';
          connName = '«import»';
        } else if (eaStereo === 'access' || mbText.includes('access')) {
          type = 'access';
          connName = '«access»';
        } else if (eaStereo === 'merge' || mbText.includes('merge')) {
          type = 'merge';
          connName = '«merge»';
        } else if (eaStereo === 'trace' || mbText.includes('trace')) {
          type = 'trace';
          connName = '«trace»';
        }
      } else if (
        eaType === 'Assembly' ||
        eaStereo === 'assembly' ||
        eaSubtype === 'assembly'
      ) {
        type = 'assembly';
      }

      const srcType = source['type'] || {};
      const tgtType = target['type'] || {};
      if (
        srcType['@_aggregation'] === 'composite' ||
        tgtType['@_aggregation'] === 'composite'
      ) {
        type = 'composition';
      } else if (
        srcType['@_aggregation'] === 'shared' ||
        tgtType['@_aggregation'] === 'shared'
      ) {
        type = 'aggregation';
      }

      const sMult = labels['@_lb'] || srcType['@_multiplicity'] || '';
      const tMult = labels['@_rb'] || tgtType['@_multiplicity'] || '';
      const cleanConnName = XmiUtils.fixUtf8Mojibake(connName || '');
      const commMsgs = this.parseCommunicationMessages(cleanConnName);

      conns.push({
        id,
        sourceNodeId: sourceId,
        targetNodeId: targetId,
        sourceId: `${sourceId}_right`,
        targetId: `${targetId}_left`,
        type,
        name: commMsgs.length > 0 ? undefined : (cleanConnName || undefined),
        sourceMultiplicity: sMult,
        targetMultiplicity: tMult,
        lineStyle: 'segment',
        messages: commMsgs.length > 0 ? commMsgs : undefined,
      });
    }


    for (const collab of collaborationMsgList) {
      let baseConn =
        conns.find((cn) => cn.id === collab.targetConnId) ||
        existingConnections.find((cn) => cn.id === collab.targetConnId);
      if (!baseConn) {
        baseConn =
          conns.find(
            (cn) =>
              (cn.sourceNodeId === collab.sourceId || cn.sourceNodeId === collab.targetId) &&
              (cn.targetNodeId === collab.sourceId || cn.targetNodeId === collab.targetId),
          ) ||
          existingConnections.find(
            (cn) =>
              (cn.sourceNodeId === collab.sourceId || cn.sourceNodeId === collab.targetId) &&
              (cn.targetNodeId === collab.sourceId || cn.targetNodeId === collab.targetId),
          );
      }
      if (baseConn) {
        const parsedMsgs = this.parseCommunicationMessages(collab.rawLabel);
        if (parsedMsgs.length > 0) {
          for (const pm of parsedMsgs) {
            if (collab.seqNum) {
              pm.sequenceNumber = collab.seqNum;
            }
            const isRev = collab.isReturn || collab.sourceId === baseConn.targetNodeId;
            pm.direction = isRev ? 'reverse' : 'forward';
            pm.isReturn = isRev;
            pm.color = XmiUtils.getGroupColor(pm.sequenceNumber);
            if (!baseConn.messages) baseConn.messages = [];
            const alreadyExists = baseConn.messages.some(
              (m: any) => m.sequenceNumber === pm.sequenceNumber && m.functionName === pm.functionName,
            );
            if (!alreadyExists) {
              baseConn.messages.push(pm);
            }
          }
          baseConn.messages.sort((a: any, b: any) =>
            XmiUtils.compareSequenceNumbers(a.sequenceNumber, b.sequenceNumber),
          );
        }
      }
    }

    return conns;
  }

  private parseUmlConnector(elem: any, nodeMap: Map<string, UmlNodeData>): UmlConnectionData | null {
    const id = elem['@_xmi:id'] || elem['@_id'] || `conn_${Date.now()}`;
    const ends = elem['end'];
    if (!ends) return null;
    const endList = Array.isArray(ends) ? ends : [ends];
    if (endList.length < 2) return null;
    const s = endList[0]['@_role'];
    const t = endList[1]['@_role'];
    if (!s || !t || !nodeMap.has(s) || !nodeMap.has(t)) return null;

    const kind = elem['@_kind'];
    const type = kind === 'assembly' ? 'assembly' : 'association';

    return {
      id,
      sourceNodeId: s,
      targetNodeId: t,
      sourceId: `${s}_right`,
      targetId: `${t}_left`,
      type,
      lineStyle: 'segment',
    };
  }

  private parseCommunicationMessages(rawText?: string): any[] {
    if (!rawText) return [];
    const parts = rawText
      .split(/\r?\n|&#xA;|;/)
      .map((p) => p.trim())
      .filter(Boolean);
    const msgs: any[] = [];
    const msgRegex = /^(\d+(?:\.\d+)*)\s*:\s*([a-zA-Z_$][a-zA-Z0-9_$]*)(?:\s*\((.*?)(?:\)|$))?(?:\s*:\s*([a-zA-Z_$][a-zA-Z0-9_$<>]*))?$/;

    for (let i = 0; i < parts.length; i++) {
      let text = parts[i];
      let isReverse = false;
      if (text.startsWith('<-') || text.startsWith('&lt;-')) {
        isReverse = true;
        text = text.replace(/^(?:<-|&lt;-)\s*/, '').trim();
      } else if (text.startsWith('->') || text.startsWith('-&gt;')) {
        text = text.replace(/^(?:->|-&gt;)\s*/, '').trim();
      }

      const match = text.match(msgRegex);
      if (match) {
        msgs.push({
          id: `msg_${Date.now()}_${i}`,
          sequenceNumber: match[1],
          functionName: match[2],
          parameters: (match[3] || '').replace(/\.\.\.$/, '').trim(),
          returnType: match[4] || '',
          direction: isReverse ? 'reverse' : 'direct',
          isReturn: isReverse,
          color: XmiUtils.getGroupColor(match[1]),
          orderIndex: i,
        });
      } else {
        const colonIdx = text.indexOf(':');
        if (colonIdx > 0) {
          const seq = text.substring(0, colonIdx).trim();
          const rest = text.substring(colonIdx + 1).trim();
          const pStart = rest.indexOf('(');
          const pEnd = rest.lastIndexOf(')');
          const fn = pStart !== -1 ? rest.substring(0, pStart).trim() : rest;
          let params = '';
          if (pStart !== -1) {
            params = pEnd !== -1 ? rest.substring(pStart + 1, pEnd).trim() : rest.substring(pStart + 1).trim();
            params = params.replace(/\.\.\.$/, '').trim();
          }
          const retPart = pEnd !== -1 && rest.indexOf(':', pEnd) !== -1 ? rest.substring(rest.indexOf(':', pEnd) + 1).trim() : '';
          msgs.push({
            id: `msg_${Date.now()}_${i}`,
            sequenceNumber: seq || `${i + 1}`,
            functionName: fn || 'msg',
            parameters: params,
            returnType: retPart,
            direction: isReverse ? 'reverse' : 'direct',
            isReturn: isReverse,
            color: XmiUtils.getGroupColor(seq),
            orderIndex: i,
          });
        }
      }
    }
    return msgs;
  }

  private extractMultiplicity(endElem: any): string {
    const lowerElem = endElem['lowerValue'];
    const upperElem = endElem['upperValue'];

    if (!lowerElem && !upperElem) return '';

    const lower = lowerElem
      ? lowerElem['@_value'] !== undefined
        ? String(lowerElem['@_value'])
        : '1'
      : '';
    const upper = upperElem
      ? upperElem['@_value'] !== undefined
        ? String(upperElem['@_value'])
        : '1'
      : '';

    if (lower === '0' && (upper === '-1' || upper === '*')) return '0..*';
    if (lower === '1' && (upper === '-1' || upper === '*')) return '1..*';
    if (lower === '0' && upper === '1') return '0..1';
    if (lower === '1' && upper === '1') return '1';
    if (upper === '-1') return '*';
    if (lower && upper && lower !== upper) return `${lower}..${upper}`;
    return upper || lower || '';
  }

  private resolveAssociationClasses(
    xmiRoot: any,
    rawPackagedElements: any[],
    nodeMap: Map<string, UmlNodeData>,
    connections: UmlConnectionData[],
    connectionSet: Set<string>,
  ): void {
    const ext = xmiRoot['xmi:Extension'] || xmiRoot['Extension'];
    const pairings: Array<{
      assocNodeId: string;
      mainConnId?: string;
      sourceId?: string;
      targetId?: string;
    }> = [];

    // 1. Desde conectores de XMI/QEA Extension
    if (ext && ext['connectors'] && ext['connectors']['connector']) {
      const rawConnList = Array.isArray(ext['connectors']['connector'])
        ? ext['connectors']['connector']
        : [ext['connectors']['connector']];
      for (const c of rawConnList) {
        const cId = c['@_xmi:idref'] || c['@_id'];
        const assocId = c['extendedProperties']?.['@_associationclass'];
        if (cId && assocId && nodeMap.has(assocId)) {
          pairings.push({ assocNodeId: assocId, mainConnId: cId });
        }
      }
    }

    // 2. Desde elementos de XMI/QEA Extension
    if (ext && ext['elements'] && ext['elements']['element']) {
      const rawElemList = Array.isArray(ext['elements']['element'])
        ? ext['elements']['element']
        : [ext['elements']['element']];
      for (const e of rawElemList) {
        const eId = e['@_xmi:idref'] || e['@_id'];
        const assocConnId =
          e['extendedProperties']?.['@_conID'] ||
          e['extendedProperties']?.['@_associationclass'];
        if (eId && assocConnId && nodeMap.has(eId)) {
          pairings.push({ assocNodeId: eId, mainConnId: assocConnId });
        }
      }
    }

    // 3. Desde elementos packagedElement tipo uml:AssociationClass
    for (const elem of rawPackagedElements) {
      const type = elem['@_xmi:type'] || elem['@_type'];
      const id = elem['@_xmi:id'] || elem['@_id'];
      if (type === 'uml:AssociationClass' && id && nodeMap.has(id)) {
        const ends = elem['ownedEnd'] || elem['memberEnd'];
        if (ends) {
          const rawEnds = Array.isArray(ends) ? ends : [ends];
          const typeIds: string[] = [];
          for (const end of rawEnds) {
            const tId =
              end?.type?.['@_xmi:idref'] ||
              end?.type?.['@_type'] ||
              end?.['@_type'];
            if (tId && nodeMap.has(tId)) {
              typeIds.push(tId);
            }
          }
          if (typeIds.length >= 2) {
            pairings.push({
              assocNodeId: id,
              sourceId: typeIds[0],
              targetId: typeIds[1],
            });
          }
        }
      }
    }

    const seenAssocNodes = new Set<string>();
    for (const pair of pairings) {
      if (seenAssocNodes.has(pair.assocNodeId)) continue;
      const assocNode = nodeMap.get(pair.assocNodeId);
      if (!assocNode || assocNode.isAnchor) continue;

      let mainConn: UmlConnectionData | undefined;
      if (pair.mainConnId) {
        mainConn = connections.find((c) => c.id === pair.mainConnId);
      }
      if (!mainConn && pair.sourceId && pair.targetId) {
        mainConn = connections.find(
          (c) =>
            (c.sourceNodeId === pair.sourceId &&
              c.targetNodeId === pair.targetId) ||
            (c.sourceNodeId === pair.targetId &&
              c.targetNodeId === pair.sourceId),
        );
        if (!mainConn) {
          const newConnId = `conn_${pair.sourceId}_${pair.targetId}_${Date.now()}`;
          mainConn = {
            id: newConnId,
            sourceNodeId: pair.sourceId,
            targetNodeId: pair.targetId,
            sourceId: `${pair.sourceId}_right`,
            targetId: `${pair.targetId}_left`,
            type: 'association',
            sourceMultiplicity: '',
            targetMultiplicity: '',
            lineStyle: 'straight',
          };
          connectionSet.add(newConnId);
          connections.push(mainConn);
        }
      }
      if (!mainConn) continue;

      if (
        mainConn.assocAnchorNodeId &&
        nodeMap.has(mainConn.assocAnchorNodeId)
      )
        continue;
      seenAssocNodes.add(pair.assocNodeId);

      const sourceNode = nodeMap.get(mainConn.sourceNodeId);
      const targetNode = nodeMap.get(mainConn.targetNodeId);
      const sX = sourceNode?.position?.x || 100;
      const sY = sourceNode?.position?.y || 100;
      const tX = targetNode?.position?.x || 400;
      const tY = targetNode?.position?.y || 100;

      const midX = Math.round((sX + tX + 220) / 2);
      const midY = Math.round((sY + tY + 120) / 2);

      const anchorId = `anchor_${mainConn.id}`;
      const anchorNode: UmlNodeData = {
        id: anchorId,
        name: '',
        position: { x: midX, y: midY },
        width: 14,
        height: 14,
        attributes: [],
        methods: [],
        isAnchor: true,
      };
      nodeMap.set(anchorId, anchorNode);

      mainConn.assocAnchorNodeId = anchorId;
      assocNode.assocMainConnId = mainConn.id;

      const dashedConnId = `conn_${assocNode.id}_assoc_dashed`;
      if (!connectionSet.has(dashedConnId)) {
        connectionSet.add(dashedConnId);
        connections.push({
          id: dashedConnId,
          sourceNodeId: anchorId,
          targetNodeId: assocNode.id,
          sourceId: anchorId,
          targetId: `${assocNode.id}_top`,
          type: 'association_class',
          lineStyle: 'straight',
          name: '«link»',
        });
      }
    }
  }

  private resolveNodeId(
    rawId: string | undefined | null,
    nodeMap: Map<string, UmlNodeData>,
  ): string | null {
    if (!rawId) return null;
    if (nodeMap.has(rawId)) return rawId;
    if (rawId.startsWith('EAPK_')) {
      const alt = rawId.replace('EAPK_', 'EAID_');
      if (nodeMap.has(alt)) return alt;
    }
    if (rawId.startsWith('EAID_')) {
      const alt = rawId.replace('EAID_', 'EAPK_');
      if (nodeMap.has(alt)) return alt;
    }
    for (const key of nodeMap.keys()) {
      if (key.toLowerCase() === rawId.toLowerCase()) return key;
    }
    return null;
  }

  private parseDependency(
    depElem: any,
    nodeMap: Map<string, UmlNodeData>,
    connectorLabelsMap?: Map<string, EaConnectorLabel>,
  ): UmlConnectionData | null {
    const id =
      depElem['@_xmi:id'] ||
      depElem['@_id'] ||
      `dep_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
    const name = XmiUtils.fixUtf8Mojibake(depElem['@_name'] || '');

    const rawClient =
      depElem['@_client'] ||
      (depElem['client'] &&
        (depElem['client']['@_xmi:idref'] || depElem['client']['@_idref']));
    const rawSupplier =
      depElem['@_supplier'] ||
      (depElem['supplier'] &&
        (depElem['supplier']['@_xmi:idref'] || depElem['supplier']['@_idref']));

    const sourceId = this.resolveNodeId(rawClient, nodeMap);
    const targetId = this.resolveNodeId(rawSupplier, nodeMap);

    if (!sourceId || !targetId || sourceId === targetId) return null;

    let type = 'dependency';
    const lowerName = name.toLowerCase();
    if (lowerName.includes('import')) {
      type = 'import';
    } else if (lowerName.includes('access')) {
      type = 'access';
    } else if (lowerName.includes('merge')) {
      type = 'merge';
    } else if (lowerName.includes('trace')) {
      type = 'trace';
    }

    return {
      id,
      sourceNodeId: sourceId,
      targetNodeId: targetId,
      sourceId: `${sourceId}_right`,
      targetId: `${targetId}_left`,
      type,
      name: name || undefined,
    };
  }

  private parsePackageRelationships(
    pkgElem: any,
    nodeMap: Map<string, UmlNodeData>,
  ): UmlConnectionData[] {
    const conns: UmlConnectionData[] = [];
    const pkgId = pkgElem['@_xmi:id'] || pkgElem['@_id'];
    const resolvedPkgId = this.resolveNodeId(pkgId, nodeMap);
    if (!resolvedPkgId) return conns;

    // A) Dependencies declaradas dentro de packagedElement del paquete
    const childElems = pkgElem['packagedElement'];
    if (childElems) {
      const list = Array.isArray(childElems) ? childElems : [childElems];
      for (const el of list) {
        const type = el['@_xmi:type'] || el['@_type'];
        if (type === 'uml:Dependency' || type === 'Dependency') {
          const dep = this.parseDependency(el, nodeMap);
          if (dep) conns.push(dep);
        }
      }
    }

    // B) PackageImport
    const rawImports = pkgElem['packageImport'];
    if (rawImports) {
      const list = Array.isArray(rawImports) ? rawImports : [rawImports];
      for (const imp of list) {
        const targetRaw =
          imp['@_importedPackage'] ||
          (imp['importedPackage'] &&
            (imp['importedPackage']['@_xmi:idref'] ||
              imp['importedPackage']['@_idref']));
        const targetId = this.resolveNodeId(targetRaw, nodeMap);
        if (targetId && targetId !== resolvedPkgId) {
          const id =
            imp['@_xmi:id'] ||
            imp['@_id'] ||
            `pkg_imp_${resolvedPkgId}_${targetId}`;
          conns.push({
            id,
            sourceNodeId: resolvedPkgId,
            targetNodeId: targetId,
            sourceId: `${resolvedPkgId}_right`,
            targetId: `${targetId}_left`,
            type: 'import',
            name: '«import»',
          });
        }
      }
    }

    // C) PackageMerge
    const rawMerges = pkgElem['packageMerge'];
    if (rawMerges) {
      const list = Array.isArray(rawMerges) ? rawMerges : [rawMerges];
      for (const m of list) {
        const targetRaw =
          m['@_mergedPackage'] ||
          (m['mergedPackage'] &&
            (m['mergedPackage']['@_xmi:idref'] ||
              m['mergedPackage']['@_idref']));
        const targetId = this.resolveNodeId(targetRaw, nodeMap);
        if (targetId && targetId !== resolvedPkgId) {
          const id =
            m['@_xmi:id'] ||
            m['@_id'] ||
            `pkg_mrg_${resolvedPkgId}_${targetId}`;
          conns.push({
            id,
            sourceNodeId: resolvedPkgId,
            targetNodeId: targetId,
            sourceId: `${resolvedPkgId}_right`,
            targetId: `${targetId}_left`,
            type: 'merge',
            name: '«merge»',
          });
        }
      }
    }

    return conns;
  }
}
