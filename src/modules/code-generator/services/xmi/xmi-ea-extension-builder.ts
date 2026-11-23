import { UmlNodeData, UmlConnectionData, PackageTextNote } from './xmi-shared.types';
import { XmiExportContext } from './xmi-export-context';
import { XmiUtils } from './xmi-utils';
import { XmiUmlModelBuilder } from './xmi-uml-model-builder';

export class XmiEaExtensionBuilder {
  constructor(
    private readonly ctx: XmiExportContext,
    private readonly modelBuilder: XmiUmlModelBuilder,
  ) {}

  buildElementsXml(): string {
    let xml = this.buildPackageElementXml();
    const isSeq = this.ctx.diagram.diagramType === 'sequence';

    for (const node of this.ctx.visibleNodes) {
      const isActor = node.nodeType === 'actor' || (!node.nodeType && node.id?.startsWith('actor_'));
      const isUseCase = node.nodeType === 'use_case' || (!node.nodeType && (node.id?.startsWith('use_case_') || node.id?.startsWith('uc_')));
      const isPackage = this.ctx.isPackage(node);
      const isComponent = this.ctx.isComponent(node);
      const isBoundaryBox = this.ctx.isBoundaryBox(node);

      if (isActor) {
        xml += this.buildActorElementXml(node);
      } else if (isSeq) {
        xml += this.buildSequenceLifelineElementXml(node);
      } else if (isUseCase) {
        xml += this.buildUseCaseElementXml(node);
      } else if (isPackage) {
        xml += this.buildNodePackageElementXml(node);
      } else if (isComponent) {
        xml += this.buildComponentElementXml(node);
      } else if (isBoundaryBox) {
        xml += this.buildBoundaryBoxElementXml(node);
      } else {
        xml += this.buildClassElementXml(node);
      }
    }

    for (const note of this.ctx.packageTextNotes) {
      xml += this.buildTextElementXml(note);
    }

    return xml;
  }

  private buildTextElementXml(note: PackageTextNote): string {
    let xml = `\t\t\t<element xmi:idref="${note.eaId}" xmi:type="uml:Text" scope="public">\n`;
    xml += `\t\t\t\t<model package="EAPK_${this.ctx.pkgGuid}" tpos="0" ea_localid="${note.localId}" ea_eleType="element"/>\n`;
    xml += `\t\t\t\t<properties documentation="${XmiUtils.escapeXml(note.text)}" isSpecification="false" sType="Text" nType="0" scope="public"/>\n`;
    xml += `\t\t\t\t<project author="UML Studio" version="1.0" phase="1.0" created="${this.ctx.now}" modified="${this.ctx.now}" complexity="1" status="Proposed"/>\n`;
    xml += `\t\t\t\t<code gentype="&lt;none&gt;"/>\n`;
    xml += `\t\t\t\t<style appearance="BackColor=-1;BorderColor=-1;BorderWidth=-1;FontColor=-1;VSwimLanes=1;HSwimLanes=1;BorderStyle=0;"/>\n`;
    xml += `\t\t\t\t<tags/>\n`;
    xml += `\t\t\t\t<xrefs/>\n`;
    xml += `\t\t\t\t<extendedProperties tagged="0" package_name="${XmiUtils.escapeXml(this.ctx.packageName)}"/>\n`;
    xml += `\t\t\t</element>\n`;
    return xml;
  }

  private buildUseCaseElementXml(node: UmlNodeData): string {
    const eaId = this.ctx.nodeEaIdMap.get(node.id)!;
    const localId = this.ctx.nodeLocalIdMap.get(node.id) || 1;

    const ucConns = this.ctx.validConnections.filter((c) => {
      const s = c.sourceNodeId || c.sourceId?.replace(/_(top|bottom|left|right)$/, '');
      const t = c.targetNodeId || c.targetId?.replace(/_(top|bottom|left|right)$/, '');
      return s === node.id || t === node.id;
    });

    let ucLinksXml = '';
    if (ucConns.length > 0) {
      ucLinksXml = `\t\t\t\t<links>\n`;
      for (const cc of ucConns) {
        const cId = this.ctx.connEaIdMap.get(cc.id)!;
        const s = cc.sourceNodeId || cc.sourceId?.replace(/_(top|bottom|left|right)$/, '');
        const t = cc.targetNodeId || cc.targetId?.replace(/_(top|bottom|left|right)$/, '');
        const sEaId = this.ctx.nodeEaIdMap.get(s)!;
        const tEaId = this.ctx.nodeEaIdMap.get(t)!;

        const isExtendOrInclude =
          cc.type === 'extend' ||
          cc.type === 'include' ||
          cc.name?.toLowerCase().includes('extend') ||
          cc.name?.toLowerCase().includes('include');
        const linkTag = cc.type === 'generalization' ? 'Generalization' : isExtendOrInclude ? 'UseCase' : 'Association';
        ucLinksXml += `\t\t\t\t\t<${linkTag} xmi:id="${cId}" start="${sEaId}" end="${tEaId}"/>\n`;
      }
      ucLinksXml += `\t\t\t\t</links>\n`;
    }

    const defaultUcColor = XmiUtils.resolveDefaultNodeColor('use_case');
    const eaUcColor = XmiUtils.hexToEaColor(node.color || defaultUcColor);

    let xml = `\t\t\t<element xmi:idref="${eaId}" xmi:type="uml:UseCase" name="${XmiUtils.escapeXml(node.name)}" scope="public">\n`;
    xml += `\t\t\t\t<model package="EAPK_${this.ctx.pkgGuid}" tpos="0" ea_localid="${localId}" ea_eleType="element"/>\n`;
    xml += `\t\t\t\t<properties isSpecification="false" sType="UseCase" nType="0" scope="public" isRoot="false" isLeaf="false" isAbstract="false"/>\n`;
    xml += `\t\t\t\t<project author="UML Studio" version="1.0" phase="1.0" created="${this.ctx.now}" modified="${this.ctx.now}" complexity="1" status="Proposed"/>\n`;
    xml += `\t\t\t\t<code gentype="&lt;none&gt;"/>\n`;
    xml += `\t\t\t\t<style appearance="BackColor=${eaUcColor};BorderColor=-1;BorderWidth=-1;FontColor=-1;VSwimLanes=1;HSwimLanes=1;BorderStyle=0;"/>\n`;
    xml += `\t\t\t\t<tags/>\n`;
    xml += `\t\t\t\t<xrefs/>\n`;
    xml += `\t\t\t\t<extendedProperties tagged="0" package_name="${XmiUtils.escapeXml(this.ctx.packageName)}"/>\n`;
    if (ucLinksXml) {
      xml += ucLinksXml;
    }
    xml += `\t\t\t</element>\n`;
    return xml;
  }

