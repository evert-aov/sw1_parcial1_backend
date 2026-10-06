import { Injectable } from '@nestjs/common';
import * as crypto from 'crypto';

export interface UmlAttributeData {
  name: string;
  type: string;
  visibility?: string;
  isPk?: boolean;
  isNullable?: boolean;
}

export interface UmlMethodData {
  name: string;
  returnType?: string;
  parameters?: string;
  visibility?: string;
}

export interface UmlNodeData {
  id: string;
  name: string;
  position: { x: number; y: number };
  width?: number;
  height?: number;
  nodeType?: string;
  stereotype?: string | null;
  color?: string | null;
  attributes?: UmlAttributeData[];
  methods?: UmlMethodData[];
  isAnchor?: boolean;
  assocMainConnId?: string;
}

export interface UmlConnectionData {
  id: string;
  sourceNodeId: string;
  targetNodeId: string;
  sourceId?: string;
  targetId?: string;
  type: string;
  name?: string;
  sourceMultiplicity?: string;
  targetMultiplicity?: string;
  lineStyle?: string;
  assocAnchorNodeId?: string;
}

export interface DiagramAstData {
  name: string;
  diagramType?: string;
  nodes: UmlNodeData[];
  connections: UmlConnectionData[];
  defaultLineStyle?: string;
}

