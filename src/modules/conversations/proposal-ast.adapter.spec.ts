import { BadRequestException } from '@nestjs/common';
import { parseProposalAst } from './proposal-ast.adapter';

/** Construye un grafo pequeño con las variantes de cardinalidad reportadas. */
function proposal(connection: Record<string, unknown> = {}) {
  return {
    type: 'class', nodes: [
      { id: 'customer', name: 'Customer', nodeType: 'class', positionX: 100, positionY: 100 },
      { id: 'order', name: 'Order', nodeType: 'class', positionX: 400, positionY: 100 },
    ], connections: [{ id: 'edge', sourceNodeId: 'customer', targetNodeId: 'order',
      sourceId: 'customer_right', targetId: 'order_left', type: 'association', ...connection }],
  };
}

describe('AI proposal AST adapter', () => {
  it('preserves cardinalities and identifiers from already stored proposals without mutating them', async () => {
    const input = proposal({ sourceCardinality: '0..*', targetCardinality: '0..1' });
    const original = structuredClone(input);
    const ast = await parseProposalAst(input);
    expect(ast.connections[0]).toMatchObject({ id: 'edge', sourceNodeId: 'customer', targetNodeId: 'order',
      sourceMultiplicity: '0..*', targetMultiplicity: '0..1' });
    expect(ast.connections[0]).not.toHaveProperty('sourceCardinality');
    expect(ast.connections[0]).not.toHaveProperty('targetCardinality');
    expect(input).toEqual(original);
  });

  it('accepts canonical fields and equivalent aliases', async () => {
    const ast = await parseProposalAst(proposal({ sourceMultiplicity: '1', sourceCardinality: '1', targetMultiplicity: '*' }));
    expect(ast.connections[0].sourceMultiplicity).toBe('1');
    expect(ast.connections[0].targetMultiplicity).toBe('*');
  });

  it.each([
    { sourceCardinality: '1', sourceMultiplicity: '*' },
    { targetCardinality: '*', targetMultiplicity: '1' },
    { sourceCardinality: 1 },
    { targetCardinality: null },
    { unknownProperty: 'private value' },
    { sourceNodeId: 'missing' },
  ])('rejects incompatible or unknown data: %j', async connection => {
    await expect(parseProposalAst(proposal(connection))).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each([null, [], {}, { nodes: [], connections: null }, { nodes: [null], connections: [] }])(
    'rejects invalid containers with a controlled 400: %j', async input => {
      await expect(parseProposalAst(input)).rejects.toBeInstanceOf(BadRequestException);
    },
  );

  it('keeps duplicate identifier and size validation', async () => {
    const graph = proposal();
    await expect(parseProposalAst({ ...graph, nodes: [graph.nodes[0], graph.nodes[0]] })).rejects.toThrow();
    await expect(parseProposalAst({ ...graph, connections: [graph.connections[0], graph.connections[0]] })).rejects.toThrow();
    await expect(parseProposalAst({ nodes: Array(501).fill(graph.nodes[0]), connections: [] })).rejects.toThrow();
  });

  it('reports nested field paths without exposing values or full ASTs', async () => {
    expect.assertions(3);
    try {
      await parseProposalAst(proposal({ unexpected: 'private model text' }));
    } catch (error) {
      const response = (error as BadRequestException).getResponse();
      expect(response).toMatchObject({ code: 'INVALID_PROPOSAL_AST', issues: [
        { path: 'connections.0.unexpected', rules: ['whitelistValidation'] },
      ] });
      expect(JSON.stringify(response)).not.toContain('private model text');
      expect(JSON.stringify(response)).not.toContain('Customer');
    }
  });
});