  private buildPackageElementXml(): string {
    let xml = `\t\t\t<element xmi:idref="EAPK_${this.ctx.pkgGuid}" xmi:type="uml:Package" name="${XmiUtils.escapeXml(this.ctx.packageName)}" scope="public">\n`;
    xml += `\t\t\t\t<model package2="EAID_${this.ctx.pkgGuid}" package="EAPK_${this.ctx.pkgGuid}" tpos="1" ea_localid="1" ea_eleType="package"/>\n`;
    xml += `\t\t\t\t<properties isSpecification="false" sType="Package" nType="0" scope="public"/>\n`;
    xml += `\t\t\t\t<project author="UML Studio" version="1.0" phase="1.0" created="${this.ctx.now}" modified="${this.ctx.now}" complexity="1" status="Proposed"/>\n`;
    xml += `\t\t\t\t<code gentype="&lt;none&gt;"/>\n`;
    xml += `\t\t\t\t<style appearance="BackColor=-1;BorderColor=-1;BorderWidth=-1;FontColor=-1;VSwimLanes=1;HSwimLanes=1;BorderStyle=0;"/>\n`;
    xml += `\t\t\t\t<tags/>\n`;
    xml += `\t\t\t\t<xrefs/>\n`;
    xml += `\t\t\t\t<extendedProperties tagged="0" package_name="Model"/>\n`;
    xml += `\t\t\t\t<packageproperties version="1.0" tpos="1"/>\n`;
    xml += `\t\t\t\t<paths/>\n`;
    xml += `\t\t\t\t<times created="${this.ctx.now}" modified="${this.ctx.now}" lastloaddate="${this.ctx.now}" lastsavedate="${this.ctx.now}"/>\n`;
    xml += `\t\t\t\t<flags iscontrolled="0" isprotected="0" batchsave="0" batchload="0" usedtd="0" logxml="0" packageFlags="VICON=3;"/>\n`;
    xml += `\t\t\t</element>\n`;
    return xml;
  }

  private buildNodePackageElementXml(node: UmlNodeData): string {
    const eaId = this.ctx.nodeEaIdMap.get(node.id)!;
    const guid = eaId.replace('EAID_', '');
    const pkgEaId = `EAPK_${guid}`;
    const localId = this.ctx.nodeLocalIdMap.get(node.id) || 1;
    const defaultColor = XmiUtils.resolveDefaultNodeColor('package');
    const eaPkgColor = XmiUtils.hexToEaColor(node.color || defaultColor);
    const bColorStr = eaPkgColor !== -1 ? `BackColor=${eaPkgColor};` : 'BackColor=-1;';

    let xml = `\t\t\t<element xmi:idref="${pkgEaId}" xmi:type="uml:Package" name="${XmiUtils.escapeXml(node.name)}" scope="public">\n`;
    xml += `\t\t\t\t<model package2="${eaId}" package="EAPK_${this.ctx.pkgGuid}" tpos="0" ea_localid="${localId}" ea_eleType="package"/>\n`;
    xml += `\t\t\t\t<properties isSpecification="false" sType="Package" nType="0" scope="public"/>\n`;
    xml += `\t\t\t\t<project author="UML Studio" version="1.0" phase="1.0" created="${this.ctx.now}" modified="${this.ctx.now}" complexity="1" status="Proposed"/>\n`;
    xml += `\t\t\t\t<code gentype="Java"/>\n`;
    xml += `\t\t\t\t<style appearance="${bColorStr}BorderColor=-1;BorderWidth=-1;FontColor=-1;VSwimLanes=1;HSwimLanes=1;BorderStyle=0;"/>\n`;
    xml += `\t\t\t\t<tags/>\n`;
    xml += `\t\t\t\t<xrefs/>\n`;
    xml += `\t\t\t\t<extendedProperties tagged="0" package_name="${XmiUtils.escapeXml(this.ctx.packageName)}"/>\n`;
    xml += `\t\t\t\t<packageproperties version="1.0"/>\n`;
    xml += `\t\t\t\t<paths/>\n`;
    xml += `\t\t\t\t<times created="${this.ctx.now}" modified="${this.ctx.now}"/>\n`;
    xml += `\t\t\t\t<flags iscontrolled="0" isprotected="0" usedtd="0" logxml="0"/>\n`;
    xml += `\t\t\t</element>\n`;
    return xml;
  }

  private buildComponentElementXml(node: UmlNodeData): string {
    const eaId = this.ctx.nodeEaIdMap.get(node.id)!;
    const localId = this.ctx.nodeLocalIdMap.get(node.id) || 1;

    const compConns = this.ctx.validConnections.filter((c) => {
      const s = c.sourceNodeId || c.sourceId?.replace(/_(top|bottom|left|right)$/, '');
      const t = c.targetNodeId || c.targetId?.replace(/_(top|bottom|left|right)$/, '');
      return s === node.id || t === node.id;
    });

    let compLinksXml = '';
    if (compConns.length > 0) {
      compLinksXml = `\t\t\t\t<links>\n`;
      for (const cc of compConns) {
        const cId = this.ctx.connEaIdMap.get(cc.id)!;
        const s = cc.sourceNodeId || cc.sourceId?.replace(/_(top|bottom|left|right)$/, '');
        const t = cc.targetNodeId || cc.targetId?.replace(/_(top|bottom|left|right)$/, '');
        const sEaId = this.ctx.nodeEaIdMap.get(s)!;
        const tEaId = this.ctx.nodeEaIdMap.get(t)!;
        const linkTag = cc.type === 'assembly' ? 'Assembly' : XmiUtils.isDependencyLike(cc.type) ? 'Dependency' : 'Association';
        compLinksXml += `\t\t\t\t\t<${linkTag} xmi:id="${cId}" start="${sEaId}" end="${tEaId}"/>\n`;
      }
      compLinksXml += `\t\t\t\t</links>\n`;
    }

    const defaultCompColor = XmiUtils.resolveDefaultNodeColor('component');
    const eaCompColor = XmiUtils.hexToEaColor(node.color || defaultCompColor);
    const stereo = (node.stereotype || '').trim();
    const stereoAttr = stereo && stereo.toLowerCase() !== 'component' ? ` stereotype="${XmiUtils.escapeXml(stereo)}"` : '';

    let xml = `\t\t\t<element xmi:idref="${eaId}" xmi:type="uml:Component" name="${XmiUtils.escapeXml(node.name)}" scope="public">\n`;
    xml += `\t\t\t\t<model package="EAPK_${this.ctx.pkgGuid}" tpos="0" ea_localid="${localId}" ea_eleType="element"/>\n`;
    xml += `\t\t\t\t<properties isSpecification="false" sType="Component" nType="0" scope="public"${stereoAttr} isRoot="false" isLeaf="false" isAbstract="false"/>\n`;
    xml += `\t\t\t\t<project author="UML Studio" version="1.0" phase="1.0" created="${this.ctx.now}" modified="${this.ctx.now}" complexity="1" status="Proposed"/>\n`;
    xml += `\t\t\t\t<code gentype="&lt;none&gt;"/>\n`;
    xml += `\t\t\t\t<style appearance="BackColor=${eaCompColor};BorderColor=-1;BorderWidth=-1;FontColor=-1;VSwimLanes=1;HSwimLanes=1;BorderStyle=0;"/>\n`;
    xml += `\t\t\t\t<tags/>\n`;
    xml += `\t\t\t\t<xrefs/>\n`;
    xml += `\t\t\t\t<extendedProperties tagged="0" package_name="${XmiUtils.escapeXml(this.ctx.packageName)}"/>\n`;
    if (compLinksXml) {
      xml += compLinksXml;
    }
    xml += `\t\t\t</element>\n`;
    return xml;
  }

