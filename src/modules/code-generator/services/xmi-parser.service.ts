import { Injectable, BadRequestException } from '@nestjs/common';
import { XMLParser } from 'fast-xml-parser';
import {
  DiagramAstData,
  UmlNodeData,
  UmlConnectionData,
  UmlAttributeData,
  UmlMethodData,
} from './xmi-exporter.service';
import { UmlStereotype } from '../../diagrams/entities/uml-stereotype.enum';

@Injectable()
export class XmiParserService {
  private readonly parser: XMLParser;

  constructor() {
    this.parser = new XMLParser({
      ignoreAttributes: false,
      attributeNamePrefix: '@_',
      allowBooleanAttributes: true,
      parseAttributeValue: false,
      trimValues: true,
    });
  }

  /**
   * Parsea contenido XMI 2.1 (de Enterprise Architect u otras herramientas CASE)
   * y construye un AST de diagrama UML completo y listo para Foblex Flow y PostgreSQL.
   */
  parseXmi(xmlContent: string): DiagramAstData {
    if (!xmlContent || xmlContent.trim().length === 0) {
      throw new BadRequestException('El contenido XMI está vacío.');
    }

    let parsed: any;
    try {
      parsed = this.parser.parse(xmlContent);
    } catch (err: any) {
      throw new BadRequestException(`Error al parsear estructura XML: ${err?.message || err}`);
    }

    const xmiRoot = parsed['xmi:XMI'] || parsed['XMI'] || parsed;
    if (!xmiRoot) {
      throw new BadRequestException('Documento XML no contiene nodo raíz XMI válido.');
    }

    // 1. Extraer nombre del modelo/diagrama
    let diagramName = 'Diagrama Importado';
    const umlModel = xmiRoot['uml:Model'] || xmiRoot['Model'];
    if (umlModel && umlModel['@_name']) {
      diagramName = umlModel['@_name'];
    }

    // 2. Extraer mapas de geometría desde <xmi:Extension><diagrams><diagram><elements>
    const geometryMap = new Map<string, { left: number; top: number; width: number; height: number; color?: string }>();
    const connectorLabelsMap = new Map<string, { name?: string; sMult?: string; tMult?: string }>();

    try {
      this.extractDiagramGeometry(xmiRoot, geometryMap, connectorLabelsMap);
    } catch (e) {
      // Si falla la extracción de diagramas, continúa con layout automático
    }

    // 3. Extraer metadatos de elementos de Enterprise Architect (sType, estereotipos BCE, perfiles)
    const eaElementMetaMap = this.extractEaElementMeta(xmiRoot);

    // 4. Extraer Clases, Actores y Elementos
    const nodeMap = new Map<string, UmlNodeData>();
    const rawPackagedElements = this.collectPackagedElements(umlModel);

    let gridIndex = 0;
    for (const elem of rawPackagedElements) {
      const type = elem['@_xmi:type'] || elem['@_type'];
      const id = elem['@_xmi:id'] || elem['@_id'];
      const name = elem['@_name'];

      if (!id) continue;

      // A) Actores UML (Casos de Uso, Análisis de Clases)
      if (type === 'uml:Actor' || type === 'Actor') {
        let pos = { x: 80 + (gridIndex % 3) * 280, y: 80 + Math.floor(gridIndex / 3) * 220 };
        let width = 65;
        let height = 95;

        if (geometryMap.has(id)) {
          const g = geometryMap.get(id)!;
          pos = { x: g.left, y: g.top };
          if (g.width > 20) width = g.width;
          if (g.height > 20) height = g.height;
        }

        const customActorColor = geometryMap.get(id)?.color || eaElementMetaMap.get(id)?.color;
        const nodeData: UmlNodeData = {
          id,
          name: (name || `Actor_${gridIndex + 1}`).trim(),
          position: pos,
          width,
          height,
          nodeType: 'actor',
          stereotype: null,
          color: customActorColor || '#FEF2DD',
          attributes: [],
          methods: [],
          isAnchor: false,
        };

        nodeMap.set(id, nodeData);
        gridIndex++;
        continue;
      }

      // B) Clases UML y Clases Estereotipadas (BCE / Robustez)
      if (type === 'uml:Class' || type === 'uml:AssociationClass' || type === 'Class') {
        const meta = eaElementMetaMap.get(id);

        if (meta?.sType === 'Actor') {
          let pos = { x: 80 + (gridIndex % 3) * 280, y: 80 + Math.floor(gridIndex / 3) * 220 };
          let width = 65;
          let height = 95;

          if (geometryMap.has(id)) {
            const g = geometryMap.get(id)!;
            pos = { x: g.left, y: g.top };
            if (g.width > 20) width = g.width;
            if (g.height > 20) height = g.height;
          }

          const customActorMetaColor = geometryMap.get(id)?.color || meta?.color;
          const nodeData: UmlNodeData = {
            id,
            name: (name || meta?.name || `Actor_${gridIndex + 1}`).trim(),
            position: pos,
            width,
            height,
            nodeType: 'actor',
            stereotype: null,
            color: customActorMetaColor || '#FEF2DD',
            attributes: [],
            methods: [],
            isAnchor: false,
          };

          nodeMap.set(id, nodeData);
          gridIndex++;
          continue;
        }

        let nodeType = 'class';
        let stereotype: string | null = null;
        const s = (meta?.stereotype || '').toLowerCase().trim();

        if (s === 'entity.') {
          nodeType = 'class';
          stereotype = UmlStereotype.ENTITY_DOT;
        } else if (s === 'controller.') {
          nodeType = 'class';
          stereotype = UmlStereotype.CONTROLLER_DOT;
        } else if (s === 'ui') {
          nodeType = 'class';
          stereotype = UmlStereotype.UI;
        } else if (s === 'boundary') {
          nodeType = 'boundary';
          stereotype = UmlStereotype.BOUNDARY;
        } else if (s === 'control' || s === 'controller') {
          nodeType = 'control';
          stereotype = UmlStereotype.CONTROL;
        } else if (s === 'entity') {
          nodeType = 'entity';
          stereotype = UmlStereotype.ENTITY;
        } else if (meta?.stereotype) {
          const match = Object.values(UmlStereotype).find(
            (v) => (v as string).toLowerCase() === s,
          );
          stereotype = match || meta.stereotype;
        }

        const attributes = this.extractAttributes(elem);
        const methods = this.extractMethods(elem);

        // Coordenadas
        let pos = { x: 80 + (gridIndex % 3) * 280, y: 80 + Math.floor(gridIndex / 3) * 220 };
        let width = 220;
        let height = 120;

        if (geometryMap.has(id)) {
          const g = geometryMap.get(id)!;
          pos = { x: g.left, y: g.top };
          if (g.width > 40) width = g.width;
          if (g.height > 30) height = g.height;
        }

        const customClassColor = geometryMap.get(id)?.color || meta?.color;
        const defaultClassColor = (nodeType === 'boundary' || nodeType === 'control' || nodeType === 'entity') ? '#DDF4F5' : '#FDFAF3';
        const nodeData: UmlNodeData = {
          id,
          name: (name || meta?.name || `Class_${gridIndex + 1}`).trim(),
          position: pos,
          width,
          height,
          nodeType,
          stereotype,
          color: customClassColor || defaultClassColor,
          attributes,
          methods,
          isAnchor: false,
        };

        nodeMap.set(id, nodeData);
        gridIndex++;
      }
    }

    // C) Elementos declarados en extensión de EA no presentes en packagedElements
    for (const [eId, meta] of eaElementMetaMap.entries()) {
      if (!nodeMap.has(eId) && (meta.sType === 'Actor' || meta.sType === 'Class')) {
        const isActor = meta.sType === 'Actor';
        let pos = { x: 80 + (gridIndex % 3) * 280, y: 80 + Math.floor(gridIndex / 3) * 220 };
        let width = isActor ? 65 : 220;
        let height = isActor ? 95 : 120;

        if (geometryMap.has(eId)) {
          const g = geometryMap.get(eId)!;
          pos = { x: g.left, y: g.top };
          if (g.width > 20) width = g.width;
          if (g.height > 20) height = g.height;
        }

        let nodeType = isActor ? 'actor' : 'class';
        let stereotype: string | null = null;
        const s = (meta.stereotype || '').toLowerCase().trim();

        if (s === 'entity.') {
          nodeType = 'class';
          stereotype = UmlStereotype.ENTITY_DOT;
        } else if (s === 'controller.') {
          nodeType = 'class';
          stereotype = UmlStereotype.CONTROLLER_DOT;
        } else if (s === 'ui') {
          nodeType = 'class';
          stereotype = UmlStereotype.UI;
        } else if (s === 'boundary') {
          nodeType = 'boundary';
          stereotype = UmlStereotype.BOUNDARY;
        } else if (s === 'control' || s === 'controller') {
          nodeType = 'control';
          stereotype = UmlStereotype.CONTROL;
        } else if (s === 'entity') {
          nodeType = 'entity';
          stereotype = UmlStereotype.ENTITY;
        } else if (meta.stereotype) {
          const match = Object.values(UmlStereotype).find(
            (v) => (v as string).toLowerCase() === s,
          );
          stereotype = match || meta.stereotype;
        }

        const customExtColor = geometryMap.get(eId)?.color || meta?.color;
        const defaultExtColor = isActor ? '#FEF2DD' : ((nodeType === 'boundary' || nodeType === 'control' || nodeType === 'entity') ? '#DDF4F5' : '#FDFAF3');
        nodeMap.set(eId, {
          id: eId,
          name: (meta.name || (isActor ? `Actor_${gridIndex + 1}` : `Class_${gridIndex + 1}`)).trim(),
          position: pos,
          width,
          height,
          nodeType,
          stereotype,
          color: customExtColor || defaultExtColor,
          attributes: [],
          methods: [],
          isAnchor: false,
        });
        gridIndex++;
      }
    }

    // 5. Extraer Conexiones (Asociaciones, Generalizaciones, etc.)
    const connections: UmlConnectionData[] = [];
    const connectionSet = new Set<string>();

    for (const elem of rawPackagedElements) {
      const type = elem['@_xmi:type'] || elem['@_type'];
      const id = elem['@_xmi:id'] || elem['@_id'];
      const name = elem['@_name'];

      // A) Asociaciones UML
      if (type === 'uml:Association' || type === 'Association') {
        const connData = this.parseAssociation(elem, nodeMap, connectorLabelsMap);
        if (connData && !connectionSet.has(connData.id)) {
          connectionSet.add(connData.id);
          connections.push(connData);
        }
      }

      // B) Generalizaciones internas en clases
      if (type === 'uml:Class' || type === 'Class') {
        const genConns = this.parseClassGeneralizations(elem, nodeMap);
        for (const gc of genConns) {
          if (!connectionSet.has(gc.id)) {
            connectionSet.add(gc.id);
            connections.push(gc);
          }
        }
      }
    }

    // C) Conectores de la extensión de EA (si no se encontraron en <uml:Model>)
    const eaConnectors = this.extractEaExtensionConnectors(xmiRoot, nodeMap);
    for (const ec of eaConnectors) {
      if (!connectionSet.has(ec.id)) {
        connectionSet.add(ec.id);
        connections.push(ec);
      }
    }

    // D) Reconstruir tablas intermedias / Association Classes (ancla y enlace discontinuo)
    this.resolveAssociationClasses(xmiRoot, rawPackagedElements, nodeMap, connections, connectionSet);

    // Determinar tipo de diagrama inferido
    let hasActor = false;
    let hasBce = false;
    for (const node of nodeMap.values()) {
      if (node.nodeType === 'actor') hasActor = true;
      if (node.nodeType === 'boundary' || node.nodeType === 'control' || node.nodeType === 'entity') hasBce = true;
    }
    const diagramType = (hasActor || hasBce) ? 'class_analysis' : 'class';

    return {
      name: diagramName,
      diagramType,
      nodes: Array.from(nodeMap.values()),
      connections,
      defaultLineStyle: 'segment',
    };
  }