@Injectable()
export class XmiExporterService {
  /**
   * Genera un XMI 2.1 completo estándar compatible con Enterprise Architect v17,
   * incluyendo empaquetado UML, extensiones completas de Enterprise Architect y
   * la sección gráfica de diagrama con coordenadas geométricas precisas.
   */
  exportToXmi(diagram: DiagramAstData): string {
    const pkgGuid = this.generateGuid();
    const diagramGuid = this.generateGuid();
    const packageName = diagram.name || 'Diagrama_Principal';
    const now = new Date().toISOString().replace('T', ' ').substring(0, 19);

    // Mapeo de IDs internos a IDs EA estables
    const nodeEaIdMap = new Map<string, string>();
    const nodeDuidMap = new Map<string, string>();
    const connEaIdMap = new Map<string, string>();

    // Mapeos de tablas intermedias (Association Classes)
    const assocNodeToMainConn = new Map<string, string>();
    const mainConnToAssocNode = new Map<string, string>();

    for (const node of diagram.nodes || []) {
      if (!node.isAnchor && node.assocMainConnId) {
        assocNodeToMainConn.set(node.id, node.assocMainConnId);
        mainConnToAssocNode.set(node.assocMainConnId, node.id);
      }
    }

    for (const conn of diagram.connections || []) {
      if (conn.assocAnchorNodeId) {
        const anchorId = conn.assocAnchorNodeId;
        const dashed = (diagram.connections || []).find(
          c => c.type === 'association_class' &&
          (c.sourceNodeId === anchorId || c.targetNodeId === anchorId ||
           c.sourceId?.startsWith(anchorId) || c.targetId?.startsWith(anchorId)),
        );
        if (dashed) {
          const s = dashed.sourceNodeId || dashed.sourceId?.replace(/_(top|bottom|left|right)$/, '');
          const t = dashed.targetNodeId || dashed.targetId?.replace(/_(top|bottom|left|right)$/, '');
          const intermediateId = s === anchorId ? t : s;
          if (intermediateId) {
            assocNodeToMainConn.set(intermediateId, conn.id);
            mainConnToAssocNode.set(conn.id, intermediateId);
          }
        }
      }
    }

    for (const conn of diagram.connections || []) {
      if (conn.type === 'association_class') {
        const s = conn.sourceNodeId || conn.sourceId?.replace(/_(top|bottom|left|right)$/, '');
        const t = conn.targetNodeId || conn.targetId?.replace(/_(top|bottom|left|right)$/, '');
        const sNode = (diagram.nodes || []).find(n => n.id === s);
        const tNode = (diagram.nodes || []).find(n => n.id === t);
        const anchor = sNode?.isAnchor ? sNode : (tNode?.isAnchor ? tNode : null);
        const assoc = !sNode?.isAnchor ? sNode : (!tNode?.isAnchor ? tNode : null);
        if (anchor && assoc && !assocNodeToMainConn.has(assoc.id)) {
          const mainC = (diagram.connections || []).find(c => c.assocAnchorNodeId === anchor.id);
          if (mainC) {
            assocNodeToMainConn.set(assoc.id, mainC.id);
            mainConnToAssocNode.set(mainC.id, assoc.id);
          }
        }
      }
    }

    for (const node of diagram.nodes || []) {
      if (node.assocMainConnId && !assocNodeToMainConn.has(node.id)) {
        assocNodeToMainConn.set(node.id, node.assocMainConnId);
        mainConnToAssocNode.set(node.assocMainConnId, node.id);
      }
    }

    // Filtrar nodos ancla internos de UI si no son relevantes para el modelo CASE
    const visibleNodes = (diagram.nodes || []).filter(n => !n.isAnchor);
    const nodeLocalIdMap = new Map<string, number>();

    let localIdSeq = 1370;
    for (const node of visibleNodes) {
      const eaId = `EAID_${this.generateGuid()}`;
      const duid = this.generateDuid(node.id);
      nodeEaIdMap.set(node.id, eaId);
      nodeDuidMap.set(node.id, duid);
      nodeLocalIdMap.set(node.id, localIdSeq++);
    }

    // Identificar conexiones válidas (las líneas «link» discontinuas son metadatos de AssociationClass en EA)
    const validConnections = (diagram.connections || []).filter(c => {
      if (c.type === 'association_class') return false;
      const s = c.sourceNodeId || c.sourceId?.replace(/_(top|bottom|left|right)$/, '');
      const t = c.targetNodeId || c.targetId?.replace(/_(top|bottom|left|right)$/, '');
      return nodeEaIdMap.has(s) && nodeEaIdMap.has(t);
    });

    for (const conn of validConnections) {
      const connEaId = `EAID_${this.generateGuid()}`;
      connEaIdMap.set(conn.id, connEaId);
    }

    // 1. CONSTRUIR ELEMENTOS UML DEL MODELO
    let umlPackagedElements = '';
    let eaElementsXml = '';
    let eaConnectorsXml = '';
    let eaDiagramElementsXml = '';

    // Elemento de paquete en EA extension
    eaElementsXml += `\t\t\t<element xmi:idref="EAPK_${pkgGuid}" xmi:type="uml:Package" name="${this.escapeXml(packageName)}" scope="public">\n`;
    eaElementsXml += `\t\t\t\t<model package2="EAID_${pkgGuid}" package="EAPK_${pkgGuid}" tpos="1" ea_localid="1" ea_eleType="package"/>\n`;
    eaElementsXml += `\t\t\t\t<properties isSpecification="false" sType="Package" nType="0" scope="public"/>\n`;
    eaElementsXml += `\t\t\t\t<project author="UML Studio" version="1.0" phase="1.0" created="${now}" modified="${now}" complexity="1" status="Proposed"/>\n`;
    eaElementsXml += `\t\t\t\t<code gentype="&lt;none&gt;"/>\n`;
    eaElementsXml += `\t\t\t\t<style appearance="BackColor=-1;BorderColor=-1;BorderWidth=-1;FontColor=-1;VSwimLanes=1;HSwimLanes=1;BorderStyle=0;"/>\n`;
    eaElementsXml += `\t\t\t\t<tags/>\n`;
    eaElementsXml += `\t\t\t\t<xrefs/>\n`;
    eaElementsXml += `\t\t\t\t<extendedProperties tagged="0" package_name="Model"/>\n`;
    eaElementsXml += `\t\t\t\t<packageproperties version="1.0" tpos="1"/>\n`;
    eaElementsXml += `\t\t\t\t<paths/>\n`;
    eaElementsXml += `\t\t\t\t<times created="${now}" modified="${now}" lastloaddate="${now}" lastsavedate="${now}"/>\n`;
    eaElementsXml += `\t\t\t\t<flags iscontrolled="0" isprotected="0" batchsave="0" batchload="0" usedtd="0" logxml="0" packageFlags="VICON=3;"/>\n`;
    eaElementsXml += `\t\t\t</element>\n`;

    // Procesar cada elemento (clase o actor)
    let seqno = 1;
    const profileApplications: { eaId: string; stereotype: string }[] = [];

    for (const node of visibleNodes) {
      const eaId = nodeEaIdMap.get(node.id)!;
      const duid = nodeDuidMap.get(node.id)!;
      const isActor = node.nodeType === 'actor' || (!node.nodeType && node.id?.startsWith('actor_'));

      if (isActor) {
        // A) PackagedElement Actor en <uml:Model>
        umlPackagedElements += `\t\t\t<packagedElement xmi:type="uml:Actor" xmi:id="${eaId}" name="${this.escapeXml(node.name)}" visibility="public"/>\n`;

        // Elemento Actor en EA Extension
        const localId = nodeLocalIdMap.get(node.id) || seqno;
        const actorConns = validConnections.filter(c => {
          const s = c.sourceNodeId || c.sourceId?.replace(/_(top|bottom|left|right)$/, '');
          const t = c.targetNodeId || c.targetId?.replace(/_(top|bottom|left|right)$/, '');
          return s === node.id || t === node.id;
        });

        let actorLinksXml = '';
        if (actorConns.length > 0) {
          actorLinksXml = `\t\t\t\t<links>\n`;
          for (const cc of actorConns) {
            const cId = connEaIdMap.get(cc.id)!;
            const s = cc.sourceNodeId || cc.sourceId?.replace(/_(top|bottom|left|right)$/, '');
            const t = cc.targetNodeId || cc.targetId?.replace(/_(top|bottom|left|right)$/, '');
            const sEaId = nodeEaIdMap.get(s)!;
            const tEaId = nodeEaIdMap.get(t)!;
            const relName = cc.type === 'generalization' ? 'Generalization' : 'Association';
            actorLinksXml += `\t\t\t\t\t<${relName} xmi:id="${cId}" start="${sEaId}" end="${tEaId}"/>\n`;
          }
          actorLinksXml += `\t\t\t\t</links>\n`;
        }

        eaElementsXml += `\t\t\t<element xmi:idref="${eaId}" xmi:type="uml:Actor" name="${this.escapeXml(node.name)}" scope="public">\n`;
        eaElementsXml += `\t\t\t\t<model package="EAPK_${pkgGuid}" tpos="0" ea_localid="${localId}" ea_eleType="element"/>\n`;
        eaElementsXml += `\t\t\t\t<properties isSpecification="false" sType="Actor" nType="0" scope="public" isRoot="false" isLeaf="false" isAbstract="false"/>\n`;
        eaElementsXml += `\t\t\t\t<project author="UML Studio" version="1.0" phase="1.0" created="${now}" modified="${now}" complexity="1" status="Proposed"/>\n`;
        const eaActorColor = this.hexToEaColor(node.color || '#FEF2DD');
        const actorBcolStr = eaActorColor !== -1 ? `BCol=${eaActorColor};` : 'BCol=-1;';
        eaElementsXml += `\t\t\t\t<code gentype="&lt;none&gt;"/>\n`;
        eaElementsXml += `\t\t\t\t<style appearance="BackColor=${eaActorColor};BorderColor=-1;BorderWidth=-1;FontColor=-1;VSwimLanes=1;HSwimLanes=1;BorderStyle=0;"/>\n`;
        eaElementsXml += `\t\t\t\t<tags/>\n`;
        eaElementsXml += `\t\t\t\t<xrefs/>\n`;
        eaElementsXml += `\t\t\t\t<extendedProperties tagged="0" package_name="${this.escapeXml(packageName)}"/>\n`;
        if (actorLinksXml) {
          eaElementsXml += actorLinksXml;
        }
        eaElementsXml += `\t\t\t</element>\n`;

        // Coordenadas geométricas del actor
        const left = Math.max(20, Math.round(node.position?.x || 50));
        const top = Math.max(20, Math.round(node.position?.y || 50));
        const width = Math.max(30, Math.round(node.width || 65));
        const height = Math.max(50, Math.round(node.height || 95));
        const right = left + width;
        const bottom = top + height;

        eaDiagramElementsXml += `\t\t\t\t\t<element geometry="Left=${left};Top=${top};Right=${right};Bottom=${bottom};" subject="${eaId}" seqno="${seqno}" style="DUID=${duid};NSL=0;${actorBcolStr}BFol=-1;LCol=-1;LWth=-1;fontsz=0;bold=0;black=0;italic=0;ul=0;charset=0;pitch=0;"/>\n`;
        seqno++;
        continue;
      }

      // B) Nodos de clase o clase estereotipada
      const isAssocClass = assocNodeToMainConn.has(node.id);
      const pkgType = isAssocClass ? 'uml:AssociationClass' : 'uml:Class';

      // Resolución de estereotipo (BCE: boundary -> UI, control -> Controller., entity -> Entity.)
      let eaStereotype = '';
      const rawStereo = (node.stereotype || '').toLowerCase().trim();
      const rawType = (node.nodeType || '').toLowerCase().trim();

      if (rawType === 'boundary' || rawStereo === 'boundary' || rawStereo === 'ui') {
        eaStereotype = 'UI';
      } else if (rawType === 'control' || rawStereo === 'control' || rawStereo.includes('controller')) {
        eaStereotype = 'Controller.';
      } else if (rawType === 'entity' || rawStereo === 'entity' || rawStereo.includes('entity')) {
        eaStereotype = 'Entity.';
      } else if (node.stereotype) {
        eaStereotype = node.stereotype.trim();
      }

      if (eaStereotype) {
        profileApplications.push({ eaId, stereotype: eaStereotype });
      }

      // PackagedElement en <uml:Model>
      umlPackagedElements += `\t\t\t<packagedElement xmi:type="${pkgType}" xmi:id="${eaId}" name="${this.escapeXml(node.name)}" visibility="public">\n`;

      let eaAttributesXml = '';
      let eaOperationsXml = '';

      // Atributos
      if (node.attributes && node.attributes.length > 0) {
        for (let i = 0; i < node.attributes.length; i++) {
          const attr = node.attributes[i];
          const attrId = `EAID_${this.generateGuid()}`;
          const attrType = attr.type || 'String';
          const eaTypeRef = this.getEaTypeReference(attrType);

          umlPackagedElements += `\t\t\t\t<ownedAttribute xmi:type="uml:Property" xmi:id="${attrId}" name="${this.escapeXml(attr.name)}" visibility="${(attr.visibility || 'private').toLowerCase()}" isStatic="false" isReadOnly="false" isDerived="false" isOrdered="false" isUnique="${attr.isPk ? 'true' : 'false'}" isDerivedUnion="false">\n`;
          umlPackagedElements += `\t\t\t\t\t<lowerValue xmi:type="uml:LiteralInteger" xmi:id="EAID_LI_${this.generateGuid().substring(0, 8)}" value="1"/>\n`;
          umlPackagedElements += `\t\t\t\t\t<upperValue xmi:type="uml:LiteralInteger" xmi:id="EAID_UI_${this.generateGuid().substring(0, 8)}" value="1"/>\n`;
          umlPackagedElements += `\t\t\t\t\t<type xmi:idref="${eaTypeRef}"/>\n`;
          umlPackagedElements += `\t\t\t\t</ownedAttribute>\n`;

          eaAttributesXml += `\t\t\t\t\t<attribute xmi:idref="${attrId}" name="${this.escapeXml(attr.name)}" scope="${this.capitalize(attr.visibility || 'Private')}">\n`;
          eaAttributesXml += `\t\t\t\t\t\t<properties type="${this.escapeXml(attrType)}" derived="0" precision="0" collection="false" length="0" static="0" duplicates="0" changeability="changeable"/>\n`;
          eaAttributesXml += `\t\t\t\t\t\t<containment containment="Not Specified" position="${i}"/>\n`;
          eaAttributesXml += `\t\t\t\t\t\t<bounds lower="1" upper="1"/>\n`;
          eaAttributesXml += `\t\t\t\t\t</attribute>\n`;
        }
      }

      // Métodos / Operaciones
      if (node.methods && node.methods.length > 0) {
        for (let i = 0; i < node.methods.length; i++) {
          const method = node.methods[i];
          const opId = `EAID_${this.generateGuid()}`;
          const retType = method.returnType || 'void';
          const eaRetTypeRef = this.getEaTypeReference(retType);

          umlPackagedElements += `\t\t\t\t<ownedOperation xmi:id="${opId}" name="${this.escapeXml(method.name)}" visibility="${(method.visibility || 'public').toLowerCase()}" concurrency="sequential">\n`;
          umlPackagedElements += `\t\t\t\t\t<ownedParameter xmi:id="EAID_RET_${this.generateGuid().substring(0, 8)}" name="return" direction="return" type="${eaRetTypeRef}"/>\n`;

          // Parámetros
          if (method.parameters && method.parameters.trim().length > 0) {
            const rawParams = method.parameters.split(',');
            for (const paramStr of rawParams) {
              const parts = paramStr.split(':');
              const pName = parts[0]?.trim() || 'param';
              const pType = parts[1]?.trim() || 'String';
              umlPackagedElements += `\t\t\t\t\t<ownedParameter xmi:id="EAID_P_${this.generateGuid().substring(0, 8)}" name="${this.escapeXml(pName)}" type="${this.getEaTypeReference(pType)}"/>\n`;
            }
          }
          umlPackagedElements += `\t\t\t\t</ownedOperation>\n`;

          eaOperationsXml += `\t\t\t\t\t<operation xmi:idref="${opId}" name="${this.escapeXml(method.name)}" scope="${this.capitalize(method.visibility || 'Public')}">\n`;
          eaOperationsXml += `\t\t\t\t\t\t<properties position="${i}"/>\n`;
          eaOperationsXml += `\t\t\t\t\t\t<type type="${this.escapeXml(retType)}" const="false" static="false" isAbstract="false" concurrency="Sequential" pure="0"/>\n`;
          eaOperationsXml += `\t\t\t\t\t</operation>\n`;
        }
      }

      // Generalizaciones salientes (Herencia)
      const outGeneralizations = validConnections.filter(c => {
        const s = c.sourceNodeId || c.sourceId?.replace(/_(top|bottom|left|right)$/, '');
        return s === node.id && c.type === 'generalization';
      });

      for (const gen of outGeneralizations) {
        const targetId = gen.targetNodeId || gen.targetId?.replace(/_(top|bottom|left|right)$/, '');
        const targetEaId = nodeEaIdMap.get(targetId);
        if (targetEaId) {
          umlPackagedElements += `\t\t\t\t<generalization xmi:type="uml:Generalization" xmi:id="EAID_GEN_${this.generateGuid().substring(0, 8)}" general="${targetEaId}"/>\n`;
        }
      }

      // Si es AssociationClass, incluir extremos asociados a las dos clases principales en packagedElement
      if (isAssocClass) {
        const mainConnId = assocNodeToMainConn.get(node.id)!;
        const mainConn = (diagram.connections || []).find(c => c.id === mainConnId);
        if (mainConn) {
          const s = mainConn.sourceNodeId || mainConn.sourceId?.replace(/_(top|bottom|left|right)$/, '');
          const t = mainConn.targetNodeId || mainConn.targetId?.replace(/_(top|bottom|left|right)$/, '');
          const sEaId = nodeEaIdMap.get(s);
          const tEaId = nodeEaIdMap.get(t);
          if (sEaId && tEaId) {
            const dstPropId = `EAID_dst_${this.generateGuid().substring(0, 8)}`;
            const srcPropId = `EAID_src_${this.generateGuid().substring(0, 8)}`;
            const sMult = mainConn.sourceMultiplicity || '';
            const tMult = mainConn.targetMultiplicity || '';

            umlPackagedElements += `\t\t\t\t<memberEnd xmi:idref="${dstPropId}"/>\n`;
            umlPackagedElements += `\t\t\t\t<ownedEnd xmi:type="uml:Property" xmi:id="${dstPropId}" visibility="public" association="${eaId}" aggregation="none">\n`;
            umlPackagedElements += `\t\t\t\t\t<type xmi:idref="${tEaId}"/>\n`;
            if (tMult) umlPackagedElements += this.buildMultiplicityXml(tMult);
            umlPackagedElements += `\t\t\t\t</ownedEnd>\n`;

            umlPackagedElements += `\t\t\t\t<memberEnd xmi:idref="${srcPropId}"/>\n`;
            umlPackagedElements += `\t\t\t\t<ownedEnd xmi:type="uml:Property" xmi:id="${srcPropId}" visibility="public" association="${eaId}" aggregation="none">\n`;
            umlPackagedElements += `\t\t\t\t\t<type xmi:idref="${sEaId}"/>\n`;
            if (sMult) umlPackagedElements += this.buildMultiplicityXml(sMult);
            umlPackagedElements += `\t\t\t\t</ownedEnd>\n`;
          }
        }
      }

      umlPackagedElements += `\t\t\t</packagedElement>\n`;

      // Elemento en EA Extension
      const nType = isAssocClass ? '17' : '0';
      const mainConnId = isAssocClass ? assocNodeToMainConn.get(node.id) : null;
      const mainConnEaId = mainConnId ? connEaIdMap.get(mainConnId) : null;
      const conIdAttr = (isAssocClass && mainConnEaId) ? ` conID="${mainConnEaId}"` : '';
      const localId = nodeLocalIdMap.get(node.id) || seqno;
      const stereoAttr = eaStereotype ? ` stereotype="${this.escapeXml(eaStereotype)}"` : '';

      eaElementsXml += `\t\t\t<element xmi:idref="${eaId}" xmi:type="uml:Class" name="${this.escapeXml(node.name)}" scope="public">\n`;
      eaElementsXml += `\t\t\t\t<model package="EAPK_${pkgGuid}" tpos="0" ea_localid="${localId}" ea_eleType="element"/>\n`;
      eaElementsXml += `\t\t\t\t<properties isSpecification="false" sType="Class" nType="${nType}" scope="public"${stereoAttr} isRoot="false" isLeaf="false" isAbstract="false" isActive="false"/>\n`;
      eaElementsXml += `\t\t\t\t<project author="UML Studio" version="1.0" phase="1.0" created="${now}" modified="${now}" complexity="1" status="Proposed"/>\n`;
      const defaultClassColor = (rawType === 'boundary' || rawStereo === 'ui' || rawType === 'control' || rawStereo === 'controller.' || rawType === 'entity' || rawStereo === 'entity.') ? '#DDF4F5' : '#FDFAF3';
      const eaClassColor = this.hexToEaColor(node.color || defaultClassColor);
      const classBcolStr = eaClassColor !== -1 ? `BCol=${eaClassColor};` : 'BCol=-1;';
      eaElementsXml += `\t\t\t\t<code product_name="Java" gentype="Java"/>\n`;
      eaElementsXml += `\t\t\t\t<style appearance="BackColor=${eaClassColor};BorderColor=-1;BorderWidth=-1;FontColor=-1;VSwimLanes=1;HSwimLanes=1;BorderStyle=0;"/>\n`;
      eaElementsXml += `\t\t\t\t<tags/>\n`;
      eaElementsXml += `\t\t\t\t<xrefs/>\n`;
      eaElementsXml += `\t\t\t\t<extendedProperties tagged="0" package_name="${this.escapeXml(packageName)}"${conIdAttr}/>\n`;

      if (eaAttributesXml) {
        eaElementsXml += `\t\t\t\t<attributes>\n${eaAttributesXml}\t\t\t\t</attributes>\n`;
      }
      if (eaOperationsXml) {
        eaElementsXml += `\t\t\t\t<operations>\n${eaOperationsXml}\t\t\t\t</operations>\n`;
      }

      // Links (relaciones entrantes o salientes de esta clase)
      // OJO: En EA, la clase asociativa NO lleva <links>. Las clases participantes llevan el link Association.
      if (!isAssocClass) {
        const classConns = validConnections.filter(c => {
          const s = c.sourceNodeId || c.sourceId?.replace(/_(top|bottom|left|right)$/, '');
          const t = c.targetNodeId || c.targetId?.replace(/_(top|bottom|left|right)$/, '');
          return s === node.id || t === node.id;
        });

        if (classConns.length > 0) {
          eaElementsXml += `\t\t\t\t<links>\n`;
          for (const cc of classConns) {
            const cId = connEaIdMap.get(cc.id)!;
            const s = cc.sourceNodeId || cc.sourceId?.replace(/_(top|bottom|left|right)$/, '');
            const t = cc.targetNodeId || cc.targetId?.replace(/_(top|bottom|left|right)$/, '');
            const sEaId = nodeEaIdMap.get(s)!;
            const tEaId = nodeEaIdMap.get(t)!;
            const relName = cc.type === 'generalization' ? 'Generalization' : 'Association';
            eaElementsXml += `\t\t\t\t\t<${relName} xmi:id="${cId}" start="${sEaId}" end="${tEaId}"/>\n`;
          }
          eaElementsXml += `\t\t\t\t</links>\n`;
        }
      }

      eaElementsXml += `\t\t\t</element>\n`;

      // Elemento en <diagram><elements> (Coordenadas y dimensiones de la caja)
      const left = Math.max(20, Math.round(node.position?.x || 50));
      const top = Math.max(20, Math.round(node.position?.y || 50));
      const width = Math.max(160, Math.round(node.width || 220));
      const height = Math.max(80, Math.round(node.height || this.estimateNodeHeight(node)));
      const right = left + width;
      const bottom = top + height;

      eaDiagramElementsXml += `\t\t\t\t\t<element geometry="Left=${left};Top=${top};Right=${right};Bottom=${bottom};" subject="${eaId}" seqno="${seqno}" style="DUID=${duid};${classBcolStr}"/>\n`;
      seqno++;
    }

    // Procesar Conexiones y Asociaciones
    for (const conn of validConnections) {
      const connEaId = connEaIdMap.get(conn.id)!;
      const sourceId = conn.sourceNodeId || conn.sourceId?.replace(/_(top|bottom|left|right)$/, '');
      const targetId = conn.targetNodeId || conn.targetId?.replace(/_(top|bottom|left|right)$/, '');
      const sourceEaId = nodeEaIdMap.get(sourceId)!;
      const targetEaId = nodeEaIdMap.get(targetId)!;
      const sourceDuid = nodeDuidMap.get(sourceId)!;
      const targetDuid = nodeDuidMap.get(targetId)!;
      const sourceLocalId = nodeLocalIdMap.get(sourceId) || 1001;
      const targetLocalId = nodeLocalIdMap.get(targetId) || 1002;

      const sourceNode = visibleNodes.find(n => n.id === sourceId);
      const targetNode = visibleNodes.find(n => n.id === targetId);
      const sName = sourceNode?.name || 'ClassSource';
      const tName = targetNode?.name || 'ClassTarget';

      const sMult = conn.sourceMultiplicity || '';
      const tMult = conn.targetMultiplicity || '';
      const connName = conn.name || '';

      const isAssocConnector = mainConnToAssocNode.has(conn.id);
      const assocNodeId = isAssocConnector ? mainConnToAssocNode.get(conn.id) : null;
      const assocNodeEaId = assocNodeId ? nodeEaIdMap.get(assocNodeId) : null;
      const assocLocalId = assocNodeId ? nodeLocalIdMap.get(assocNodeId) : null;

      let eaRelType = this.mapToEaRelationshipType(conn.type);
      const isAnyActor = sourceNode?.nodeType === 'actor' || targetNode?.nodeType === 'actor' ||
                         sourceNode?.id?.startsWith('actor_') || targetNode?.id?.startsWith('actor_');
      const aggregationType = isAnyActor ? 'none' : (conn.type === 'composition' ? 'composite' : conn.type === 'aggregation' ? 'shared' : 'none');

      // 1. PackagedElement de Asociación en <uml:Model> (para associations, aggregations, compositions)
      if (conn.type !== 'generalization' && !isAssocConnector) {
        const dstPropId = `EAID_dst_${this.generateGuid().substring(0, 8)}`;
        const srcPropId = `EAID_src_${this.generateGuid().substring(0, 8)}`;

        umlPackagedElements += `\t\t\t<packagedElement xmi:type="uml:Association" xmi:id="${connEaId}" name="${this.escapeXml(connName)}" visibility="public">\n`;
        umlPackagedElements += `\t\t\t\t<memberEnd xmi:idref="${dstPropId}"/>\n`;
        umlPackagedElements += `\t\t\t\t<ownedEnd xmi:type="uml:Property" xmi:id="${dstPropId}" visibility="public" association="${connEaId}" aggregation="${aggregationType}">\n`;
        umlPackagedElements += `\t\t\t\t\t<type xmi:idref="${targetEaId}"/>\n`;
        if (tMult) {
          umlPackagedElements += this.buildMultiplicityXml(tMult);
        }
        umlPackagedElements += `\t\t\t\t</ownedEnd>\n`;

        umlPackagedElements += `\t\t\t\t<memberEnd xmi:idref="${srcPropId}"/>\n`;
        umlPackagedElements += `\t\t\t\t<ownedEnd xmi:type="uml:Property" xmi:id="${srcPropId}" visibility="public" association="${connEaId}" aggregation="none">\n`;
        umlPackagedElements += `\t\t\t\t\t<type xmi:idref="${sourceEaId}"/>\n`;
        if (sMult) {
          umlPackagedElements += this.buildMultiplicityXml(sMult);
        }
        umlPackagedElements += `\t\t\t\t</ownedEnd>\n`;
        umlPackagedElements += `\t\t\t</packagedElement>\n`;
      }

      const { linemode } = this.mapLineStyleToEaMode(conn.lineStyle || diagram.defaultLineStyle);

      let subtypeAttr = '';
      let extendedProps = '';
      let labelsXml = '';

      if (isAssocConnector && assocNodeEaId) {
        eaRelType = 'Association';
        subtypeAttr = ' subtype="Class"';
        const pData = assocLocalId ? ` privatedata1="${assocLocalId}"` : '';
        extendedProps = `\t\t\t\t<extendedProperties virtualInheritance="0" associationclass="${assocNodeEaId}"${pData}/>\n`;
        labelsXml = `\t\t\t\t<labels/>\n`;
      } else {
        const labelsAttrs = [
          sMult ? `lb="${this.escapeXml(sMult)}"` : '',
          tMult ? `rb="${this.escapeXml(tMult)}"` : '',
          connName ? `mb="${this.escapeXml(connName)}"` : '',
        ].filter(Boolean).join(' ');
        labelsXml = `\t\t\t\t<labels ${labelsAttrs}/>\n`;
      }

      const sModelType = (sourceNode?.nodeType === 'actor' || sourceNode?.id?.startsWith('actor_')) ? 'Actor' : 'Class';
      const tModelType = (targetNode?.nodeType === 'actor' || targetNode?.id?.startsWith('actor_')) ? 'Actor' : 'Class';

      // 2. Conector en <xmi:Extension><connectors>
      eaConnectorsXml += `\t\t\t<connector xmi:idref="${connEaId}">\n`;
      eaConnectorsXml += `\t\t\t\t<source xmi:idref="${sourceEaId}">\n`;
      eaConnectorsXml += `\t\t\t\t\t<model ea_localid="${sourceLocalId}" type="${sModelType}" name="${this.escapeXml(sName)}"/>\n`;
      eaConnectorsXml += `\t\t\t\t\t<role visibility="Public" targetScope="instance"/>\n`;
      eaConnectorsXml += `\t\t\t\t\t<type ${sMult ? `multiplicity="${this.escapeXml(sMult)}"` : ''} aggregation="${aggregationType}" containment="Unspecified"/>\n`;
      eaConnectorsXml += `\t\t\t\t</source>\n`;
      eaConnectorsXml += `\t\t\t\t<target xmi:idref="${targetEaId}">\n`;
      eaConnectorsXml += `\t\t\t\t\t<model ea_localid="${targetLocalId}" type="${tModelType}" name="${this.escapeXml(tName)}"/>\n`;
      eaConnectorsXml += `\t\t\t\t\t<role visibility="Public" targetScope="instance"/>\n`;
      eaConnectorsXml += `\t\t\t\t\t<type ${tMult ? `multiplicity="${this.escapeXml(tMult)}"` : ''} aggregation="none" containment="Unspecified"/>\n`;
      eaConnectorsXml += `\t\t\t\t</target>\n`;
      eaConnectorsXml += `\t\t\t\t<properties ea_type="${eaRelType}"${subtypeAttr} direction="Unspecified"/>\n`;
      if (extendedProps) {
        eaConnectorsXml += extendedProps;
      }
      eaConnectorsXml += `\t\t\t\t<appearance linemode="${linemode}" linecolor="-1" linewidth="0" seqno="0" headStyle="0" lineStyle="0"/>\n`;
      eaConnectorsXml += labelsXml;
      eaConnectorsXml += `\t\t\t</connector>\n`;

      // 3. Conexión en <diagram><elements>
      eaDiagramElementsXml += `\t\t\t\t\t<element geometry="SX=0;SY=0;EX=0;EY=0;EDGE=2;$LLB=;LLT=;LMT=;LMB=;LRT=;LRB=;IRHS=;ILHS=;Path=;" subject="${connEaId}" style="Mode=${linemode};EOID=${targetDuid};SOID=${sourceDuid};Color=-1;LWidth=0;Hidden=0;"/>\n`;
    }

    // 4. ENSAMBLAR ARCHIVO XML XMI 2.1 COMPLETO
    const hasCustomProfiles = profileApplications.length > 0;
    const customNs = hasCustomProfiles ? ' xmlns:thecustomprofile="http://www.sparxsystems.com/profiles/thecustomprofile/1.0"' : '';

    let xml = `<?xml version="1.0" encoding="windows-1252"?>\n`;
    xml += `<xmi:XMI xmlns:xmi="http://schema.omg.org/spec/XMI/2.1" xmi:version="2.1" xmlns:uml="http://schema.omg.org/spec/UML/2.1"${customNs}>\n`;
    xml += `\t<xmi:Documentation exporter="Enterprise Architect" exporterVersion="6.5" exporterID="1716"/>\n`;
    xml += `\t<uml:Model xmi:type="uml:Model" name="EA_Model" visibility="public">\n`;
    xml += `\t\t<packagedElement xmi:type="uml:Package" xmi:id="EAPK_${pkgGuid}" name="${this.escapeXml(packageName)}" visibility="public">\n`;
    xml += umlPackagedElements;
    xml += `\t\t</packagedElement>\n`;

    if (hasCustomProfiles) {
      for (const app of profileApplications) {
        xml += `\t\t<thecustomprofile:${app.stereotype} base_Class="${app.eaId}"/>\n`;
      }
    }

    xml += `\t</uml:Model>\n`;

    xml += `\t<xmi:Extension extender="Enterprise Architect" extenderID="6.5">\n`;
    xml += `\t\t<elements>\n`;
    xml += eaElementsXml;
    xml += `\t\t</elements>\n`;

    xml += `\t\t<connectors>\n`;
    xml += eaConnectorsXml;
    xml += `\t\t</connectors>\n`;

    xml += `\t\t<primitivetypes>\n`;
    xml += `\t\t\t<packagedElement xmi:type="uml:Package" xmi:id="EAPrimitiveTypesPackage" name="EA_PrimitiveTypes_Package" visibility="public">\n`;
    xml += `\t\t\t\t<packagedElement xmi:type="uml:Package" xmi:id="EAJavaTypesPackage" name="EA_Java_Types_Package" visibility="public">\n`;
    xml += `\t\t\t\t\t<packagedElement xmi:type="uml:PrimitiveType" xmi:id="EAJava_uuid" name="uuid" visibility="public"/>\n`;
    xml += `\t\t\t\t\t<packagedElement xmi:type="uml:PrimitiveType" xmi:id="EAJava_String" name="String" visibility="public"/>\n`;
    xml += `\t\t\t\t\t<packagedElement xmi:type="uml:PrimitiveType" xmi:id="EAJava_int" name="int" visibility="public"/>\n`;
    xml += `\t\t\t\t\t<packagedElement xmi:type="uml:PrimitiveType" xmi:id="EAJava_long" name="long" visibility="public"/>\n`;
    xml += `\t\t\t\t\t<packagedElement xmi:type="uml:PrimitiveType" xmi:id="EAJava_boolean" name="boolean" visibility="public"/>\n`;
    xml += `\t\t\t\t\t<packagedElement xmi:type="uml:PrimitiveType" xmi:id="EAJava_double" name="double" visibility="public"/>\n`;
    xml += `\t\t\t\t\t<packagedElement xmi:type="uml:PrimitiveType" xmi:id="EAJava_float" name="float" visibility="public"/>\n`;
    xml += `\t\t\t\t\t<packagedElement xmi:type="uml:PrimitiveType" xmi:id="EAJava_Date" name="Date" visibility="public"/>\n`;
    xml += `\t\t\t\t\t<packagedElement xmi:type="uml:PrimitiveType" xmi:id="EAJava_void" name="void" visibility="public"/>\n`;
    xml += `\t\t\t\t</packagedElement>\n`;
    xml += `\t\t\t</packagedElement>\n`;
    xml += `\t\t</primitivetypes>\n`;

    if (hasCustomProfiles) {
      xml += `\t\t<profiles>\n`;
      xml += `\t\t\t<uml:Profile xmlns:uml="http://schema.omg.org/spec/UML/2.1/" xmlns:xmi="http://schema.omg.org/spec/XMI/2.1" xmi:version="2.1" xmi:id="thecustomprofile" nsPrefix="thecustomprofile" name="thecustomprofile" metamodelReference="mmref01">\n`;
      xml += `\t\t\t\t<ownedComment xmi:type="uml:Comment" xmi:id="comment01" annotatedElement="thecustomprofile">\n`;
      xml += `\t\t\t\t\t<body> Version:1.0</body>\n`;
      xml += `\t\t\t\t</ownedComment>\n`;
      xml += `\t\t\t\t<packageImport xmi:id="mmref01">\n`;
      xml += `\t\t\t\t\t<importedPackage href="http://schema.omg.org/spec/UML/2.1/uml.xml#_0"/>\n`;
      xml += `\t\t\t\t</packageImport>\n`;

      const uniqueStereos = Array.from(new Set(profileApplications.map(p => p.stereotype)));
      for (const st of uniqueStereos) {
        xml += `\t\t\t\t<packagedElement xmi:type="uml:Stereotype" xmi:id="${st}" name="${st}">\n`;
        xml += `\t\t\t\t\t<ownedAttribute xmi:type="uml:Property" xmi:id="base_Class_${st}" name="base_Class" association="Class_${st}">\n`;
        xml += `\t\t\t\t\t\t<type href="http://schema.omg.org/spec/UML/2.1/uml.xml#Class"/>\n`;
        xml += `\t\t\t\t\t</ownedAttribute>\n`;
        xml += `\t\t\t\t</packagedElement>\n`;
        xml += `\t\t\t\t<packagedElement xmi:type="uml:Extension" xmi:id="Class_${st}" name="A_Class_${st}" memberEnd="extension_${st} base_Class_${st}">\n`;
        xml += `\t\t\t\t\t<ownedEnd xmi:type="uml:ExtensionEnd" xmi:id="extension_${st}" name="extension_${st}" type="${st}" isComposite="true" lower="0" upper="1" memberEnd="extension_${st} base_Class_${st}"/>\n`;
        xml += `\t\t\t\t</packagedElement>\n`;
      }
      xml += `\t\t\t</uml:Profile>\n`;
      xml += `\t\t</profiles>\n`;
    } else {
      xml += `\t\t<profiles/>\n`;
    }
    xml += `\t\t<diagrams>\n`;
    xml += `\t\t\t<diagram xmi:id="EAID_${diagramGuid}">\n`;
    xml += `\t\t\t\t<model package="EAPK_${pkgGuid}" localID="1" owner="EAPK_${pkgGuid}" tpos="0"/>\n`;
    xml += `\t\t\t\t<properties name="${this.escapeXml(packageName)}" type="Logical"/>\n`;
    xml += `\t\t\t\t<project author="UML Studio" version="1.0" created="${now}" modified="${now}"/>\n`;
    xml += `\t\t\t\t<style1 value="ShowPrivate=1;ShowProtected=1;ShowPublic=1;HideRelationships=0;Locked=0;Border=1;HighlightForeign=1;PackageContents=1;SequenceNotes=0;ScalePrintImage=0;PPgs.cx=1;PPgs.cy=1;DocSize.cx=826;DocSize.cy=1169;ShowDetails=0;Orientation=P;Zoom=100;ShowTags=0;OpParams=1;VisibleAttributeDetail=0;ShowOpRetType=1;ShowIcons=1;CollabNums=0;HideProps=0;ShowReqs=0;ShowCons=0;PaperSize=9;HideParents=0;UseAlias=0;HideAtts=0;HideOps=0;HideStereo=0;HideElemStereo=0;ShowTests=0;ShowMaint=0;ConnectorNotation=UML 2.1;ExplicitNavigability=0;ShowShape=1;AllDockable=0;AdvancedElementProps=1;AdvancedFeatureProps=1;AdvancedConnectorProps=1;m_bElementClassifier=1;SPT=1;ShowNotes=0;SuppressBrackets=0;SuppConnectorLabels=0;PrintPageHeadFoot=0;ShowAsList=0;"/>\n`;
    xml += `\t\t\t\t<style2 value="ExcludeRTF=0;DocAll=0;HideQuals=0;AttPkg=1;ShowTests=0;ShowMaint=0;SuppressFOC=1;MatrixActive=0;SwimlanesActive=1;KanbanActive=0;MatrixLineWidth=1;MatrixLineClr=0;MatrixLocked=0;TConnectorNotation=UML 2.1;TExplicitNavigability=0;AdvancedElementProps=1;AdvancedFeatureProps=1;AdvancedConnectorProps=1;m_bElementClassifier=1;SPT=1;MDGDgm=;STBLDgm=;ShowNotes=0;VisibleAttributeDetail=0;ShowOpRetType=1;SuppressBrackets=0;SuppConnectorLabels=0;PrintPageHeadFoot=0;ShowAsList=0;SuppressedCompartments=;Theme=:119;SaveTag=AD77BF90;"/>\n`;
    xml += `\t\t\t\t<swimlanes value="locked=false;orientation=0;width=0;inbar=false;names=false;color=-1;bold=false;fcol=0;tcol=-1;ofCol=-1;ufCol=-1;hl=0;ufh=0;hh=0;cls=0;bw=0;hli=0;bro=0;"/>\n`;
    xml += `\t\t\t\t<matrixitems value="locked=false;matrixactive=false;swimlanesactive=true;kanbanactive=false;width=1;clrLine=0;"/>\n`;
    xml += `\t\t\t\t<extendedProperties/>\n`;
    xml += `\t\t\t\t<elements>\n`;
    xml += eaDiagramElementsXml;
    xml += `\t\t\t\t</elements>\n`;
    xml += `\t\t\t</diagram>\n`;
    xml += `\t\t</diagrams>\n`;
    xml += `\t</xmi:Extension>\n`;
    xml += `</xmi:XMI>\n`;

    return xml;
  }

