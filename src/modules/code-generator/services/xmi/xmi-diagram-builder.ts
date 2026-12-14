import { XmiCommunicationLayout } from './xmi-communication-layout';
import { XmiExportContext } from './xmi-export-context';
import { XmiUtils } from './xmi-utils';

export class XmiDiagramBuilder {
  constructor(private readonly ctx: XmiExportContext) {}

  buildDiagramsXml(): string {
    const eaDiagramElementsXml = this.buildDiagramElementsXml();
    const isPackageDiagram =
      this.ctx.diagram.diagramType === 'package' ||
      this.ctx.visibleNodes.some((n) => n.nodeType === 'package');
    const isComponentDiagram =
      this.ctx.diagram.diagramType === 'component' ||
      this.ctx.visibleNodes.some((n) => n.nodeType === 'component');
    const isUseCaseDiagram =
      this.ctx.diagram.diagramType === 'use_case' ||
      this.ctx.visibleNodes.some((n) => n.nodeType === 'use_case');
    const isCommunicationDiagram =
      this.ctx.diagram.diagramType === 'communication' ||
      this.ctx.diagram.diagramType === 'collaboration';
    const isSequenceDiagram = this.ctx.diagram.diagramType === 'sequence';

    const explicitType = this.ctx.diagram.diagramType;
    const diagType =
      explicitType === 'deployment'
        ? 'Deployment'
        : explicitType === 'class' ||
          explicitType === 'class_analysis' ||
          explicitType === 'conceptual' ||
          explicitType === 'entity_relationship' ||
          explicitType === 'layered'
        ? 'Logical'
        : explicitType === 'sequence'
        ? 'Sequence'
        : explicitType === 'communication' || explicitType === 'collaboration'
        ? 'Collaboration'
        : explicitType === 'package'
        ? 'Package'
        : explicitType === 'component'
        ? 'Component'
        : explicitType === 'use_case'
        ? 'Use Case'
        : isSequenceDiagram
        ? 'Sequence'
        : isCommunicationDiagram
        ? 'Collaboration'
        : isComponentDiagram
        ? 'Component'
        : isPackageDiagram
        ? 'Package'
        : isUseCaseDiagram
        ? 'Use Case'
        : 'Logical';

    let xml = `\t\t<diagrams>\n`;
    xml += `\t\t\t<diagram xmi:id="EAID_${this.ctx.diagramGuid}">\n`;
    xml += `\t\t\t\t<model package="EAPK_${this.ctx.pkgGuid}" localID="1" owner="EAPK_${this.ctx.pkgGuid}" tpos="0"/>\n`;
    xml += `\t\t\t\t<properties name="${XmiUtils.escapeXml(this.ctx.packageName)}" type="${diagType}"/>\n`;
    xml += `\t\t\t\t<project author="UML Studio" version="1.0" created="${this.ctx.now}" modified="${this.ctx.now}"/>\n`;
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
    return xml;
  }