  private collectPackagedElements(modelRoot: any): any[] {
    const list: any[] = [];
    if (!modelRoot) return list;

    const traverse = (node: any) => {
      if (!node) return;

      const pkged = node['packagedElement'] || node['ownedMember'];
      if (pkged) {
        if (Array.isArray(pkged)) {
          for (const item of pkged) {
            list.push(item);
            traverse(item);
          }
        } else if (typeof pkged === 'object') {
          list.push(pkged);
          traverse(pkged);
        }
      }
    };

    traverse(modelRoot);
    return list;
  }

  private extractAttributes(classElem: any): UmlAttributeData[] {
    const attrs: UmlAttributeData[] = [];
    const ownedAttributes = classElem['ownedAttribute'] || classElem['attribute'];
    if (!ownedAttributes) return attrs;

    const rawList = Array.isArray(ownedAttributes) ? ownedAttributes : [ownedAttributes];
    for (const raw of rawList) {
      const name = raw['@_name'];
      if (!name) continue;

      let type = 'String';
      const typeElem = raw['type'];
      if (typeElem) {
        if (typeElem['@_xmi:idref']) {
          type = this.cleanTypeName(typeElem['@_xmi:idref']);
        } else if (typeElem['@_name']) {
          type = typeElem['@_name'];
        } else if (typeof typeElem === 'string') {
          type = this.cleanTypeName(typeElem);
        }
      } else if (raw['@_type']) {
        type = this.cleanTypeName(raw['@_type']);
      }

      const visibility = raw['@_visibility'] || 'private';
      const isUnique = raw['@_isUnique'] === 'true' || raw['@_isUnique'] === true;

      attrs.push({
        name,
        type: this.mapJavaTypeToUml(type),
        visibility,
        isPk: isUnique && (name.toLowerCase().endsWith('id') || name.toLowerCase() === 'id'),
        isNullable: false,
      });
    }

    return attrs;
  }