  private generateGuid(): string {
    const raw = crypto.randomUUID().replace(/-/g, '').toUpperCase();
    return `${raw.substring(0, 8)}_${raw.substring(8, 12)}_${raw.substring(12, 16)}_${raw.substring(16, 20)}_${raw.substring(20, 32)}`;
  }

  public mapLineStyleToEaMode(lineStyle?: string): { linemode: string; eaStyleName: string } {
    switch (lineStyle) {
      case 'straight':
        return { linemode: '1', eaStyleName: 'Direct' };
      case 'bezier':
        return { linemode: '4', eaStyleName: 'Bezier' };
      case 'adaptive-curve':
      case 'orthogonal-rounded':
        return { linemode: '10', eaStyleName: 'Orthogonal - Rounded' };
      case 'orthogonal-square':
        return { linemode: '9', eaStyleName: 'Orthogonal - Square' };
      case 'tree-vertical':
        return { linemode: '5', eaStyleName: 'Tree Style - Vertical' };
      case 'tree-horizontal':
        return { linemode: '6', eaStyleName: 'Tree Style - Horizontal' };
      case 'lateral-vertical':
        return { linemode: '7', eaStyleName: 'Lateral - Vertical' };
      case 'lateral-horizontal':
        return { linemode: '8', eaStyleName: 'Lateral - Horizontal' };
      case 'auto-routing':
        return { linemode: '2', eaStyleName: 'Auto Routing' };
      case 'custom':
      case 'segment':
      default:
        return { linemode: '3', eaStyleName: 'Custom Line' };
    }
  }