  private buildBoundaryBoxElementXml(node: UmlNodeData): string {
    const eaId = this.ctx.nodeEaIdMap.get(node.id)!;
    const localId = this.ctx.nodeLocalIdMap.get(node.id) || 1;
    const defaultBBoxColor = XmiUtils.resolveDefaultNodeColor('boundary_box');
    const eaBBoxColor = XmiUtils.hexToEaColor(node.color || defaultBBoxColor);

    let xml = `\t\t\t<element xmi:idref="${eaId}" xmi:type="uml:Boundary" name="${XmiUtils.escapeXml(node.name)}" scope="public">\n`;
    xml += `\t\t\t\t<model package="EAPK_${this.ctx.pkgGuid}" tpos="0" ea_localid="${localId}" ea_eleType="element"/>\n`;
    xml += `\t\t\t\t<properties isSpecification="false" sType="Boundary" nType="0" scope="public"/>\n`;
    xml += `\t\t\t\t<project author="UML Studio" version="1.0" phase="1.0" created="${this.ctx.now}" modified="${this.ctx.now}" complexity="1" status="Proposed"/>\n`;
    xml += `\t\t\t\t<code gentype="&lt;none&gt;"/>\n`;
    xml += `\t\t\t\t<style appearance="BackColor=${eaBBoxColor};BorderColor=-1;BorderWidth=-1;FontColor=-1;VSwimLanes=1;HSwimLanes=1;BorderStyle=0;"/>\n`;
    xml += `\t\t\t\t<tags/>\n`;
    xml += `\t\t\t\t<xrefs/>\n`;
    xml += `\t\t\t\t<extendedProperties tagged="0" package_name="${XmiUtils.escapeXml(this.ctx.packageName)}"/>\n`;
    xml += `\t\t\t</element>\n`;
    return xml;
  }

  private buildActorElementXml(node: UmlNodeData): string {
    const eaId = this.ctx.nodeEaIdMap.get(node.id)!;
    const localId = this.ctx.nodeLocalIdMap.get(node.id) || 1;

    const isSeq = this.ctx.diagram.diagramType === 'sequence';
    const actorConns = this.ctx.validConnections.filter((c) => {
      if (isSeq) return false;
      const s = c.sourceNodeId || c.sourceId?.replace(/_(top|bottom|left|right)$/, '');
      const t = c.targetNodeId || c.targetId?.replace(/_(top|bottom|left|right)$/, '');
      return s === node.id || t === node.id;
    });

    const actorMsgs = this.ctx.communicationMessages.filter(
      (m) => m.sendNodeId === node.id || m.recvNodeId === node.id,
    );

    const sequenceMsgs = this.ctx.sequenceMessages.filter((m) => m.sendNodeId === node.id || m.recvNodeId === node.id);
    let actorLinksXml = '';
    if (actorConns.length > 0 || actorMsgs.length > 0 || sequenceMsgs.length > 0) {
      actorLinksXml = `\t\t\t\t<links>\n`;
      for (const item of sequenceMsgs) {
        const start = this.ctx.nodeEaIdMap.get(item.sendNodeId)!;
        const end = this.ctx.nodeEaIdMap.get(item.recvNodeId)!;
        actorLinksXml += `\t\t\t\t\t<Sequence xmi:id="${item.connEaId}" start="${start}" end="${end}"/>\n`;
      }
      for (const msgItem of actorMsgs) {
        const sEaId = this.ctx.nodeEaIdMap.get(msgItem.sendNodeId)!;
        const tEaId = this.ctx.nodeEaIdMap.get(msgItem.recvNodeId)!;
        actorLinksXml += `\t\t\t\t\t<Collaboration xmi:id="${msgItem.msgEaId}" start="${sEaId}" end="${tEaId}"/>\n`;
      }
      for (const cc of actorConns) {
        const cId = this.ctx.connEaIdMap.get(cc.id)!;
        const s = cc.sourceNodeId || cc.sourceId?.replace(/_(top|bottom|left|right)$/, '');
        const t = cc.targetNodeId || cc.targetId?.replace(/_(top|bottom|left|right)$/, '');
        const sEaId = this.ctx.nodeEaIdMap.get(s)!;
        const tEaId = this.ctx.nodeEaIdMap.get(t)!;
        const relName = cc.type === 'generalization' ? 'Generalization' : 'Association';
        actorLinksXml += `\t\t\t\t\t<${relName} xmi:id="${cId}" start="${sEaId}" end="${tEaId}"/>\n`;
      }
      actorLinksXml += `\t\t\t\t</links>\n`;
    }

    const eaActorColor = XmiUtils.hexToEaColor(node.color || '#FEF2DD');

    let xml = `\t\t\t<element xmi:idref="${eaId}" xmi:type="uml:Actor" name="${XmiUtils.escapeXml(node.name)}" scope="public">\n`;
    xml += `\t\t\t\t<model package="EAPK_${this.ctx.pkgGuid}" tpos="0" ea_localid="${localId}" ea_eleType="element"/>\n`;
    xml += `\t\t\t\t<properties isSpecification="false" sType="Actor" nType="0" scope="public" isRoot="false" isLeaf="false" isAbstract="false"/>\n`;
    xml += `\t\t\t\t<project author="UML Studio" version="1.0" phase="1.0" created="${this.ctx.now}" modified="${this.ctx.now}" complexity="1" status="Proposed"/>\n`;
    xml += `\t\t\t\t<code gentype="&lt;none&gt;"/>\n`;
    xml += `\t\t\t\t<style appearance="BackColor=${eaActorColor};BorderColor=-1;BorderWidth=-1;FontColor=-1;VSwimLanes=1;HSwimLanes=1;BorderStyle=0;"/>\n`;
    xml += `\t\t\t\t<tags/>\n`;
    xml += `\t\t\t\t<xrefs/>\n`;
    xml += `\t\t\t\t<extendedProperties tagged="0" package_name="${XmiUtils.escapeXml(this.ctx.packageName)}"/>\n`;
    if (actorLinksXml) {
      xml += actorLinksXml;
    }
    xml += `\t\t\t</element>\n`;
    return xml;
  }

