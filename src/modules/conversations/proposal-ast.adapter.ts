import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate, ValidationError } from 'class-validator';
import { SaveDiagramAstDto } from '../diagrams/dtos/save-diagram-ast.dto';

interface ProposalIssue { path: string; rules: string[] }

/** Rechaza propuestas inválidas con rutas y reglas, sin exponer valores del documento. */
function invalidProposal(issues: ProposalIssue[]): BadRequestException {
  return new BadRequestException({
    code: 'INVALID_PROPOSAL_AST',
    message: 'Proposal does not satisfy the diagram contract',
    issues: issues.slice(0, 50),
  });
}

/** Distingue objetos de entrada antes de transformar datos externos con decoradores. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Normaliza métodos separando el nombre de los parámetros y el retorno si vienen juntos. */
function normalizeNode(value: unknown): unknown {
  if (!isRecord(value)) return value;
  const node = { ...value };
  if (Array.isArray(node.methods)) {
    node.methods = node.methods.map((m) => {
      if (!isRecord(m)) return m;
      const method = { ...m };
      if (typeof method.name === 'string') {
        const match = method.name.trim().match(/^([a-zA-Z0-9_]+)\s*\((.*?)\)(?:\s*:\s*(.+))?$/);
        if (match) {
          method.name = match[1].trim();
          if ((method.parameters === undefined || method.parameters === '') && match[2] !== undefined) {
            method.parameters = match[2].trim();
          }
          if (match[3] && (!method.returnType || method.returnType === 'void')) {
            method.returnType = match[3].trim();
          }
        }
      }
      if (typeof method.parameters === 'string') {
        let p = method.parameters.trim();
        if (p.startsWith('(') && p.endsWith(')')) {
          p = p.slice(1, -1).trim();
        }
        method.parameters = p;
      } else if (method.parameters === undefined || method.parameters === null) {
        method.parameters = '';
      }
      if (!method.returnType) {
        method.returnType = 'void';
      }
      return method;
    });
  }
  return node;
}

/** Expande conexiones association_class directas entre clases regulares a la estructura canónica de 4 elementos. */
function expandAssociationClasses(
  nodes: unknown[],
  connections: unknown[],
): { nodes: unknown[]; connections: unknown[] } {
  const nodeMap = new Map<string, Record<string, unknown>>();
  for (const n of nodes) {
    if (isRecord(n) && typeof n.id === 'string') {
      nodeMap.set(n.id, n);
    }
  }

  const newNodes = [...nodes];
  const newConnections: unknown[] = [];

  for (const c of connections) {
    if (!isRecord(c)) {
      newConnections.push(c);
      continue;
    }
    const cType = c.type;
    const sId = typeof c.sourceNodeId === 'string' ? c.sourceNodeId : undefined;
    const tId = typeof c.targetNodeId === 'string' ? c.targetNodeId : undefined;
    const sNode = sId ? nodeMap.get(sId) : undefined;
    const tNode = tId ? nodeMap.get(tId) : undefined;

    if (
      cType === 'association_class' &&
      sNode &&
      tNode &&
      !sNode.isAnchor &&
      !tNode.isAnchor &&
      sId !== tId
    ) {
      const cid = typeof c.id === 'string' ? c.id : 'assoc';
      const anchorId = `anchor_${cid}`;
      const assocNodeId = `node_${cid}_assoc`;

      const sx = typeof sNode.positionX === 'number' ? sNode.positionX : 100;
      const sy = typeof sNode.positionY === 'number' ? sNode.positionY : 100;
      const tx = typeof tNode.positionX === 'number' ? tNode.positionX : 300;
      const ty = typeof tNode.positionY === 'number' ? tNode.positionY : 100;
      const midX = Math.round((sx + tx) / 2);
      const midY = Math.round((sy + ty) / 2);

      const anchorNode: Record<string, unknown> = {
        id: anchorId,
        name: '',
        nodeType: 'class',
        positionX: midX,
        positionY: midY,
        width: 0,
        height: 0,
        isAnchor: true,
        attributes: [],
        methods: [],
      };

      const sName = typeof sNode.name === 'string' && sNode.name ? sNode.name : 'Source';
      const tName = typeof tNode.name === 'string' && tNode.name ? tNode.name : 'Target';
      const assocName = typeof c.name === 'string' && c.name ? c.name : `${sName}_${tName}`;

      let sFk = `${sName.charAt(0).toLowerCase()}${sName.slice(1)}Id`;
      let tFk = `${tName.charAt(0).toLowerCase()}${tName.slice(1)}Id`;
      if (sFk.toLowerCase() === tFk.toLowerCase()) {
        sFk = `${sName.toLowerCase()}Id`;
        tFk = `${tName.toLowerCase()}Id`;
      }

      const assocNode: Record<string, unknown> = {
        id: assocNodeId,
        name: assocName,
        nodeType: 'class',
        positionX: midX - 110,
        positionY: midY + 120,
        width: 220,
        isAnchor: false,
        attributes: [
          { name: sFk, type: 'UUID' },
          { name: tFk, type: 'UUID' },
        ],
        methods: [],
        assocMainConnId: cid,
      };

      const mainConn: Record<string, unknown> = {
        ...c,
        type: 'association',
        sourceId: typeof c.sourceId === 'string' ? c.sourceId : `${sId}_right`,
        targetId: typeof c.targetId === 'string' ? c.targetId : `${tId}_left`,
        sourceMultiplicity:
          typeof c.sourceMultiplicity === 'string' && c.sourceMultiplicity ? c.sourceMultiplicity : '*',
        targetMultiplicity:
          typeof c.targetMultiplicity === 'string' && c.targetMultiplicity ? c.targetMultiplicity : '*',
        assocAnchorNodeId: anchorId,
      };

      const dashedConn: Record<string, unknown> = {
        id: `${cid}_dashed`,
        sourceNodeId: anchorId,
        targetNodeId: assocNodeId,
        sourceId: anchorId,
        targetId: `${assocNodeId}_top`,
        type: 'association_class',
        lineStyle: 'straight',
        name: '«link»',
      };

      nodeMap.set(anchorId, anchorNode);
      nodeMap.set(assocNodeId, assocNode);
      newNodes.push(anchorNode, assocNode);
      newConnections.push(mainConn, dashedConn);
    } else {
      newConnections.push(c);
    }
  }

  return { nodes: newNodes, connections: newConnections };
}

