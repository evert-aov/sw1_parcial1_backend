import { ForbiddenException } from '@nestjs/common';
import { ConversationService } from './conversation.service';
import { User } from '../auth/entities/user.entity';

describe('Authorized group conversations', () => {
  const user = { id: 'user', fullName: 'Alice' } as User;
  const diagram = { id: 'diagram', projectId: 'project', type: 'class', nodes: [], connections: [], updatedAt: new Date('2026-10-22T00:00:00Z') };
  const diagrams = { findOne: jest.fn(), saveAst: jest.fn() };
  const ai = { request: jest.fn(), attachment: jest.fn() };
  const collaboration = { flushAutoSave: jest.fn(), hasForeignNodeLocks: jest.fn(), notifyDocumentChanged: jest.fn() };
  const members = { findRole: jest.fn() };
  let service: ConversationService;
  beforeEach(() => {
    [diagrams, ai, collaboration, members].forEach(group => Object.values(group).forEach(mock => mock.mockReset()));
    diagrams.findOne.mockResolvedValue(diagram);
    members.findRole.mockResolvedValue('EDITOR');
    service = new ConversationService(diagrams as never, ai as never, collaboration as never, members as never);
  });

  it('rejects history and attachments before accessing FastAPI when membership fails', async () => {
    diagrams.findOne.mockRejectedValue(new ForbiddenException());
    await expect(service.history('diagram', user)).rejects.toThrow(ForbiddenException);
    await expect(service.attachment('diagram', 'message', user)).rejects.toThrow(ForbiddenException);
    await expect(service.speech('diagram', 'message', user, { voice: 'sofia' })).rejects.toThrow(ForbiddenException);
    expect(ai.request).not.toHaveBeenCalled();
    expect(ai.attachment).not.toHaveBeenCalled();
  });

  it('authorizes synthesized audio and forwards only the selected voice', async () => {
    const audio = { data: Buffer.from('audio'), mimeType: 'audio/mpeg' };
    ai.attachment.mockResolvedValue(audio);
    expect(await service.speech('diagram', 'message', user, { voice: 'marcelo' })).toBe(audio);
    expect(ai.attachment).toHaveBeenCalledWith('/internal/conversations/diagram/messages/message/speech', 'POST', { voice: 'marcelo' }, 40000);
    expect(diagrams.saveAst).not.toHaveBeenCalled();
  });

  it('builds the author and snapshot from trusted server state', async () => {
    await service.submit('diagram', user, { clientMessageId: 'message', content: 'Question', provider: 'ollama', askAssistant: true });
    expect(ai.request).toHaveBeenCalledWith('/internal/conversations/diagram/messages', 'POST', expect.objectContaining({
      sender: { userId: 'user', displayName: 'Alice', role: 'EDITOR' }, diagramRevision: '2026-10-22T00:00:00.000Z',
      diagram: expect.objectContaining({ nodes: [], connections: [] }),
    }));
  });

  it('never writes a malformed proposal', async () => {
    ai.request.mockResolvedValue({ id: 'proposal', ast: { nodes: [{ id: 'broken' }], connections: [] }, baseRevision: 'old' });
    await expect(service.apply('diagram', 'proposal', user)).rejects.toThrow();
    expect(diagrams.saveAst).not.toHaveBeenCalled();
  });

  it('applies a stored cardinality proposal through the normal revision and receipt flow', async () => {
    const ast = { nodes: [
      { id: 'source', name: 'Source', positionX: 0, positionY: 0 },
      { id: 'target', name: 'Target', positionX: 300, positionY: 0 },
    ], connections: [{ id: 'edge', sourceNodeId: 'source', targetNodeId: 'target', sourceId: 'source_right',
      targetId: 'target_left', type: 'association', sourceCardinality: '1', targetCardinality: '*' }] };
    ai.request.mockResolvedValue({ id: 'proposal', ast, baseRevision: 'base' });
    diagrams.saveAst.mockResolvedValue(diagram);
    await service.apply('diagram', 'proposal', user);
    expect(diagrams.saveAst).toHaveBeenCalledWith('diagram', expect.objectContaining({ connections: [
      expect.objectContaining({ sourceMultiplicity: '1', targetMultiplicity: '*' }),
    ] }), 'user', { expectedRevision: 'base', proposalId: 'proposal' });
    expect(ai.request).toHaveBeenLastCalledWith('/internal/conversations/diagram/proposals/proposal/applied', 'POST');
    expect(ast.connections[0].sourceCardinality).toBe('1');
  });

  it('rejects active foreign edits', async () => {
    ai.request.mockResolvedValue({ id: 'proposal', ast: { nodes: [], connections: [] }, baseRevision: 'old' });
    collaboration.hasForeignNodeLocks.mockReturnValue(true);
    await expect(service.apply('diagram', 'proposal', user)).rejects.toThrow('being edited');
    expect(diagrams.saveAst).not.toHaveBeenCalled();
  });

  it('passes revision and receipt ID to the atomic document operation before confirming Mongo', async () => {
    ai.request.mockResolvedValue({ id: 'proposal', ast: { nodes: [], connections: [] }, baseRevision: 'base' });
    diagrams.saveAst.mockResolvedValue(diagram);
    await service.apply('diagram', 'proposal', user);
    expect(diagrams.saveAst).toHaveBeenCalledWith('diagram', expect.objectContaining({ nodes: [] }), 'user', { expectedRevision: 'base', proposalId: 'proposal' });
    expect(ai.request.mock.calls[1]).toEqual(['/internal/conversations/diagram/proposals/proposal/applied', 'POST']);
  });

  it('does not confirm Mongo when the authoritative revision rejects the proposal', async () => {
    ai.request.mockResolvedValue({ id: 'proposal', ast: { nodes: [], connections: [] }, baseRevision: 'base' });
    diagrams.saveAst.mockRejectedValue(new Error('revision conflict'));
    await expect(service.apply('diagram', 'proposal', user)).rejects.toThrow('revision conflict');
    expect(ai.request).toHaveBeenCalledTimes(1);
  });
});
