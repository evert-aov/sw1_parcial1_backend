import { UmlNodeData, UmlConnectionData } from './xmi-shared.types';
import { XmiExportContext } from './xmi-export-context';
import { XmiUtils } from './xmi-utils';

export class XmiUmlModelBuilder {
  constructor(private readonly ctx: XmiExportContext) {}

  buildPackagedElementsXml(): string {
    return this.buildModelElementsXml();
  }

  buildModelElementsXml(): string {
    let xml = '';

    const isComm =
      this.ctx.diagram.diagramType === 'communication' ||
      this.ctx.diagram.diagramType === 'collaboration';
    const isSeq = this.ctx.diagram.diagramType === 'sequence';

    if (isSeq) {
      for (const node of this.ctx.visibleNodes) {
        const eaId = this.ctx.nodeEaIdMap.get(node.id)!;
        const isActor = node.nodeType === 'actor' || (!node.nodeType && node.id?.startsWith('actor_'));
        if (isActor) {
          xml += this.buildActorPackagedElement(node, eaId);
        }
      }
      xml += this.buildSequenceCollaborationXml();
      return xml;
    }

    for (const node of this.ctx.visibleNodes) {
      const eaId = this.ctx.nodeEaIdMap.get(node.id)!;
      const isActor = this.ctx.isActor(node);
      const isUseCase = node.nodeType === 'use_case' || (!node.nodeType && (node.id?.startsWith('use_case_') || node.id?.startsWith('uc_')));
      const isPackage = this.ctx.isPackage(node);
      const isComponent = this.ctx.isComponent(node);
      const isBoundaryBox = this.ctx.isBoundaryBox(node);

      if (isActor) {
        xml += this.buildActorPackagedElement(node, eaId);
      } else if (isUseCase) {
        xml += this.buildUseCasePackagedElement(node, eaId);
      } else if (isPackage) {
        xml += this.buildPackagePackagedElement(node, eaId);
      } else if (isComm) {
        xml += `\t\t\t<packagedElement xmi:type="uml:InstanceSpecification" xmi:id="${eaId}" name="${XmiUtils.escapeXml(node.name)}" visibility="public"/>\n`;
      } else if (isComponent) {
        const stereo = (node.stereotype || '').trim();
        if (stereo && stereo.toLowerCase() !== 'component') {
          this.ctx.profileApplications.push({
            eaId,
            stereotype: stereo,
            baseType: 'base_Component',
          });
        }
        xml += `\t\t\t<packagedElement xmi:type="uml:Component" xmi:id="${eaId}" name="${XmiUtils.escapeXml(node.name)}" visibility="public"/>\n`;
      } else if (isBoundaryBox) {
        xml += `\t\t\t<packagedElement xmi:type="uml:Class" xmi:id="${eaId}" name="${XmiUtils.escapeXml(node.name)}" visibility="public"/>\n`;
      } else {
        xml += this.buildClassPackagedElement(node, eaId);
      }
    }

    for (const note of this.ctx.packageTextNotes) {
      xml += `\t\t\t<packagedElement xmi:type="uml:Class" xmi:id="${note.eaId}" visibility="public"/>\n`;
    }

    xml += this.buildAssociationPackagedElements();

    if (isComm) {
      xml += this.buildCommunicationCollaborationXml();
    }

    return xml;
  }