  private buildClassElementXml(node: UmlNodeData): string {
    const eaId = this.ctx.nodeEaIdMap.get(node.id)!;
    const isAssocClass = this.ctx.assocNodeToMainConn.has(node.id);
    const nType = isAssocClass ? '17' : '0';
    const mainConnId = isAssocClass ? this.ctx.assocNodeToMainConn.get(node.id) : null;
    const mainConnEaId = mainConnId ? this.ctx.connEaIdMap.get(mainConnId) : null;
    const conIdAttr = isAssocClass && mainConnEaId ? ` conID="${mainConnEaId}"` : '';
    const localId = this.ctx.nodeLocalIdMap.get(node.id) || 1;
    const eaStereotype = this.modelBuilder.resolveStereotype(node);
    const stereoAttr = eaStereotype ? ` stereotype="${XmiUtils.escapeXml(eaStereotype)}"` : '';

    const rawStereo = (node.stereotype || '').toLowerCase().trim();
    const rawType = (node.nodeType || '').toLowerCase().trim();
    const defaultClassColor =
      rawType === 'boundary' ||
      rawStereo === 'ui' ||
      rawType === 'control' ||
      rawStereo === 'controller.' ||
      rawType === 'entity' ||
      rawStereo === 'entity.'
        ? '#DDF4F5'
        : '#FDFAF3';
    const eaClassColor = XmiUtils.hexToEaColor(node.color || defaultClassColor);
    const isComm =
      this.ctx.diagram.diagramType === 'communication' ||
      this.ctx.diagram.diagramType === 'collaboration';
    const sType = this.ctx.deploymentType(node) || (isComm ? 'Object' : 'Class');
    const elemType = `uml:${sType}`;
    let xrefsXml = '\t\t\t\t<xrefs/>\n';
    if (isComm && eaStereotype) {
      const guid = eaId.replace('EAID_', '');
      const xid = XmiUtils.generateGuid();
      xrefsXml = `\t\t\t\t<xrefs value="$XREFPROP=$XID={${xid}}$XID;$NAM=Stereotypes$NAM;$TYP=element property$TYP;$VIS=Public$VIS;$PAR=0$PAR;$DES=@STEREO;Name=${XmiUtils.escapeXml(eaStereotype)};FQName=EAUML::${XmiUtils.escapeXml(eaStereotype)};@ENDSTEREO;$DES;$CLT={${guid}}$CLT;$SUP=&lt;none&gt;$SUP;$ENDXREF;"/>\n`;
    }

    let xml = `\t\t\t<element xmi:idref="${eaId}" xmi:type="${elemType}" name="${XmiUtils.escapeXml(node.name)}" scope="public">\n`;
    xml += `\t\t\t\t<model package="EAPK_${this.ctx.pkgGuid}" tpos="0" ea_localid="${localId}" ea_eleType="element"/>\n`;
    xml += `\t\t\t\t<properties isSpecification="false" sType="${sType}" nType="${nType}" scope="public"${stereoAttr} isRoot="false" isLeaf="false" isAbstract="false" isActive="false"/>\n`;
    xml += `\t\t\t\t<project author="UML Studio" version="1.0" phase="1.0" created="${this.ctx.now}" modified="${this.ctx.now}" complexity="1" status="Proposed"/>\n`;
    xml += isComm ? `\t\t\t\t<code gentype="&lt;none&gt;"/>\n` : `\t\t\t\t<code product_name="Java" gentype="Java"/>\n`;
    xml += `\t\t\t\t<style appearance="BackColor=${eaClassColor};BorderColor=-1;BorderWidth=-1;FontColor=-1;VSwimLanes=1;HSwimLanes=1;BorderStyle=0;"/>\n`;
    xml += `\t\t\t\t<tags/>\n`;
    xml += xrefsXml;
    xml += `\t\t\t\t<extendedProperties tagged="0" package_name="${XmiUtils.escapeXml(this.ctx.packageName)}"${conIdAttr}/>\n`;

    // Atributos en XMI/QEA
    if (node.attributes && node.attributes.length > 0) {
      xml += `\t\t\t\t<attributes>\n`;
      for (let i = 0; i < node.attributes.length; i++) {
        const attr = node.attributes[i];
        const attrId = `EAID_${XmiUtils.generateGuid()}`;
        const attrType = attr.type || 'String';
        xml += `\t\t\t\t\t<attribute xmi:idref="${attrId}" name="${XmiUtils.escapeXml(attr.name)}" scope="${XmiUtils.capitalize(attr.visibility || 'Private')}">\n`;
        xml += `\t\t\t\t\t\t<properties type="${XmiUtils.escapeXml(attrType)}" derived="0" precision="0" collection="false" length="0" static="0" duplicates="0" changeability="changeable"/>\n`;
        xml += `\t\t\t\t\t\t<containment containment="Not Specified" position="${i}"/>\n`;
        xml += `\t\t\t\t\t\t<bounds lower="1" upper="1"/>\n`;
        xml += `\t\t\t\t\t</attribute>\n`;
      }
      xml += `\t\t\t\t</attributes>\n`;
    }

    // Operaciones en XMI/QEA
    if (node.methods && node.methods.length > 0) {
      xml += `\t\t\t\t<operations>\n`;
      for (let i = 0; i < node.methods.length; i++) {
        const method = node.methods[i];
        const opId = `EAID_${XmiUtils.generateGuid()}`;
        const retType = method.returnType || 'void';
        xml += `\t\t\t\t\t<operation xmi:idref="${opId}" name="${XmiUtils.escapeXml(method.name)}" scope="${XmiUtils.capitalize(method.visibility || 'Public')}">\n`;
        xml += `\t\t\t\t\t\t<properties position="${i}"/>\n`;
        xml += `\t\t\t\t\t\t<type type="${XmiUtils.escapeXml(retType)}" const="false" static="false" isAbstract="false" concurrency="Sequential" pure="0"/>\n`;
        xml += `\t\t\t\t\t</operation>\n`;
      }
      xml += `\t\t\t\t</operations>\n`;
    }

    // Links EA (OJO: en XMI/QEA las association classes no llevan <links>)
    if (!isAssocClass) {
      const classConns = this.ctx.validConnections.filter((c) => {
        const s = c.sourceNodeId || c.sourceId?.replace(/_(top|bottom|left|right)$/, '');
        const t = c.targetNodeId || c.targetId?.replace(/_(top|bottom|left|right)$/, '');
        return s === node.id || t === node.id;
      });

      const classMsgs = this.ctx.communicationMessages.filter(
        (m) => m.sendNodeId === node.id || m.recvNodeId === node.id,
      );

      if (classConns.length > 0 || classMsgs.length > 0) {
        xml += `\t\t\t\t<links>\n`;
        for (const msgItem of classMsgs) {
          const sEaId = this.ctx.nodeEaIdMap.get(msgItem.sendNodeId)!;
          const tEaId = this.ctx.nodeEaIdMap.get(msgItem.recvNodeId)!;
          xml += `\t\t\t\t\t<Collaboration xmi:id="${msgItem.msgEaId}" start="${sEaId}" end="${tEaId}"/>\n`;
        }
        for (const cc of classConns) {
          const cId = this.ctx.connEaIdMap.get(cc.id)!;
          const s = cc.sourceNodeId || cc.sourceId?.replace(/_(top|bottom|left|right)$/, '');
          const t = cc.targetNodeId || cc.targetId?.replace(/_(top|bottom|left|right)$/, '');
          const sEaId = this.ctx.nodeEaIdMap.get(s)!;
          const tEaId = this.ctx.nodeEaIdMap.get(t)!;
          const relName = cc.type === 'generalization' ? 'Generalization' : 'Association';
          xml += `\t\t\t\t\t<${relName} xmi:id="${cId}" start="${sEaId}" end="${tEaId}"/>\n`;
        }
        xml += `\t\t\t\t</links>\n`;
      }
    }

    xml += `\t\t\t</element>\n`;
    return xml;
  }