  private generateDuid(seed: string): string {
    const hash = crypto.createHash('md5').update(seed || crypto.randomUUID()).digest('hex');
    return hash.substring(0, 8).toUpperCase();
  }

  private mapToEaRelationshipType(type: string): string {
    switch (type) {
      case 'generalization':
        return 'Generalization';
      case 'realization':
        return 'Realisation';
      case 'composition':
      case 'aggregation':
      case 'association':
      case 'association_class':
        return 'Association';
      case 'dependency':
        return 'Dependency';
      default:
        return 'Association';
    }
  }

  private getEaTypeReference(typeName: string): string {
    const lower = (typeName || '').toLowerCase().trim();
    if (lower.includes('uuid')) return 'EAJava_uuid';
    if (lower.includes('string') || lower.includes('text') || lower.includes('char')) return 'EAJava_String';
    if (lower.includes('int') || lower.includes('short') || lower.includes('byte')) return 'EAJava_int';
    if (lower.includes('long')) return 'EAJava_long';
    if (lower.includes('bool')) return 'EAJava_boolean';
    if (lower.includes('double') || lower.includes('decimal') || lower.includes('numeric')) return 'EAJava_double';
    if (lower.includes('float')) return 'EAJava_float';
    if (lower.includes('date') || lower.includes('time')) return 'EAJava_Date';
    if (lower.includes('void')) return 'EAJava_void';
    return 'EAJava_String';
  }