  private buildSequenceCollaborationXml(): string {
    let xml = `\t\t\t<packagedElement xmi:type="uml:Collaboration" xmi:id="EAID_CB_${this.ctx.diagramGuid}" name="EA_Collaboration1" visibility="public">\n`;
    xml += `\t\t\t\t<ownedBehavior xmi:type="uml:Interaction" xmi:id="EAID_IN_${this.ctx.diagramGuid}" name="EA_Interaction1" visibility="public">\n`;

    for (const node of this.ctx.visibleNodes) {
      const eaId = this.ctx.nodeEaIdMap.get(node.id)!;
      const guid = eaId.replace('EAID_', '');
      const lifelineId = this.ctx.sequenceLifelineIdMap.get(node.id)!;
      xml += `\t\t\t\t\t<lifeline xmi:type="uml:Lifeline" xmi:id="${lifelineId}" name="${XmiUtils.escapeXml(node.name)}" visibility="public" represents="EAID_AT_${guid}"/>\n`;
    }

    for (const item of this.ctx.sequenceMessages) {
      const sendEaId = this.ctx.sequenceLifelineIdMap.get(item.sendNodeId)!;
      const recvEaId = this.ctx.sequenceLifelineIdMap.get(item.recvNodeId)!;
      xml += `\t\t\t\t\t<fragment xmi:type="uml:OccurrenceSpecification" xmi:id="${item.sendEventId}" covered="${sendEaId}"/>\n`;
      xml += `\t\t\t\t\t<fragment xmi:type="uml:OccurrenceSpecification" xmi:id="${item.recvEventId}" covered="${recvEaId}"/>\n`;
    }

    for (const item of this.ctx.sequenceMessages) {
      const sort = item.messageSort;
      xml += `\t\t\t\t\t<message xmi:type="uml:Message" xmi:id="${item.connEaId}" name="${XmiUtils.escapeXml(item.name)}" messageKind="complete" messageSort="${sort}" sendEvent="${item.sendEventId}" receiveEvent="${item.recvEventId}"/>\n`;
    }

    xml += `\t\t\t\t</ownedBehavior>\n`;

    for (const node of this.ctx.visibleNodes) {
      const eaId = this.ctx.nodeEaIdMap.get(node.id)!;
      const guid = eaId.replace('EAID_', '');
      const isActor = node.nodeType === 'actor' || (!node.nodeType && node.id?.startsWith('actor_'));
      xml += `\t\t\t\t<ownedAttribute xmi:type="uml:Property" xmi:id="EAID_AT_${guid}">\n`;
      if (isActor) {
        xml += `\t\t\t\t\t<type xmi:idref="${eaId}"/>\n`;
      }
      xml += `\t\t\t\t</ownedAttribute>\n`;
    }

    xml += `\t\t\t</packagedElement>\n`;
    return xml;
  }

  private buildCommunicationCollaborationXml(): string {
    let xml = `\t\t\t<packagedElement xmi:type="uml:Collaboration" xmi:id="EAID_CB_${this.ctx.diagramGuid}" name="EA_Collaboration1" visibility="public">\n`;
    xml += `\t\t\t\t<ownedBehavior xmi:type="uml:Interaction" xmi:id="EAID_IN_${this.ctx.diagramGuid}" name="EA_Interaction1" visibility="public">\n`;

    for (const node of this.ctx.visibleNodes) {
      const eaId = this.ctx.nodeEaIdMap.get(node.id)!;
      const guid = eaId.replace('EAID_', '');
      xml += `\t\t\t\t\t<lifeline xmi:type="uml:Lifeline" xmi:id="EAID_LL_${guid}" name="${XmiUtils.escapeXml(node.name)}" visibility="public" represents="EAID_AT_${guid}"/>\n`;
    }

    for (const item of this.ctx.communicationMessages) {
      const sendNodeEaId = this.ctx.nodeEaIdMap.get(item.sendNodeId)!;
      const recvNodeEaId = this.ctx.nodeEaIdMap.get(item.recvNodeId)!;
      const sGuid = sendNodeEaId.replace('EAID_', '');
      const rGuid = recvNodeEaId.replace('EAID_', '');
      const mGuid = item.msgEaId.replace('EAID_', '');
      const connEaId = this.ctx.connEaIdMap.get(item.conn.id)!;

      xml += `\t\t\t\t\t<fragment xmi:type="uml:OccurrenceSpecification" xmi:id="EAID_FR_S_${mGuid}" covered="EAID_LL_${sGuid}"/>\n`;
      xml += `\t\t\t\t\t<fragment xmi:type="uml:OccurrenceSpecification" xmi:id="EAID_FR_R_${mGuid}" covered="EAID_LL_${rGuid}"/>\n`;
      xml += `\t\t\t\t\t<message xmi:type="uml:Message" xmi:id="${item.msgEaId}" name="${XmiUtils.escapeXml(item.msg.functionName || 'msg')}" messageKind="complete" messageSort="synchCall" sendEvent="EAID_FR_S_${mGuid}" receiveEvent="EAID_FR_R_${mGuid}" connector="${connEaId}">\n`;
      if (item.msg.parameters) {
        xml += `\t\t\t\t\t\t<argument xmi:type="uml:LiteralString" xmi:id="EAID_AR_${mGuid}" name="${XmiUtils.escapeXml(item.msg.parameters)}"/>\n`;
      }
      xml += `\t\t\t\t\t</message>\n`;
    }

    xml += `\t\t\t\t</ownedBehavior>\n`;

    for (const node of this.ctx.visibleNodes) {
      const eaId = this.ctx.nodeEaIdMap.get(node.id)!;
      const guid = eaId.replace('EAID_', '');
      xml += `\t\t\t\t<ownedAttribute xmi:type="uml:Property" xmi:id="EAID_AT_${guid}">\n`;
      xml += `\t\t\t\t\t<type xmi:idref="${eaId}"/>\n`;
      xml += `\t\t\t\t</ownedAttribute>\n`;
    }

    xml += `\t\t\t</packagedElement>\n`;
    return xml;
  }

