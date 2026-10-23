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
  const ast = plainToInstance(SaveDiagramAstDto, {
    ...input, connections: input.connections.map(normalizeConnection),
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