  private buildDiagramElementsXml(): string {
    let xml = '';
    let seqno = 1;
    const isCommunicationDiagram =
      this.ctx.diagram.diagramType === 'communication' ||
      this.ctx.diagram.diagramType === 'collaboration';
    const isSequenceDiagram = this.ctx.diagram.diagramType === 'sequence';

    if (isSequenceDiagram) {
      const participants = [...this.ctx.visibleNodes].sort((a, b) =>
        this.ctx.sequenceNodeBounds(a).left - this.ctx.sequenceNodeBounds(b).left,
      );
      for (const node of participants) {
        const eaId = this.ctx.nodeEaIdMap.get(node.id)!;
        const duid = this.ctx.nodeDuidMap.get(node.id)!;
        const isActor = this.ctx.isActor(node);
        const { left, top, right, bottom } = this.ctx.sequenceNodeBounds(node);

        if (isActor) {
          const eaActorColor = XmiUtils.hexToEaColor(node.color || XmiUtils.resolveDefaultNodeColor('actor'));
          const actorBcolStr = eaActorColor !== -1 ? `BCol=${eaActorColor};` : 'BCol=-1;';
          xml += `\t\t\t\t\t<element geometry="Left=${left};Top=${top};Right=${right};Bottom=${bottom};" subject="${eaId}" seqno="${seqno}" style="DUID=${duid};NSL=0;${actorBcolStr}BFol=-1;LCol=-1;LWth=-1;fontsz=0;bold=0;black=0;italic=0;ul=0;charset=0;pitch=0;"/>\n`;
        } else {
          const defaultClassColor = XmiUtils.resolveDefaultNodeColor(node.nodeType, node.stereotype || undefined);
          const eaClassColor = XmiUtils.hexToEaColor(node.color || defaultClassColor);
          const classBcolStr = eaClassColor !== -1 ? `BCol=${eaClassColor};` : 'BCol=-1;';
          xml += `\t\t\t\t\t<element geometry="Left=${left};Top=${top};Right=${right};Bottom=${bottom};" subject="${eaId}" seqno="${seqno}" style="DUID=${duid};${classBcolStr}"/>\n`;
        }
        seqno++;
      }

      for (const item of this.ctx.sequenceMessages) {
        // SOID/EOID identifican los elementos EA, no el DUID de su presentación.
        const sendId = this.ctx.nodeEaIdMap.get(item.sendNodeId)!.slice(5, 13);
        const recvId = this.ctx.nodeEaIdMap.get(item.recvNodeId)!.slice(5, 13);
        xml += `\t\t\t\t\t<element geometry="${item.geometry}Path=;" subject="${item.connEaId}" style="Mode=3;EOID=${recvId};SOID=${sendId};Color=${item.lineColor};LWidth=0;Hidden=0;"/>\n`;
      }

      return xml;
    }

    // Elementos de notas de texto de paquetes en el diagrama (z-order top: seqno más bajo en XMI/QEA)
    for (const note of this.ctx.packageTextNotes) {
      xml += `\t\t\t\t\t<element geometry="Left=${note.left};Top=${note.top};Right=${note.right};Bottom=${note.bottom};" subject="${note.eaId}" seqno="${seqno}" style="DUID=${note.duid};"/>\n`;
      seqno++;
    }

    // Elementos de nodo en el diagrama ordenados por Z-Order:
    // En herramientas CASE (XMI 2.1): menor seqno = TOP Z-order (frente), mayor seqno = BOTTOM Z-order (fondo).
    // Por ende, componentes, clases, actores y casos de uso van primero (seqno más bajo),
    // seguidos por los paquetes (package) y finalmente los boundaries contenedores (boundary_box).
    const sortedNodes = [...this.ctx.visibleNodes].sort((a, b) => {
      const getCategory = (node: any) => {
        if (this.ctx.isBoundaryBox(node)) return 3; // Fondo absoluto (mayor seqno)
        if (this.ctx.isPackage(node)) return 2;     // Fondo intermedio
        return 1;                                  // Primer plano / TOP (menor seqno: component, class, actor, use_case, etc.)
      };

      const catA = getCategory(a);
      const catB = getCategory(b);
      if (catA !== catB) {
        return catA - catB;
      }

      // En la misma categoría: menor área va primero (frente), mayor área después (fondo)
      const areaA = (a.width || 100) * (a.height || 100);
      const areaB = (b.width || 100) * (b.height || 100);
      if (areaA !== areaB) {
        return areaA - areaB;
      }

      return (a.id || '').localeCompare(b.id || '');
    });

    // Elementos de nodo en el diagrama
    for (const node of sortedNodes) {
      const eaId = this.ctx.nodeEaIdMap.get(node.id)!;
      const duid = this.ctx.nodeDuidMap.get(node.id)!;
      const isActor = node.nodeType === 'actor' || (!node.nodeType && node.id?.startsWith('actor_'));
      const isUseCase = node.nodeType === 'use_case' || (!node.nodeType && (node.id?.startsWith('use_case_') || node.id?.startsWith('uc_')));
      const isPackage = this.ctx.isPackage(node);
      const isComponent = this.ctx.isComponent(node);
      const isBoundaryBox = this.ctx.isBoundaryBox(node);

      const left = Math.max(20, Math.round(node.position?.x || 50));
      const top = Math.max(20, Math.round(node.position?.y || 50));

      if (isCommunicationDiagram) {
        if (isActor) {
          const width = 40;
          const height = 80;
          const right = left + width;
          const bottom = top + height;
          const eaActorColor = XmiUtils.hexToEaColor(node.color || XmiUtils.resolveDefaultNodeColor('actor'));
          const actorBcolStr = eaActorColor !== -1 ? `BCol=${eaActorColor};` : 'BCol=-1;';

          xml += `\t\t\t\t\t<element geometry="Left=${left};Top=${top};Right=${right};Bottom=${bottom};" subject="${eaId}" seqno="${seqno}" style="DUID=${duid};NSL=0;${actorBcolStr}BFol=-1;LCol=-1;LWth=-1;fontsz=0;bold=0;black=0;italic=0;ul=0;charset=0;pitch=0;"/>\n`;
        } else {
          const width = 50;
          const height = 62;
          const right = left + width;
          const bottom = top + height;
          const defaultClassColor = XmiUtils.resolveDefaultNodeColor(node.nodeType, node.stereotype || undefined);
          const eaClassColor = XmiUtils.hexToEaColor(node.color || defaultClassColor);
          const classBcolStr = eaClassColor !== -1 ? `BCol=${eaClassColor};` : 'BCol=-1;';

          xml += `\t\t\t\t\t<element geometry="Left=${left};Top=${top};Right=${right};Bottom=${bottom};" subject="${eaId}" seqno="${seqno}" style="DUID=${duid};${classBcolStr}"/>\n`;
        }
      } else if (isActor) {
        const width = Math.max(30, Math.round(node.width || 65));
        const height = Math.max(50, Math.round(node.height || 95));
        const right = left + width;
        const bottom = top + height;
        const eaActorColor = XmiUtils.hexToEaColor(node.color || XmiUtils.resolveDefaultNodeColor('actor'));
        const actorBcolStr = eaActorColor !== -1 ? `BCol=${eaActorColor};` : 'BCol=-1;';

        xml += `\t\t\t\t\t<element geometry="Left=${left};Top=${top};Right=${right};Bottom=${bottom};" subject="${eaId}" seqno="${seqno}" style="DUID=${duid};NSL=0;${actorBcolStr}BFol=-1;LCol=-1;LWth=-1;fontsz=0;bold=0;black=0;italic=0;ul=0;charset=0;pitch=0;"/>\n`;
      } else if (isUseCase) {
        const { width, height } = XmiUtils.estimateUseCaseDimensions(node);
        const right = left + width;
        const bottom = top + height;
        const eaUcColor = XmiUtils.hexToEaColor(node.color || XmiUtils.resolveDefaultNodeColor('use_case'));
        const ucBcolStr = eaUcColor !== -1 ? `BCol=${eaUcColor};` : 'BCol=-1;';

        xml += `\t\t\t\t\t<element geometry="Left=${left};Top=${top};Right=${right};Bottom=${bottom};" subject="${eaId}" seqno="${seqno}" style="DUID=${duid};NSL=0;${ucBcolStr}BFol=-1;LCol=-1;LWth=-1;fontsz=0;bold=0;black=0;italic=0;ul=0;charset=0;pitch=0;"/>\n`;
      } else if (isPackage) {
        const width = Math.max(120, Math.round(node.width || 200));
        const height = Math.max(80, Math.round(node.height || 120));
        const right = left + width;
        const bottom = top + height;
        const defaultPkgColor = XmiUtils.resolveDefaultNodeColor('package');
        const eaPkgColor = XmiUtils.hexToEaColor(node.color || defaultPkgColor);
        const pkgBcolStr = eaPkgColor !== -1 ? `BCol=${eaPkgColor};` : 'BCol=-1;';

        xml += `\t\t\t\t\t<element geometry="Left=${left};Top=${top};Right=${right};Bottom=${bottom};" subject="${eaId}" seqno="${seqno}" style="DUID=${duid};${pkgBcolStr}"/>\n`;
      } else if (this.ctx.deploymentType(node)) {
        const width = Math.max(20, Math.round(node.width || 230));
        const height = Math.max(20, Math.round(node.height || 140));
        const color = XmiUtils.hexToEaColor(node.color || '#F3FAF7');
        xml += `\t\t\t\t\t<element geometry="Left=${left};Top=${top};Right=${left + width};Bottom=${top + height};" subject="${eaId}" seqno="${seqno}" style="DUID=${duid};BCol=${color};"/>\n`;
      } else if (isComponent) {
        const width = Math.max(120, Math.round(node.width || 190));
        const height = Math.max(50, Math.round(node.height || 70));
        const right = left + width;
        const bottom = top + height;
        const defaultCompColor = XmiUtils.resolveDefaultNodeColor('component');
        const eaCompColor = XmiUtils.hexToEaColor(node.color || defaultCompColor);
        const compBcolStr = eaCompColor !== -1 ? `BCol=${eaCompColor};` : 'BCol=-1;';

        xml += `\t\t\t\t\t<element geometry="Left=${left};Top=${top};Right=${right};Bottom=${bottom};" subject="${eaId}" seqno="${seqno}" style="DUID=${duid};${compBcolStr}"/>\n`;
      } else if (isBoundaryBox) {
        const width = Math.max(160, Math.round(node.width || 280));
        const height = Math.max(100, Math.round(node.height || 200));
        const right = left + width;
        const bottom = top + height;
        const defaultBBoxColor = XmiUtils.resolveDefaultNodeColor('boundary_box');
        const eaBBoxColor = XmiUtils.hexToEaColor(node.color || defaultBBoxColor);
        const bboxBcolStr = eaBBoxColor !== -1 ? `BCol=${eaBBoxColor};` : 'BCol=-1;';

        xml += `\t\t\t\t\t<element geometry="Left=${left};Top=${top};Right=${right};Bottom=${bottom};" subject="${eaId}" seqno="${seqno}" style="DUID=${duid};${bboxBcolStr}"/>\n`;
      } else {
        const rawType = (node.nodeType || '').toLowerCase().trim();
        const rawStereo = (node.stereotype || '').toLowerCase().trim();
        const isBce =
          rawType === 'boundary' ||
          rawStereo === 'boundary' ||
          rawStereo === 'ui' ||
          rawType === 'control' ||
          rawStereo === 'control' ||
          rawStereo.includes('controller') ||
          rawType === 'entity' ||
          rawStereo === 'entity' ||
          rawStereo.includes('entity');

        const width = isBce
          ? Math.max(60, Math.round(node.width || 70))
          : Math.max(160, Math.round(node.width || 220));
        const height = isBce
          ? Math.max(60, Math.round(node.height || 70))
          : Math.max(80, Math.round(node.height || XmiUtils.estimateNodeHeight(node)));
        const right = left + width;
        const bottom = top + height;
        const defaultClassColor = XmiUtils.resolveDefaultNodeColor(node.nodeType, node.stereotype || undefined);
        const eaClassColor = XmiUtils.hexToEaColor(node.color || defaultClassColor);
        const classBcolStr = eaClassColor !== -1 ? `BCol=${eaClassColor};` : 'BCol=-1;';

        xml += `\t\t\t\t\t<element geometry="Left=${left};Top=${top};Right=${right};Bottom=${bottom};" subject="${eaId}" seqno="${seqno}" style="DUID=${duid};${classBcolStr}"/>\n`;
      }
      seqno++;
    }

    // Elementos de conectores en el diagrama
    for (const conn of this.ctx.validConnections) {
      const connEaId = this.ctx.connEaIdMap.get(conn.id)!;
      const sourceId = conn.sourceNodeId || conn.sourceId?.replace(/_(top|bottom|left|right)$/, '');
      const targetId = conn.targetNodeId || conn.targetId?.replace(/_(top|bottom|left|right)$/, '');
      const sourceDuid = this.ctx.nodeDuidMap.get(sourceId!)!;
      const targetDuid = this.ctx.nodeDuidMap.get(targetId!)!;

      const styleToUse = conn.lineStyle || this.ctx.diagram.defaultLineStyle || 'custom';
      const { linemode, tree } = XmiUtils.mapLineStyleToEaMode(styleToUse);
      const source = this.ctx.visibleNodes.find(node => node.id === sourceId);
      const target = this.ctx.visibleNodes.find(node => node.id === targetId);
      const route = isCommunicationDiagram && source && target && (tree === 'LH' || tree === 'LV')
        ? XmiCommunicationLayout.route(source, target, tree)
        : { ends: 'SX=0;SY=0;EX=0;EY=0;EDGE=2;', path: '' };


      xml += `\t\t\t\t\t<element geometry="${route.ends}$LLB=;LLT=;LMT=;LMB=;LRT=;LRB=;IRHS=;ILHS=;Path=${route.path};" subject="${connEaId}" style="Mode=${linemode};${tree ? `TREE=${tree};` : ''}EOID=${targetDuid};SOID=${sourceDuid};Color=-1;LWidth=0;Hidden=0;"/>\n`;
    }

    // Elementos de mensajes de comunicación en el diagrama
    if (isCommunicationDiagram) {
      for (const item of this.ctx.communicationMessages) {
        const sendDuid = this.ctx.nodeDuidMap.get(item.sendNodeId) || 'SOID0000';
        const recvDuid = this.ctx.nodeDuidMap.get(item.recvNodeId) || 'EOID0000';
        xml += `\t\t\t\t\t<element geometry="${item.geometry}$LLB=;LLT=;LMT=;LMB=;LRT=;LRB=;IRHS=;ILHS=;Path=;" subject="${item.msgEaId}" style="Mode=1;EOID=${recvDuid};SOID=${sendDuid};Color=-1;LWidth=0;Hidden=0;"/>\n`;
      }
    }

    return xml;
  }
}
