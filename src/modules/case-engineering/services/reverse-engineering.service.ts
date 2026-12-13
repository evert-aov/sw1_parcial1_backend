import { Injectable, BadRequestException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DiagramType } from '../../diagrams/entities/diagram.entity';
import { UmlNodeType } from '../../diagrams/entities/uml-node-type.enum';
import { DiagramService } from '../../diagrams/services/diagram.service';
import { DiagramResponseDto } from '../../diagrams/dtos/diagram-response.dto';
import { SaveDiagramAstDto, UmlConnectionDto, UmlNodeDto } from '../../diagrams/dtos/save-diagram-ast.dto';
import { buildSourceStructure } from './source-structure';
import { ReverseEngineerDto } from '../dtos/case-engineering.dto';

export interface ReverseEngineeringResult {
  detectedLanguage: 'sql' | 'typescript' | 'java' | 'python';
  summary: {
    classes: number;
    attributes: number;
    methods: number;
    relationships: number;
  };
  nodes: UmlNodeDto[];
  connections: UmlConnectionDto[];
  locations?: ReturnType<typeof buildSourceStructure>['locations'];
  createdDiagram?: DiagramResponseDto;
}

interface ParsedClass {
  id: string;
  name: string;
  stereotype?: string;
  sourceFile?: string;
  sourceLine?: string;
  attributes: {
    id: string;
    name: string;
    type: string;
    visibility: string;
    isPrimaryKey: boolean;
    isAutoIncrement: boolean;
    isNullable: boolean;
    isUnique: boolean;
  }[];
  methods: {
    id: string;
    name: string;
    returnType: string;
    visibility: string;
    parameters: string;
  }[];
  extendsNames: string[];
  implementsNames: string[];
  fkTargets: { targetTable: string; columnName: string }[];
}

@Injectable()
export class ReverseEngineeringService {
  constructor(private readonly diagramService: DiagramService) {}

  /**
   * Analiza código fuente (SQL DDL, TypeScript, Java o Python) de forma determinista
   * para generar un Diagrama de Clases UML 2.5 y opcionalmente persistirlo en el proyecto (§12.4.5).
   */
  async reverseEngineer(
    projectId: string,
    userId: string,
    dto: ReverseEngineerDto,
  ): Promise<ReverseEngineeringResult> {
    const files = dto.files || [];
    const code = (dto.sourceCode || files[0]?.content || '').trim();
    if (!code && !files.length) throw new BadRequestException('El código fuente no puede estar vacío');
    const ext = files[0]?.path.split('.').pop();
    const fileLanguage = ext === 'ts' ? 'typescript' : ext === 'py' ? 'python' :
      ext === 'java' || ext === 'sql' ? ext : undefined;
    const lang = fileLanguage || (dto.language === 'auto' ? this.detectLanguage(code) : dto.language);
    const extension = { java: 'java', python: 'py', typescript: 'ts', sql: 'sql' }[lang];
    const structure = buildSourceStructure(files.length ? files : [{ path: 'source.' + extension, content: code }]);
    const parsed = files.length ? files.flatMap(file => {
      const language = file.path.endsWith('.java') ? 'java' : file.path.endsWith('.py') ? 'python' :
        file.path.endsWith('.sql') ? 'sql' : 'typescript';
      return this.parseDeclarations(file.content, language).map(declaration => ({
        ...declaration, sourceFile: file.path,
        sourceLine: String(Math.max(1, file.content.split(/\r?\n/).findIndex(line =>
          /\b(class|interface|enum|table)\s/i.test(line) &&
          line.toLowerCase().includes(declaration.name.toLowerCase())) + 1)),
      }));
    }) : this.parseDeclarations(code, lang);
    if (!files.length && !structure.locations.length && !parsed.length) {
      throw new BadRequestException('No se encontraron clases, interfaces ni tablas válidas');
    }
    const { nodes, connections } = this.buildAst(parsed);
    if (files.length || !parsed.length) {
      nodes.push(...structure.nodes.map(node => ({ ...node, positionY: node.positionY + 260 * Math.ceil(parsed.length / 2) })));
      connections.push(...structure.connections);
    }
    const result: ReverseEngineeringResult = {
      locations: structure?.locations,
      detectedLanguage: lang,
      summary: {
        classes: nodes.length,
        attributes: nodes.reduce((s, n) => s + (n.attributes?.length || 0), 0),
        methods: nodes.reduce((s, n) => s + (n.methods?.length || 0), 0),
        relationships: connections.length,
      },
      nodes,
      connections,
    };

    if (dto.createDiagram) {
      const created = await this.diagramService.create(
        {
          projectId,
          name: (dto.diagramName || `Ingeniería Inversa (${lang.toUpperCase()})`).trim(),
          type: DiagramType.CLASS,
          defaultLineStyle: 'orthogonal_square',
        },
        userId,
      );
      const astDto: SaveDiagramAstDto = {
        defaultLineStyle: 'orthogonal_square',
        nodes,
        connections,
      };
      result.createdDiagram = await this.diagramService.saveAst(created.id, astDto, userId);
    }

    return result;
  }