  private extractMethods(classElem: any): UmlMethodData[] {
    const methods: UmlMethodData[] = [];
    const ownedOperations = classElem['ownedOperation'] || classElem['operation'];
    if (!ownedOperations) return methods;

    const rawList = Array.isArray(ownedOperations) ? ownedOperations : [ownedOperations];
    for (const raw of rawList) {
      const name = raw['@_name'];
      if (!name) continue;

      let returnType = 'void';
      const paramList: string[] = [];

      const rawParams = raw['ownedParameter'] || raw['parameter'];
      if (rawParams) {
        const pList = Array.isArray(rawParams) ? rawParams : [rawParams];
        for (const p of pList) {
          const pName = p['@_name'] || 'param';
          const pDirection = p['@_direction'];
          let pType = 'String';

          if (p['type'] && p['type']['@_xmi:idref']) {
            pType = this.cleanTypeName(p['type']['@_xmi:idref']);
          } else if (p['@_type']) {
            pType = this.cleanTypeName(p['@_type']);
          }

          pType = this.mapJavaTypeToUml(pType);

          if (pDirection === 'return' || pName === 'return') {
            returnType = pType;
          } else {
            paramList.push(`${pName}: ${pType}`);
          }
        }
      }

      methods.push({
        name,
        returnType,
        parameters: paramList.join(', '),
        visibility: raw['@_visibility'] || 'public',
      });
    }

    return methods;
  }