  private buildUseCasePackagedElement(node: UmlNodeData, eaId: string): string {
    const outgoingExtends = this.ctx.validConnections.filter((c) => {
      const s = c.sourceNodeId || c.sourceId?.replace(/_(top|bottom|left|right)$/, '');
      return s === node.id && (c.type === 'extend' || c.name?.toLowerCase().includes('extend'));
    });

    const outgoingIncludes = this.ctx.validConnections.filter((c) => {
      const s = c.sourceNodeId || c.sourceId?.replace(/_(top|bottom|left|right)$/, '');
      return s === node.id && (c.type === 'include' || c.name?.toLowerCase().includes('include'));
    });

    const outgoingGens = this.ctx.validConnections.filter((c) => {
      const s = c.sourceNodeId || c.sourceId?.replace(/_(top|bottom|left|right)$/, '');
      return s === node.id && c.type === 'generalization';
    });

    const hasChildren = outgoingExtends.length > 0 || outgoingIncludes.length > 0 || outgoingGens.length > 0;
    if (!hasChildren) {
      return `\t\t\t<packagedElement xmi:type="uml:UseCase" xmi:id="${eaId}" name="${XmiUtils.escapeXml(node.name)}" visibility="public"/>\n`;
    }

    let xml = `\t\t\t<packagedElement xmi:type="uml:UseCase" xmi:id="${eaId}" name="${XmiUtils.escapeXml(node.name)}" visibility="public">\n`;

    for (const ext of outgoingExtends) {
      const cId = this.ctx.connEaIdMap.get(ext.id)!;
      const targetId = ext.targetNodeId || ext.targetId?.replace(/_(top|bottom|left|right)$/, '');
      const tEaId = this.ctx.nodeEaIdMap.get(targetId!)!;
      xml += `\t\t\t\t<extend xmi:type="uml:Extend" xmi:id="${cId}" visibility="public" extendedCase="${tEaId}"/>\n`;
      this.ctx.profileApplications.push({
        eaId: cId,
        stereotype: 'extend',
        baseType: 'base_Extend',
      });
    }

    for (const inc of outgoingIncludes) {
      const cId = this.ctx.connEaIdMap.get(inc.id)!;
      const targetId = inc.targetNodeId || inc.targetId?.replace(/_(top|bottom|left|right)$/, '');
      const tEaId = this.ctx.nodeEaIdMap.get(targetId!)!;
      xml += `\t\t\t\t<include xmi:type="uml:Include" xmi:id="${cId}" visibility="public" addition="${tEaId}"/>\n`;
      this.ctx.profileApplications.push({
        eaId: cId,
        stereotype: 'include',
        baseType: 'base_Include',
      });
    }

    for (const g of outgoingGens) {
      const cId = this.ctx.connEaIdMap.get(g.id)!;
      const targetId = g.targetNodeId || g.targetId?.replace(/_(top|bottom|left|right)$/, '');
      const tEaId = this.ctx.nodeEaIdMap.get(targetId!)!;
      xml += `\t\t\t\t<generalization xmi:type="uml:Generalization" xmi:id="${cId}" general="${tEaId}"/>\n`;
    }

    xml += `\t\t\t</packagedElement>\n`;
    return xml;
  }

