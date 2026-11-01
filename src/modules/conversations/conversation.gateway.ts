import { Logger, OnModuleDestroy, Optional } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import { isUUID } from 'class-validator';
import { randomUUID } from 'crypto';
import { Subscription } from 'rxjs';
import { Socket } from 'socket.io';
import { UserRepository } from '../auth/repositories/user.repository';
import { DiagramService } from '../diagrams/services/diagram.service';
import { CollaborationGateway } from '../projects/gateways/collaboration.gateway';
import { AiServiceClient, ConversationEvent } from './ai-service.client';
import { ConversationEventsService } from './conversation-events.service';
import { resolveConversationRoomId } from './conversation-room.util';
import { LiveConnection, LivePacket, LiveSessionClient } from './live-session.client';
import { parseProposalAst } from './proposal-ast.adapter';

export interface CallParticipantInfo {
  socketId: string;
  userId: string;
  displayName: string;
  muted: boolean;
  aiConsent: boolean;
}

interface ConversationSnapshot { revision: number; messages: unknown[]; hasMore: boolean; }

interface ConversationWatch {
  diagramId: string;
  personalRoomId: string;
  userId: string;
  expiresAt: number;
  pendingGroup?: ConversationEvent;
  pendingPersonal?: ConversationEvent;
  publishing: boolean;
}

type SignalType = 'offer' | 'answer' | 'ice';

/** Canal autenticado de avisos y señalización WebRTC de llamada grupal sobre Socket.IO. */
@WebSocketGateway({ namespace: '/conversations', cors: { origin: true, credentials: true } })
export class ConversationGateway implements OnGatewayDisconnect, OnModuleDestroy {
  private readonly logger = new Logger(ConversationGateway.name);
  private readonly snapshots = new WeakMap<object, Promise<ConversationSnapshot | undefined>>();
  private readonly watches = new Map<Socket, ConversationWatch>();
  private readonly attempts = new Map<Socket, object>();
  private readonly socketIds = new WeakMap<Socket, string>();
  private readonly calls = new Map<string, Map<Socket, CallParticipantInfo>>();
  private readonly personalCalls = new Map<Socket, CallParticipantInfo>();
  private readonly subscription: Subscription;
  private readonly liveSessions = new Map<Socket, {
    diagramId: string; userId?: string; connection?: LiveConnection; timer?: ReturnType<typeof setInterval>;
    expiresAt: number; verifiedUntil: number; checking: boolean; window: number; bytes: number;
  }>();
  private readonly liveReaders = new WeakMap<Socket, {
    watch: ConversationWatch; expires: number; permission: Promise<unknown>;
  }>();

  /** Conecta el flujo interno con suscriptores autorizados sin duplicar el historial. */
  constructor(
    private readonly jwt: JwtService,
    private readonly users: UserRepository,
    private readonly diagrams: DiagramService,
    events: ConversationEventsService,
    private readonly ai: AiServiceClient,
    private readonly live: LiveSessionClient,
    @Optional() private readonly collaboration?: CollaborationGateway,
  ) {
    this.subscription = events.changes$.subscribe((event) => this.notify(event));
  }

  /** Valida token, cuenta activa y acceso al diagrama; descarta altas tardías tras cambiar/cerrar sala. */
  @SubscribeMessage('watch_conversation')
  async watch(
    @ConnectedSocket() client: Socket,
    @MessageBody() input: unknown,
  ): Promise<{ success: boolean }> {
    this.watches.delete(client);
    const attempt = {};
    this.attempts.set(client, attempt);
    try {
      const diagramId = (input as { diagramId?: unknown } | null)?.diagramId;
      if (typeof diagramId !== 'string' || !isUUID(diagramId)) throw new Error('Invalid room');
      const auth = await this.authenticateSocket(client, diagramId);
      if (!client.connected || this.attempts.get(client) !== attempt) return { success: false };
      this.watches.set(client, {
        diagramId,
        personalRoomId: resolveConversationRoomId(diagramId, auth.userId, 'personal'),
        userId: auth.userId,
        expiresAt: auth.expiresAt,
        publishing: false,
      });
      const activeParticipants = this.listParticipants(diagramId);
      if (activeParticipants.length > 0) {
        client.emit('call_participants', { diagramId, participants: activeParticipants });
      }
      return { success: true };
    } catch {
      return { success: false };
    } finally {
      if (this.attempts.get(client) === attempt) this.attempts.delete(client);
    }
  }