  private parseAssociation(
    assocElem: any,
    nodeMap: Map<string, UmlNodeData>,
    connectorLabelsMap: Map<string, any>,
  ): UmlConnectionData | null {
    const id = assocElem['@_xmi:id'] || assocElem['@_id'] || `conn_${Date.now()}`;
    const name = assocElem['@_name'] || '';

    // Priorizar ownedEnd con definiciones de tipo
    let ends = assocElem['ownedEnd'];
    if (!ends || (Array.isArray(ends) && ends.length < 2)) {
      ends = assocElem['memberEnd'] || ends;
    }
    if (!ends) return null;

    const rawEnds = (Array.isArray(ends) ? ends : [ends]).filter((e: any) => !!e);
    const endsWithTypes = rawEnds.filter((e: any) => !!e.type || !!e['@_type']);
    const listToUse = endsWithTypes.length >= 2 ? endsWithTypes : rawEnds;

    if (listToUse.length < 2) return null;

    let sourceNodeId = '';
    let targetNodeId = '';
    let sourceMultiplicity = '';
    let targetMultiplicity = '';
    let aggregationType = 'none';

    const end0 = listToUse[0];
    const end1 = listToUse[1];

    const typeId0 = end0.type ? (end0.type['@_xmi:idref'] || end0.type['@_type'] || (typeof end0.type === 'string' ? end0.type : '')) : (end0['@_type'] || '');
    const typeId1 = end1.type ? (end1.type['@_xmi:idref'] || end1.type['@_type'] || (typeof end1.type === 'string' ? end1.type : '')) : (end1['@_type'] || '');

    const id0 = (end0['@_xmi:id'] || end0['@_id'] || '').toLowerCase();
    const id1 = (end1['@_xmi:id'] || end1['@_id'] || '').toLowerCase();

    if (id0.includes('src') || id1.includes('dst')) {
      sourceNodeId = typeId0;
      targetNodeId = typeId1;
      sourceMultiplicity = this.extractMultiplicity(end0);
      targetMultiplicity = this.extractMultiplicity(end1);
      if (end0['@_aggregation'] && end0['@_aggregation'] !== 'none') aggregationType = end0['@_aggregation'];
      if (end1['@_aggregation'] && end1['@_aggregation'] !== 'none') aggregationType = end1['@_aggregation'];
    } else if (id1.includes('src') || id0.includes('dst')) {
      sourceNodeId = typeId1;
      targetNodeId = typeId0;
      sourceMultiplicity = this.extractMultiplicity(end1);
      targetMultiplicity = this.extractMultiplicity(end0);
      if (end1['@_aggregation'] && end1['@_aggregation'] !== 'none') aggregationType = end1['@_aggregation'];
      if (end0['@_aggregation'] && end0['@_aggregation'] !== 'none') aggregationType = end0['@_aggregation'];
    } else {
      sourceNodeId = typeId0;
      targetNodeId = typeId1;
      sourceMultiplicity = this.extractMultiplicity(end0);
      targetMultiplicity = this.extractMultiplicity(end1);
      if (end0['@_aggregation'] && end0['@_aggregation'] !== 'none') aggregationType = end0['@_aggregation'];
      if (end1['@_aggregation'] && end1['@_aggregation'] !== 'none') aggregationType = end1['@_aggregation'];
    }

    // Validar que ambos nodos existan
    if (!nodeMap.has(sourceNodeId) || !nodeMap.has(targetNodeId)) {
      return null;
    }

    // Determinar tipo de relación UML
    let type = 'association';
    if (aggregationType === 'composite') {
      type = 'composition';
    } else if (aggregationType === 'shared') {
      type = 'aggregation';
    }

    // Buscar multiplicidades en el mapa de labels si no se hallaron
    if (connectorLabelsMap.has(id)) {
      const lbl = connectorLabelsMap.get(id)!;
      if (!sourceMultiplicity && lbl.sMult) sourceMultiplicity = lbl.sMult;
      if (!targetMultiplicity && lbl.tMult) targetMultiplicity = lbl.tMult;
    }

    return {
      id,
      sourceNodeId,
      targetNodeId,
      sourceId: `${sourceNodeId}_right`,
      targetId: `${targetNodeId}_left`,
      type,
      name: name || undefined,
      sourceMultiplicity,
      targetMultiplicity,
      lineStyle: 'segment',
    };
  }

