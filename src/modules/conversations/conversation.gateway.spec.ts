import { JwtService } from '@nestjs/jwt';
import { Subject } from 'rxjs';
import { Socket } from 'socket.io';
import { UserRepository } from '../auth/repositories/user.repository';
import { DiagramService } from '../diagrams/services/diagram.service';
import { ConversationEvent } from './ai-service.client';
import { ConversationEventsService } from './conversation-events.service';
import { ConversationGateway } from './conversation.gateway';

const ROOM = '505dc0a9-8dd4-407c-b895-7ff8354ba5a0';
const OTHER = '505dc0a9-8dd4-407c-b895-7ff8354ba5a1';

/** Avanza operaciones asíncronas de autorización sin temporizadores artificiales. */
async function settle(): Promise<void> { for (let i = 0; i < 15; i++) await Promise.resolve(); }

/** Crea un socket simulado autenticable, sin aceptar identidad del cuerpo del evento. */
function socket(): Socket {
  return { connected: true, handshake: { auth: { token: 'signed-token' } }, emit: jest.fn() } as unknown as Socket;
}

describe('Conversation notification authorization', () => {
  let gateway: ConversationGateway;
  let events: Subject<ConversationEvent>;
  const jwt = { verifyAsync: jest.fn() };
  const users = { findById: jest.fn() };
  const diagrams = { findOne: jest.fn() };
  beforeEach(() => {
    events = new Subject();
    jwt.verifyAsync.mockReset().mockResolvedValue({ sub: 'authenticated-user', exp: Date.now() / 1000 + 3600 });
    users.findById.mockReset().mockResolvedValue({ isActive: true });
    diagrams.findOne.mockReset().mockResolvedValue({ projectId: 'project' });
    gateway = new ConversationGateway(jwt as unknown as JwtService, users as unknown as UserRepository,
      diagrams as unknown as DiagramService, { changes$: events } as ConversationEventsService);
  });
  afterEach(() => gateway.onModuleDestroy());

  it('uses signed identity and emits only for the authorized watched room', async () => {
    const client = socket();
    expect(await gateway.watch(client, { diagramId: ROOM, userId: 'forged' })).toEqual({ success: true });
    expect(diagrams.findOne).toHaveBeenCalledWith(ROOM, 'authenticated-user');
    events.next({ type: 'changed', diagramId: OTHER, revision: 1 });
    await settle();
    expect(client.emit).not.toHaveBeenCalled();
    events.next({ type: 'changed', diagramId: ROOM, revision: 2 });
    await settle();
    expect(client.emit).toHaveBeenCalledWith('conversation_changed', { diagramId: ROOM, revision: 2 });
  });

  it.each(['token', 'inactive', 'membership', 'expiry'])('rejects invalid %s before subscribing', async failure => {
    const client = socket();
    if (failure === 'token') jwt.verifyAsync.mockRejectedValue(new Error('invalid'));
    if (failure === 'inactive') users.findById.mockResolvedValue({ isActive: false });
    if (failure === 'membership') diagrams.findOne.mockRejectedValue(new Error('forbidden'));
    if (failure === 'expiry') jwt.verifyAsync.mockResolvedValue({ sub: 'user', exp: 1 });
    expect(await gateway.watch(client, { diagramId: ROOM })).toEqual({ success: false });
    events.next({ type: 'reset' });
    await settle();
    expect(client.emit).not.toHaveBeenCalled();
  });

  it('does not restore a watch when authorization resolves after closing', async () => {
    let resolve!: (value: { projectId: string }) => void;
    diagrams.findOne.mockReturnValue(new Promise(done => { resolve = done; }));
    const client = socket();
    const pending = gateway.watch(client, { diagramId: ROOM });
    await settle();
    gateway.handleDisconnect(client);
    resolve({ projectId: 'project' });
    expect(await pending).toEqual({ success: false });
    events.next({ type: 'reset' });
    await settle();
    expect(client.emit).not.toHaveBeenCalled();
  });

  it('revokes notifications after membership changes', async () => {
    const client = socket();
    await gateway.watch(client, { diagramId: ROOM });
    diagrams.findOne.mockRejectedValue(new Error('removed'));
    events.next({ type: 'changed', diagramId: ROOM, revision: 2 });
    await settle();
    expect(client.emit).toHaveBeenCalledTimes(1);
    expect(client.emit).toHaveBeenCalledWith('conversation_unavailable');
    events.next({ type: 'reset' });
    await settle();
    expect(client.emit).toHaveBeenCalledTimes(1);
  });

  it('groups changes during authorization and resets after upstream reconnect', async () => {
    const client = socket();
    await gateway.watch(client, { diagramId: ROOM });
    events.next({ type: 'changed', diagramId: ROOM, revision: 2 });
    events.next({ type: 'changed', diagramId: ROOM, revision: 3 });
    events.next({ type: 'changed', diagramId: ROOM, revision: 1 });
    await settle();
    expect(client.emit).toHaveBeenCalledTimes(1);
    expect(client.emit).toHaveBeenLastCalledWith('conversation_changed', { diagramId: ROOM, revision: 3 });
    events.next({ type: 'reset' });
    await settle();
    expect(client.emit).toHaveBeenLastCalledWith('conversation_changed', { diagramId: ROOM });
    gateway.unwatch(client);
    events.next({ type: 'reset' });
    await settle();
    expect(client.emit).toHaveBeenCalledTimes(2);
  });
});