  /** Retira avisos y autorizaciones en curso sin afectar la sesión del lienzo. */
  @SubscribeMessage('unwatch_conversation')
  unwatch(@ConnectedSocket() client: Socket): void {
    this.watches.delete(client);
    this.attempts.delete(client);
  }

  /** Une al colaborador autenticado a la llamada de voz grupal del diagrama. */
  @SubscribeMessage('call_join')
  async joinCall(
    @ConnectedSocket() client: Socket,
    @MessageBody() input: unknown,
  ): Promise<{ success: boolean; selfSocketId?: string; participants?: CallParticipantInfo[] }> {
    try {
      const payload = input as { diagramId?: unknown; muted?: unknown; aiConsent?: unknown; scope?: unknown } | null;
      const diagramId = payload?.diagramId;
      if (typeof diagramId !== 'string' || !isUUID(diagramId)) throw new Error('Invalid room');
      const auth = await this.authenticateSocket(client, diagramId);
      if (!client.connected) return { success: false };

      this.removeClientFromCalls(client, diagramId);

      const scope = payload?.scope === 'personal' ? 'personal' : 'group';
      const socketId = this.resolveSocketId(client);

      if (scope === 'personal') {
        const participantInfo: CallParticipantInfo = {
          socketId,
          userId: auth.userId,
          displayName: auth.displayName,
          muted: Boolean(payload?.muted),
          aiConsent: true,
        };
        this.personalCalls.set(client, participantInfo);
        return { success: true, selfSocketId: socketId, participants: [participantInfo] };
      }

      let room = this.calls.get(diagramId);
      const isNewCall = !room || room.size === 0;
      if (!room) {
        room = new Map<Socket, CallParticipantInfo>();
        this.calls.set(diagramId, room);
      }
      room.set(client, {
        socketId,
        userId: auth.userId,
        displayName: auth.displayName,
        muted: Boolean(payload?.muted),
        aiConsent: Boolean(payload?.aiConsent),
      });
      const participants = this.listParticipants(diagramId);
      this.broadcastCallParticipants(diagramId, participants);
      if (isNewCall) {
        this.broadcastToWatchers(diagramId, 'call_started', {
          diagramId,
          caller: { userId: auth.userId, displayName: auth.displayName },
        });
      }
      return { success: true, selfSocketId: socketId, participants };
    } catch {
      return { success: false };
    }
  }

  /** Actualiza estado de micrófono o permiso individual de escucha de Kanon en la llamada activa. */
  @SubscribeMessage('call_update_state')
  updateCallState(
    @ConnectedSocket() client: Socket,
    @MessageBody() input: unknown,
  ): { success: boolean; participants?: CallParticipantInfo[] } {
    const payload = input as { diagramId?: unknown; muted?: unknown; aiConsent?: unknown } | null;
    const diagramId = payload?.diagramId;
    if (typeof diagramId !== 'string' || !isUUID(diagramId)) return { success: false };
    const room = this.calls.get(diagramId);
    const participant = room?.get(client) || this.personalCalls.get(client);
    if (!participant || !client.connected) return { success: false };

    if (typeof payload?.muted === 'boolean') participant.muted = payload.muted;
    if (typeof payload?.aiConsent === 'boolean') {
      participant.aiConsent = payload.aiConsent;
      if (!payload.aiConsent) {
        this.stopLive(client);
        if (room) {
          for (const peer of room.keys()) {
            if (peer.connected) {
              peer.emit('call_ai_consent_denied', {
                diagramId,
                deniedBy: participant.displayName,
              });
            }
          }
        }
      } else if (room) {
        const allConsented = Array.from(room.values()).every((p) => p.aiConsent);
        if (allConsented) {
          for (const peer of room.keys()) {
            if (peer.connected) {
              peer.emit('call_ai_consent_approved', { diagramId });
            }
          }
        }
      }
    } else if (participant.muted) {
      this.liveSessions.get(client)?.connection?.send({ type: 'end' });
    }

    if (room) {
      const participants = this.listParticipants(diagramId);
      this.broadcastCallParticipants(diagramId, participants);
      return { success: true, participants };
    }
    return { success: true, participants: [participant] };
  }

