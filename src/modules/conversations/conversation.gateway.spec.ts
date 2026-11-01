import { JwtService } from '@nestjs/jwt';
import { Subject } from 'rxjs';
import { Socket } from 'socket.io';
import { UserRepository } from '../auth/repositories/user.repository';
import { DiagramService } from '../diagrams/services/diagram.service';
import { AiServiceClient, ConversationEvent } from './ai-service.client';
import { ConversationEventsService } from './conversation-events.service';
import { ConversationGateway } from './conversation.gateway';
import { LiveSessionClient } from './live-session.client';
import { resolveConversationRoomId } from './conversation-room.util';

const ROOM = '505dc0a9-8dd4-407c-b895-7ff8354ba5a0';
const OTHER = '505dc0a9-8dd4-407c-b895-7ff8354ba5a1';

/** Avanza operaciones asíncronas de autorización sin temporizadores artificiales. */
async function settle(): Promise<void> { for (let i = 0; i < 40; i++) await Promise.resolve(); }

/** Crea un socket simulado autenticable, sin aceptar identidad del cuerpo del evento. */
function socket(): Socket {
  return { connected: true, handshake: { auth: { token: 'signed-token' } }, emit: jest.fn() } as unknown as Socket;
}

describe('Conversation notification authorization', () => {
  let gateway: ConversationGateway;
  let events: Subject<ConversationEvent>;
  const jwt = { verifyAsync: jest.fn() };
  const users = { findById: jest.fn() };
  const ai = { request: jest.fn() };
  const diagrams = { authorizeRead: jest.fn(), findOne: jest.fn() };
  const live = { open: jest.fn() };
  const connection = { send: jest.fn(), close: jest.fn() };
  beforeEach(() => {
    events = new Subject();
    live.open.mockReset().mockReturnValue(connection);
    connection.send.mockReset().mockReturnValue(true);
    connection.close.mockReset();
    diagrams.findOne.mockReset().mockResolvedValue({ type: 'class', nodes: [], connections: [], updatedAt: new Date() });
    ai.request.mockReset().mockResolvedValue(undefined);
    jwt.verifyAsync.mockReset().mockResolvedValue({ sub: 'authenticated-user', exp: Date.now() / 1000 + 3600 });
    users.findById.mockReset().mockResolvedValue({ isActive: true });
    diagrams.authorizeRead.mockReset().mockResolvedValue({ projectId: 'project' });
    gateway = new ConversationGateway(jwt as unknown as JwtService, users as unknown as UserRepository,
      diagrams as unknown as DiagramService, { changes$: events } as ConversationEventsService, ai as unknown as AiServiceClient, live as unknown as LiveSessionClient);
  });
  afterEach(() => gateway.onModuleDestroy());

  it('uses signed identity and emits only for the authorized watched room', async () => {
    const client = socket();
    expect(await gateway.watch(client, { diagramId: ROOM, userId: 'forged' })).toEqual({ success: true });
    expect(diagrams.authorizeRead).toHaveBeenCalledWith(ROOM, 'authenticated-user');
    events.next({ type: 'changed', diagramId: OTHER, revision: 1 });
    await settle();
    expect(client.emit).not.toHaveBeenCalled();
    events.next({ type: 'changed', diagramId: ROOM, revision: 2 });
    await settle();
    expect(client.emit).toHaveBeenCalledWith('conversation_changed', { diagramId: ROOM, scope: 'group', revision: 2 });
  });

  it('shares one committed snapshot with both browsers and keeps private messages isolated', async () => {
    const alice = socket();
    const bob = socket();
    jwt.verifyAsync.mockResolvedValueOnce({ sub: 'alice', exp: Date.now() / 1000 + 3600 });
    await gateway.watch(alice, { diagramId: ROOM });
    jwt.verifyAsync.mockResolvedValueOnce({ sub: 'bob', exp: Date.now() / 1000 + 3600 });
    await gateway.watch(bob, { diagramId: ROOM });
    const snapshot = { revision: 7, messages: [{ id: 'shared', sequence: 1 }], hasMore: false };
    ai.request.mockResolvedValue(snapshot);
    events.next({ type: 'changed', diagramId: ROOM, revision: 7 });
    await settle();
    expect(ai.request).toHaveBeenCalledTimes(1);
    for (const client of [alice, bob]) expect(client.emit).toHaveBeenCalledWith('conversation_changed',
      { diagramId: ROOM, scope: 'group', revision: 7, snapshot });
    (alice.emit as jest.Mock).mockClear();
    (bob.emit as jest.Mock).mockClear();
    events.next({ type: 'changed', diagramId: resolveConversationRoomId(ROOM, 'alice', 'personal'), revision: 7 });
    await settle();
    expect(alice.emit).toHaveBeenCalledWith('conversation_changed',
      { diagramId: ROOM, scope: 'personal', revision: 7, snapshot });
    expect(bob.emit).not.toHaveBeenCalled();
  });

  it('falls back to a revision notice when the snapshot cannot be read', async () => {
    const client = socket();
    await gateway.watch(client, { diagramId: ROOM });
    ai.request.mockRejectedValue(new Error('unavailable'));
    events.next({ type: 'changed', diagramId: ROOM, revision: 2 });
    await settle();
    expect(client.emit).toHaveBeenCalledWith('conversation_changed', { diagramId: ROOM, scope: 'group', revision: 2 });
  });

  it.each(['token', 'inactive', 'membership', 'expiry'])('rejects invalid %s before subscribing', async failure => {
    const client = socket();
    if (failure === 'token') jwt.verifyAsync.mockRejectedValue(new Error('invalid'));
    if (failure === 'inactive') users.findById.mockResolvedValue({ isActive: false });
    if (failure === 'membership') diagrams.authorizeRead.mockRejectedValue(new Error('forbidden'));
    if (failure === 'expiry') jwt.verifyAsync.mockResolvedValue({ sub: 'user', exp: 1 });
    expect(await gateway.watch(client, { diagramId: ROOM })).toEqual({ success: false });
    events.next({ type: 'reset' });
    await settle();
    expect(client.emit).not.toHaveBeenCalled();
  });

  it('does not restore a watch when authorization resolves after closing', async () => {
    let resolve!: (value: { projectId: string }) => void;
    diagrams.authorizeRead.mockReturnValue(new Promise(done => { resolve = done; }));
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
    diagrams.authorizeRead.mockRejectedValue(new Error('removed'));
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
    expect(client.emit).toHaveBeenLastCalledWith('conversation_changed', { diagramId: ROOM, scope: 'group', revision: 3 });
    events.next({ type: 'reset' });
    await settle();
    expect(client.emit).toHaveBeenLastCalledWith('conversation_changed', { diagramId: ROOM });
    gateway.unwatch(client);
    events.next({ type: 'reset' });
    await settle();
    expect(client.emit).toHaveBeenCalledTimes(2);
  });

  it('delivers personal room events exclusively to the owning user socket', async () => {
    const aliceSocket = socket();
    const bobSocket = socket();

    jwt.verifyAsync.mockResolvedValueOnce({ sub: 'alice', exp: Date.now() / 1000 + 3600 });
    expect(await gateway.watch(aliceSocket, { diagramId: ROOM })).toEqual({ success: true });

    jwt.verifyAsync.mockResolvedValueOnce({ sub: 'bob', exp: Date.now() / 1000 + 3600 });
    expect(await gateway.watch(bobSocket, { diagramId: ROOM })).toEqual({ success: true });

    const alicePersonalRoom = resolveConversationRoomId(ROOM, 'alice', 'personal');
    events.next({ type: 'changed', diagramId: alicePersonalRoom, revision: 7 });
    await settle();

    expect(aliceSocket.emit).toHaveBeenCalledWith('conversation_changed', {
      diagramId: ROOM,
      scope: 'personal',
      revision: 7,
    });
    expect(bobSocket.emit).not.toHaveBeenCalled();
  });

  it('authorizes group voice call join, relays WebRTC signals only within the call, and cleans up on leave', async () => {
    const aliceSocket = { ...socket(), id: 'sock-alice' } as unknown as Socket;
    const bobSocket = { ...socket(), id: 'sock-bob' } as unknown as Socket;
    const intruderSocket = { ...socket(), id: 'sock-intruder' } as unknown as Socket;

    jwt.verifyAsync.mockResolvedValueOnce({ sub: 'alice', exp: Date.now() / 1000 + 3600 });
    users.findById.mockResolvedValueOnce({ isActive: true, fullName: 'Alice' });
    const joinAlice = await gateway.joinCall(aliceSocket, { diagramId: ROOM, muted: false, aiConsent: true });
    expect(joinAlice.success).toBe(true);
    expect(joinAlice.participants).toEqual([
      expect.objectContaining({ socketId: 'sock-alice', userId: 'alice', displayName: 'Alice', aiConsent: true }),
    ]);

    jwt.verifyAsync.mockResolvedValueOnce({ sub: 'bob', exp: Date.now() / 1000 + 3600 });
    users.findById.mockResolvedValueOnce({ isActive: true, fullName: 'Bob' });
    const joinBob = await gateway.joinCall(bobSocket, { diagramId: ROOM, muted: true, aiConsent: false });
    expect(joinBob.success).toBe(true);
    expect(joinBob.participants).toHaveLength(2);

    // Intruder outside the call cannot send WebRTC signaling to Bob
    expect(
      gateway.relayCallSignal(intruderSocket, {
        diagramId: ROOM,
        targetSocketId: 'sock-bob',
        type: 'offer',
        data: { sdp: 'fake' },
      }),
    ).toEqual({ success: false });

    // Alice inside the call can relay an SDP offer to Bob with server-verified identity
    expect(
      gateway.relayCallSignal(aliceSocket, {
        diagramId: ROOM,
        targetSocketId: 'sock-bob',
        type: 'offer',
        data: { sdp: 'v=0...' },
      }),
    ).toEqual({ success: true });
    expect(bobSocket.emit).toHaveBeenCalledWith('call_signal', {
      diagramId: ROOM,
      fromSocketId: 'sock-alice',
      fromUserId: 'alice',
      displayName: 'Alice',
      type: 'offer',
      data: { sdp: 'v=0...' },
    });

    gateway.handleDisconnect(aliceSocket);
    expect(bobSocket.emit).toHaveBeenLastCalledWith('call_participants', {
      diagramId: ROOM,
      participants: [expect.objectContaining({ socketId: 'sock-bob', userId: 'bob' })],
    });
  });
  it('requires call membership and consent before opening Live with server identity', async () => {
    const client = socket();
    expect(await gateway.startLive(client, { diagramId: ROOM })).toEqual({ success: false });
    await gateway.watch(client, { diagramId: ROOM });
    await gateway.joinCall(client, { diagramId: ROOM, aiConsent: false });
    expect(await gateway.startLive(client, { diagramId: ROOM })).toEqual({ success: false });
    gateway.updateCallState(client, { diagramId: ROOM, aiConsent: true });
    expect(await gateway.startLive(client, { diagramId: ROOM, userId: 'forged', language: 'es' })).toEqual({ success: true });
    expect(live.open).toHaveBeenCalledWith(ROOM, expect.objectContaining({
      sender: expect.objectContaining({ userId: 'authenticated-user' }),
      diagram: expect.objectContaining({ nodes: [] }),
    }), expect.any(Function));
    gateway.liveAudio(client, { data: 'YWI=' });
    expect(connection.send).toHaveBeenCalledWith({ type: 'audio', data: 'YWI=' });
    gateway.updateCallState(client, { diagramId: ROOM, muted: true });
    connection.send.mockClear();
    gateway.liveAudio(client, { data: 'YWI=' });
    expect(connection.send).not.toHaveBeenCalled();
    gateway.updateCallState(client, { diagramId: ROOM, aiConsent: false });
    expect(connection.close).toHaveBeenCalledTimes(1);
  });

  it('broadcasts Live audio only to call participants and closes invalid PCM', async () => {
    const caller = socket();
    const observer = socket();
    const isolated = socket();
    await gateway.watch(caller, { diagramId: ROOM });
    await gateway.watch(observer, { diagramId: ROOM });
    await gateway.watch(isolated, { diagramId: OTHER });
    await gateway.joinCall(caller, { diagramId: ROOM, aiConsent: true });
    await gateway.startLive(caller, { diagramId: ROOM });
    const receive = live.open.mock.calls[0][2];
    receive({ type: 'audio', data: 'YWI=', sampleRate: 24000 });
    receive({ type: 'message', message: { content: 'Live text' } });
    await settle();
    expect(caller.emit).toHaveBeenCalledWith('live_event', expect.objectContaining({ type: 'audio' }));
    expect(observer.emit).not.toHaveBeenCalledWith('live_event', expect.objectContaining({ type: 'audio' }));
    expect(observer.emit).toHaveBeenCalledWith('live_event', expect.objectContaining({ type: 'message' }));
    expect(isolated.emit).not.toHaveBeenCalledWith('live_event', expect.anything());
    gateway.liveAudio(caller, { data: 'not base64!' });
    expect(connection.close).toHaveBeenCalledTimes(1);
  });

});
