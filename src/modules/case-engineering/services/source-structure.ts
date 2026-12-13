import { BadRequestException } from '@nestjs/common';
import { parser as java } from '@lezer/java';
import { parser as python } from '@lezer/python';
import { parser as javascript } from '@lezer/javascript';
import { PostgreSQL } from '@codemirror/lang-sql';
import type { SyntaxNode } from '@lezer/common';
import { randomUUID } from 'node:crypto';
import { posix } from 'node:path';
import { UmlConnectionDto, UmlNodeDto } from '../../diagrams/dtos/save-diagram-ast.dto';
import { UmlNodeType } from '../../diagrams/entities/uml-node-type.enum';

export interface SourceFile { path: string; content: string }
interface Routine { name: string; line: number; calls: string[] }

const parsers = { java, py: python, ts: javascript.configure({ dialect: 'ts' }), sql: PostgreSQL.language.parser };
const declarations = new Set(['FunctionDefinition', 'FunctionDeclaration', 'MethodDeclaration', 'ConstructorDeclaration']);
const imports = new Set(['ImportDeclaration', 'ImportStatement']);

/** Extrae declaraciones y llamadas del árbol sintáctico sin ejecutar los archivos. */
function inspect(file: SourceFile) {
  const ext = posix.extname(file.path).slice(1) as keyof typeof parsers;
  const parser = parsers[ext];
  if (!parser || !Object.hasOwn(parsers, ext)) throw new BadRequestException('Extensión no admitida: ' + file.path);
  const routines: Routine[] = [];
  const dependencies = new Set<string>();
  const bindings = new Map<string, { target: string; original: string }>();
  const text = (node: SyntaxNode) => file.content.slice(node.from, node.to);
  const lineStarts = [0];
  for (let i = 0; i < file.content.length; i++) if (file.content[i] === '\n') lineStarts.push(i + 1);
  function visit(node: SyntaxNode, owner?: Routine): void {
    if (node.type.isError) throw new BadRequestException('Sintaxis inválida en ' + file.path + ' (posición ' + node.from + ')');
    if (imports.has(node.name)) {
      const value = text(node);
      const target = value.match(/['"]([^'"]+)['"]/)?.[1] || value.match(/(?:from|import)\s+([\w.]+)/)?.[1];
      if (target) {
        dependencies.add(target);
        const namespace = value.match(/\*\s+as\s+(\w+)/)?.[1] || value.match(/^import\s+(?:[\w.]+\s+as\s+)?(\w+)\s*$/)?.[1];
        if (namespace) bindings.set(namespace, { target, original: '*' });
        const names = value.match(/\{([^}]+)\}/)?.[1] || value.match(/^from\s+\S+\s+import\s+(.+)/)?.[1] || '';
        for (const name of names.split(',')) {
          const [original, alias] = name.trim().split(/\s+as\s+/);
          if (original) bindings.set(alias || original, { target, original });
        }
      }
    }
    if (declarations.has(node.name)) {
      const name = node.getChild('VariableDefinition') || node.getChild('VariableName') ||
        node.getChild('PropertyDefinition') || node.getChild('Definition');
      if (name) {
        owner = { name: text(name), line: lineStarts.findIndex(offset => offset > node.from), calls: [] };
        if (owner.line < 0) owner.line = lineStarts.length;
        routines.push(owner);
      }
    }
    if (owner && (node.name === 'CallExpression' || node.name === 'MethodInvocation')) {
      const call = text(node).split('(')[0].trim();
      if (/^[\w.$]+$/.test(call)) owner.calls.push(call);
    }
    for (let child = node.firstChild; child; child = child.nextSibling) visit(child, owner);
  }
  visit(parser.parse(file.content).topNode);
  return { file, dependencies, bindings, routines, id: randomUUID() };
}

/** Resuelve dependencias del lote y conserva la ubicación de cada operación recuperada. */
export function buildSourceStructure(files: SourceFile[]) {
  if (new Set(files.map(f => f.path)).size !== files.length) throw new BadRequestException('Rutas de fuente duplicadas');
  const modules = files.map(inspect);
  const nodes: UmlNodeDto[] = modules.map((module, index) => ({
    id: module.id, name: module.file.path, nodeType: UmlNodeType.CLASS,
    positionX: 80 + index % 4 * 300, positionY: 80 + Math.floor(index / 4) * 220, width: 260,
    properties: { sourceFile: module.file.path, sourceLine: '1', tags: module.routines.map(r => r.name + ' @ ' + r.line).join('\n').slice(0, 8000) },
    methods: module.routines.map(r => ({ name: r.name, parameters: '', returnType: 'unknown' })),
  }));
  const connections: UmlConnectionDto[] = [];
  for (const module of modules) {
    for (const target of module.dependencies) {
      const base = target.startsWith('.') && module.file.path.endsWith('.ts')
        ? posix.join(posix.dirname(module.file.path), target) : target.replace(/^\./, '').replaceAll('.', '/');
      const matches = modules.filter(m => {
        const path = m.file.path.replace(/\.[^.]+$/, '');
        return path === base || path.endsWith('/' + base) || path === base + '/index';
      });
      if (matches.length !== 1) continue;
      const destination = matches[0];
      const calls = module.routines.flatMap(r => r.calls.filter(call => {
        const parts = call.split('.');
        const binding = module.bindings.get(parts[0]);
        if (binding) return binding.target === target && destination.routines.some(r =>
          r.name === (binding.original === '*' ? parts.at(-1) : binding.original));
        const className = posix.basename(destination.file.path).replace(/\.[^.]+$/, '');
        return parts.length > 1 && parts[0] === className && destination.routines.some(r => r.name === parts.at(-1));
      }).map(call => r.name + ' → ' + call));
      connections.push({ id: randomUUID(), sourceNodeId: module.id, targetNodeId: destination.id,
        sourceId: module.id, targetId: destination.id, type: 'dependency', name: (calls.join(', ') || 'import').slice(0, 100), lineStyle: 'straight' });
    }
  }
  const locations = modules.flatMap(m => m.routines.map(r => ({ path: m.file.path, line: r.line, name: r.name, calls: r.calls })));
  return { nodes, connections, locations };
}