  /** Responde a una solicitud colectiva de consentimiento para que Kanon ingrese a la llamada. */
  @SubscribeMessage('call_ai_consent_response')
  async respondAiConsent(
    @ConnectedSocket() client: Socket,
    @MessageBody() input: unknown,
  ): Promise<{ success: boolean }> {
    const payload = input as { diagramId?: unknown; allowed?: unknown };
    const diagramId = payload?.diagramId;
    if (typeof diagramId !== 'string' || !isUUID(diagramId)) return { success: false };
    const room = this.calls.get(diagramId);
    const participant = room?.get(client);
    if (!participant || !client.connected) return { success: false };
    const allowed = Boolean(payload?.allowed);
    participant.aiConsent = allowed;
    this.broadcastCallParticipants(diagramId, this.listParticipants(diagramId));
    const auth = await this.authenticateSocket(client, diagramId);
    if (!allowed) {
      this.stopLive(client);
      for (const peer of room.keys()) {
        if (peer.connected) {
          peer.emit('call_ai_consent_denied', {
            diagramId,
            deniedBy: auth.displayName,
          });
        }
      }
    } else {
      const allConsented = Array.from(room.values()).every((p) => p.aiConsent);
      if (allConsented) {
        for (const peer of room.keys()) {
          if (peer.connected) {
            peer.emit('call_ai_consent_approved', { diagramId });
          }
        }
      }
    }
    return { success: true };
  }

  /** Abandona explícitamente la llamada de voz grupal del diagrama. */
  @SubscribeMessage('call_leave')
  leaveCall(@ConnectedSocket() client: Socket): { success: boolean } {
    this.removeClientFromCalls(client);
    return { success: true };
  }

