import { EaElementMeta } from './xmi-shared.types';
import { XmiUtils } from './xmi-utils';

export class XmiMetadataExtractor {
  extractMetadata(xmiRoot: any): Map<string, EaElementMeta> {
    const metaMap = new Map<string, EaElementMeta>();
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
        let stereotype = props ? props['@_stereotype'] : undefined;
        const name = el['@_name'];

        if (!stereotype) {
          const xrefsVal = el['xrefs']?.['@_value'] || '';
          const stMatch = xrefsVal.match(/@STEREO;Name=([^;@]+);/);
          if (stMatch) {
            stereotype = stMatch[1];
          }
        }

        let color: string | undefined;
        const styleElem = el['style'];
        const appearance = styleElem ? styleElem['@_appearance'] : undefined;
        if (appearance) {
          const match = appearance.match(/BackColor=(-?\d+)/);
          if (match && match[1] !== '-1' && match[1] !== '0') {
            const val = parseInt(match[1], 10);
            if (!isNaN(val) && val > 0) {
              color = XmiUtils.eaColorToHex(val);
            }
          }
        }

        const documentation = props ? props['@_documentation'] : undefined;

        metaMap.set(idref, { sType, stereotype, name, color, documentation });
      }
    }

    // Perfiles personalizados de XMI/QEA (ej: <thecustomprofile:Entity. base_Class="..."/>)
    for (const key of Object.keys(xmiRoot)) {
      if (key.includes(':')) {
        const tagParts = key.split(':');
        const tagStereotype = tagParts[1];
        const entries = Array.isArray(xmiRoot[key]) ? xmiRoot[key] : [xmiRoot[key]];
        for (const entry of entries) {
          if (entry && typeof entry === 'object') {
            const baseClass =
              entry['@_base_Class'] ||
              entry['@_base_Component'] ||
              entry['@_base_InstanceSpecification'] ||
              entry['@_base_Element'] ||
              entry['@_base_Package'];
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
}