  private buildMultiplicityXml(multiplicity: string): string {
    const mult = multiplicity.trim();
    let lower = '1';
    let upper = '1';

    if (mult === '*' || mult === '0..*' || mult === '0..n') {
      lower = '0';
      upper = '-1';
    } else if (mult === '1..*' || mult === '1..n') {
      lower = '1';
      upper = '-1';
    } else if (mult === '0..1') {
      lower = '0';
      upper = '1';
    } else if (mult.includes('..')) {
      const parts = mult.split('..');
      lower = parts[0]?.trim() || '1';
      upper = parts[1]?.trim() === '*' ? '-1' : parts[1]?.trim() || '1';
    }

    let out = `\t\t\t\t\t<lowerValue xmi:type="uml:${upper === '-1' ? 'LiteralUnlimitedNatural' : 'LiteralInteger'}" xmi:id="EAID_L_${this.generateGuid().substring(0, 8)}" value="${lower}"/>\n`;
    out += `\t\t\t\t\t<upperValue xmi:type="uml:${upper === '-1' ? 'LiteralUnlimitedNatural' : 'LiteralInteger'}" xmi:id="EAID_U_${this.generateGuid().substring(0, 8)}" value="${upper}"/>\n`;
    return out;
  }

  private estimateNodeHeight(node: UmlNodeData): number {
    const attrCount = node.attributes?.length || 0;
    const methodCount = node.methods?.length || 0;
    return 36 + Math.max(1, attrCount) * 22 + Math.max(1, methodCount) * 22 + 16;
  }

  private escapeXml(unsafe: string): string {
    if (!unsafe) return '';
    return unsafe
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  private capitalize(str: string): string {
    if (!str) return '';
    return str.charAt(0).toUpperCase() + str.slice(1);
  }

  private hexToEaColor(hex: string | null | undefined): number {
    if (!hex || typeof hex !== 'string') return -1;
    const clean = hex.trim().replace(/^#/, '');
    if (clean.length !== 6 && clean.length !== 3) return -1;
    let r = 0, g = 0, b = 0;
    if (clean.length === 6) {
      r = parseInt(clean.substring(0, 2), 16);
      g = parseInt(clean.substring(2, 4), 16);
      b = parseInt(clean.substring(4, 6), 16);
    } else {
      r = parseInt(clean[0] + clean[0], 16);
      g = parseInt(clean[1] + clean[1], 16);
      b = parseInt(clean[2] + clean[2], 16);
    }
    if (isNaN(r) || isNaN(g) || isNaN(b)) return -1;
    return r + (g << 8) + (b << 16);
  }
}