  private buildPackagePackagedElement(node: UmlNodeData, eaId: string): string {
    const pkgEaId = eaId.replace('EAID_', 'EAPK_');
    const outgoingDeps = this.ctx.validConnections.filter((c) => {
      const s = c.sourceNodeId || c.sourceId?.replace(/_(top|bottom|left|right)$/, '');
      return (
        s === node.id &&
        (XmiUtils.isDependencyLike(c.type) || !c.type)
      );
    });

    let xml = `\t\t\t<packagedElement xmi:type="uml:Package" xmi:id="${pkgEaId}" name="${XmiUtils.escapeXml(node.name)}" visibility="public">\n`;
    for (const dep of outgoingDeps) {
      const depConnEaId = this.ctx.connEaIdMap.get(dep.id)!;
      const targetId = dep.targetNodeId || dep.targetId?.replace(/_(top|bottom|left|right)$/, '');
      const targetNode = this.ctx.visibleNodes.find((n) => n.id === targetId);
      const targetEaId = this.ctx.nodeEaIdMap.get(targetId)!;
      const isTargetPkg = targetNode ? this.ctx.isPackage(targetNode) : targetId?.startsWith('pkg_') || targetId?.startsWith('package_');
      const targetRef = isTargetPkg ? targetEaId.replace('EAID_', 'EAPK_') : targetEaId;
      const stereo = XmiUtils.resolveDependencyStereotype(dep);
      if (stereo) {
        this.ctx.profileApplications.push({
          eaId: depConnEaId,
          stereotype: stereo,
          baseType: 'base_Dependency',
          prefix: 'EAUML',
        });
      }
      const hasCustomName =
        dep.name &&
        dep.name.trim().length > 0 &&
        (!stereo ||
          (dep.name.trim().toLowerCase() !== stereo.toLowerCase() &&
            dep.name.trim().toLowerCase() !== `«${stereo.toLowerCase()}»` &&
            dep.name.trim().toLowerCase() !== `<<${stereo.toLowerCase()}>>`));
      const depName = hasCustomName ? ` name="${XmiUtils.escapeXml(dep.name!)}"` : '';

      xml += `\t\t\t\t<packagedElement xmi:type="uml:Dependency" xmi:id="${depConnEaId}"${depName} visibility="public" supplier="${targetRef}" client="${pkgEaId}"/>\n`;
    }
    xml += `\t\t\t</packagedElement>\n`;
    return xml;
  }

  private buildActorPackagedElement(node: UmlNodeData, eaId: string): string {
    return `\t\t\t<packagedElement xmi:type="uml:Actor" xmi:id="${eaId}" name="${XmiUtils.escapeXml(node.name)}" visibility="public"/>\n`;
  }