  private buildSequenceLifelineElementXml(node: UmlNodeData): string {
    const eaId = this.ctx.nodeEaIdMap.get(node.id)!;
    const localId = this.ctx.nodeLocalIdMap.get(node.id) || 1001;
    const defaultColor = XmiUtils.resolveDefaultNodeColor(node.nodeType, node.stereotype || undefined);
    const eaColor = XmiUtils.hexToEaColor(node.color || defaultColor);
    const bColorStr = eaColor !== -1 ? `BackColor=${eaColor};` : 'BackColor=-1;';

    const nodeMsgs = this.ctx.sequenceMessages.filter(
      (m) => m.sendNodeId === node.id || m.recvNodeId === node.id,
    );

    let linksXml = '\t\t\t\t<links/>\n';
    if (nodeMsgs.length > 0) {
      linksXml = `\t\t\t\t<links>\n`;
      for (const msg of nodeMsgs) {
        const sEaId = this.ctx.nodeEaIdMap.get(msg.sendNodeId) || '';
        const tEaId = this.ctx.nodeEaIdMap.get(msg.recvNodeId) || '';
        linksXml += `\t\t\t\t\t<Sequence xmi:id="${msg.connEaId}" start="${sEaId}" end="${tEaId}"/>\n`;
      }
      linksXml += `\t\t\t\t</links>\n`;
    }

    let xml = `\t\t\t<element xmi:idref="${eaId}" xmi:type="uml:Sequence" name="${XmiUtils.escapeXml(node.name)}" scope="public">\n`;
    xml += `\t\t\t\t<model package="EAPK_${this.ctx.pkgGuid}" tpos="0" ea_localid="${localId}" ea_eleType="element"/>\n`;
    xml += `\t\t\t\t<properties isSpecification="false" sType="Sequence" nType="0" scope="public"/>\n`;
    xml += `\t\t\t\t<project author="UML Studio" version="1.0" phase="1.0" created="${this.ctx.now}" modified="${this.ctx.now}" complexity="1" status="Proposed"/>\n`;
    xml += `\t\t\t\t<code gentype="&lt;none&gt;"/>\n`;
    xml += `\t\t\t\t<style appearance="${bColorStr}BorderColor=-1;BorderWidth=-1;FontColor=-1;VSwimLanes=1;HSwimLanes=1;BorderStyle=0;"/>\n`;
    xml += `\t\t\t\t<tags/>\n`;
    xml += `\t\t\t\t<xrefs/>\n`;
    xml += `\t\t\t\t<extendedProperties tagged="0" package_name="${XmiUtils.escapeXml(this.ctx.packageName)}"/>\n`;
    xml += linksXml;
    xml += `\t\t\t</element>\n`;
    return xml;
  }