  private parseClassGeneralizations(classElem: any, nodeMap: Map<string, UmlNodeData>): UmlConnectionData[] {
    const conns: UmlConnectionData[] = [];
    const sourceId = classElem['@_xmi:id'] || classElem['@_id'];
    if (!sourceId || !nodeMap.has(sourceId)) return conns;

    const generalizations = classElem['generalization'];
    if (!generalizations) return conns;

    const rawList = Array.isArray(generalizations) ? generalizations : [generalizations];
    for (const g of rawList) {
      const targetId = g['@_general'] || (g['general'] && g['general']['@_xmi:idref']);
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

  private extractEaExtensionConnectors(xmiRoot: any, nodeMap: Map<string, UmlNodeData>): UmlConnectionData[] {
    const conns: UmlConnectionData[] = [];
    const ext = xmiRoot['xmi:Extension'] || xmiRoot['Extension'];
    if (!ext) return conns;

    const connectorsContainer = ext['connectors'];
    if (!connectorsContainer) return conns;

    const connectorList = connectorsContainer['connector'];
    if (!connectorList) return conns;

    const rawList = Array.isArray(connectorList) ? connectorList : [connectorList];
    for (const c of rawList) {
      const id = c['@_xmi:idref'] || c['@_id'] || `conn_${Date.now()}`;
      const source = c['source'];
      const target = c['target'];
      if (!source || !target) continue;

      const sourceId = source['@_xmi:idref'] || (source['model'] && source['model']['@_ea_localid']);
      const targetId = target['@_xmi:idref'] || (target['model'] && target['model']['@_ea_localid']);

      if (!sourceId || !targetId || !nodeMap.has(sourceId) || !nodeMap.has(targetId)) continue;

      const eaProps = c['properties'] || {};
      const eaType = eaProps['@_ea_type'] || 'Association';

      let type = 'association';
      if (eaType === 'Generalization') type = 'generalization';
      else if (eaType === 'Realisation') type = 'realization';
      else if (eaType === 'Dependency') type = 'dependency';

      const srcType = source['type'] || {};
      const tgtType = target['type'] || {};
      if (srcType['@_aggregation'] === 'composite' || tgtType['@_aggregation'] === 'composite') {
        type = 'composition';
      } else if (srcType['@_aggregation'] === 'shared' || tgtType['@_aggregation'] === 'shared') {
        type = 'aggregation';
      }

      const labels = c['labels'] || {};
      const sMult = labels['@_lb'] || srcType['@_multiplicity'] || '';
      const tMult = labels['@_rb'] || tgtType['@_multiplicity'] || '';
      const name = labels['@_mb'] || undefined;

      conns.push({
        id,
        sourceNodeId: sourceId,
        targetNodeId: targetId,
        sourceId: `${sourceId}_right`,
        targetId: `${targetId}_left`,
        type,
        name,
        sourceMultiplicity: sMult,
        targetMultiplicity: tMult,
        lineStyle: 'segment',
      });
    }

    return conns;
  }

  private extractEaElementMeta(xmiRoot: any): Map<string, { sType?: string; stereotype?: string; name?: string; color?: string }> {
    const metaMap = new Map<string, { sType?: string; stereotype?: string; name?: string; color?: string }>();
    const ext = xmiRoot['xmi:Extension'] || xmiRoot['Extension'];
    if (!ext) return metaMap;

    const elements = ext['elements']?.['element'];
    if (elements) {
      const list = Array.isArray(elements) ? elements : [elements];
      for (const el of list) {
        const idref = el['@_xmi:idref'] || el['@_id'];
        if (!idref) continue;
        const props = el['properties'];
        const sType = props ? props['@_sType'] : undefined;
        const stereotype = props ? props['@_stereotype'] : undefined;
        const name = el['@_name'];

        let color: string | undefined;
        const styleElem = el['style'];
        const appearance = styleElem ? styleElem['@_appearance'] : undefined;
        if (appearance) {
          const match = appearance.match(/BackColor=(-?\d+)/);
          if (match && match[1] !== '-1' && match[1] !== '0') {
            const val = parseInt(match[1], 10);
            if (!isNaN(val) && val > 0) {
              color = this.eaColorToHex(val);
            }
          }
        }

        metaMap.set(idref, { sType, stereotype, name, color });
      }
    }

    // Perfiles personalizados de EA (ej: <thecustomprofile:Entity. base_Class="..."/>)
    for (const key of Object.keys(xmiRoot)) {
      if (key.includes(':')) {
        const tagParts = key.split(':');
        const tagStereotype = tagParts[1];
        const entries = Array.isArray(xmiRoot[key]) ? xmiRoot[key] : [xmiRoot[key]];
        for (const entry of entries) {
          if (entry && typeof entry === 'object') {
            const baseClass = entry['@_base_Class'];
            if (baseClass) {
              const existing = metaMap.get(baseClass) || {};
              existing.stereotype = existing.stereotype || tagStereotype;
              metaMap.set(baseClass, existing);
            }
          }
        }
      }
    }

    return metaMap;
  }

  private extractDiagramGeometry(
    xmiRoot: any,
    geometryMap: Map<string, { left: number; top: number; width: number; height: number; color?: string }>,
    connectorLabelsMap: Map<string, { name?: string; sMult?: string; tMult?: string }>,
  ): void {
    const ext = xmiRoot['xmi:Extension'] || xmiRoot['Extension'];
    if (!ext) return;

    const diagrams = ext['diagrams'];
    if (!diagrams) return;

    const diagramList = diagrams['diagram'];
    if (!diagramList) return;

    const primaryDiagram = Array.isArray(diagramList) ? diagramList[0] : diagramList;
    if (!primaryDiagram) return;

    const elementsContainer = primaryDiagram['elements'];
    if (!elementsContainer) return;

    const elementList = elementsContainer['element'];
    if (!elementList) return;

    const rawList = Array.isArray(elementList) ? elementList : [elementList];
    for (const elem of rawList) {
      const subject = elem['@_subject'];
      const geometry = elem['@_geometry'];
      const style = elem['@_style'];

      let color: string | undefined;
      if (style) {
        const bcolMatch = style.match(/BCol=(-?\d+)/);
        if (bcolMatch && bcolMatch[1] !== '-1' && bcolMatch[1] !== '0') {
          const val = parseInt(bcolMatch[1], 10);
          if (!isNaN(val) && val > 0) {
            color = this.eaColorToHex(val);
          }
        }
      }

      if (subject && geometry) {
        // Parsear: Left=54;Top=21;Right=168;Bottom=112;
        const leftMatch = geometry.match(/Left=(-?\d+)/);
        const topMatch = geometry.match(/Top=(-?\d+)/);
        const rightMatch = geometry.match(/Right=(-?\d+)/);
        const bottomMatch = geometry.match(/Bottom=(-?\d+)/);

        if (leftMatch && topMatch && rightMatch && bottomMatch) {
          const left = parseInt(leftMatch[1], 10);
          const top = parseInt(topMatch[1], 10);
          const right = parseInt(rightMatch[1], 10);
          const bottom = parseInt(bottomMatch[1], 10);

          geometryMap.set(subject, {
            left: Math.max(20, left),
            top: Math.max(20, top),
            width: Math.max(20, right - left),
            height: Math.max(20, bottom - top),
            color,
          });
        }
      }
    }
  }

  private extractMultiplicity(endElem: any): string {
    const lowerElem = endElem['lowerValue'];
    const upperElem = endElem['upperValue'];

    if (!lowerElem && !upperElem) return '';

    const lower = lowerElem ? (lowerElem['@_value'] !== undefined ? String(lowerElem['@_value']) : '1') : '';
    const upper = upperElem ? (upperElem['@_value'] !== undefined ? String(upperElem['@_value']) : '1') : '';

    if (lower === '0' && (upper === '-1' || upper === '*')) return '0..*';
    if (lower === '1' && (upper === '-1' || upper === '*')) return '1..*';
    if (lower === '0' && upper === '1') return '0..1';
    if (lower === '1' && upper === '1') return '1';
    if (upper === '-1') return '*';
    if (lower && upper && lower !== upper) return `${lower}..${upper}`;
    return upper || lower || '';
  }

  private cleanTypeName(raw: string): string {
    if (!raw) return 'String';
    return raw.replace(/^EAJava_/, '').replace(/^uml:/, '');
  }

  private mapJavaTypeToUml(type: string): string {
    const lower = (type || '').toLowerCase().trim();
    if (lower === 'uuid') return 'UUID';
    if (lower === 'string' || lower === 'text' || lower === 'varchar') return 'String';
    if (lower === 'int' || lower === 'integer') return 'Integer';
    if (lower === 'long' || lower === 'bigint') return 'Long';
    if (lower === 'bool' || lower === 'boolean') return 'Boolean';
    if (lower === 'double') return 'Double';
    if (lower === 'float') return 'Float';
    if (lower === 'bigdecimal' || lower === 'decimal' || lower === 'numeric') return 'BigDecimal';
    if (lower === 'localdate' || lower === 'date') return 'LocalDate';
    if (lower === 'localdatetime' || lower === 'timestamp') return 'LocalDateTime';
    if (lower === 'void') return 'void';
    return type || 'String';
  }

  private resolveAssociationClasses(
    xmiRoot: any,
    rawPackagedElements: any[],
    nodeMap: Map<string, UmlNodeData>,
    connections: UmlConnectionData[],
    connectionSet: Set<string>,
  ): void {
    const ext = xmiRoot['xmi:Extension'] || xmiRoot['Extension'];
    const pairings: Array<{ assocNodeId: string; mainConnId?: string; sourceId?: string; targetId?: string }> = [];

    // 1. Desde conectores de EA Extension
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

    // 2. Desde elementos de EA Extension
    if (ext && ext['elements'] && ext['elements']['element']) {
      const rawElemList = Array.isArray(ext['elements']['element'])
        ? ext['elements']['element']
        : [ext['elements']['element']];
      for (const e of rawElemList) {
        const eId = e['@_xmi:idref'] || e['@_id'];
        const assocConnId = e['extendedProperties']?.['@_conID'] || e['extendedProperties']?.['@_associationclass'];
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
            const tId = end?.type?.['@_xmi:idref'] || end?.type?.['@_type'] || end?.['@_type'];
            if (tId && nodeMap.has(tId)) {
              typeIds.push(tId);
            }
          }
          if (typeIds.length >= 2) {
            pairings.push({ assocNodeId: id, sourceId: typeIds[0], targetId: typeIds[1] });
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
        mainConn = connections.find(c => c.id === pair.mainConnId);
      }
      if (!mainConn && pair.sourceId && pair.targetId) {
        mainConn = connections.find(c =>
          (c.sourceNodeId === pair.sourceId && c.targetNodeId === pair.targetId) ||
          (c.sourceNodeId === pair.targetId && c.targetNodeId === pair.sourceId),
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

      if (mainConn.assocAnchorNodeId && nodeMap.has(mainConn.assocAnchorNodeId)) continue;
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

  private eaColorToHex(val: number): string {
    const r = val & 0xFF;
    const g = (val >> 8) & 0xFF;
    const b = (val >> 16) & 0xFF;
    return '#' + [r, g, b].map(x => x.toString(16).padStart(2, '0')).join('').toUpperCase();
  }
}