  private buildClassPackagedElement(node: UmlNodeData, eaId: string): string {
    const isAssocClass = this.ctx.assocNodeToMainConn.has(node.id);
    const pkgType = this.ctx.deploymentType(node) ? `uml:${this.ctx.deploymentType(node)}` : isAssocClass ? 'uml:AssociationClass' : 'uml:Class';
    const eaStereotype = this.resolveStereotype(node);

    if (eaStereotype) {
      this.ctx.profileApplications.push({ eaId, stereotype: eaStereotype });
    }

    let xml = `\t\t\t<packagedElement xmi:type="${pkgType}" xmi:id="${eaId}" name="${XmiUtils.escapeXml(node.name)}" visibility="public">\n`;

    // Atributos
    if (node.attributes && node.attributes.length > 0) {
      for (const attr of node.attributes) {
        const attrId = `EAID_${XmiUtils.generateGuid()}`;
        const attrType = attr.type || 'String';
        const eaTypeRef = XmiUtils.getEaTypeReference(attrType);

        xml += `\t\t\t\t<ownedAttribute xmi:type="uml:Property" xmi:id="${attrId}" name="${XmiUtils.escapeXml(attr.name)}" visibility="${(attr.visibility || 'private').toLowerCase()}" isStatic="false" isReadOnly="false" isDerived="false" isOrdered="false" isUnique="true" isDerivedUnion="false">\n`;
        xml += `\t\t\t\t\t<lowerValue xmi:type="uml:LiteralInteger" xmi:id="EAID_LI_${XmiUtils.generateGuid().substring(0, 8)}" value="1"/>\n`;
        xml += `\t\t\t\t\t<upperValue xmi:type="uml:LiteralInteger" xmi:id="EAID_UI_${XmiUtils.generateGuid().substring(0, 8)}" value="1"/>\n`;
        xml += `\t\t\t\t\t<type xmi:idref="${eaTypeRef}"/>\n`;
        xml += `\t\t\t\t</ownedAttribute>\n`;
      }
    }

    // Métodos / Operaciones
    if (node.methods && node.methods.length > 0) {
      for (const method of node.methods) {
        const opId = `EAID_${XmiUtils.generateGuid()}`;
        const retType = method.returnType || 'void';
        const eaRetTypeRef = XmiUtils.getEaTypeReference(retType);

        xml += `\t\t\t\t<ownedOperation xmi:id="${opId}" name="${XmiUtils.escapeXml(method.name)}" visibility="${(method.visibility || 'public').toLowerCase()}" concurrency="sequential">\n`;
        xml += `\t\t\t\t\t<ownedParameter xmi:id="EAID_RET_${XmiUtils.generateGuid().substring(0, 8)}" name="return" direction="return" type="${eaRetTypeRef}"/>\n`;

        if (method.parameters && method.parameters.trim().length > 0) {
          const rawParams = method.parameters.split(',');
          for (const paramStr of rawParams) {
            const parts = paramStr.split(':');
            const pName = parts[0]?.trim() || 'param';
            const pType = parts[1]?.trim() || 'String';
            xml += `\t\t\t\t\t<ownedParameter xmi:id="EAID_P_${XmiUtils.generateGuid().substring(0, 8)}" name="${XmiUtils.escapeXml(pName)}" type="${XmiUtils.getEaTypeReference(pType)}"/>\n`;
          }
        }
        xml += `\t\t\t\t</ownedOperation>\n`;
      }
    }

    // Generalizaciones salientes (Herencia)
    const outGeneralizations = this.ctx.validConnections.filter((c) => {
      const s = c.sourceNodeId || c.sourceId?.replace(/_(top|bottom|left|right)$/, '');
      return s === node.id && c.type === 'generalization';
    });

    for (const gen of outGeneralizations) {
      const targetId = gen.targetNodeId || gen.targetId?.replace(/_(top|bottom|left|right)$/, '');
      const targetEaId = this.ctx.nodeEaIdMap.get(targetId);
      if (targetEaId) {
        xml += `\t\t\t\t<generalization xmi:type="uml:Generalization" xmi:id="EAID_GEN_${XmiUtils.generateGuid().substring(0, 8)}" general="${targetEaId}"/>\n`;
      }
    }

    // AssociationClass memberEnds
    if (isAssocClass) {
      const mainConnId = this.ctx.assocNodeToMainConn.get(node.id)!;
      const mainConn = (this.ctx.diagram.connections || []).find((c) => c.id === mainConnId);
      if (mainConn) {
        const s = mainConn.sourceNodeId || mainConn.sourceId?.replace(/_(top|bottom|left|right)$/, '');
        const t = mainConn.targetNodeId || mainConn.targetId?.replace(/_(top|bottom|left|right)$/, '');
        const sEaId = this.ctx.nodeEaIdMap.get(s);
        const tEaId = this.ctx.nodeEaIdMap.get(t);
        if (sEaId && tEaId) {
          const dstPropId = `EAID_dst_${XmiUtils.generateGuid().substring(0, 8)}`;
          const srcPropId = `EAID_src_${XmiUtils.generateGuid().substring(0, 8)}`;
          const sMult = mainConn.sourceMultiplicity || '';
          const tMult = mainConn.targetMultiplicity || '';

          xml += `\t\t\t\t<memberEnd xmi:idref="${dstPropId}"/>\n`;
          xml += `\t\t\t\t<ownedEnd xmi:type="uml:Property" xmi:id="${dstPropId}" visibility="public" association="${eaId}" aggregation="none">\n`;
          xml += `\t\t\t\t\t<type xmi:idref="${tEaId}"/>\n`;
          if (tMult) xml += XmiUtils.buildMultiplicityXml(tMult);
          xml += `\t\t\t\t</ownedEnd>\n`;

          xml += `\t\t\t\t<memberEnd xmi:idref="${srcPropId}"/>\n`;
          xml += `\t\t\t\t<ownedEnd xmi:type="uml:Property" xmi:id="${srcPropId}" visibility="public" association="${eaId}" aggregation="none">\n`;
          xml += `\t\t\t\t\t<type xmi:idref="${sEaId}"/>\n`;
          if (sMult) xml += XmiUtils.buildMultiplicityXml(sMult);
          xml += `\t\t\t\t</ownedEnd>\n`;
        }
      }
    }

    xml += `\t\t\t</packagedElement>\n`;
    return xml;
  }