  /** Abre Gemini Live solo cuando todos los participantes han autorizado la entrada de Kanon. */
  @SubscribeMessage('live_start')
  async startLive(@ConnectedSocket() client: Socket, @MessageBody() input: unknown) {
    const payload = input as { diagramId?: unknown; language?: unknown; scope?: unknown };
    const diagramId = payload?.diagramId;
    if (typeof diagramId !== 'string' || !isUUID(diagramId)) return { success: false };
    const scope: 'group' | 'personal' = payload?.scope === 'personal' ? 'personal' : 'group';
    const room = this.calls.get(diagramId);
    let participant = scope === 'personal' ? this.personalCalls.get(client) : room?.get(client);
    if (scope === 'personal' && !participant) {
      try {
        const auth = await this.authenticateSocket(client, diagramId);
        participant = {
          socketId: this.resolveSocketId(client),
          userId: auth.userId,
          displayName: auth.displayName,
          muted: false,
          aiConsent: true,
        };
        this.personalCalls.set(client, participant);
      } catch {
        return { success: false };
      }
    }
    if (!participant?.aiConsent || this.liveSessions.has(client)) return { success: false };

    // En llamada grupal con varios integrantes, requerir consentimiento unánime
    if (scope === 'group' && room && room.size > 1) {
      const allConsented = Array.from(room.values()).every((p) => p.aiConsent);
      if (!allConsented) {
        const auth = await this.authenticateSocket(client, diagramId);
        for (const [peer, p] of room.entries()) {
          if (!p.aiConsent && peer.connected) {
            peer.emit('call_ai_consent_request', {
              diagramId,
              requestedBy: { userId: auth.userId, displayName: auth.displayName },
            });
          }
        }
        return { success: false, pendingConsent: true };
      }
    }

    const slot = {
      diagramId,
      scope,
      userId: '',
      expiresAt: 0,
      verifiedUntil: 0,
      checking: false,
      window: Date.now(),
      bytes: 0,
      connection: undefined as LiveConnection | undefined,
      timer: undefined as ReturnType<typeof setInterval> | undefined,
    };
    this.liveSessions.set(client, slot);
    try {
      const auth = await this.authenticateSocket(client, diagramId);
      const diagram = await this.diagrams.findOne(diagramId, auth.userId);
      if (!client.connected || this.liveSessions.get(client) !== slot || !participant.aiConsent) throw new Error();
      slot.userId = auth.userId;
      slot.expiresAt = auth.expiresAt;
      slot.verifiedUntil = Date.now() + 10000;
      const roomId = resolveConversationRoomId(diagramId, auth.userId, scope);
      slot.connection = this.live.open(roomId, {
        sessionId: randomUUID(),
        sender: { userId: auth.userId, displayName: auth.displayName, role: 'PARTICIPANT' },
        language: payload.language === 'en' ? 'en' : 'es',
        scope,
        diagram: {
          type: diagram.type,
          nodes: diagram.nodes,
          connections: diagram.connections,
          defaultLineStyle: diagram.defaultLineStyle,
        },
        diagramRevision: new Date(diagram.updatedAt).toISOString(),
      }, (packet) => this.publishLive(client, slot, packet));
      slot.timer = setInterval(() => {
        if (slot.checking) return;
        slot.checking = true;
        void this.authenticateSocket(client, diagramId).then(() => {
          slot.verifiedUntil = Date.now() + 10000;
        }).catch(() => this.stopLive(client)).finally(() => { slot.checking = false; });
      }, 5000);
      return { success: true };
    } catch {
      this.stopLive(client);
      return { success: false };
    }
  }

  /** Retransmite PCM acotado sin aceptar identidad, diagrama o configuración del modelo en cada frame. */
  @SubscribeMessage('live_audio')
  liveAudio(@ConnectedSocket() client: Socket, @MessageBody() input: unknown) {
    const slot = this.liveSessions.get(client);
    const participant = slot && (this.calls.get(slot.diagramId)?.get(client) || this.personalCalls.get(client));
    const data = (input as { data?: unknown })?.data;
    if (!slot || !participant?.aiConsent || participant.muted || !client.connected) return;
    if (Date.now() >= Math.min(slot.expiresAt, slot.verifiedUntil)) { this.stopLive(client); return; }
    if (typeof data !== 'string' || data.length > 22000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
      this.stopLive(client); return;
    }
    const bytes = Buffer.from(data, 'base64');
    if (!bytes.length || bytes.length % 2 || bytes.length > 16000 || bytes.toString('base64') !== data) {
      this.stopLive(client); return;
    }
    if (Date.now() - slot.window >= 1000) { slot.window = Date.now(); slot.bytes = 0; }
    slot.bytes += bytes.length;
    if (slot.bytes > 96000) { this.stopLive(client); return; }
    slot.connection?.send({ type: 'audio', data });
  }

  /** Cierra exclusivamente la sesión Live del socket y libera su verificación periódica. */
  @SubscribeMessage('live_stop')
  stopLive(@ConnectedSocket() client: Socket): void {
    const slot = this.liveSessions.get(client);
    if (!slot) return;
    this.liveSessions.delete(client);
    clearInterval(slot.timer);
    slot.connection?.close();
    client.emit('live_event', { diagramId: slot.diagramId, type: 'closed' });
  }

