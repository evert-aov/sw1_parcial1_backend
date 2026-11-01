import { ForbiddenException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { ConversationService } from './conversation.service';
import { resolveConversationRoomId } from './conversation-room.util';
import { User } from '../auth/entities/user.entity';

describe('Authorized group conversations', () => {
  const user = { id: 'user', fullName: 'Alice' } as User;
  const diagram = { id: 'diagram', projectId: 'project', type: 'class', nodes: [], connections: [], updatedAt: new Date('2026-10-22T00:00:00Z') };
  const diagrams = { authorizeRead: jest.fn(), findOne: jest.fn(), saveAst: jest.fn() };
  const ai = { request: jest.fn(), attachment: jest.fn() };
  const collaboration = { flushAutoSave: jest.fn(), hasForeignNodeLocks: jest.fn(), notifyDocumentChanged: jest.fn() };
  const members = { findRole: jest.fn(), findByProjectId: jest.fn() };
  let service: ConversationService;
  beforeEach(() => {
    [diagrams, ai, collaboration, members].forEach(group => Object.values(group).forEach(mock => mock.mockReset()));
    diagrams.findOne.mockResolvedValue(diagram);
    diagrams.authorizeRead.mockResolvedValue(undefined);
    members.findRole.mockResolvedValue('EDITOR');
    members.findByProjectId.mockResolvedValue([{ id: 'm1', userId: 'user' }]);
    service = new ConversationService(diagrams as never, ai as never, collaboration as never, members as never);
  });

  it('rejects history and attachments before accessing FastAPI when membership fails', async () => {
    diagrams.findOne.mockRejectedValue(new ForbiddenException());
    diagrams.authorizeRead.mockRejectedValue(new ForbiddenException());
    await expect(service.history('diagram', user)).rejects.toThrow(ForbiddenException);
    await expect(service.attachment('diagram', 'message', user)).rejects.toThrow(ForbiddenException);
    await expect(service.speech('diagram', 'message', user, { voice: 'marcelo' })).rejects.toThrow(ForbiddenException);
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

  it('authorizes timed playback in the private room without loading the diagram graph', async () => {
    await service.speechPlayback('diagram', 'message', user, { voice: 'marcelo' }, 'personal');
    expect(diagrams.authorizeRead).toHaveBeenCalledWith('diagram', user.id);
    expect(diagrams.findOne).not.toHaveBeenCalled();
    expect(ai.request).toHaveBeenCalledWith(
      `/internal/conversations/${resolveConversationRoomId('diagram', user.id, 'personal')}/messages/message/speech-playback`,
      'POST', { voice: 'marcelo' }, 40000);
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

  it('isolates personal chat rooms per authenticated user via deterministic UUIDv5', async () => {
    const diagramUuid = '505dc0a9-8dd4-407c-b895-7ff8354ba5a0';
    const bob = { id: 'bob-id', fullName: 'Bob' } as User;
    const alicePersonal = resolveConversationRoomId(diagramUuid, user.id, 'personal');
    const bobPersonal = resolveConversationRoomId(diagramUuid, bob.id, 'personal');

    expect(isUUID(alicePersonal)).toBe(true);
    expect(isUUID(bobPersonal)).toBe(true);
    expect(alicePersonal).not.toBe(diagramUuid);
    expect(alicePersonal).not.toBe(bobPersonal);

    await service.history(diagramUuid, user, undefined, 'personal');
    expect(ai.request).toHaveBeenCalledWith(`/internal/conversations/${alicePersonal}?limit=100`);

    await service.submit(diagramUuid, user, {
      clientMessageId: '11111111-1111-4111-8111-111111111111',
      content: 'Hola Kanon',
      provider: 'ollama',
      scope: 'personal',
    });
    expect(ai.request).toHaveBeenLastCalledWith(
      `/internal/conversations/${alicePersonal}/messages`,
      'POST',
      expect.objectContaining({
        scope: 'personal',
        enforceMention: false,
        askAssistant: true,
      }),
    );
  });

  it('forwards proactive suggestions and seeds accepted suggestions into personal room', async () => {
    const diagramUuid = '505dc0a9-8dd4-407c-b895-7ff8354ba5a0';
    const alicePersonal = resolveConversationRoomId(diagramUuid, user.id, 'personal');

    await service.suggest(diagramUuid, user, {
      provider: 'ollama',
      language: 'es',
      findings: [{ code: 'nm', title: 'Relación N:M', detail: 'Falta tabla intermedia' }],
    });
    expect(ai.request).toHaveBeenCalledWith(
      `/internal/conversations/${diagramUuid}/suggestions`,
      'POST',
      expect.objectContaining({ provider: 'ollama', language: 'es', hasMultipleCollaborators: false }),
    );

    await service.acceptSuggestion(diagramUuid, user, {
      clientSuggestionId: '22222222-2222-4222-8222-222222222222',
      title: 'Relación N:M',
      summary: 'Te sugiero añadir una clase de asociación.',
      language: 'es',
    });
    expect(ai.request).toHaveBeenLastCalledWith(
      `/internal/conversations/${alicePersonal}/suggestions/accept`,
      'POST',
      expect.objectContaining({
        clientSuggestionId: '22222222-2222-4222-8222-222222222222',
        title: 'Relación N:M',
        summary: 'Te sugiero añadir una clase de asociación.',
        language: 'es',
        scope: 'personal',
        sender: expect.objectContaining({ userId: user.id }),
      }),
    );

    await service.acceptSuggestion(diagramUuid, user, {
      clientSuggestionId: '33333333-3333-4333-8333-333333333333',
      title: 'Relación N:M',
      summary: 'Compartir propuesta en grupo.',
      language: 'es',
      scope: 'group',
    });
    expect(ai.request).toHaveBeenLastCalledWith(
      `/internal/conversations/${diagramUuid}/suggestions/accept`,
      'POST',
      expect.objectContaining({
        clientSuggestionId: '33333333-3333-4333-8333-333333333333',
        scope: 'group',
      }),
    );
  });
});
