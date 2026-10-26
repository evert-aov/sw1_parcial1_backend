import { OnModuleDestroy } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConnectedSocket, MessageBody, OnGatewayDisconnect, SubscribeMessage, WebSocketGateway } from '@nestjs/websockets';
import { isUUID } from 'class-validator';
import { Subscription } from 'rxjs';
import { Socket } from 'socket.io';
import { UserRepository } from '../auth/repositories/user.repository';
import { DiagramService } from '../diagrams/services/diagram.service';
import { ConversationEvent } from './ai-service.client';
import { ConversationEventsService } from './conversation-events.service';

interface ConversationWatch {
  diagramId: string;
  userId: string;
  expiresAt: number;
  pending?: ConversationEvent;
  publishing: boolean;
}

/** Canal autenticado de avisos sobre el servidor Socket.IO existente; REST entrega los datos privados. */
@WebSocketGateway({ namespace: '/conversations', cors: { origin: true, credentials: true } })
export class ConversationGateway implements OnGatewayDisconnect, OnModuleDestroy {
  private readonly watches = new Map<Socket, ConversationWatch>();
  private readonly attempts = new Map<Socket, object>();
  private readonly subscription: Subscription;

  /** Conecta el flujo interno con suscriptores autorizados sin duplicar el historial. */
  constructor(private readonly jwt: JwtService, private readonly users: UserRepository,
    private readonly diagrams: DiagramService, events: ConversationEventsService) {
    this.subscription = events.changes$.subscribe(event => this.notify(event));
  }

  /** Valida token, cuenta activa y acceso al diagrama; descarta altas tardías tras cambiar/cerrar sala. */
  @SubscribeMessage('watch_conversation')
  async watch(@ConnectedSocket() client: Socket, @MessageBody() input: unknown): Promise<{ success: boolean }> {
    this.watches.delete(client);
    const attempt = {};
    this.attempts.set(client, attempt);
    try {
      const diagramId = (input as { diagramId?: unknown } | null)?.diagramId;
      if (typeof diagramId !== 'string' || !isUUID(diagramId)) throw new Error('Invalid room');
      const token: unknown = client.handshake.auth?.token;
      if (typeof token !== 'string' || token.length > 8192) throw new Error('Missing token');
      const payload = await this.jwt.verifyAsync<{ sub: string; exp: number }>(token);
      if (typeof payload.sub !== 'string' || !Number.isFinite(payload.exp) || payload.exp * 1000 <= Date.now()) throw new Error('Expired token');
      await this.authorize(diagramId, payload.sub);
      if (!client.connected || this.attempts.get(client) !== attempt) return { success: false };
      this.watches.set(client, { diagramId, userId: payload.sub, expiresAt: payload.exp * 1000, publishing: false });
      return { success: true };
    } catch { return { success: false }; }
    finally { if (this.attempts.get(client) === attempt) this.attempts.delete(client); }
  }

  /** Retira avisos y autorizaciones en curso sin afectar la sesión del lienzo. */
  @SubscribeMessage('unwatch_conversation')
  unwatch(@ConnectedSocket() client: Socket): void {
    this.watches.delete(client);
    this.attempts.delete(client);
  }

  /** Elimina referencias al socket y evita reactivar suscripciones después de desconectar. */
  handleDisconnect(client: Socket): void { this.unwatch(client); }

  /** Libera el consumidor del flujo interno y sus suscripciones al detener NestJS. */
  onModuleDestroy(): void {
    this.subscription.unsubscribe();
    this.watches.clear();
    this.attempts.clear();
  }

  /** Comprueba la identidad actual y autorización del recurso, igual que la lectura HTTP. */
  private async authorize(diagramId: string, userId: string): Promise<void> {
    const user = await this.users.findById(userId);
    if (!user?.isActive) throw new Error('Inactive user');
    const diagram = await this.diagrams.findOne(diagramId, userId);
    if (!diagram.projectId) throw new Error('Missing project');
  }

  /** Agrupa avisos durante la autorización; reset exige resincronizar todas las salas observadas. */
  private notify(event: ConversationEvent): void {
    for (const [client, watch] of this.watches) {
      if (event.type !== 'reset' && event.diagramId !== watch.diagramId) continue;
      if (watch.pending?.type !== 'reset') {
        watch.pending = event.type === 'changed' && watch.pending?.type === 'changed'
          ? { ...event, revision: Math.max(event.revision, watch.pending.revision) } : event;
      }
      if (!watch.publishing) void this.publish(client, watch);
    }
  }

  /** Revalida permisos antes de avisar y conserva solo el cambio más reciente mientras espera. */
  private async publish(client: Socket, watch: ConversationWatch): Promise<void> {
    watch.publishing = true;
    try {
      while (watch.pending && this.watches.get(client) === watch && client.connected) {
        if (watch.expiresAt <= Date.now()) throw new Error('Expired token');
        await this.authorize(watch.diagramId, watch.userId);
        if (this.watches.get(client) !== watch || !client.connected) return;
        const event = watch.pending;
        watch.pending = undefined;
        client.emit('conversation_changed', { diagramId: watch.diagramId,
          ...(event.type === 'changed' ? { revision: event.revision } : {}) });
      }
    } catch {
      if (this.watches.get(client) === watch) {
        this.unwatch(client);
        client.emit('conversation_unavailable');
      }
    } finally { watch.publishing = false; }
  }
}
