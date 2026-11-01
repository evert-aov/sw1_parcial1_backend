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

  it('normalizes method signatures separating function name and parameters', async () => {
    const input = {
      type: 'class',
      nodes: [
        {
          id: 'product',
          name: 'Product',
          nodeType: 'class',
          positionX: 100,
          positionY: 100,
          methods: [
            { name: 'actualizarStock(cantidad)' },
            { name: 'calcularDescuento(pct: double): BigDecimal' },
            { name: 'obtenerCodigo()', parameters: '', returnType: 'String' },
          ],
        },
      ],
      connections: [],
    };
    const ast = await parseProposalAst(input);
    const methods = ast.nodes[0].methods!;
    expect(methods[0].name).toBe('actualizarStock');
    expect(methods[0].parameters).toBe('cantidad');
    expect(methods[0].returnType).toBe('void');

    expect(methods[1].name).toBe('calcularDescuento');
    expect(methods[1].parameters).toBe('pct: double');
    expect(methods[1].returnType).toBe('BigDecimal');

    expect(methods[2].name).toBe('obtenerCodigo');
    expect(methods[2].parameters).toBe('');
    expect(methods[2].returnType).toBe('String');
  });

  it('expands direct association_class connection into canonical 4-element structure', async () => {
    const input = {
      type: 'class',
      nodes: [
        { id: 'estudiante', name: 'Estudiante', nodeType: 'class', positionX: 100, positionY: 100 },
        { id: 'curso', name: 'Curso', nodeType: 'class', positionX: 500, positionY: 100 },
      ],
      connections: [
        {
          id: 'conn_inscripcion',
          sourceNodeId: 'estudiante',
          targetNodeId: 'curso',
          sourceId: 'estudiante_right',
          targetId: 'curso_left',
          type: 'association_class',
          name: 'Inscripcion',
          sourceMultiplicity: '*',
          targetMultiplicity: '*',
        },
      ],
    };
    const ast = await parseProposalAst(input);
    expect(ast.nodes.length).toBe(4);
    const anchor = ast.nodes.find((n) => n.isAnchor);
    const assoc = ast.nodes.find((n) => n.id === 'node_conn_inscripcion_assoc');
    expect(anchor).toBeDefined();
    expect(anchor!.id).toBe('anchor_conn_inscripcion');
    expect(assoc).toBeDefined();
    expect(assoc!.name).toBe('Inscripcion');
    expect(assoc!.attributes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'estudianteId', type: 'UUID' }),
        expect.objectContaining({ name: 'cursoId', type: 'UUID' }),
      ]),
    );

    expect(ast.connections.length).toBe(2);
    const mainConn = ast.connections.find((c) => c.id === 'conn_inscripcion');
    const dashedConn = ast.connections.find((c) => c.id === 'conn_inscripcion_dashed');
    expect(mainConn!.type).toBe('association');
    expect(mainConn!.assocAnchorNodeId).toBe(anchor!.id);
    expect(dashedConn!.type).toBe('association_class');
    expect(dashedConn!.sourceNodeId).toBe(anchor!.id);
    expect(dashedConn!.targetNodeId).toBe(assoc!.id);
  });
});