  private buildAssociationPackagedElements(): string {
    const isComm =
      this.ctx.diagram.diagramType === 'communication' ||
      this.ctx.diagram.diagramType === 'collaboration';

    let xml = '';

    for (const conn of this.ctx.validConnections) {
      const isAssocConnector = this.ctx.mainConnToAssocNode.has(conn.id);
      const isExtendOrInclude =
        conn.type === 'extend' ||
        conn.type === 'include' ||
        conn.name?.toLowerCase().includes('extend') ||
        conn.name?.toLowerCase().includes('include');

      if (conn.type === 'generalization' || isExtendOrInclude || isAssocConnector) continue;

      const connEaId = this.ctx.connEaIdMap.get(conn.id)!;
      const sourceId = conn.sourceNodeId || conn.sourceId?.replace(/_(top|bottom|left|right)$/, '');
      const targetId = conn.targetNodeId || conn.targetId?.replace(/_(top|bottom|left|right)$/, '');
      const sourceEaId = this.ctx.nodeEaIdMap.get(sourceId)!;
      const targetEaId = this.ctx.nodeEaIdMap.get(targetId)!;

      const isDep = XmiUtils.isDependencyLike(conn.type);

      const sourceNode = this.ctx.visibleNodes.find((n) => n.id === sourceId);
      const isSourcePkg = sourceNode ? this.ctx.isPackage(sourceNode) : false;

      // Si es dependencia que sale de un paquete, ya se emitió dentro de <packagedElement xmi:type="uml:Package">
      if (isDep && isSourcePkg) continue;

      if (isDep) {
        const stereo = XmiUtils.resolveDependencyStereotype(conn);
        if (stereo) {
          this.ctx.profileApplications.push({
            eaId: connEaId,
            stereotype: stereo,
            baseType: 'base_Dependency',
            prefix: 'EAUML',
          });
        }
        const labelName = conn.name || (stereo ? `«${stereo}»` : '');
        const depName = labelName ? ` name="${XmiUtils.escapeXml(labelName)}"` : '';
        xml += `\t\t\t<packagedElement xmi:type="uml:Dependency" xmi:id="${connEaId}"${depName} visibility="public" supplier="${targetEaId}" client="${sourceEaId}"/>\n`;
        continue;
      }

      if (conn.type === 'assembly') {
        const connGuid = connEaId.replace('EAID_', '');
        xml += `\t\t\t<packagedElement xmi:type="uml:Connector" xmi:id="${connEaId}" visibility="public" kind="assembly">\n`;
        xml += `\t\t\t\t<end xmi:type="uml:ConnectorEnd" xmi:id="EAID_SC_${connGuid}" role="${sourceEaId}"/>\n`;
        xml += `\t\t\t\t<end xmi:type="uml:ConnectorEnd" xmi:id="EAID_DT_${connGuid}" role="${targetEaId}"/>\n`;
        xml += `\t\t\t</packagedElement>\n`;
        continue;
      }

      if (isComm) {
        const connGuid = connEaId.replace('EAID_', '');
        xml += `\t\t\t<ownedConnector xmi:type="uml:Connector" xmi:id="${connEaId}" visibility="public">\n`;
        xml += `\t\t\t\t<end xmi:type="uml:ConnectorEnd" xmi:id="EAID_SC_${connGuid}" role="${sourceEaId}"/>\n`;
        xml += `\t\t\t\t<end xmi:type="uml:ConnectorEnd" xmi:id="EAID_DT_${connGuid}" role="${targetEaId}"/>\n`;
        xml += `\t\t\t</ownedConnector>\n`;
        continue;
      }

      const targetNode = this.ctx.visibleNodes.find((n) => n.id === targetId);
      const isAnyActorOrUseCase =
        sourceNode?.nodeType === 'actor' ||
        targetNode?.nodeType === 'actor' ||
        sourceNode?.nodeType === 'use_case' ||
        targetNode?.nodeType === 'use_case' ||
        sourceNode?.id?.startsWith('actor_') ||
        targetNode?.id?.startsWith('actor_') ||
        sourceNode?.id?.startsWith('use_case_') ||
        targetNode?.id?.startsWith('use_case_') ||
        sourceNode?.id?.startsWith('uc_') ||
        targetNode?.id?.startsWith('uc_');

      const aggregationType = isAnyActorOrUseCase
        ? 'none'
        : conn.type === 'composition'
          ? 'composite'
          : conn.type === 'aggregation'
            ? 'shared'
            : 'none';

      const sMult = conn.sourceMultiplicity || '';
      const tMult = conn.targetMultiplicity || '';
      const connName = conn.name || '';

      const dstPropId = `EAID_dst_${XmiUtils.generateGuid().substring(0, 8)}`;
      const srcPropId = `EAID_src_${XmiUtils.generateGuid().substring(0, 8)}`;

      xml += `\t\t\t<packagedElement xmi:type="uml:Association" xmi:id="${connEaId}" name="${XmiUtils.escapeXml(connName)}" visibility="public">\n`;
      xml += `\t\t\t\t<memberEnd xmi:idref="${dstPropId}"/>\n`;
      xml += `\t\t\t\t<ownedEnd xmi:type="uml:Property" xmi:id="${dstPropId}" visibility="public" association="${connEaId}" aggregation="${aggregationType}">\n`;
      xml += `\t\t\t\t\t<type xmi:idref="${targetEaId}"/>\n`;
      if (tMult) xml += XmiUtils.buildMultiplicityXml(tMult);
      xml += `\t\t\t\t</ownedEnd>\n`;

      xml += `\t\t\t\t<memberEnd xmi:idref="${srcPropId}"/>\n`;
      xml += `\t\t\t\t<ownedEnd xmi:type="uml:Property" xmi:id="${srcPropId}" visibility="public" association="${connEaId}" aggregation="none">\n`;
      xml += `\t\t\t\t\t<type xmi:idref="${sourceEaId}"/>\n`;
      if (sMult) xml += XmiUtils.buildMultiplicityXml(sMult);
      xml += `\t\t\t\t</ownedEnd>\n`;
      xml += `\t\t\t</packagedElement>\n`;
    }

    return xml;
  }