  /** Difunde audio solo a la llamada y texto al chat; revalida destinatarios por intervalos acotados. */
  private publishLive(client: Socket, slot: { diagramId: string; userId?: string; expiresAt: number; verifiedUntil: number; scope?: string }, packet: LivePacket): void {
    if (this.liveSessions.get(client) !== slot || !client.connected) return;
    if (Date.now() >= Math.min(slot.expiresAt, slot.verifiedUntil)) { this.stopLive(client); return; }
    if (packet.type === 'ready' || packet.type === 'error') {
      client.emit('live_event', { ...packet, diagramId: slot.diagramId });
      if (packet.type === 'error') this.stopLive(client);
      return;
    }
    if (packet.type === 'diagram_update' && packet.ast) {
      void this.applyLiveDiagramUpdate(slot, packet.ast, packet.summary);
      return;
    }
    if (slot.scope === 'personal') {
      if (client.connected) {
        client.emit('live_event', { ...packet, diagramId: slot.diagramId, sourceSocketId: 'kanon' });
      }
      return;
    }
    // El aviso durable final sigue pasando por la autorización habitual del historial.
    for (const [peer, watch] of this.watches) {
      if (watch.diagramId !== slot.diagramId || !peer.connected || watch.expiresAt <= Date.now()) continue;
      if (packet.type !== 'message' && !this.calls.get(slot.diagramId)?.has(peer)) continue;
      let access = this.liveReaders.get(peer);
      if (!access || access.watch !== watch || access.expires <= Date.now()) {
        access = { watch, expires: Date.now() + 5000, permission: this.authorize(slot.diagramId, watch.userId) };
        this.liveReaders.set(peer, access);
      }
      void access.permission.then(() => {
        if (this.liveSessions.get(client) !== slot) return;
        if (packet.type === 'audio' && peer.conn && !peer.conn.transport.writable) return;
        if (peer.connected && this.watches.get(peer) === watch && watch.expiresAt > Date.now()
          && (packet.type === 'message' || this.calls.get(slot.diagramId)?.has(peer))) {
          peer.emit('live_event', { ...packet, diagramId: slot.diagramId, sourceSocketId: this.resolveSocketId(client) });
        }
      }).catch(() => this.handleDisconnect(peer));
    }
  }

  /** Aplica cambios directos al diagrama generados por Kanon en Live tras validar permisos de escritura. */
  private async applyLiveDiagramUpdate(
    slot: { diagramId: string; userId?: string },
    ast: Record<string, unknown>,
    summary?: string,
  ): Promise<void> {
    try {
      const userId = slot.userId;
      if (!userId) return;
      await this.diagrams.authorizeRead(slot.diagramId, userId);
      const parsedAst = await parseProposalAst(ast);
      await this.collaboration?.flushAutoSave(slot.diagramId);
      await this.diagrams.saveAst(slot.diagramId, parsedAst, userId);
      this.collaboration?.notifyDocumentChanged(slot.diagramId);
    } catch (error) {
      this.logger.warn(`Failed to apply live diagram update: ${error}`);
    }
  }

  /** Retransmite ofertas SDP, respuestas SDP y candidatos ICE entre pares de la misma llamada. */
  @SubscribeMessage('call_signal')
  relayCallSignal(
    @ConnectedSocket() client: Socket,
    @MessageBody() input: unknown,
  ): { success: boolean } {
    const payload = input as {
      diagramId?: unknown;
      targetSocketId?: unknown;
      type?: unknown;
      data?: unknown;
    } | null;
    const diagramId = payload?.diagramId;
    const targetSocketId = payload?.targetSocketId;
    const type = payload?.type;
    if (
      typeof diagramId !== 'string' ||
      !isUUID(diagramId) ||
      typeof targetSocketId !== 'string' ||
      !['offer', 'answer', 'ice'].includes(type as string) ||
      payload?.data === undefined
    ) {
      return { success: false };
    }
    const serialized = JSON.stringify(payload.data);
    if (!serialized || serialized.length > 65_536) return { success: false };

    const room = this.calls.get(diagramId);
    const sender = room?.get(client);
    if (!room || !sender || !client.connected) return { success: false };

    for (const [peerSocket, peerInfo] of room.entries()) {
      if (peerInfo.socketId === targetSocketId && peerSocket !== client && peerSocket.connected) {
        peerSocket.emit('call_signal', {
          diagramId,
          fromSocketId: sender.socketId,
          fromUserId: sender.userId,
          displayName: sender.displayName,
          type: type as SignalType,
          data: payload.data,
        });
        return { success: true };
      }
    }
    return { success: false };
  }

