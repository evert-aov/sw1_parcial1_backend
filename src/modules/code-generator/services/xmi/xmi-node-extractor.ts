import {
  UmlNodeData,
  UmlAttributeData,
  UmlMethodData,
  EaGeometry,
  EaElementMeta,
} from './xmi-shared.types';
import { XmiUtils } from './xmi-utils';
import { UmlStereotype } from '../../../diagrams/entities/uml-stereotype.enum';

export class XmiNodeExtractor {
  extractNodes(
    rawPackagedElements: any[],
    geometryMap: Map<string, EaGeometry>,
    eaElementMetaMap: Map<string, EaElementMeta>,
  ): Map<string, UmlNodeData> {
    const nodeMap = new Map<string, UmlNodeData>();
    let gridIndex = 0;

    for (const elem of rawPackagedElements) {
      const type = elem['@_xmi:type'] || elem['@_type'];
      const id = elem['@_xmi:id'] || elem['@_id'];
      const name = elem['@_name'];

      if (!id) continue;

      // A) Actores UML (Casos de Uso, Análisis de Clases)
      if (type === 'uml:Actor' || type === 'Actor') {
        let pos = {
          x: 80 + (gridIndex % 3) * 280,
          y: 80 + Math.floor(gridIndex / 3) * 220,
        };
        let width = 65;
        let height = 95;

        if (geometryMap.has(id)) {
          const g = geometryMap.get(id)!;
          pos = { x: g.left, y: g.top };
          if (g.width > 20) width = g.width;
          if (g.height > 20) height = g.height;
        }

        const customActorColor =
          geometryMap.get(id)?.color || eaElementMetaMap.get(id)?.color;
        const defaultActorColor = XmiUtils.resolveDefaultNodeColor('actor');

        const nodeData: UmlNodeData = {
          id,
          name: XmiUtils.fixUtf8Mojibake(name || `Actor_${gridIndex + 1}`).trim(),
          position: pos,
          width,
          height,
          nodeType: 'actor',
          stereotype: null,
          color: customActorColor || defaultActorColor,
          attributes: [],
          methods: [],
          isAnchor: false,
        };

        nodeMap.set(id, nodeData);
        gridIndex++;
        continue;
      }

      // B) Casos de Uso UML
      if (type === 'uml:UseCase' || type === 'UseCase') {
        const cleanName = XmiUtils.fixUtf8Mojibake(name || `CU_${gridIndex + 1}`).trim();
        let pos = {
          x: 80 + (gridIndex % 3) * 280,
          y: 80 + Math.floor(gridIndex / 3) * 220,
        };
        const tempNode: UmlNodeData = { id, name: cleanName, position: pos, nodeType: 'use_case', attributes: [], methods: [] };
        const dims = XmiUtils.estimateUseCaseDimensions(tempNode);
        let width = dims.width;
        let height = dims.height;

        if (geometryMap.has(id)) {
          const g = geometryMap.get(id)!;
          pos = { x: g.left, y: g.top };
          if (g.width > 20) width = Math.max(dims.width, Math.min(300, g.width));
          if (g.height > 20) height = Math.max(dims.height, Math.min(180, g.height));
        }

        const customUcColor =
          geometryMap.get(id)?.color || eaElementMetaMap.get(id)?.color;
        const defaultUcColor = XmiUtils.resolveDefaultNodeColor('use_case');

        const nodeData: UmlNodeData = {
          id,
          name: cleanName,
          position: pos,
          width,
          height,
          nodeType: 'use_case',
          stereotype: null,
          color: customUcColor || defaultUcColor,
          attributes: [],
          methods: [],
          isAnchor: false,
        };

        nodeMap.set(id, nodeData);
        gridIndex++;
        continue;
      }

      // C) Líneas de Vida (Diagramas de Secuencia)
      if (type === 'uml:Lifeline' || type === 'Lifeline' || type === 'uml:Sequence' || type === 'Sequence') {
        const meta = eaElementMetaMap.get(id);
        const cleanName = XmiUtils.fixUtf8Mojibake(name || meta?.name || `Lifeline_${gridIndex + 1}`).trim();
        let pos = {
          x: 80 + gridIndex * 180,
          y: 50,
        };
        let width = 110;
        let height = 48;

        if (geometryMap.has(id)) {
          const g = geometryMap.get(id)!;
          pos = { x: g.left, y: 50 };
          if (g.width > 20) width = Math.max(90, g.width);
        }

        let defaultSeqColor = '#D2EEF3';
        const lowerName = cleanName.toLowerCase();
        if (cleanName.startsWith('UI:') || cleanName.startsWith('IU_') || lowerName.includes('boundary')) {
          defaultSeqColor = '#D2EEF3';
        } else if (cleanName.endsWith('Controller') || cleanName.startsWith('Ctrl_') || lowerName.includes('control')) {
          defaultSeqColor = '#E0D4F7';
        } else if (cleanName.startsWith('DB:') || lowerName.includes('entity')) {
          defaultSeqColor = '#FEF0C7';
        }

        const customSeqColor = geometryMap.get(id)?.color || meta?.color;

        const nodeData: UmlNodeData = {
          id,
          name: cleanName,
          position: pos,
          width,
          height,
          nodeType: 'lifeline',
          stereotype: null,
          color: customSeqColor || defaultSeqColor,
          attributes: [],
          methods: [],
          isAnchor: false,
        };

        nodeMap.set(id, nodeData);
        gridIndex++;
        continue;
      }

      // D) Clases UML, Objetos e InstanceSpecifications (BCE / Robustez)
      if (
        type === 'uml:Class' ||
        type === 'uml:AssociationClass' ||
        type === 'Class' ||
        type === 'uml:InstanceSpecification' ||
        type === 'InstanceSpecification' ||
        type === 'uml:Object' ||
        type === 'Object'
      ) {
        const meta = eaElementMetaMap.get(id);

        if (meta?.sType === 'UseCase') {
          const cleanName = XmiUtils.fixUtf8Mojibake(name || meta?.name || `CU_${gridIndex + 1}`).trim();
          let pos = {
            x: 80 + (gridIndex % 3) * 280,
            y: 80 + Math.floor(gridIndex / 3) * 220,
          };
          const tempNode: UmlNodeData = { id, name: cleanName, position: pos, nodeType: 'use_case', attributes: [], methods: [] };
          const dims = XmiUtils.estimateUseCaseDimensions(tempNode);
          let width = dims.width;
          let height = dims.height;

          if (geometryMap.has(id)) {
            const g = geometryMap.get(id)!;
            pos = { x: g.left, y: g.top };
            if (g.width > 20) width = Math.max(dims.width, Math.min(300, g.width));
            if (g.height > 20) height = Math.max(dims.height, Math.min(180, g.height));
          }

          const customUcMetaColor =
            geometryMap.get(id)?.color || meta?.color;
          const defaultUcColor = XmiUtils.resolveDefaultNodeColor('use_case');

          const nodeData: UmlNodeData = {
            id,
            name: cleanName,
            position: pos,
            width,
            height,
            nodeType: 'use_case',
            stereotype: null,
            color: customUcMetaColor || defaultUcColor,
            attributes: [],
            methods: [],
            isAnchor: false,
          };

          nodeMap.set(id, nodeData);
          gridIndex++;
          continue;
        }

        if (meta?.sType === 'Actor') {
          let pos = {
            x: 80 + (gridIndex % 3) * 280,
            y: 80 + Math.floor(gridIndex / 3) * 220,
          };
          let width = 65;
          let height = 95;

          if (geometryMap.has(id)) {
            const g = geometryMap.get(id)!;
            pos = { x: g.left, y: g.top };
            if (g.width > 20) width = g.width;
            if (g.height > 20) height = g.height;
          }

          const customActorMetaColor =
            geometryMap.get(id)?.color || meta?.color;
          const defaultActorColor = XmiUtils.resolveDefaultNodeColor('actor');

          const nodeData: UmlNodeData = {
            id,
            name: (name || meta?.name || `Actor_${gridIndex + 1}`).trim(),
            position: pos,
            width,
            height,
            nodeType: 'actor',
            stereotype: null,
            color: customActorMetaColor || defaultActorColor,
            attributes: [],
            methods: [],
            isAnchor: false,
          };

          nodeMap.set(id, nodeData);
          gridIndex++;
          continue;
        }

        const { nodeType, stereotype } = this.resolveTypeAndStereotype(meta?.stereotype);
        const attributes = this.extractAttributes(elem);
        const methods = this.extractMethods(elem);

        // Coordenadas
        let pos = {
          x: 80 + (gridIndex % 3) * 280,
          y: 80 + Math.floor(gridIndex / 3) * 220,
        };
        let width = 220;
        let height = 120;

        if (geometryMap.has(id)) {
          const g = geometryMap.get(id)!;
          pos = { x: g.left, y: g.top };
          if (g.width > 40) width = g.width;
          if (g.height > 30) height = g.height;
        }

        const customClassColor =
          geometryMap.get(id)?.color || meta?.color;
        const defaultClassColor = XmiUtils.resolveDefaultNodeColor(nodeType, stereotype || undefined);

        const nodeData: UmlNodeData = {
          id,
          name: XmiUtils.fixUtf8Mojibake(name || meta?.name || `Class_${gridIndex + 1}`).trim(),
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

    // E) Elementos declarados en extensión de EA no presentes en packagedElements
    for (const [eId, meta] of eaElementMetaMap.entries()) {
      if (
        !nodeMap.has(eId) &&
        (meta.sType === 'Actor' ||
          meta.sType === 'Class' ||
          meta.sType === 'UseCase' ||
          meta.sType === 'Boundary' ||
          meta.sType === 'Object' ||
          meta.sType === 'Sequence')
      ) {
        const isActor = meta.sType === 'Actor';
        const isUseCase = meta.sType === 'UseCase';
        const isBoundary = meta.sType === 'Boundary';
        const isObject = meta.sType === 'Object';
        const isSequence = meta.sType === 'Sequence';

        let pos = {
          x: 80 + (gridIndex % 3) * 280,
          y: isSequence ? 50 : 80 + Math.floor(gridIndex / 3) * 220,
        };
        let width = isActor ? 65 : isUseCase ? 140 : isBoundary ? 400 : isObject ? 50 : isSequence ? 110 : 220;
        let height = isActor ? 95 : isUseCase ? 65 : isBoundary ? 300 : isObject ? 62 : isSequence ? 48 : 120;

        if (geometryMap.has(eId)) {
          const g = geometryMap.get(eId)!;
          pos = { x: g.left, y: isSequence ? 50 : g.top };
          if (g.width > 20) width = isUseCase ? Math.min(200, g.width) : isSequence ? Math.max(90, g.width) : g.width;
          if (g.height > 20) height = isUseCase ? Math.min(65, g.height) : isSequence ? 48 : g.height;
        }

        let nodeType = isActor
          ? 'actor'
          : isUseCase
            ? 'use_case'
            : isBoundary
              ? 'boundary_box'
              : isSequence
                ? 'lifeline'
                : 'class';
        let stereotype: string | null = null;
        if (!isActor && !isUseCase && !isBoundary && !isSequence) {
          const res = this.resolveTypeAndStereotype(meta.stereotype);
          nodeType = res.nodeType;
          stereotype = res.stereotype;
        }

        let defaultExtColor = XmiUtils.resolveDefaultNodeColor(
          nodeType,
          stereotype || undefined,
        );
        const cleanExtName = XmiUtils.fixUtf8Mojibake(
          meta.name ||
          (isActor
            ? `Actor_${gridIndex + 1}`
            : isUseCase
              ? `CU_${gridIndex + 1}`
              : isBoundary
                ? `Sistema`
                : isSequence
                  ? `Lifeline_${gridIndex + 1}`
                  : `Class_${gridIndex + 1}`)
        ).trim();

        if (isSequence) {
          defaultExtColor = '#D2EEF3';
          const lowerName = cleanExtName.toLowerCase();
          if (cleanExtName.startsWith('UI:') || cleanExtName.startsWith('IU_') || lowerName.includes('boundary')) {
            defaultExtColor = '#D2EEF3';
          } else if (cleanExtName.endsWith('Controller') || cleanExtName.startsWith('Ctrl_') || lowerName.includes('control')) {
            defaultExtColor = '#E0D4F7';
          } else if (cleanExtName.startsWith('DB:') || lowerName.includes('entity')) {
            defaultExtColor = '#FEF0C7';
          }
        }

        const customExtColor = geometryMap.get(eId)?.color || meta?.color;

        nodeMap.set(eId, {
          id: eId,
          name: cleanExtName,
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

    return nodeMap;
  }

  private resolveTypeAndStereotype(rawStereo?: string): { nodeType: string; stereotype: string | null } {
    let nodeType = 'class';
    let stereotype: string | null = null;
    const s = (rawStereo || '').toLowerCase().trim();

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
    } else if (rawStereo) {
      const match = Object.values(UmlStereotype).find(
        (v) => (v as string).toLowerCase() === s,
      );
      stereotype = match || rawStereo;
    }

    return { nodeType, stereotype };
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
          type = XmiUtils.cleanTypeName(typeElem['@_xmi:idref']);
        } else if (typeElem['@_name']) {
          type = typeElem['@_name'];
        } else if (typeof typeElem === 'string') {
          type = XmiUtils.cleanTypeName(typeElem);
        }
      } else if (raw['@_type']) {
        type = XmiUtils.cleanTypeName(raw['@_type']);
      }

      const visibility = raw['@_visibility'] || 'private';
      const isUnique = raw['@_isUnique'] === 'true' || raw['@_isUnique'] === true;

      attrs.push({
        name: XmiUtils.fixUtf8Mojibake(name),
        type: XmiUtils.mapJavaTypeToUml(type),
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
            pType = XmiUtils.cleanTypeName(p['type']['@_xmi:idref']);
          } else if (p['@_type']) {
            pType = XmiUtils.cleanTypeName(p['@_type']);
          }

          pType = XmiUtils.mapJavaTypeToUml(pType);

          if (pDirection === 'return' || pName === 'return') {
            returnType = pType;
          } else {
            paramList.push(`${pName}: ${pType}`);
          }
        }
      }

      methods.push({
        name: XmiUtils.fixUtf8Mojibake(name),
        returnType,
        parameters: paramList.join(', '),
        visibility: raw['@_visibility'] || 'public',
      });
    }

    return methods;
  }
}