  buildConnectorsXml(): string {
    let xml = '';

    if (this.ctx.diagram.diagramType === 'sequence') {
      for (const item of this.ctx.sequenceMessages) {
        const sourceId = item.sendNodeId;
        const targetId = item.recvNodeId;
        const sourceEaId = this.ctx.nodeEaIdMap.get(sourceId) || '';
        const targetEaId = this.ctx.nodeEaIdMap.get(targetId) || '';
        const sourceLocalId = this.ctx.nodeLocalIdMap.get(sourceId) || 1001;
        const targetLocalId = this.ctx.nodeLocalIdMap.get(targetId) || 1002;

        const sourceNode = this.ctx.visibleNodes.find((n) => n.id === sourceId);
        const targetNode = this.ctx.visibleNodes.find((n) => n.id === targetId);
        const sName = sourceNode?.name || 'Actor';
        const tName = targetNode?.name || 'Lifeline';
        const sType = (sourceNode?.nodeType === 'actor' || sourceNode?.id?.startsWith('actor_')) ? 'Actor' : 'Sequence';
        const tType = (targetNode?.nodeType === 'actor' || targetNode?.id?.startsWith('actor_')) ? 'Actor' : 'Sequence';

        const priv1 = item.messageSort === 'asynchCall' ? 'Asynchronous' : 'Synchronous';
        const priv2 = `retval=${item.returnType || 'void'};params=;${item.parameters ? 'paramsDlg=' + item.parameters + ';' : ''}`;
        const priv4 = item.isReply ? '1' : '0';
        const subtype = item.messageSort === 'createMessage' ? ' subtype="New"' : '';

        xml += `\t\t\t<connector xmi:idref="${item.connEaId}">\n`;
        xml += `\t\t\t\t<source xmi:idref="${sourceEaId}">\n`;
        xml += `\t\t\t\t\t<model ea_localid="${sourceLocalId}" type="${sType}" name="${XmiUtils.escapeXml(sName)}"/>\n`;
        xml += `\t\t\t\t\t<role visibility="Public" targetScope="instance"/>\n`;
        xml += `\t\t\t\t\t<type aggregation="none" containment="Unspecified"/>\n`;
        xml += `\t\t\t\t\t<constraints/>\n`;
        xml += `\t\t\t\t\t<modifiers isNavigable="false"/>\n`;
        xml += `\t\t\t\t\t<style value="Union=0;Derived=0;AllowDuplicates=0;"/>\n`;
        xml += `\t\t\t\t\t<documentation/>\n`;
        xml += `\t\t\t\t\t<xrefs/>\n`;
        xml += `\t\t\t\t\t<tags/>\n`;
        xml += `\t\t\t\t</source>\n`;
        xml += `\t\t\t\t<target xmi:idref="${targetEaId}">\n`;
        xml += `\t\t\t\t\t<model ea_localid="${targetLocalId}" type="${tType}" name="${XmiUtils.escapeXml(tName)}"/>\n`;
        xml += `\t\t\t\t\t<role visibility="Public" targetScope="instance"/>\n`;
        xml += `\t\t\t\t\t<type aggregation="none" containment="Unspecified"/>\n`;
        xml += `\t\t\t\t\t<constraints/>\n`;
        xml += `\t\t\t\t\t<modifiers isNavigable="true"/>\n`;
        xml += `\t\t\t\t\t<style value="Union=0;Derived=0;AllowDuplicates=0;"/>\n`;
        xml += `\t\t\t\t\t<documentation/>\n`;
        xml += `\t\t\t\t\t<xrefs/>\n`;
        xml += `\t\t\t\t\t<tags/>\n`;
        xml += `\t\t\t\t</target>\n`;
        xml += `\t\t\t\t<properties name="${XmiUtils.escapeXml(item.name)}" ea_type="Sequence" direction="Source -&gt; Destination"${subtype}/>\n`;
        xml += `\t\t\t\t<appearance linemode="3" linecolor="${item.lineColor}" linewidth="0" seqno="${item.seqNo}" headStyle="0" lineStyle="0"/>\n`;
        if (item.sequenceNumber) {
          xml += `\t\t\t\t<labels mt="${XmiUtils.escapeXml(`${item.sequenceNumber}: ${item.name}`)}"/>\n`;
        }
        xml += `\t\t\t\t<extendedProperties diagram="EAID_${this.ctx.diagramGuid}" privatedata1="${priv1}" privatedata2="${XmiUtils.escapeXml(priv2)}" privatedata3="Call" privatedata4="${priv4}" privatedata5="${item.geometry}" stateflags="${item.stateFlags}" sequence_points="${item.sequencePoints}"/>\n`;
        xml += `\t\t\t</connector>\n`;
      }
      return xml;
    }

    for (const conn of this.ctx.validConnections) {
      const connEaId = this.ctx.connEaIdMap.get(conn.id)!;
      const sourceId = conn.sourceNodeId || conn.sourceId?.replace(/_(top|bottom|left|right)$/, '');
      const targetId = conn.targetNodeId || conn.targetId?.replace(/_(top|bottom|left|right)$/, '');
      const sourceEaId = this.ctx.nodeEaIdMap.get(sourceId)!;
      const targetEaId = this.ctx.nodeEaIdMap.get(targetId)!;
      const sourceLocalId = this.ctx.nodeLocalIdMap.get(sourceId) || 1001;
      const targetLocalId = this.ctx.nodeLocalIdMap.get(targetId) || 1002;

      const sourceNode = this.ctx.visibleNodes.find((n) => n.id === sourceId);
      const targetNode = this.ctx.visibleNodes.find((n) => n.id === targetId);
      const sName = sourceNode?.name || 'ClassSource';
      const tName = targetNode?.name || 'ClassTarget';

      const sMult = conn.sourceMultiplicity || '';
      const tMult = conn.targetMultiplicity || '';
      const connName = conn.name || '';

      const isAssocConnector = this.ctx.mainConnToAssocNode.has(conn.id);
      const assocNodeId = isAssocConnector ? this.ctx.mainConnToAssocNode.get(conn.id) : null;
      const assocNodeEaId = assocNodeId ? this.ctx.nodeEaIdMap.get(assocNodeId) : null;
      const assocLocalId = assocNodeId ? this.ctx.nodeLocalIdMap.get(assocNodeId) : null;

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

      const { linemode } = XmiUtils.mapLineStyleToEaMode(
        conn.lineStyle || this.ctx.diagram.defaultLineStyle,
      );

      const isExtend = conn.type === 'extend' || conn.name?.toLowerCase().includes('extend');
      const isInclude = conn.type === 'include' || conn.name?.toLowerCase().includes('include');

      let eaRelType = XmiUtils.mapToEaRelationshipType(conn.type);
      let directionAttr = ' direction="Unspecified"';
      let subtypeAttr = '';
      let extendedProps = '';
      let labelsXml = '';
      let xrefsXml = '';

      if (isExtend) {
        eaRelType = 'UseCase';
        subtypeAttr = ' subtype="Extends" stereotype="extend"';
        directionAttr = ' direction="Source -&gt; Destination"';
        labelsXml = `\t\t\t\t<labels mb="«extend»"/>\n`;
      } else if (isInclude) {
        eaRelType = 'UseCase';
        subtypeAttr = ' subtype="Includes" stereotype="include"';
        directionAttr = ' direction="Source -&gt; Destination"';
        labelsXml = `\t\t\t\t<labels mb="«include»"/>\n`;
      } else if (conn.type === 'assembly') {
        eaRelType = 'Assembly';
        directionAttr = ' direction="Source -&gt; Destination"';
        labelsXml = `\t\t\t\t<labels/>\n`;
      } else if (conn.type === 'generalization') {
        eaRelType = 'Generalization';
        directionAttr = ' direction="Source -&gt; Destination"';
        labelsXml = `\t\t\t\t<labels/>\n`;
      } else if (XmiUtils.isDependencyLike(conn.type)) {
        eaRelType = 'Dependency';
        directionAttr = ' direction="Source -&gt; Destination"';
        const depStereo = XmiUtils.resolveDependencyStereotype(conn);
        if (depStereo) {
          subtypeAttr = ` stereotype="${depStereo}"`;
          const hasCustomName =
            connName &&
            connName.trim().length > 0 &&
            connName.trim().toLowerCase() !== depStereo.toLowerCase() &&
            connName.trim().toLowerCase() !== `«${depStereo.toLowerCase()}»` &&
            connName.trim().toLowerCase() !== `<<${depStereo.toLowerCase()}>>`;
          labelsXml = hasCustomName
            ? `\t\t\t\t<labels mb="${XmiUtils.escapeXml(connName)}"/>\n`
            : `\t\t\t\t<labels/>\n`;
          extendedProps = `\t\t\t\t<extendedProperties conditional="«${depStereo}»" virtualInheritance="0"/>\n`;
          const connGuid = connEaId.replace('EAID_', '');
          const xid = XmiUtils.generateGuid();
          xrefsXml = `\t\t\t\t<xrefs value="$XREFPROP=$XID={${xid}}$XID;$NAM=Stereotypes$NAM;$TYP=connector property$TYP;$VIS=Public$VIS;$PAR=0$PAR;$DES=@STEREO;Name=${depStereo};FQName=EAUML::${depStereo};@ENDSTEREO;$DES;$CLT={${connGuid}}$CLT;$SUP=&lt;none&gt;$SUP;$ENDXREF;"/>\n`;
        } else {
          labelsXml = connName ? `\t\t\t\t<labels mb="${XmiUtils.escapeXml(connName)}"/>\n` : `\t\t\t\t<labels/>\n`;
        }
      } else if (isAssocConnector && assocNodeEaId) {
        eaRelType = 'Association';
        subtypeAttr = ' subtype="Class"';
        const pData = assocLocalId ? ` privatedata1="${assocLocalId}"` : '';
        extendedProps = `\t\t\t\t<extendedProperties virtualInheritance="0" associationclass="${assocNodeEaId}"${pData}/>\n`;
        labelsXml = `\t\t\t\t<labels/>\n`;
      } else {
        const isComm =
          this.ctx.diagram.diagramType === 'communication' ||
          this.ctx.diagram.diagramType === 'collaboration';

        if (isComm) {
          eaRelType = 'Association';
          directionAttr = ' direction="Unspecified"';
          labelsXml = `\t\t\t\t<labels/>\n`;
        } else {
          const commMsgs =
            conn.messages && conn.messages.length > 0
              ? conn.messages
                  .map(
                    (m) =>
                      `${m.sequenceNumber || '1'}: ${m.functionName || 'msg'}(${m.parameters || ''})${m.returnType ? `: ${m.returnType}` : ''}`,
                  )
                  .join(' &#xA; ')
              : '';
          const finalMb = commMsgs || connName;
          const labelsAttrs = [
            sMult ? `lb="${XmiUtils.escapeXml(sMult)}"` : '',
            tMult ? `rb="${XmiUtils.escapeXml(tMult)}"` : '',
            finalMb ? `mb="${XmiUtils.escapeXml(finalMb)}"` : '',
          ]
            .filter(Boolean)
            .join(' ');
          labelsXml = labelsAttrs ? `\t\t\t\t<labels ${labelsAttrs}/>\n` : `\t\t\t\t<labels/>\n`;
        }
      }

      const isCommDiagram =
        this.ctx.diagram.diagramType === 'communication' ||
        this.ctx.diagram.diagramType === 'collaboration';

      const getModelType = (n?: UmlNodeData) => {
        if (!n) return isCommDiagram ? 'Object' : 'Class';
        if (n.nodeType === 'actor' || n.id?.startsWith('actor_')) return 'Actor';
        if (n.nodeType === 'use_case' || n.id?.startsWith('use_case_') || n.id?.startsWith('uc_')) return 'UseCase';
        if (this.ctx.isPackage(n)) return 'Package';
        if (this.ctx.isComponent(n)) return 'Component';
        if (this.ctx.isBoundaryBox(n)) return 'Boundary';
        return isCommDiagram ? 'Object' : 'Class';
      };
      const sModelType = getModelType(sourceNode);
      const tModelType = getModelType(targetNode);

      xml += `\t\t\t<connector xmi:idref="${connEaId}">\n`;
      xml += `\t\t\t\t<source xmi:idref="${sourceEaId}">\n`;
      xml += `\t\t\t\t\t<model ea_localid="${sourceLocalId}" type="${sModelType}" name="${XmiUtils.escapeXml(sName)}"/>\n`;
      xml += `\t\t\t\t\t<role visibility="Public" targetScope="instance"/>\n`;
      xml += `\t\t\t\t\t<type ${sMult ? `multiplicity="${XmiUtils.escapeXml(sMult)}"` : ''} aggregation="${aggregationType}" containment="Unspecified"/>\n`;
      xml += `\t\t\t\t</source>\n`;
      xml += `\t\t\t\t<target xmi:idref="${targetEaId}">\n`;
      xml += `\t\t\t\t\t<model ea_localid="${targetLocalId}" type="${tModelType}" name="${XmiUtils.escapeXml(tName)}"/>\n`;
      xml += `\t\t\t\t\t<role visibility="Public" targetScope="instance"/>\n`;
      xml += `\t\t\t\t\t<type ${tMult ? `multiplicity="${XmiUtils.escapeXml(tMult)}"` : ''} aggregation="none" containment="Unspecified"/>\n`;
      xml += `\t\t\t\t</target>\n`;
      xml += `\t\t\t\t<properties ea_type="${eaRelType}"${subtypeAttr}${directionAttr}/>\n`;
      if (extendedProps) {
        xml += extendedProps;
      }
      xml += `\t\t\t\t<appearance linemode="${linemode}" linecolor="-1" linewidth="0" seqno="0" headStyle="0" lineStyle="0"/>\n`;
      xml += labelsXml;
      if (xrefsXml) {
        xml += xrefsXml;
      }
      xml += `\t\t\t</connector>\n`;
    }

    const isComm =
      this.ctx.diagram.diagramType === 'communication' ||
      this.ctx.diagram.diagramType === 'collaboration';

    if (isComm) {
      for (const item of this.ctx.communicationMessages) {
        const msg = item.msg;
        const msgEaId = item.msgEaId;
        const connEaId = this.ctx.connEaIdMap.get(item.conn.id)!;
        const sendNode = this.ctx.visibleNodes.find((n) => n.id === item.sendNodeId);
        const recvNode = this.ctx.visibleNodes.find((n) => n.id === item.recvNodeId);
        const sendEaId = this.ctx.nodeEaIdMap.get(item.sendNodeId)!;
        const recvEaId = this.ctx.nodeEaIdMap.get(item.recvNodeId)!;
        const sendLocalId = this.ctx.nodeLocalIdMap.get(item.sendNodeId) || 1001;
        const recvLocalId = this.ctx.nodeLocalIdMap.get(item.recvNodeId) || 1002;
        const sName = sendNode?.name || 'Sender';
        const tName = recvNode?.name || 'Receiver';

        const getModelType = (n?: UmlNodeData) => {
          if (!n) return 'Object';
          if (n.nodeType === 'actor' || n.id?.startsWith('actor_')) return 'Actor';
          if (n.nodeType === 'use_case' || n.id?.startsWith('use_case_') || n.id?.startsWith('uc_')) return 'UseCase';
          return 'Object';
        };

        const sModelType = getModelType(sendNode);
        const tModelType = getModelType(recvNode);

        const seqNum = msg.sequenceNumber || '1';
        const fnName = msg.functionName || 'msg';
        const params = msg.parameters || '';
        const isReturn = !!msg.isReturn;
        const labelText = `${seqNum}: ${fnName}(${params})`;

        xml += `\t\t\t<connector xmi:idref="${msgEaId}" name="${XmiUtils.escapeXml(fnName)}">\n`;
        xml += `\t\t\t\t<source xmi:idref="${sendEaId}">\n`;
        xml += `\t\t\t\t\t<model ea_localid="${sendLocalId}" type="${sModelType}" name="${XmiUtils.escapeXml(sName)}"/>\n`;
        xml += `\t\t\t\t\t<role visibility="Public" targetScope="instance"/>\n`;
        xml += `\t\t\t\t\t<type containment="Unspecified"/>\n`;
        xml += `\t\t\t\t\t<modifiers isOrdered="false" changeable="none" isNavigable="false"/>\n`;
        xml += `\t\t\t\t\t<style value="Union=0;Derived=0;AllowDuplicates=0;Owned=0;Navigable=Non-Navigable;"/>\n`;
        xml += `\t\t\t\t</source>\n`;
        xml += `\t\t\t\t<target xmi:idref="${recvEaId}">\n`;
        xml += `\t\t\t\t\t<model ea_localid="${recvLocalId}" type="${tModelType}" name="${XmiUtils.escapeXml(tName)}"/>\n`;
        xml += `\t\t\t\t\t<role visibility="Public" targetScope="instance"/>\n`;
        xml += `\t\t\t\t\t<type aggregation="none" containment="Unspecified"/>\n`;
        xml += `\t\t\t\t\t<modifiers isOrdered="false" changeable="none" isNavigable="true"/>\n`;
        xml += `\t\t\t\t\t<style value="Union=0;Derived=0;AllowDuplicates=0;Owned=0;Navigable=Navigable;"/>\n`;
        xml += `\t\t\t\t</target>\n`;
        xml += `\t\t\t\t<model ea_localid="${item.localId}"/>\n`;
        xml += `\t\t\t\t<properties name="${XmiUtils.escapeXml(fnName)}" ea_type="Collaboration" direction="Source -&gt; Destination"/>\n`;
        xml += `\t\t\t\t<appearance linemode="1" linecolor="-1" linewidth="0" seqno="${item.seqNo}" headStyle="0" lineStyle="0"/>\n`;
        xml += `\t\t\t\t<labels lt="${XmiUtils.escapeXml(labelText)}"/>\n`;
        xml += `\t\t\t\t<extendedProperties stateflags="IsReturn=false;" virtualInheritance="0" message_link="${connEaId}" diagram="EAID_${this.ctx.diagramGuid}" privatedata1="Synchronous" privatedata2="params=;paramsDlg=${XmiUtils.escapeXml(params)};" privatedata3="Call" privatedata4="${XmiUtils.escapeXml(seqNum)}" privatedata5="${item.geometry}"/>\n`;
        xml += `\t\t\t\t<style/>\n`;
        xml += `\t\t\t\t<xrefs/>\n`;
        xml += `\t\t\t\t<tags/>\n`;
        xml += `\t\t\t</connector>\n`;
      }
    }

    return xml;
  }

