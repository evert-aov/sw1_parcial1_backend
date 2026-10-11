import { UmlStereotype } from '../../diagrams/entities/uml-stereotype.enum';
import { Injectable, BadRequestException } from '@nestjs/common';
import { XMLParser } from 'fast-xml-parser';
import { DiagramAstData } from './xmi/xmi-shared.types';
import { XmiUtils } from './xmi/xmi-utils';
import { XmiGeometryExtractor } from './xmi/xmi-geometry-extractor';
import { XmiMetadataExtractor } from './xmi/xmi-metadata-extractor';
import { XmiNodeExtractor } from './xmi/xmi-node-extractor';
import { XmiConnectionExtractor } from './xmi/xmi-connection-extractor';

@Injectable()
export class XmiParserService {
  private readonly parser: XMLParser;
  private readonly geometryExtractor = new XmiGeometryExtractor();
  private readonly metadataExtractor = new XmiMetadataExtractor();
  private readonly nodeExtractor = new XmiNodeExtractor();
  private readonly connectionExtractor = new XmiConnectionExtractor();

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
  parseXmi(xmlContent: string | Buffer): DiagramAstData {
    if (!xmlContent || (typeof xmlContent === 'string' && xmlContent.trim().length === 0)) {
      throw new BadRequestException('El contenido XMI está vacío.');
    }

    const decodedXml = XmiUtils.autoDecodeXml(xmlContent);

    let parsed: any;
    try {
      parsed = this.parser.parse(decodedXml);
    } catch (err: any) {
      throw new BadRequestException(
        `Error al parsear estructura XML: ${err?.message || err}`,
      );
    }

    const xmiRoot = parsed['xmi:XMI'] || parsed['XMI'] || parsed;
    if (!xmiRoot) {
      throw new BadRequestException(
        'Documento XML no contiene nodo raíz XMI válido.',
      );
    }

    // 1. Nombre del modelo o diagrama
    let diagramName = 'Diagrama Importado';
    const umlModel = xmiRoot['uml:Model'] || xmiRoot['Model'];
    if (umlModel && umlModel['@_name']) {
      diagramName = umlModel['@_name'];
    }

    // 2. Extraer geometría y etiquetas desde el diagrama de EA
    const { geometryMap, connectorLabelsMap, diagramMeta } =
      this.geometryExtractor.extractGeometry(xmiRoot);

    if (diagramMeta?.name) {
      diagramName = diagramMeta.name;
    }

    // 3. Extraer metadatos de elementos de Enterprise Architect y perfiles
    const eaElementMetaMap = this.metadataExtractor.extractMetadata(xmiRoot);

    // 4. Recolectar packagedElements de forma recursiva
    const rawPackagedElements = this.collectPackagedElements(umlModel);

    // EA metadata supplies sequence participants, including the actor classifier.
    // In UML-only files, a represented classifier is reused instead of duplicating it.
    const elementsById = new Map(rawPackagedElements.map((element) => [
      element['@_xmi:id'] || element['@_id'], element,
    ]));
    const nodeElements = rawPackagedElements.filter((element) => {
      const type = element['@_xmi:type'] || element['@_type'];
      if (type !== 'uml:Lifeline' && type !== 'Lifeline') return true;
      const property = elementsById.get(element['@_represents']);
      const classifier = property?.type?.['@_xmi:idref'] || property?.['@_type'];
      return eaElementMetaMap.size === 0 && !elementsById.has(classifier);
    });

    // 5. Extraer Nodos (Actores, Clases, Casos de Uso, BCE, elementos de extensión)
    const nodeMap = this.nodeExtractor.extractNodes(
      nodeElements,
      geometryMap,
      eaElementMetaMap,
    );

    // 6. Extraer Conexiones (Asociaciones, Generalizaciones, Conectores EA, Clases Asociativas, Extend, Include)
    const connections = this.connectionExtractor.extractConnections(
      rawPackagedElements,
      xmiRoot,
      nodeMap,
      connectorLabelsMap,
    );

    // 7. Inferir tipo de diagrama
    let hasActor = false;
    let hasUseCase = false;
    let hasCommStereo = false;
    let hasAnalysisStereo = false;
    const hasMessages = connections.some(
      (c) => c.messages && c.messages.length > 0,
    );

    for (const node of nodeMap.values()) {
      if (node.nodeType === 'actor') hasActor = true;
      if (node.nodeType === 'use_case') hasUseCase = true;
      const s = (node.stereotype || '').toLowerCase().trim();
      const nt = (node.nodeType || '').toLowerCase().trim();
      if (
        s === 'boundary' ||
        s === 'control' ||
        s === 'entity' ||
        nt === 'boundary' ||
        nt === 'control' ||
        nt === 'entity'
      ) {
        hasCommStereo = true;
      }
      if (s === 'ui' || s === 'controller.' || s === 'entity.') {
        hasAnalysisStereo = true;
      }
    }

    let diagramType = 'class';
    const eaDiagType = (diagramMeta?.type || '').toLowerCase();
    const hasSequenceConn = connections.some(
      (c) =>
        c.type === 'sync' ||
        c.type === 'reply' ||
        c.type === 'async' ||
        c.type === 'create' ||
        c.sourceId?.includes('_slot_') ||
        c.targetId?.includes('_slot_'),
    );
    const hasLifeline = Array.from(nodeMap.values()).some(
      (n) => n.nodeType === 'lifeline',
    );

    const hasPackageNode = Array.from(nodeMap.values()).some(
      (n) => n.nodeType === 'package',
    );

    if (eaDiagType.includes('sequence')) {
      diagramType = 'sequence';
    } else if (eaDiagType.includes('collab') || eaDiagType.includes('commun')) {
      diagramType = 'communication';
    } else if (eaDiagType.includes('use case')) {
      diagramType = 'use_case';
    } else if (eaDiagType.includes('package')) {
      diagramType = 'package';
    } else if (hasSequenceConn || hasLifeline) {
      diagramType = 'sequence';
    } else if (hasPackageNode) {
      diagramType = 'package';
    } else if (hasUseCase) {
      diagramType = 'use_case';
    } else if (
      hasMessages ||
      (hasCommStereo && !hasAnalysisStereo)
    ) {
      diagramType = 'communication';
    } else if (hasAnalysisStereo || hasActor) {
      diagramType = 'class_analysis';
    }

    if (diagramType === 'sequence') {
      for (const node of nodeMap.values()) {
        if (node.nodeType !== 'actor') {
          node.nodeType = 'lifeline';
          node.color = geometryMap.get(node.id)?.color || eaElementMetaMap.get(node.id)?.color || XmiUtils.resolveDefaultNodeColor('lifeline');
          node.height = 60;
          node.width = Math.max(90, node.width || 110);
        }
      }
    } else if (diagramType === 'communication') {
      for (const node of nodeMap.values()) {
        const s = (node.stereotype || '').toLowerCase().trim();
        const nt = (node.nodeType || '').toLowerCase().trim();
        if (nt === 'boundary' || s === 'boundary' || s === 'ui') {
          node.nodeType = 'boundary';
          node.stereotype = UmlStereotype.BOUNDARY;
          if (node.width && node.width > 120 && node.height && node.height > 100) {
            node.width = 70;
            node.height = 70;
          }
        } else if (nt === 'control' || s === 'control' || s.includes('controller')) {
          node.nodeType = 'control';
          node.stereotype = UmlStereotype.CONTROL;
          if (node.width && node.width > 120 && node.height && node.height > 100) {
            node.width = 70;
            node.height = 70;
          }
        } else if (nt === 'entity' || s === 'entity' || s.includes('entity')) {
          node.nodeType = 'entity';
          node.stereotype = UmlStereotype.ENTITY;
          if (node.width && node.width > 120 && node.height && node.height > 100) {
            node.width = 70;
            node.height = 70;
          }
        }
      }
    } else if (diagramType === 'class_analysis') {
      for (const node of nodeMap.values()) {
        const s = (node.stereotype || '').toLowerCase().trim();
        const nt = (node.nodeType || '').toLowerCase().trim();
        if (nt === 'boundary' || s === 'boundary' || s === 'ui') {
          node.nodeType = 'class';
          node.stereotype = UmlStereotype.UI;
        } else if (nt === 'control' || s === 'control' || s.includes('controller')) {
          node.nodeType = 'class';
          node.stereotype = UmlStereotype.CONTROLLER_DOT;
        } else if (nt === 'entity' || s === 'entity' || s.includes('entity')) {
          node.nodeType = 'class';
          node.stereotype = UmlStereotype.ENTITY_DOT;
        }
      }
    } else if (diagramType === 'package') {
      for (const node of nodeMap.values()) {
        if (!node.nodeType) {
          node.nodeType = 'package';
        }
        if (node.nodeType === 'package') {
          node.width = Math.max(160, node.width || 200);
          node.height = Math.max(80, node.height || 120);
          node.color = node.color || XmiUtils.resolveDefaultNodeColor('package');
        }
      }
      // Un diagrama de paquetes está compuesto por {package, use_case, actor}
      for (const [id, node] of Array.from(nodeMap.entries())) {
        if (
          node.nodeType !== 'package' &&
          node.nodeType !== 'use_case' &&
          node.nodeType !== 'actor'
        ) {
          nodeMap.delete(id);
        }
      }
    } else if (diagramType === 'use_case') {
      // Un diagrama de casos de uso sólo debe contener actores y casos de uso
      for (const [id, node] of Array.from(nodeMap.entries())) {
        if (node.nodeType !== 'use_case' && node.nodeType !== 'actor') {
          nodeMap.delete(id);
        }
      }
    }

    // Filtrar conexiones cuyos extremos hayan sido eliminados del lienzo
    const activeNodeIds = new Set(nodeMap.keys());
    const validConnections = connections.filter((c) => {
      const srcNodeId = c.sourceNodeId || (c.sourceId ? c.sourceId.replace(/_(left|right|top|bottom|_slot_\d+)$/, '') : '');
      const tgtNodeId = c.targetNodeId || (c.targetId ? c.targetId.replace(/_(left|right|top|bottom|_slot_\d+)$/, '') : '');
      return activeNodeIds.has(srcNodeId) && activeNodeIds.has(tgtNodeId);
    });

    return {
      name: diagramName,
      diagramType,
      nodes: Array.from(nodeMap.values()),
      connections: validConnections,
      defaultLineStyle: 'segment',
    };
  }

  private collectPackagedElements(modelRoot: any): any[] {
    const list: any[] = [];
    if (!modelRoot) return list;

    const traverse = (node: any) => {
      if (!node) return;

      for (const key of ['packagedElement', 'ownedMember', 'ownedBehavior', 'lifeline', 'fragment', 'message', 'ownedAttribute']) {
        const children = node[key];
        if (!children) continue;
        for (const item of Array.isArray(children) ? children : [children]) {
          if (typeof item !== 'object') continue;
          list.push(item);
          traverse(item);
        }
      }
    };

    traverse(modelRoot);
    return list;
  }
}
