import { EaGeometry, EaConnectorLabel, EaDiagramMeta } from './xmi-shared.types';
import { XmiUtils } from './xmi-utils';

export class XmiGeometryExtractor {
  extractGeometry(xmiRoot: any): {
    geometryMap: Map<string, EaGeometry>;
    connectorLabelsMap: Map<string, EaConnectorLabel>;
    diagramMeta: EaDiagramMeta;
  } {
    const geometryMap = new Map<string, EaGeometry>();
    const connectorLabelsMap = new Map<string, EaConnectorLabel>();
    const diagramMeta: EaDiagramMeta = {};

    const ext = xmiRoot['xmi:Extension'] || xmiRoot['Extension'];
    if (!ext) return { geometryMap, connectorLabelsMap, diagramMeta };

    const diagrams = ext['diagrams'];
    if (!diagrams) return { geometryMap, connectorLabelsMap, diagramMeta };

    const diagramList = diagrams['diagram'];
    if (!diagramList) return { geometryMap, connectorLabelsMap, diagramMeta };

    const primaryDiagram = Array.isArray(diagramList) ? diagramList[0] : diagramList;
    if (!primaryDiagram) return { geometryMap, connectorLabelsMap, diagramMeta };

    const diagramProps = primaryDiagram['properties'];
    if (diagramProps) {
      diagramMeta.type = diagramProps['@_type'];
      diagramMeta.name = diagramProps['@_name'];
    }

    const elementsContainer = primaryDiagram['elements'];
    if (!elementsContainer) return { geometryMap, connectorLabelsMap, diagramMeta };

    const elementList = elementsContainer['element'];
    if (!elementList) return { geometryMap, connectorLabelsMap, diagramMeta };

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
            color = XmiUtils.eaColorToHex(val);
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

    return { geometryMap, connectorLabelsMap, diagramMeta };
  }
}