  private parseDeclarations(code: string, language: 'java'|'python'|'typescript'|'sql'): ParsedClass[] {
    if (language === 'sql') return this.parseSqlDdl(code);
    if (language === 'python') return this.parsePython(code);
    return this.parseClassBased(code, language);
  }

  private detectLanguage(code: string): 'sql' | 'typescript' | 'java' | 'python' {
    if (/\bCREATE\s+TABLE\b/i.test(code)) return 'sql';
    if (/^\s*class\s+\w+\s*(\([^)]*\))?\s*:/m.test(code) || /^\s*def\s+\w+\s*\(/m.test(code)) {
      return 'python';
    }
    if (/\b(public|private|protected)\s+(class|interface|enum)\b/.test(code) || /\bpackage\s+[\w.]+;/.test(code)) {
      return 'java';
    }
    return 'typescript';
  }

  private toPascalCase(raw: string): string {
    return raw
      .replace(/[`"[\]]/g, '')
      .split(/[_\s-]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join('');
  }

  private mapSqlType(sqlType: string): string {
    const t = sqlType.toUpperCase();
    if (t.includes('UUID')) return 'UUID';
    if (t.includes('BIGINT') || t.includes('BIGSERIAL')) return 'Long';
    if (t.includes('INT') || t.includes('SERIAL')) return 'Integer';
    if (t.includes('BOOL')) return 'Boolean';
    if (t.includes('DECIMAL') || t.includes('NUMERIC') || t.includes('DOUBLE') || t.includes('FLOAT') || t.includes('REAL')) {
      return 'Double';
    }
    if (t.includes('TIMESTAMP') || t.includes('DATETIME')) return 'LocalDateTime';
    if (t.includes('DATE')) return 'LocalDate';
    return 'String';
  }

  private parseSqlDdl(code: string): ParsedClass[] {
    const classes: ParsedClass[] = [];
    const tableRe = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:[\w"`]+\.)?([`"\w]+)\s*\(([\s\S]*?)\)\s*;/gi;
    let match: RegExpExecArray | null;

    while ((match = tableRe.exec(code)) !== null) {
      const rawTableName = match[1].replace(/[`"]/g, '');
      const body = match[2];
      const cls: ParsedClass = {
        id: `class_${randomUUID()}`,
        name: this.toPascalCase(rawTableName),
        attributes: [],
        methods: [],
        extendsNames: [],
        implementsNames: [],
        fkTargets: [],
      };

      const lines = body.split(/,(?![^(]*\))/).map((l) => l.trim()).filter(Boolean);
      const pkCols = new Set<string>();

      for (const line of lines) {
        const pkConstraint = /^(?:CONSTRAINT\s+\S+\s+)?PRIMARY\s+KEY\s*\(([^)]+)\)/i.exec(line);
        if (pkConstraint) {
          pkConstraint[1]
            .split(',')
            .map((c) => c.trim().replace(/[`"]/g, '').toLowerCase())
            .forEach((c) => pkCols.add(c));
          continue;
        }

        const fkConstraint =
          /^(?:CONSTRAINT\s+\S+\s+)?FOREIGN\s+KEY\s*\(([^)]+)\)\s*REFERENCES\s+(?:[\w"`]+\.)?([`"\w]+)/i.exec(
            line,
          );
        if (fkConstraint) {
          cls.fkTargets.push({
            columnName: fkConstraint[1].trim().replace(/[`"]/g, ''),
            targetTable: this.toPascalCase(fkConstraint[2]),
          });
          continue;
        }

        if (/^(CONSTRAINT|UNIQUE|INDEX|KEY|CHECK)\b/i.test(line)) continue;

        const colMatch = /^([`"\w]+)\s+([A-Za-z]+(?:\s*\([^)]*\))?)(.*)$/.exec(line);
        if (!colMatch) continue;

        const colName = colMatch[1].replace(/[`"]/g, '');
        const colType = colMatch[2];
        const rest = colMatch[3] || '';

        const isPrimaryKey = /\bPRIMARY\s+KEY\b/i.test(rest);
        const isAutoIncrement = /\b(AUTO_INCREMENT|SERIAL|BIGSERIAL|IDENTITY)\b/i.test(colType + ' ' + rest);
        const isNullable = !/\bNOT\s+NULL\b/i.test(rest) && !isPrimaryKey;
        const isUnique = /\bUNIQUE\b/i.test(rest);

        const inlineRef = /\bREFERENCES\s+(?:[\w"`]+\.)?([`"\w]+)/i.exec(rest);
        if (inlineRef) {
          cls.fkTargets.push({
            columnName: colName,
            targetTable: this.toPascalCase(inlineRef[1]),
          });
        }

        cls.attributes.push({
          id: `attr_${randomUUID()}`,
          name: colName,
          type: this.mapSqlType(colType),
          visibility: '-',
          isPrimaryKey,
          isAutoIncrement,
          isNullable,
          isUnique,
        });
      }

      for (const attr of cls.attributes) {
        if (pkCols.has(attr.name.toLowerCase())) {
          attr.isPrimaryKey = true;
          attr.isNullable = false;
        }
      }

      classes.push(cls);
    }

    return classes;
  }

  private parseClassBased(code: string, lang: 'java' | 'typescript'): ParsedClass[] {
    const cleaned = code
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    const classes: ParsedClass[] = [];
    const headerRe =
      /(?:export\s+)?(?:public\s+|private\s+|protected\s+)?(?:abstract\s+)?(class|interface|enum)\s+([A-Za-z_]\w*)(?:\s*<[^>]*>)?(?:\s+extends\s+([A-Za-z0-9_,\s<>]+?))?(?:\s+implements\s+([A-Za-z0-9_,\s<>]+?))?\s*\{/g;

    let match: RegExpExecArray | null;
    while ((match = headerRe.exec(cleaned)) !== null) {
      const kind = match[1];
      const name = match[2];
      const extendsRaw = match[3] || '';
      const implementsRaw = match[4] || '';
      const bodyStart = match.index + match[0].length;
      const body = this.extractBracedBody(cleaned, bodyStart);

      const cls: ParsedClass = {
        id: `class_${randomUUID()}`,
        name,
        stereotype: kind === 'interface' ? 'interface' : kind === 'enum' ? 'enumeration' : undefined,
        attributes: [],
        methods: [],
        extendsNames: extendsRaw
          .split(',')
          .map((s) => s.replace(/<.*>/g, '').trim())
          .filter(Boolean),
        implementsNames: implementsRaw
          .split(',')
          .map((s) => s.replace(/<.*>/g, '').trim())
          .filter(Boolean),
        fkTargets: [],
      };

      const lines = body
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('@') && l !== '{' && l !== '}');

      for (const line of lines) {
        if (kind === 'enum') {
          const enumVal = /^([A-Z0-9_]+)\s*(?:,|$|;)/.exec(line);
          if (enumVal) {
            cls.attributes.push({
              id: `attr_${randomUUID()}`,
              name: enumVal[1],
              type: name,
              visibility: '+',
              isPrimaryKey: false,
              isAutoIncrement: false,
              isNullable: false,
              isUnique: true,
            });
          }
          continue;
        }

        const vis = line.startsWith('private')
          ? '-'
          : line.startsWith('protected')
            ? '#'
            : '+';

        if (lang === 'java') {
          const methodMatch =
            /^(?:public|private|protected)?\s*(?:static\s+|final\s+|abstract\s+)*([\w<>[\]]+)\s+([a-zA-Z_]\w*)\s*\(([^)]*)\)/.exec(
              line,
            );
          if (methodMatch && methodMatch[2] !== name && !['if', 'for', 'while', 'switch', 'return'].includes(methodMatch[2])) {
            cls.methods.push({
              id: `meth_${randomUUID()}`,
              name: methodMatch[2],
              returnType: methodMatch[1],
              visibility: vis,
              parameters: methodMatch[3].trim(),
            });
            continue;
          }

          const fieldMatch =
            /^(?:public|private|protected)?\s*(?:static\s+|final\s+)*([\w<>[\]]+)\s+([a-zA-Z_]\w*)\s*(?:=.*)?;/.exec(
              line,
            );
          if (fieldMatch) {
            cls.attributes.push({
              id: `attr_${randomUUID()}`,
              name: fieldMatch[2],
              type: fieldMatch[1],
              visibility: vis,
              isPrimaryKey: false,
              isAutoIncrement: false,
              isNullable: fieldMatch[2].toLowerCase() !== 'id',
              isUnique: false,
            });
          }
        } else {
          // TypeScript
          const methodMatch =
            /^(?:public|private|protected)?\s*(?:static\s+|async\s+)?([a-zA-Z_]\w*)\s*\(([^)]*)\)\s*(?::\s*([\w<>[\]| ]+))?\s*[{;]/.exec(
              line,
            );
          if (methodMatch && !['constructor', 'if', 'for', 'while', 'switch', 'return'].includes(methodMatch[1])) {
            cls.methods.push({
              id: `meth_${randomUUID()}`,
              name: methodMatch[1],
              returnType: (methodMatch[3] || 'void').trim(),
              visibility: vis,
              parameters: methodMatch[2].trim(),
            });
            continue;
          }

          const propMatch =
            /^(?:public|private|protected)?\s*(?:readonly\s+|static\s+)?([a-zA-Z_]\w*)(\?)?\s*:\s*([^;=]+)/.exec(
              line,
            );
          if (propMatch) {
            cls.attributes.push({
              id: `attr_${randomUUID()}`,
              name: propMatch[1],
              type: propMatch[3].trim(),
              visibility: vis,
              isPrimaryKey: false,
              isAutoIncrement: false,
              isNullable: !!propMatch[2],
              isUnique: false,
            });
          }
        }
      }

      classes.push(cls);
    }

    return classes;
  }

  private parsePython(code: string): ParsedClass[] {
    const classes: ParsedClass[] = [];
    const lines = code.split(/\r?\n/);
    let current: ParsedClass | null = null;

    for (const rawLine of lines) {
      const classMatch = /^class\s+([A-Za-z_]\w*)(?:\(([^)]*)\))?\s*:/.exec(rawLine);
      if (classMatch) {
        current = {
          id: `class_${randomUUID()}`,
          name: classMatch[1],
          attributes: [],
          methods: [],
          extendsNames: (classMatch[2] || '')
            .split(',')
            .map((s) => s.trim())
            .filter((s) => s && s !== 'object' && s !== 'BaseModel' && s !== 'ABC'),
          implementsNames: [],
          fkTargets: [],
        };
        classes.push(current);
        continue;
      }

      if (!current) continue;
      if (rawLine.trim() && !rawLine.startsWith(' ') && !rawLine.startsWith('\t')) {
        current = null;
        continue;
      }

      const trimmed = rawLine.trim();
      const defMatch = /^def\s+([a-zA-Z_]\w*)\s*\(([^)]*)\)\s*(?:->\s*([^:]+))?\s*:/.exec(trimmed);
      if (defMatch) {
        const fnName = defMatch[1];
        if (fnName !== '__init__') {
          const params = defMatch[2]
            .split(',')
            .map((p) => p.trim())
            .filter((p) => p && p !== 'self' && p !== 'cls')
            .join(', ');
          current.methods.push({
            id: `meth_${randomUUID()}`,
            name: fnName,
            returnType: (defMatch[3] || 'void').trim(),
            visibility: fnName.startsWith('_') ? '-' : '+',
            parameters: params,
          });
        }
        continue;
      }

      const attrMatch = /^(?:self\.)?([a-zA-Z_]\w*)\s*:\s*([^=#\n]+)/.exec(trimmed);
      if (attrMatch && !current.attributes.some((a) => a.name === attrMatch[1])) {
        current.attributes.push({
          id: `attr_${randomUUID()}`,
          name: attrMatch[1],
          type: attrMatch[2].trim(),
          visibility: attrMatch[1].startsWith('_') ? '-' : '+',
          isPrimaryKey: false,
          isAutoIncrement: false,
          isNullable: attrMatch[2].includes('Optional') || attrMatch[2].includes('None'),
          isUnique: false,
        });
      }
    }

    return classes;
  }

  private extractBracedBody(code: string, startIdx: number): string {
    let depth = 1;
    let i = startIdx;
    while (i < code.length && depth > 0) {
      if (code[i] === '{') depth++;
      else if (code[i] === '}') depth--;
      i++;
    }
    return code.slice(startIdx, Math.max(startIdx, i - 1));
  }

  private buildAst(parsed: ParsedClass[]): {
    nodes: UmlNodeDto[];
    connections: UmlConnectionDto[];
  } {
    const cols = Math.max(2, Math.ceil(Math.sqrt(parsed.length)));
    const colSpacing = 320;
    const rowSpacing = 260;

    const nodes: UmlNodeDto[] = parsed.map((cls, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      return {
        id: cls.id,
        properties: cls.sourceFile ? { sourceFile: cls.sourceFile, sourceLine: cls.sourceLine } : undefined,
        name: cls.name,
        nodeType: UmlNodeType.CLASS,
        stereotype: cls.stereotype,
        positionX: 100 + col * colSpacing,
        positionY: 80 + row * rowSpacing,
        width: 240,
        color: '#F8EFDA',
        attributes: cls.attributes.map((a, aIdx) => ({
          name: a.name,
          type: a.type,
          orderIndex: aIdx,
          visibility: a.visibility,
          isPk: a.isPrimaryKey,
          nullable: a.isNullable,
          unique: a.isUnique,
          isNullable: a.isNullable,
          isUnique: a.isUnique,
        })),
        methods: cls.methods.map((m, mIdx) => ({
          name: m.name,
          returnType: m.returnType,
          parameters: m.parameters,
          orderIndex: mIdx,
        })),
      };
    });

    const classByName = new Map(parsed.map((c) => [c.name.toLowerCase(), c]));
    const connections: UmlConnectionDto[] = [];
    const seenEdges = new Set<string>();

    const addConn = (
      sourceId: string,
      targetId: string,
      type: string,
      sourceMult = '',
      targetMult = '',
      name?: string,
    ) => {
      if (sourceId === targetId) return;
      const key = `${sourceId}->${targetId}:${type}`;
      if (seenEdges.has(key)) return;
      seenEdges.add(key);
      connections.push({
        id: `conn_${randomUUID()}`,
        sourceNodeId: sourceId,
        targetNodeId: targetId,
        sourceId,
        targetId,
        type,
        lineStyle: 'orthogonal_square',
        name,
        sourceMultiplicity: sourceMult,
        targetMultiplicity: targetMult,
      });
    };

    for (const cls of parsed) {
      for (const parentName of cls.extendsNames) {
        const parent = classByName.get(parentName.toLowerCase());
        if (parent) addConn(cls.id, parent.id, 'generalization');
      }
      for (const ifaceName of cls.implementsNames) {
        const iface = classByName.get(ifaceName.toLowerCase());
        if (iface) addConn(cls.id, iface.id, 'realization');
      }
      for (const fk of cls.fkTargets) {
        const target = classByName.get(fk.targetTable.toLowerCase());
        if (target) addConn(cls.id, target.id, 'association', '*', '1', fk.columnName);
      }
      // Referencias por tipo de atributo hacia otras clases del mismo lote
      for (const attr of cls.attributes) {
        const cleanType = attr.type
          .replace(/List<|Set<|Collection<|Array<|Optional<|>|\[\]/g, '')
          .trim()
          .toLowerCase();
        const target = classByName.get(cleanType);
        if (target && target.id !== cls.id) {
          const isCollection = /List<|Set<|Collection<|Array<|\[\]/.test(attr.type);
          addConn(cls.id, target.id, 'association', '1', isCollection ? '*' : '1', attr.name);
        }
      }
    }

    return { nodes, connections };
  }
}
