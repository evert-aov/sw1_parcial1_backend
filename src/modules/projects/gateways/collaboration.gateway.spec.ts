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
});