  resolveStereotype(node: UmlNodeData): string {
    const rawType = (node.nodeType || '').toLowerCase().trim();
    if (rawType === 'actor' || rawType === 'use_case' || rawType === 'lifeline') {
      return '';
    }

    const isComm =
      this.ctx.diagram.diagramType === 'communication' ||
      this.ctx.diagram.diagramType === 'collaboration';
    const isAnalysis = this.ctx.diagram.diagramType === 'class_analysis';

    const rawStereo = (node.stereotype || '').toLowerCase().trim();

    if (rawType === 'boundary' || rawStereo === 'boundary' || rawStereo === 'ui') {
      return isComm ? 'boundary' : isAnalysis ? 'UI' : (rawStereo === 'ui' ? 'UI' : 'boundary');
    }
    if (rawType === 'control' || rawStereo === 'control' || rawStereo.includes('controller')) {
      return isComm ? 'control' : isAnalysis ? 'Controller.' : (rawStereo.includes('controller') ? 'Controller.' : 'control');
    }
    if (rawType === 'entity' || rawStereo === 'entity' || rawStereo.includes('entity')) {
      return isComm ? 'entity' : isAnalysis ? 'Entity.' : (rawStereo.includes('entity.') ? 'Entity.' : 'entity');
    }
    if (isComm) {
      return '';
    }
    const dt = (this.ctx.diagram.diagramType || '').toLowerCase().trim();
    if ((dt === 'class' || dt === 'logical') && rawType === 'class') {
      return '';
    }
    if (node.stereotype) {
      const clean = node.stereotype.trim();
      if (clean.toLowerCase() === 'class') {
        return '';
      }
      return clean;
    }
    return '';
  }
}
