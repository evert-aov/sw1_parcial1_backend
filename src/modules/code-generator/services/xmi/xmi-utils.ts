import * as crypto from 'crypto';
import { UmlNodeData } from './xmi-shared.types';
import { UmlNodeType, UML_NODE_DEFAULT_COLORS } from '../../../diagrams/entities/uml-node-type.enum';

export class XmiUtils {
  static generateGuid(): string {
    const raw = crypto.randomUUID().replace(/-/g, '').toUpperCase();
    return `${raw.substring(0, 8)}_${raw.substring(8, 12)}_${raw.substring(12, 16)}_${raw.substring(16, 20)}_${raw.substring(20, 32)}`;
  }

  static generateDuid(seed: string): string {
    const hash = crypto.createHash('md5').update(seed || crypto.randomUUID()).digest('hex');
    return hash.substring(0, 8).toUpperCase();
  }

  static escapeXml(unsafe: string): string {
    if (!unsafe) return '';
    const clean = this.fixUtf8Mojibake(unsafe);
    return clean
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  static capitalize(str: string): string {
    if (!str) return '';
    return str.charAt(0).toUpperCase() + str.slice(1);
  }

  static hexToEaColor(hex: string | null | undefined): number {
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

  static eaColorToHex(val: number): string {
    const r = val & 0xFF;
    const g = (val >> 8) & 0xFF;
    const b = (val >> 16) & 0xFF;
    return '#' + [r, g, b].map(x => x.toString(16).padStart(2, '0')).join('').toUpperCase();
  }

  /** Codifica el estilo visual de XMI/QEA; los modos en árbol requieren Mode=3 y TREE. */
  static mapLineStyleToEaMode(lineStyle?: string): { linemode: string; eaStyleName: string; tree?: string } {
    switch (lineStyle?.replace(/_/g, '-')) {
      case 'straight':
        return { linemode: '1', eaStyleName: 'Direct' };
      case 'bezier':
        return { linemode: '4', eaStyleName: 'Bezier' };
      case 'adaptive-curve':
      case 'orthogonal-rounded':
        return { linemode: '3', eaStyleName: 'Orthogonal - Rounded', tree: 'OR' };
      case 'orthogonal-square':
        return { linemode: '3', eaStyleName: 'Orthogonal - Square', tree: 'OS' };
      case 'tree-vertical':
        return { linemode: '3', eaStyleName: 'Tree Style - Vertical', tree: 'V' };
      case 'tree-horizontal':
        return { linemode: '3', eaStyleName: 'Tree Style - Horizontal', tree: 'H' };
      case 'lateral-vertical':
        return { linemode: '3', eaStyleName: 'Lateral - Vertical', tree: 'LV' };
      case 'lateral-horizontal':
        return { linemode: '3', eaStyleName: 'Lateral - Horizontal', tree: 'LH' };
      case 'auto-routing':
        return { linemode: '2', eaStyleName: 'Auto Routing' };
      case 'custom':
      case 'segment':
      default:
        return { linemode: '3', eaStyleName: 'Custom Line' };
    }
  }

  static mapToEaRelationshipType(type: string): string {
    switch (type) {
      case 'generalization':
        return 'Generalization';
      case 'realization':
        return 'Realisation';
      case 'assembly':
        return 'Assembly';
      case 'composition':
      case 'aggregation':
      case 'association':
      case 'association_class':
        return 'Association';
      case 'dependency':
      case 'package_import':
      case 'package_merge':
      case 'import':
      case 'access':
      case 'merge':
      case 'trace':
        return 'Dependency';
      default:
        return 'Association';
    }
  }

  static isDependencyLike(type?: string): boolean {
    const t = (type || '').toLowerCase().trim();
    return (
      t === 'dependency' ||
      t === 'import' ||
      t === 'package_import' ||
      t === 'access' ||
      t === 'merge' ||
      t === 'package_merge' ||
      t === 'trace'
    );
  }

  static resolveDependencyStereotype(conn: { type?: string; name?: string }): string | null {
    const rawType = (conn.type || '').toLowerCase().trim();
    const rawName = (conn.name || '').toLowerCase().trim();

    if (rawType === 'import' || rawType === 'package_import' || rawName === '«import»' || rawName === 'import') {
      return 'import';
    }
    if (rawType === 'access' || rawName === '«access»' || rawName === 'access') {
      return 'access';
    }
    if (rawType === 'merge' || rawType === 'package_merge' || rawName === '«merge»' || rawName === 'merge') {
      return 'merge';
    }
    if (rawType === 'trace' || rawName === '«trace»' || rawName === 'trace') {
      return 'trace';
    }
    return null;
  }

  static getEaTypeReference(typeName: string): string {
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

  static mapJavaTypeToUml(type: string): string {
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

  static cleanTypeName(raw: string): string {
    if (!raw) return 'String';
    return raw.replace(/^EAJava_/, '').replace(/^uml:/, '');
  }

  static buildMultiplicityXml(multiplicity: string): string {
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

    let out = `\t\t\t\t\t<lowerValue xmi:type="uml:${upper === '-1' ? 'LiteralUnlimitedNatural' : 'LiteralInteger'}" xmi:id="EAID_L_${XmiUtils.generateGuid().substring(0, 8)}" value="${lower}"/>\n`;
    out += `\t\t\t\t\t<upperValue xmi:type="uml:${upper === '-1' ? 'LiteralUnlimitedNatural' : 'LiteralInteger'}" xmi:id="EAID_U_${XmiUtils.generateGuid().substring(0, 8)}" value="${upper}"/>\n`;
    return out;
  }

  static estimateNodeHeight(node: UmlNodeData): number {
    const attrCount = node.attributes?.length || 0;
    const methodCount = node.methods?.length || 0;
    return 36 + Math.max(1, attrCount) * 22 + Math.max(1, methodCount) * 22 + 16;
  }

  static resolveDefaultNodeColor(nodeType?: string, stereotype?: string): string {
    const rawType = (nodeType || '').toLowerCase().trim();
    const rawStereo = (stereotype || '').toLowerCase().trim();

    if (rawType === 'actor' || rawType === 'use_case') return UML_NODE_DEFAULT_COLORS[UmlNodeType.ACTOR];
    if (
      rawType === 'boundary' || rawStereo === 'boundary' || rawStereo === 'ui' ||
      rawType === 'control' || rawStereo === 'control' || rawStereo.includes('controller') ||
      rawType === 'entity' || rawStereo === 'entity' || rawStereo.includes('entity') ||
      rawType === 'lifeline'
    ) {
      return UML_NODE_DEFAULT_COLORS[UmlNodeType.BOUNDARY];
    }
    if (rawType === 'package' || rawType === 'component' || rawType === 'boundary_box') {
      return UML_NODE_DEFAULT_COLORS[UmlNodeType.PACKAGE];
    }
    if (rawType === 'device' || rawType === 'node') {
      return UML_NODE_DEFAULT_COLORS[UmlNodeType.DEVICE];
    }
    if (rawType === 'executionenvironment' || rawType === 'execution_environment') {
      return UML_NODE_DEFAULT_COLORS[UmlNodeType.EXECUTION_ENVIRONMENT];
    }
    return UML_NODE_DEFAULT_COLORS[UmlNodeType.CLASS];
  }

  static estimateUseCaseDimensions(node: UmlNodeData): { width: number; height: number } {
    const cleanName = this.fixUtf8Mojibake(node.name || '');
    const nameLen = cleanName.length;
    const dynamicWidth = Math.min(260, Math.max(140, Math.round(nameLen * 7.5 + 40)));
    const usableWidth = Math.max(50, dynamicWidth - 24);
    const charsPerLine = Math.max(8, Math.floor(usableWidth / 6.8));
    const lines = Math.max(1, Math.ceil(nameLen / charsPerLine));
    const dynamicHeight = Math.max(60, 45 + (lines - 1) * 18);

    const width = node.width && node.width > dynamicWidth
      ? Math.round(node.width)
      : dynamicWidth;
    const height = node.height && node.height > dynamicHeight
      ? Math.round(node.height)
      : dynamicHeight;

    return { width, height };
  }

  static autoDecodeXml(input: Buffer | string): string {
    if (typeof input === 'string') {
      return this.fixUtf8Mojibake(input);
    }
    if (Buffer.isBuffer(input)) {
      const head = input.subarray(0, 300).toString('binary');
      const is1252 = /encoding=['"](windows-1252|iso-8859-1|latin1)['"]/i.test(head);
      if (is1252) {
        return input.toString('latin1');
      }
      try {
        const dec = new TextDecoder('utf-8', { fatal: true });
        return dec.decode(input);
      } catch {
        return input.toString('latin1');
      }
    }
    return String(input || '');
  }

  static fixUtf8Mojibake(str: string): string {
    if (!str || typeof str !== 'string') return str || '';

    // Decodificar entidades numéricas y HTML generadas por herramientas CASE (XMI 2.1) (ej. &#243;, &#237;, &aacute;, etc.)
    if (str.includes('&')) {
      str = str
        .replace(/&#(\d+);/g, (_, code) => {
          const num = parseInt(code, 10);
          return !isNaN(num) && num > 0 ? String.fromCharCode(num) : _;
        })
        .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
          const num = parseInt(hex, 16);
          return !isNaN(num) && num > 0 ? String.fromCharCode(num) : _;
        })
        .replace(/&aacute;/gi, 'á')
        .replace(/&eacute;/gi, 'é')
        .replace(/&iacute;/gi, 'í')
        .replace(/&oacute;/gi, 'ó')
        .replace(/&uacute;/gi, 'ú')
        .replace(/&ntilde;/gi, 'ñ')
        .replace(/&Aacute;/g, 'Á')
        .replace(/&Eacute;/g, 'É')
        .replace(/&Iacute;/g, 'Í')
        .replace(/&Oacute;/g, 'Ó')
        .replace(/&Uacute;/g, 'Ú')
        .replace(/&Ntilde;/g, 'Ñ');
    }

    if (!/Ã[\x80-\xBF]|Â[\x80-\xBF]/.test(str)) return str;
    try {
      const bytes = Buffer.from(str, 'latin1');
      const decoded = bytes.toString('utf8');
      if (!decoded.includes('\uFFFD')) {
        return decoded;
      }
    } catch {
      // fallback
    }
    return str;
  }

  static encodeWindows1252(str: string): Buffer {
    if (!str) return Buffer.alloc(0);
    const unicodeToCp1252: Record<number, number> = {
      0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84,
      0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88,
      0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c,
      0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93,
      0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97,
      0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b,
      0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f,
    };
    const buf = Buffer.alloc(str.length);
    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      if (code <= 0xff) {
        buf[i] = code;
      } else if (unicodeToCp1252[code] !== undefined) {
        buf[i] = unicodeToCp1252[code];
      } else {
        buf[i] = 0x3f; // '?'
      }
    }
    return buf;
  }

  static getGroupColor(sequenceNumber?: string): string {
    const match = (sequenceNumber || '').trim().match(/^(\d+)/);
    const g = match ? parseInt(match[1], 10) : 1;
    const palette = [
      '#241C18', // 1: Negro Carbón
      '#8B0000', // 2: Guindo / Rojo Carmín Oscuro
      '#15803D', // 3: Verde Bosque
      '#1D4ED8', // 4: Azul Real
      '#7C3AED', // 5: Violeta Púrpura
      '#C2410C', // 6: Naranja Óxido
      '#0E7490', // 7: Cian Océano
      '#BE185D', // 8: Rosa / Magenta
      '#4D7C0F', // 9: Verde Oliva
      '#4338CA', // 10: Índigo Profundo
    ];
    return palette[(Math.max(1, g) - 1) % palette.length];
  }

  static compareSequenceNumbers(seqA?: string, seqB?: string): number {
    if (!seqA && !seqB) return 0;
    if (!seqA) return 1;
    if (!seqB) return -1;
    const partsA = seqA.trim().split('.').map((p) => parseInt(p, 10));
    const partsB = seqB.trim().split('.').map((p) => parseInt(p, 10));
    const len = Math.max(partsA.length, partsB.length);
    for (let i = 0; i < len; i++) {
      const valA = isNaN(partsA[i]) ? 0 : partsA[i];
      const valB = isNaN(partsB[i]) ? 0 : partsB[i];
      if (valA !== valB) {
        return valA - valB;
      }
    }
    return (seqA || '').localeCompare(seqB || '');
  }
}
