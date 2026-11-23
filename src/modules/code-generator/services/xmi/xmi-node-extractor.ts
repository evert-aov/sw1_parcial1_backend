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

    const pendingTextNotes: { id: string; text: string; pos?: { left: number; top: number; right: number; bottom: number } }[] = [];

    for (const elem of rawPackagedElements) {
      const type = elem['@_xmi:type'] || elem['@_type'];
      const id = elem['@_xmi:id'] || elem['@_id'];
      const name = elem['@_name'];

      if (!id) continue;

      const hasGeo =
        geometryMap.has(id) ||
        geometryMap.has(id.replace('EAPK_', 'EAID_')) ||
        geometryMap.has(id.replace('EAID_', 'EAPK_'));

      // A) Actores UML (Casos de Uso, Análisis de Clases)
      if (type === 'uml:Actor' || type === 'Actor') {
        if (geometryMap.size > 0 && !hasGeo) {
          continue;
        }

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
        if (geometryMap.size > 0 && !hasGeo) {
          continue;
        }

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
        let height = 60;

        if (geometryMap.has(id)) {
          const g = geometryMap.get(id)!;
          pos = { x: g.left, y: 50 };
          if (g.width > 20) width = Math.max(90, g.width);
        }

        const defaultSeqColor = XmiUtils.resolveDefaultNodeColor('lifeline');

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

      // D) Paquetes UML (Diagramas de Paquetes)
      if (type === 'uml:Package' || type === 'Package') {
        const hasBehavior = !!elem['ownedBehavior'];
        if (hasBehavior) {
          continue;
        }

        const meta = eaElementMetaMap.get(id);

        // Si hay mapa de geometrías en XMI/QEA, sólo los paquetes presentes en el diagrama son nodos
        if (geometryMap.size > 0 && !hasGeo) {
          continue;
        }

        // Si no hay mapa de geometrías en XMI/QEA, paquetes contenedor raíz o con otros elementos no son nodos de lienzo
        if (geometryMap.size === 0) {
          if (!hasGeo && (!name || name === 'Model' || name === 'EA_PrimitiveTypes_Package' || elem['packagedElement'])) {
            continue;
          }
        }

        const cleanName = XmiUtils.fixUtf8Mojibake(name || meta?.name || `Package_${gridIndex + 1}`).trim();
        let pos = {
          x: 80 + (gridIndex % 3) * 280,
          y: 80 + Math.floor(gridIndex / 3) * 220,
        };
        let width = 200;
        let height = 120;

        if (hasGeo) {
          const g =
            geometryMap.get(id) ||
            geometryMap.get(id.replace('EAPK_', 'EAID_')) ||
            geometryMap.get(id.replace('EAID_', 'EAPK_'))!;
          pos = { x: g.left, y: g.top };
          if (g.width > 30) width = g.width;
          if (g.height > 20) height = g.height;
        }

        const customColor =
          geometryMap.get(id)?.color ||
          geometryMap.get(id.replace('EAPK_', 'EAID_'))?.color ||
          meta?.color;
        const defaultColor = XmiUtils.resolveDefaultNodeColor('package');

        const nodeData: UmlNodeData = {
          id,
          name: cleanName,
          position: pos,
          width,
          height,
          nodeType: 'package',
          stereotype: meta?.stereotype || null,
          color: customColor || defaultColor,
          attributes: [],
          methods: [],
          isAnchor: false,
        };

        nodeMap.set(id, nodeData);
        gridIndex++;
        continue;
      }

      // E) Componentes UML (Diagramas de Componentes)
      if (type === 'uml:Component' || type === 'Component') {
        if (geometryMap.size > 0 && !hasGeo) {
          continue;
        }

        const meta = eaElementMetaMap.get(id);
        const cleanName = XmiUtils.fixUtf8Mojibake(name || meta?.name || `Componente_${gridIndex + 1}`).trim();
        let pos = {
          x: 80 + (gridIndex % 3) * 280,
          y: 80 + Math.floor(gridIndex / 3) * 220,
        };
        let width = 190;
        let height = 70;

        if (geometryMap.has(id)) {
          const g = geometryMap.get(id)!;
          pos = { x: g.left, y: g.top };
          if (g.width > 20) width = g.width;
          if (g.height > 20) height = g.height;
        }

        const customCompColor = geometryMap.get(id)?.color || meta?.color;
        const defaultCompColor = XmiUtils.resolveDefaultNodeColor('component');

        const nodeData: UmlNodeData = {
          id,
          name: cleanName,
          position: pos,
          width,
          height,
          nodeType: 'component',
          stereotype: meta?.stereotype || null,
          color: customCompColor || defaultCompColor,
          attributes: [],
          methods: [],
          isAnchor: false,
        };

        nodeMap.set(id, nodeData);
        gridIndex++;
        continue;
      }

      // F) Clases UML, Objetos e InstanceSpecifications (BCE / Robustez)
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

        // Si el elemento es de tipo Text en XMI/QEA (nota de texto o descripción de paquete), no es una clase
        if (meta?.sType === 'Text' || (name && name.startsWith('Package : '))) {
          const rawDoc = meta?.documentation || name;
          if (rawDoc && rawDoc !== 'undefined' && !rawDoc.startsWith('Package : ')) {
            const cleanDoc = XmiUtils.fixUtf8Mojibake(rawDoc).trim();
            const g = geometryMap.get(id);
            pendingTextNotes.push({
              id,
              text: cleanDoc,
              pos: g ? { left: g.left, top: g.top, right: g.left + g.width, bottom: g.top + g.height } : undefined,
            });
          }
          continue;
        }

        if (meta?.sType === 'UseCase') {
          if (geometryMap.size > 0 && !hasGeo) {
            continue;
          }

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
          if (geometryMap.size > 0 && !hasGeo) {
            continue;
          }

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

        if (meta?.sType === 'Component') {
          if (geometryMap.size > 0 && !hasGeo) {
            continue;
          }

          let pos = {
            x: 80 + (gridIndex % 3) * 280,
            y: 80 + Math.floor(gridIndex / 3) * 220,
          };
          let width = 190;
          let height = 70;

          if (geometryMap.has(id)) {
            const g = geometryMap.get(id)!;
            pos = { x: g.left, y: g.top };
            if (g.width > 20) width = g.width;
            if (g.height > 20) height = g.height;
          }

          const customCompColor = geometryMap.get(id)?.color || meta?.color;
          const defaultCompColor = XmiUtils.resolveDefaultNodeColor('component');

          const nodeData: UmlNodeData = {
            id,
            name: XmiUtils.fixUtf8Mojibake(name || meta?.name || `Componente_${gridIndex + 1}`).trim(),
            position: pos,
            width,
            height,
            nodeType: 'component',
            stereotype: meta?.stereotype || null,
            color: customCompColor || defaultCompColor,
            attributes: [],
            methods: [],
            isAnchor: false,
          };

          nodeMap.set(id, nodeData);
          gridIndex++;
          continue;
        }

        if (meta?.sType === 'Boundary') {
          if (geometryMap.size > 0 && !hasGeo) {
            continue;
          }

          let pos = {
            x: 80 + (gridIndex % 3) * 280,
            y: 80 + Math.floor(gridIndex / 3) * 220,
          };
          let width = 280;
          let height = 200;

          if (geometryMap.has(id)) {
            const g = geometryMap.get(id)!;
            pos = { x: g.left, y: g.top };
            if (g.width > 20) width = g.width;
            if (g.height > 20) height = g.height;
          }

          const customBBoxColor = geometryMap.get(id)?.color || meta?.color;
          const defaultBBoxColor = XmiUtils.resolveDefaultNodeColor('boundary_box');

          const nodeData: UmlNodeData = {
            id,
            name: XmiUtils.fixUtf8Mojibake(name || meta?.name || `BoundaryBox_${gridIndex + 1}`).trim(),
            position: pos,
            width,
            height,
            nodeType: 'boundary_box',
            stereotype: null,
            color: customBBoxColor || defaultBBoxColor,
            attributes: [],
            methods: [],
            isAnchor: false,
          };

          nodeMap.set(id, nodeData);
          gridIndex++;
          continue;
        }

        if (geometryMap.size > 0 && !hasGeo) {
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

    // E) Elementos declarados en extensión de XMI/QEA no presentes en packagedElements
    for (const [eId, meta] of eaElementMetaMap.entries()) {
      if (meta.sType === 'Text') {
        const rawDoc = meta.documentation || meta.name;
        if (rawDoc && rawDoc !== 'undefined' && !rawDoc.startsWith('Package : ')) {
          const cleanDoc = XmiUtils.fixUtf8Mojibake(rawDoc).trim();
          const g = geometryMap.get(eId);
          pendingTextNotes.push({
            id: eId,
            text: cleanDoc,
            pos: g ? { left: g.left, top: g.top, right: g.left + g.width, bottom: g.top + g.height } : undefined,
          });
        }
        continue;
      }

      if (
        !nodeMap.has(eId) &&
        !nodeMap.has(eId.replace('EAPK_', 'EAID_')) &&
        !nodeMap.has(eId.replace('EAID_', 'EAPK_')) &&
        (meta.sType === 'Actor' ||
          meta.sType === 'Class' ||
          meta.sType === 'UseCase' ||
          meta.sType === 'Component' ||
          meta.sType === 'Boundary' ||
          meta.sType === 'Object' ||
          meta.sType === 'Sequence' ||
          meta.sType === 'Package')
      ) {
        const isActor = meta.sType === 'Actor';
        const isUseCase = meta.sType === 'UseCase';
        const isComponent = meta.sType === 'Component';
        const isBoundary = meta.sType === 'Boundary';
        const isObject = meta.sType === 'Object';
        const isSequence = meta.sType === 'Sequence';
        const isPackage = meta.sType === 'Package';

        if (isPackage) {
          const hasGeo =
            geometryMap.has(eId) ||
            geometryMap.has(eId.replace('EAPK_', 'EAID_')) ||
            geometryMap.has(eId.replace('EAID_', 'EAPK_'));
          if (!hasGeo) {
            continue;
          }
        }

        if (geometryMap.size > 0 && !geometryMap.has(eId)) {
          continue;
        }

        let pos = {
          x: 80 + (gridIndex % 3) * 280,
          y: isSequence ? 50 : 80 + Math.floor(gridIndex / 3) * 220,
        };
        let width = isActor ? 65 : isUseCase ? 140 : isComponent ? 190 : isBoundary ? 280 : isObject ? 50 : isSequence ? 110 : isPackage ? 200 : 220;
        let height = isActor ? 95 : isUseCase ? 65 : isComponent ? 70 : isBoundary ? 200 : isObject ? 62 : isSequence ? 60 : isPackage ? 120 : 120;

        const geoObj =
          geometryMap.get(eId) ||
          geometryMap.get(eId.replace('EAPK_', 'EAID_')) ||
          geometryMap.get(eId.replace('EAID_', 'EAPK_'));
        if (geoObj) {
          pos = { x: geoObj.left, y: isSequence ? 50 : geoObj.top };
          if (geoObj.width > 20) width = isUseCase ? Math.min(200, geoObj.width) : isSequence ? Math.max(90, geoObj.width) : geoObj.width;
          if (geoObj.height > 20) height = isUseCase ? Math.min(65, geoObj.height) : isSequence ? 60 : geoObj.height;
        }

        let nodeType = isActor
          ? 'actor'
          : isUseCase
            ? 'use_case'
            : isComponent
              ? 'component'
              : isBoundary
                ? 'boundary_box'
                : isSequence
                  ? 'lifeline'
                  : isPackage
                    ? 'package'
                    : 'class';
        let stereotype: string | null = null;
        if (!isActor && !isUseCase && !isComponent && !isBoundary && !isSequence && !isPackage) {
          const res = this.resolveTypeAndStereotype(meta.stereotype);
          nodeType = res.nodeType;
          stereotype = res.stereotype;
        } else if (isPackage || isComponent) {
          stereotype = meta.stereotype || null;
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
              : isComponent
                ? `Componente_${gridIndex + 1}`
                : isBoundary
                  ? `BoundaryBox_${gridIndex + 1}`
                  : isSequence
                    ? `Lifeline_${gridIndex + 1}`
                    : isPackage
                      ? `Package_${gridIndex + 1}`
                      : `Class_${gridIndex + 1}`)
        ).trim();

        if (isSequence) {
          defaultExtColor = XmiUtils.resolveDefaultNodeColor('lifeline');
        } else if (isPackage) {
          defaultExtColor = XmiUtils.resolveDefaultNodeColor('package');
        } else if (isComponent) {
          defaultExtColor = XmiUtils.resolveDefaultNodeColor('component');
        } else if (isBoundary) {
          defaultExtColor = XmiUtils.resolveDefaultNodeColor('boundary_box');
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

    // Asociar notas de texto pendientes a los paquetes que las contienen geométricamente
    if (pendingTextNotes.length > 0) {
      const packageNodes = Array.from(nodeMap.values()).filter((n) => n.nodeType === 'package');
      for (const note of pendingTextNotes) {
        if (!note.text) continue;
        let targetPkg: UmlNodeData | undefined;

        if (note.pos) {
          targetPkg = packageNodes.find((pkg) => {
            const pLeft = pkg.position.x;
            const pTop = pkg.position.y;
            const pRight = pLeft + pkg.width;
            const pBottom = pTop + pkg.height;
            return (
              note.pos!.left >= pLeft - 30 &&
              note.pos!.right <= pRight + 30 &&
              note.pos!.top >= pTop - 30 &&
              note.pos!.bottom <= pBottom + 30
            );
          });
        }

        if (!targetPkg && packageNodes.length === 1) {
          targetPkg = packageNodes[0];
        }

        if (targetPkg) {
          const alreadyExists = targetPkg.attributes.some((a) => a.name === note.text);
          if (!alreadyExists) {
            targetPkg.attributes.push({
              name: note.text,
              type: 'String',
            });
          }
        }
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
      if (s === 'class') {
        stereotype = null;
      } else {
        const match = Object.values(UmlStereotype).find(
          (v) => (v as string).toLowerCase() === s,
        );
        stereotype = match || rawStereo;
      }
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