  buildPrimitiveTypesXml(): string {
    return (
      `\t\t<primitivetypes>\n` +
      `\t\t\t<packagedElement xmi:type="uml:Package" xmi:id="EAPrimitiveTypesPackage" name="EA_PrimitiveTypes_Package" visibility="public">\n` +
      `\t\t\t\t<packagedElement xmi:type="uml:Package" xmi:id="EAJavaTypesPackage" name="EA_Java_Types_Package" visibility="public">\n` +
      `\t\t\t\t\t<packagedElement xmi:type="uml:PrimitiveType" xmi:id="EAJava_uuid" name="uuid" visibility="public"/>\n` +
      `\t\t\t\t\t<packagedElement xmi:type="uml:PrimitiveType" xmi:id="EAJava_String" name="String" visibility="public"/>\n` +
      `\t\t\t\t\t<packagedElement xmi:type="uml:PrimitiveType" xmi:id="EAJava_int" name="int" visibility="public"/>\n` +
      `\t\t\t\t\t<packagedElement xmi:type="uml:PrimitiveType" xmi:id="EAJava_long" name="long" visibility="public"/>\n` +
      `\t\t\t\t\t<packagedElement xmi:type="uml:PrimitiveType" xmi:id="EAJava_boolean" name="boolean" visibility="public"/>\n` +
      `\t\t\t\t\t<packagedElement xmi:type="uml:PrimitiveType" xmi:id="EAJava_double" name="double" visibility="public"/>\n` +
      `\t\t\t\t\t<packagedElement xmi:type="uml:PrimitiveType" xmi:id="EAJava_float" name="float" visibility="public"/>\n` +
      `\t\t\t\t\t<packagedElement xmi:type="uml:PrimitiveType" xmi:id="EAJava_Date" name="Date" visibility="public"/>\n` +
      `\t\t\t\t\t<packagedElement xmi:type="uml:PrimitiveType" xmi:id="EAJava_void" name="void" visibility="public"/>\n` +
      `\t\t\t\t</packagedElement>\n` +
      `\t\t\t</packagedElement>\n` +
      `\t\t</primitivetypes>\n`
    );
  }