/** Traduce solamente los dos alias conocidos; rechaza ambigüedades y preserva el original. */
function normalizeConnection(value: unknown, index: number): unknown {
  if (!isRecord(value)) return value;
  const connection = { ...value };
  const aliases = { sourceCardinality: 'sourceMultiplicity', targetCardinality: 'targetMultiplicity' };
  for (const [alias, canonical] of Object.entries(aliases)) {
    if (!Object.hasOwn(connection, alias)) continue;
    if (typeof connection[alias] !== 'string') {
      throw invalidProposal([{ path: `connections.${index}.${alias}`, rules: ['isString'] }]);
    }
    if (Object.hasOwn(connection, canonical) && connection[canonical] !== connection[alias]) {
      throw invalidProposal([{ path: `connections.${index}.${canonical}`, rules: ['conflictingAlias'] }]);
    }
    connection[canonical] = connection[alias];
    delete connection[alias];
  }
  return connection;
}

/** Aplana errores anidados conservando únicamente la ubicación y el nombre de cada regla. */
function validationIssues(errors: ValidationError[], prefix = ''): ProposalIssue[] {
  return errors.flatMap(error => {
    const path = prefix ? `${prefix}.${error.property}` : error.property;
    return [
      ...(error.constraints ? [{ path, rules: Object.keys(error.constraints) }] : []),
      ...validationIssues(error.children ?? [], path),
    ];
  });
}

/** Adapta propuestas antiguas y valida el DTO autoritativo, límites e integridad del grafo. */
export async function parseProposalAst(input: unknown): Promise<SaveDiagramAstDto> {
  if (!isRecord(input) || !Array.isArray(input.nodes) || !Array.isArray(input.connections)) {
    throw invalidProposal([{ path: 'ast', rules: ['requiredNodeAndConnectionArrays'] }]);
  }
  if (input.nodes.length > 500 || input.connections.length > 2000) {
    throw invalidProposal([{ path: 'ast', rules: ['graphSizeLimit'] }]);
  }
  const normalizedConnections = input.connections.map(normalizeConnection);
  const { nodes: expandedNodes, connections: expandedConnections } = expandAssociationClasses(
    input.nodes.map(normalizeNode),
    normalizedConnections,
  );
  const ast = plainToInstance(SaveDiagramAstDto, {
    ...input,
    nodes: expandedNodes,
    connections: expandedConnections,
  });
  const errors = await validate(ast, {
    whitelist: true, forbidNonWhitelisted: true, validationError: { target: false, value: false },
  });
  if (errors.length) throw invalidProposal(validationIssues(errors));
  const nodeIds = new Set(ast.nodes.map(node => node.id));
  if (nodeIds.size !== ast.nodes.length || new Set(ast.connections.map(edge => edge.id)).size !== ast.connections.length) {
    throw invalidProposal([{ path: 'ast', rules: ['uniqueIdentifiers'] }]);
  }
  const endpoints = ast.connections.flatMap((edge, index) => [
    ...(!nodeIds.has(edge.sourceNodeId) ? [{ path: `connections.${index}.sourceNodeId`, rules: ['existingNode'] }] : []),
    ...(!nodeIds.has(edge.targetNodeId) ? [{ path: `connections.${index}.targetNodeId`, rules: ['existingNode'] }] : []),
  ]);
  if (endpoints.length) throw invalidProposal(endpoints);
  return ast;
}