  /** Elimina referencias al socket, abandona llamadas y evita reactivar suscripciones. */
  handleDisconnect(client: Socket): void {
    this.unwatch(client);
    this.removeClientFromCalls(client);
  }

  /** Libera el consumidor del flujo interno y sus suscripciones al detener NestJS. */
  onModuleDestroy(): void {
    for (const client of this.liveSessions.keys()) this.stopLive(client);
    this.subscription.unsubscribe();
    this.watches.clear();
    this.attempts.clear();
    this.calls.clear();
  }

  /** Obtiene un identificador estable por conexión incluso en dobles de prueba sin id explícito. */
  private resolveSocketId(client: Socket): string {
    if (typeof client.id === 'string' && client.id.length > 0) return client.id;
    let generated = this.socketIds.get(client);
    if (!generated) {
      generated = randomUUID();
      this.socketIds.set(client, generated);
    }
    return generated;
  }

  /** Autentica el JWT del handshake y comprueba pertenencia activa al diagrama. */
  private async authenticateSocket(
    client: Socket,
    diagramId: string,
  ): Promise<{ userId: string; displayName: string; expiresAt: number }> {
    const token: unknown = client.handshake.auth?.token;
    if (typeof token !== 'string' || token.length > 8192) throw new Error('Missing token');
    const payload = await this.jwt.verifyAsync<{ sub: string; exp: number }>(token);
    if (
      typeof payload.sub !== 'string' ||
      !Number.isFinite(payload.exp) ||
      payload.exp * 1000 <= Date.now()
    ) {
      throw new Error('Expired token');
    }
    const user = await this.authorize(diagramId, payload.sub);
    return {
      userId: payload.sub,
      displayName: user.fullName || user.email || 'Colaborador',
      expiresAt: payload.exp * 1000,
    };
  }

  /** Comprueba la identidad actual y autorización del recurso, igual que la lectura HTTP. */
  private async authorize(
    diagramId: string,
    userId: string,
  ): Promise<{ isActive: boolean; fullName?: string; email?: string }> {
    const user = await this.users.findById(userId);
    if (!user?.isActive) throw new Error('Inactive user');
    await this.diagrams.authorizeRead(diagramId, userId);
    return user;
  }

  /** Lista de forma inmutable los participantes activos de la llamada de un diagrama. */
  private listParticipants(diagramId: string): CallParticipantInfo[] {
    const room = this.calls.get(diagramId);
    if (!room) return [];
    return Array.from(room.values()).map((item) => ({ ...item }));
  }

  /** Notifica el estado de participantes a observadores y miembros en llamada del diagrama. */
  private broadcastCallParticipants(
    diagramId: string,
    participants: CallParticipantInfo[],
  ): void {
    const recipients = new Set<Socket>();
    for (const [socket, watch] of this.watches.entries()) {
      if (watch.diagramId === diagramId && socket.connected) recipients.add(socket);
    }
    const room = this.calls.get(diagramId);
    if (room) {
      for (const socket of room.keys()) {
        if (socket.connected) recipients.add(socket);
      }
    }
    for (const socket of recipients) {
      socket.emit('call_participants', { diagramId, participants });
    }
  }

  /** Difunde un evento a todos los clientes que observan la conversación del diagrama. */
  private broadcastToWatchers(diagramId: string, event: string, data: unknown): void {
    for (const [socket, watch] of this.watches.entries()) {
      if (watch.diagramId === diagramId && socket.connected) {
        socket.emit(event, data);
      }
    }
  }