  buildProfilesXml(wrapInEaExtension = true): string {
    if (this.ctx.profileApplications.length === 0) {
      return `\t\t<profiles/>\n`;
    }

    let xml = wrapInEaExtension ? `\t\t<profiles>\n` : '';
    xml += `\t\t\t<uml:Profile xmlns:uml="http://schema.omg.org/spec/UML/2.1" xmlns:xmi="http://schema.omg.org/spec/XMI/2.1" xmi:version="2.1" xmi:id="thecustomprofile" nsPrefix="thecustomprofile" name="thecustomprofile" metamodelReference="mmref01">\n`;
    xml += `\t\t\t\t<ownedComment xmi:type="uml:Comment" xmi:id="comment01" annotatedElement="thecustomprofile">\n`;
    xml += `\t\t\t\t\t<body> Version:1.0</body>\n`;
    xml += `\t\t\t\t</ownedComment>\n`;
    xml += `\t\t\t\t<packageImport xmi:id="mmref01">\n`;
    xml += `\t\t\t\t\t<importedPackage href="http://schema.omg.org/spec/UML/2.1/uml.xml#_0"/>\n`;
    xml += `\t\t\t\t</packageImport>\n`;

    const uniqueStereos = Array.from(new Set(this.ctx.profileApplications.map((p) => p.stereotype)));
    for (const st of uniqueStereos) {
      const app = this.ctx.profileApplications.find((p) => p.stereotype === st);
      if (st === 'extend') {
        xml += `\t\t\t\t<packagedElement xmi:type="uml:Stereotype" xmi:id="extend" name="extend">\n`;
        xml += `\t\t\t\t\t<ownedAttribute xmi:type="uml:Property" xmi:id="extend-base_Extend" name="base_Extend" association="Extend_extend">\n`;
        xml += `\t\t\t\t\t\t<type href="http://schema.omg.org/spec/UML/2.1/Extend"/>\n`;
        xml += `\t\t\t\t\t</ownedAttribute>\n`;
        xml += `\t\t\t\t</packagedElement>\n`;
        xml += `\t\t\t\t<packagedElement xmi:type="uml:Extension" xmi:id="Extend_extend" name="A_Extend_extend" memberEnd="extension_extend extend-base_Extend">\n`;
        xml += `\t\t\t\t\t<ownedEnd xmi:type="uml:ExtensionEnd" xmi:id="extension_extend" name="extension_extend" type="extend" isComposite="true" lower="0" upper="1" memberEnd="extension_extend extend-base_Extend"/>\n`;
        xml += `\t\t\t\t</packagedElement>\n`;
      } else if (st === 'include') {
        xml += `\t\t\t\t<packagedElement xmi:type="uml:Stereotype" xmi:id="include" name="include">\n`;
        xml += `\t\t\t\t\t<ownedAttribute xmi:type="uml:Property" xmi:id="include-base_Include" name="base_Include" association="Include_include">\n`;
        xml += `\t\t\t\t\t\t<type href="http://schema.omg.org/spec/UML/2.1/Include"/>\n`;
        xml += `\t\t\t\t\t</ownedAttribute>\n`;
        xml += `\t\t\t\t</packagedElement>\n`;
        xml += `\t\t\t\t<packagedElement xmi:type="uml:Extension" xmi:id="Include_include" name="A_Include_include" memberEnd="extension_include include-base_Include">\n`;
        xml += `\t\t\t\t\t<ownedEnd xmi:type="uml:ExtensionEnd" xmi:id="extension_include" name="extension_include" type="include" isComposite="true" lower="0" upper="1" memberEnd="extension_include include-base_Include"/>\n`;
        xml += `\t\t\t\t</packagedElement>\n`;
      } else if (app?.baseType === 'base_Component') {
        xml += `\t\t\t\t<packagedElement xmi:type="uml:Stereotype" xmi:id="${st}" name="${st}">\n`;
        xml += `\t\t\t\t\t<ownedAttribute xmi:type="uml:Property" xmi:id="${st}-base_Component" name="base_Component" association="Component_${st}">\n`;
        xml += `\t\t\t\t\t\t<type href="http://schema.omg.org/spec/UML/2.1/Component"/>\n`;
        xml += `\t\t\t\t\t</ownedAttribute>\n`;
        xml += `\t\t\t\t</packagedElement>\n`;
        xml += `\t\t\t\t<packagedElement xmi:type="uml:Extension" xmi:id="Component_${st}" name="A_Component_${st}" memberEnd="extension_${st} ${st}-base_Component">\n`;
        xml += `\t\t\t\t\t<ownedEnd xmi:type="uml:ExtensionEnd" xmi:id="extension_${st}" name="extension_${st}" type="${st}" isComposite="true" lower="0" upper="1" memberEnd="extension_${st} ${st}-base_Component"/>\n`;
        xml += `\t\t\t\t</packagedElement>\n`;
      } else {
        xml += `\t\t\t\t<packagedElement xmi:type="uml:Stereotype" xmi:id="${st}" name="${st}">\n`;
        xml += `\t\t\t\t\t<ownedAttribute xmi:type="uml:Property" xmi:id="base_Class_${st}" name="base_Class" association="Class_${st}">\n`;
        xml += `\t\t\t\t\t\t<type href="http://schema.omg.org/spec/UML/2.1/uml.xml#Class"/>\n`;
        xml += `\t\t\t\t\t</ownedAttribute>\n`;
        xml += `\t\t\t\t</packagedElement>\n`;
        xml += `\t\t\t\t<packagedElement xmi:type="uml:Extension" xmi:id="Class_${st}" name="A_Class_${st}" memberEnd="extension_${st} base_Class_${st}">\n`;
        xml += `\t\t\t\t\t<ownedEnd xmi:type="uml:ExtensionEnd" xmi:id="extension_${st}" name="extension_${st}" type="${st}" isComposite="true" lower="0" upper="1" memberEnd="extension_${st} base_Class_${st}"/>\n`;
        xml += `\t\t\t\t</packagedElement>\n`;
      }
    }
    xml += `\t\t\t</uml:Profile>\n`;
    if (wrapInEaExtension) xml += `\t\t</profiles>\n`;
    return xml;
  }
}
