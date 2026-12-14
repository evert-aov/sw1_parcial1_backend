import { CollaborationGateway } from './collaboration.gateway';

describe('CollaborationGateway UML autosave', () => {
  it('preserves message kind independently of direction when passing the AST to storage', async () => {
    const saveAst = jest.fn().mockResolvedValue(undefined);
    const gateway = new CollaborationGateway({} as never, { saveAst } as never);
    gateway.server = { to: () => ({ emit: jest.fn() }) } as never;
    const connections = [
      { type: 'association', messages: [{ type: 'async', direction: 'reverse', isReturn: false }] },
      { type: 'association', messages: [{ direction: 'reverse' }] },
      { type: 'create', messages: [{}] },
      { type: 'reply', messages: [{ direction: 'forward' }] },
      { type: 'association', messages: [{ isReturn: true }] },
    ].map((edge, i) => ({ ...edge, id: String(i), sourceId: 'a', targetId: 'b' }));
    gateway.scheduleAutoSave('diagram', [], connections);
    await gateway.flushAutoSave('diagram');

    const saved = saveAst.mock.calls[0][1].connections;
    expect(saved.map((c: { messages: unknown[] }) => c.messages[0])).toMatchObject([
      { type: 'async', direction: 'reverse', isReturn: false },
      { type: 'sync', direction: 'reverse', isReturn: false },
      { type: 'create', direction: 'forward', isReturn: false },
      { type: 'reply', direction: 'forward', isReturn: true },
      { type: 'reply', direction: 'reverse', isReturn: true },
    ]);
  });

  it('preserves connection waypoints during WebSocket autosave', async () => {
    const saveAst = jest.fn().mockResolvedValue(undefined);
    const gateway = new CollaborationGateway({} as never, { saveAst } as never);
    gateway.server = { to: () => ({ emit: jest.fn() }) } as never;

    const connections = [
      {
        id: 'conn_1',
        sourceNodeId: 'n1',
        targetNodeId: 'n2',
        sourceId: 'n1_right',
        targetId: 'n2_left',
        type: 'association',
        lineStyle: 'custom',
        waypoints: [
          { x: 220, y: 120 },
          { x: 300, y: 60 },
          { x: 380, y: 120 },
        ],
        labelOffset: { x: 36, y: -18 },
      },
    ];

    gateway.scheduleAutoSave('diagram', [], connections);
    await gateway.flushAutoSave('diagram');

    expect(saveAst).toHaveBeenCalledTimes(1);
    expect(saveAst.mock.calls[0][1].connections[0].waypoints).toEqual([
      { x: 220, y: 120 },
      { x: 300, y: 60 },
      { x: 380, y: 120 },
    ]);
    expect(saveAst.mock.calls[0][1].connections[0].labelOffset).toEqual({ x: 36, y: -18 });
  });

  it('preserves ER attribute flags isPk, isFk, nullable and unique during WebSocket autosave', async () => {
    const saveAst = jest.fn().mockResolvedValue(undefined);
    const gateway = new CollaborationGateway({} as never, { saveAst } as never);
    gateway.server = { to: () => ({ emit: jest.fn() }) } as never;

    const nodes = [
      {
        id: 'er_project_members',
        name: 'project_members',
        nodeType: 'class',
        position: { x: 100, y: 120 },
        attributes: [
          { name: 'id', type: 'UUID', isPk: true, isFk: false, nullable: false, unique: false },
          { name: 'project_id', type: 'UUID', isPk: false, isFk: true, nullable: false, unique: true },
        ],
        methods: [],
      },
    ];

    gateway.scheduleAutoSave('diagram', nodes, [], 'user-1', 'ROOM-1', 'straight', 'entity_relationship');
    await gateway.flushAutoSave('diagram');

    expect(saveAst).toHaveBeenCalledTimes(1);
    expect(saveAst.mock.calls[0][1].nodes[0].attributes).toEqual([
      expect.objectContaining({ name: 'id', isPk: true, isFk: false, nullable: false, unique: false }),
      expect.objectContaining({ name: 'project_id', isPk: false, isFk: true, nullable: false, unique: true }),
    ]);
  });
});