  /** Retira un socket de cualquier sala de llamada previa y difunde la lista actualizada. */
  private removeClientFromCalls(client: Socket, exceptDiagramId?: string): void {
    if (this.liveSessions.get(client)?.diagramId !== exceptDiagramId) this.stopLive(client);
    if (!exceptDiagramId) {
      this.personalCalls.delete(client);
    }
    for (const [diagramId, room] of this.calls.entries()) {
      if (exceptDiagramId && diagramId === exceptDiagramId) continue;
      if (!room.delete(client)) continue;
      if (room.size === 0) this.calls.delete(diagramId);
      const participants = this.listParticipants(diagramId);
      this.broadcastCallParticipants(diagramId, participants);
    }
  }

  /** Agrupa avisos grupales y personales durante la autorización; reset resincroniza la sala. */
  private notify(event: ConversationEvent): void {
    for (const [client, watch] of this.watches) {
      if (event.type === 'reset') {
        watch.pendingGroup = event;
        watch.pendingPersonal = undefined;
      } else if (event.diagramId === watch.diagramId) {
        if (watch.pendingGroup?.type !== 'reset') {
          watch.pendingGroup =
            watch.pendingGroup?.type === 'changed'
              ? (event.revision > watch.pendingGroup.revision ? event : watch.pendingGroup)
              : event;
        }
      } else if (event.diagramId === watch.personalRoomId) {
        if (watch.pendingGroup?.type !== 'reset') {
          watch.pendingPersonal =
            watch.pendingPersonal?.type === 'changed'
              ? (event.revision > watch.pendingPersonal.revision ? event : watch.pendingPersonal)
              : event;
        }
      } else {
        continue;
      }
      if (!watch.publishing) void this.publish(client, watch);
    }
  }

  /** Comparte una lectura por evento entre destinatarios; nunca publica antes de validar su acceso. */
  private async emitUpdate(
    client: Socket, watch: ConversationWatch, event: ConversationEvent, scope?: 'group' | 'personal',
  ): Promise<void> {
    let snapshot: ConversationSnapshot | undefined;
    if (event.type === 'changed') {
      let pending = this.snapshots.get(event);
      if (!pending) {
        pending = this.ai.request<ConversationSnapshot>(`/internal/conversations/${event.diagramId}?limit=100`)
          .catch(() => undefined);
        this.snapshots.set(event, pending);
      }
      snapshot = await pending;
    }
    if (this.watches.get(client) !== watch || !client.connected || watch.expiresAt <= Date.now()) return;
    client.emit('conversation_changed', {
      diagramId: watch.diagramId,
      ...(scope ? { scope } : {}),
      ...(event.type === 'changed' ? { revision: event.revision } : {}),
      ...(snapshot ? { snapshot } : {}),
    });
  }

  /** Revalida permisos antes de avisar y conserva solo el cambio más reciente por ámbito. */
  private async publish(client: Socket, watch: ConversationWatch): Promise<void> {
    watch.publishing = true;
    try {
      while (
        (watch.pendingGroup || watch.pendingPersonal) &&
        this.watches.get(client) === watch &&
        client.connected
      ) {
        if (watch.expiresAt <= Date.now()) throw new Error('Expired token');
        await this.authorize(watch.diagramId, watch.userId);
        if (this.watches.get(client) !== watch || !client.connected) return;

        if (watch.pendingGroup) {
          const event = watch.pendingGroup;
          watch.pendingGroup = undefined;
          await this.emitUpdate(client, watch, event, event.type === 'changed' ? 'group' : undefined);
        }
        if (watch.pendingPersonal) {
          const event = watch.pendingPersonal;
          watch.pendingPersonal = undefined;
          if (event.type === 'changed') {
            await this.emitUpdate(client, watch, event, 'personal');
          }
        }
      }
    } catch {
      if (this.watches.get(client) === watch) {
        this.unwatch(client);
        client.emit('conversation_unavailable');
      }
    } finally {
      watch.publishing = false;
    }
  }
}
