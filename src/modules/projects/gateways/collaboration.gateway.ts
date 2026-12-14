import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  MessageBody,
  ConnectedSocket,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Logger, Optional, Inject, forwardRef } from '@nestjs/common';
import { YjsSyncService } from '../services/yjs-sync.service';
import { getAllowedCorsOrigins, isOriginAllowed } from '../../../config/cors.config';
import { DiagramService } from '../../diagrams/services/diagram.service';

interface ClientMetadata {
  userId: string;
  userName: string;
  diagramId: string;
  roomCode: string;
  sessionId?: string;
  color: string;
}

export interface NodeLockInfo {
  nodeId: string;
  userId: string;
  userName: string;
  color: string;
  diagramId: string;
  lockedAt: number;
}

@WebSocketGateway({
  namespace: '/collaboration',
  pingInterval: 5000,
  pingTimeout: 5000,
  cors: {
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      if (!origin || isOriginAllowed(origin)) {
        return callback(null, true);
      }
      return callback(new Error(`WebSocket CORS bloqueado para origen: ${origin}`), false);
    },
    credentials: true,
  },
})
export class CollaborationGateway
  implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(CollaborationGateway.name);
  private readonly clientMap = new Map<string, ClientMetadata>();
  // Mapa de bloqueo de nodos por exclusión mutua: `${diagramId}_${nodeId}` => NodeLockInfo
  private readonly nodeLocks = new Map<string, NodeLockInfo>();

  // Mecanismo de persistencia y auto-guardado en tiempo real estilo Google Docs
  private readonly autoSaveTimers = new Map<string, NodeJS.Timeout>();
  private readonly pendingAutoSaves = new Map<
    string,
    { nodes: any[]; connections: any[]; userId?: string; roomCode?: string; lineStyle?: string; diagramType?: string }
  >();

  constructor(
    private readonly yjsSyncService: YjsSyncService,
    @Optional()
    @Inject(forwardRef(() => DiagramService))
    private readonly diagramService?: DiagramService,
  ) { }

  handleConnection(client: Socket): void {
    this.logger.log(`[WebSocket] Cliente conectado: ${client.id}`);
  }

  async handleDisconnect(client: Socket): Promise<void> {
    await this.processClientDeparture(client);
  }

  /**
   * Obtiene el target de difusión deduplicado para un socket cliente,
   * evitando envíos dobles si el destinatario está suscrito tanto a diagramId como a roomCode.
   */
  private getBroadcastTarget(client: Socket, diagramId?: string, roomCode?: string) {
    if (diagramId && roomCode) {
      return client.to(`diagram_${diagramId}`).to(roomCode);
    }
    if (diagramId) {
      return client.to(`diagram_${diagramId}`);
    }
    if (roomCode) {
      return client.to(roomCode);
    }
    return client.broadcast;
  }

  /**
   * Obtiene el target de difusión deduplicado a nivel de servidor (todos los clientes),
   * evitando envíos dobles.
   */
  private getServerBroadcastTarget(diagramId?: string, roomCode?: string) {
    if (diagramId && roomCode) {
      return this.server.to(`diagram_${diagramId}`).to(roomCode);
    }
    if (diagramId) {
      return this.server.to(`diagram_${diagramId}`);
    }
    if (roomCode) {
      return this.server.to(roomCode);
    }
    return this.server;
  }

  private async processClientDeparture(
    client: Socket,
    fallback?: { diagramId?: string; roomCode?: string; userId?: string; sessionId?: string },
  ): Promise<void> {
    const meta = this.clientMap.get(client.id);
    const userId = meta?.userId || fallback?.userId;
    const diagramId = meta?.diagramId || fallback?.diagramId;
    const roomCode = meta?.roomCode || fallback?.roomCode;
    const sessionId = meta?.sessionId || fallback?.sessionId;
    const userName = meta?.userName || 'Colaborador';

    if (!userId && !diagramId && !roomCode) {
      this.clientMap.delete(client.id);
      return;
    }

    this.logger.log(
      `[WebSocket] Cliente ${userName} (${userId}) abandonó o desconectó de sala: ${roomCode || diagramId}`,
    );

    // Persistir de inmediato cualquier cambio pendiente de guardado para este diagrama
    if (diagramId && this.pendingAutoSaves.has(diagramId)) {
      await this.flushAutoSave(diagramId);
    }

    if (sessionId && userId) {
      try {
        await this.yjsSyncService.leaveSession(sessionId, userId);
      } catch (err) {
        this.logger.warn(`Error al abandonar sesión Yjs: ${err}`);
      }
    }

    // Liberar cualquier bloqueo de tabla/nodo que tuviera este usuario
    if (userId && diagramId) {
      const locksToRelease: string[] = [];
      for (const [lockKey, lockInfo] of this.nodeLocks.entries()) {
        if (lockInfo.userId === userId && lockInfo.diagramId === diagramId) {
          locksToRelease.push(lockKey);
          const unlockPayload = {
            nodeId: lockInfo.nodeId,
            userId,
          };
          this.getServerBroadcastTarget(diagramId, roomCode).emit('node_unlocked', unlockPayload);
        }
      }
      for (const key of locksToRelease) {
        this.nodeLocks.delete(key);
      }
    }

    // Remover del mapa antes de recalcular
    this.clientMap.delete(client.id);

    // Salir de salas del socket si sigue conectado
    if (roomCode) {
      try {
        client.leave(roomCode);
      } catch (_) {}
    }
    if (diagramId) {
      try {
        client.leave(`diagram_${diagramId}`);
      } catch (_) {}
    }

    // Calcular lista actualizada de participantes activos para este diagrama / sala
    const connectedClients = Array.from(this.clientMap.values()).filter(
      (c) => (diagramId && c.diagramId === diagramId) || (roomCode && c.roomCode === roomCode),
    );

    const uniqueParticipants = Array.from(
      new Map(
        connectedClients.map((c) => [
          c.userId,
          {
            userId: c.userId,
            userName: c.userName,
            color: c.color,
            isConnected: true,
          },
        ]),
      ).values(),
    );

    const departurePayload = {
      userId,
      userName,
      socketId: client.id,
    };

    const participantsPayload = {
      diagramId,
      roomCode,
      participants: uniqueParticipants,
    };

    const target = this.getServerBroadcastTarget(diagramId, roomCode);
    target.emit('user_left', departurePayload);
    target.emit('room_participants_updated', participantsPayload);
  }

  @SubscribeMessage('join_room')
  async handleJoinRoom(
    @MessageBody()
    data: {
      diagramId: string;
      roomCode?: string;
      userId: string;
      userName: string;
      color?: string;
    },
    @ConnectedSocket() client: Socket,
  ): Promise<{ success: boolean; session: any; participants: any[]; activeLocks: any[] }> {
    try {
      // Validar que el diagramId sea un UUID válido antes de consultar la BD
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (!data.diagramId || !uuidRegex.test(data.diagramId)) {
        this.logger.warn(`[WebSocket] join_room ignorado: diagramId inválido "${data.diagramId}" (no es UUID)`);
        return { success: false, session: null, participants: [], activeLocks: [] };
      }

      this.logger.log(
        `[WebSocket] join_room recibido de ${data.userName} (${data.userId}) para diagrama ${data.diagramId}`,
      );

      const session = await this.yjsSyncService.joinOrCreateSession(
        {
          diagramId: data.diagramId,
          roomCode: data.roomCode,
          cursorColor: data.color,
        },
        data.userId,
      );

      const targetRoom = session.roomCode;
      const diagramRoom = `diagram_${data.diagramId}`;

      // Unir socket a ambas salas (código de sala y diagrama)
      await client.join(targetRoom);
      await client.join(diagramRoom);

      const color = data.color || '#007ACC';

      this.clientMap.set(client.id, {
        userId: data.userId,
        userName: data.userName,
        diagramId: data.diagramId,
        roomCode: targetRoom,
        sessionId: session.id,
        color,
      });

      // Obtener participantes únicos conectados
      const connectedClients = Array.from(this.clientMap.values()).filter(
        (c) => c.diagramId === data.diagramId || c.roomCode === targetRoom,
      );

      const uniqueParticipants = Array.from(
        new Map(connectedClients.map((c) => [c.userId, {
          userId: c.userId,
          userName: c.userName,
          color: c.color,
          isConnected: true,
        }])).values()
      );

      // Obtener bloqueos activos en este diagrama
      const currentLocks = Array.from(this.nodeLocks.values())
        .filter((l) => l.diagramId === data.diagramId)
        .map((l) => ({
          nodeId: l.nodeId,
          userId: l.userId,
          userName: l.userName,
          color: l.color,
        }));

      // Notificar a todos los miembros de la sala
      this.server.to(targetRoom).to(diagramRoom).emit('room_participants_updated', {
        diagramId: data.diagramId,
        roomCode: targetRoom,
        participants: uniqueParticipants,
      });

      client.to(targetRoom).to(diagramRoom).emit('user_joined', {
        userId: data.userId,
        userName: data.userName,
        color,
        socketId: client.id,
      });

      return {
        success: true,
        session,
        participants: uniqueParticipants,
        activeLocks: currentLocks,
      };
    } catch (err) {
      this.logger.error(`Error en handleJoinRoom: ${err}`);
      return {
        success: false,
        session: null,
        participants: [],
        activeLocks: [],
      };
    }
  }

  @SubscribeMessage('lock_node')
  handleLockNode(
    @MessageBody()
    data: {
      diagramId: string;
      roomCode?: string;
      nodeId: string;
      userId: string;
      userName: string;
      color?: string;
    },
    @ConnectedSocket() client: Socket,
  ): void {
    const lockKey = `${data.diagramId}_${data.nodeId}`;
    const existing = this.nodeLocks.get(lockKey);

    if (existing && existing.userId !== data.userId) {
      this.logger.warn(
        `[WebSocket] Rechazado bloqueo en nodo ${data.nodeId}: ya bloqueado por ${existing.userName}`,
      );
      client.emit('node_lock_rejected', {
        nodeId: data.nodeId,
        lockedBy: {
          userId: existing.userId,
          userName: existing.userName,
          color: existing.color,
        },
      });
      return;
    }

    const lockInfo: NodeLockInfo = {
      nodeId: data.nodeId,
      userId: data.userId,
      userName: data.userName,
      color: data.color || '#007ACC',
      diagramId: data.diagramId,
      lockedAt: Date.now(),
    };

    this.nodeLocks.set(lockKey, lockInfo);
    this.logger.log(
      `[WebSocket] Nodo ${data.nodeId} bloqueado con exclusión mutua por ${data.userName}`,
    );

    const broadcastPayload = {
      nodeId: data.nodeId,
      userId: data.userId,
      userName: data.userName,
      color: lockInfo.color,
    };

    this.getBroadcastTarget(client, data.diagramId, data.roomCode).emit('node_locked', broadcastPayload);
  }

  @SubscribeMessage('unlock_node')
  handleUnlockNode(
    @MessageBody()
    data: {
      diagramId: string;
      roomCode?: string;
      nodeId: string;
      userId: string;
    },
    @ConnectedSocket() client: Socket,
  ): void {
    const lockKey = `${data.diagramId}_${data.nodeId}`;
    this.nodeLocks.delete(lockKey);

    this.logger.log(`[WebSocket] Nodo ${data.nodeId} desbloqueado`);

    const broadcastPayload = {
      nodeId: data.nodeId,
      userId: data.userId,
    };

    this.getServerBroadcastTarget(data.diagramId, data.roomCode).emit('node_unlocked', broadcastPayload);
  }

  /** Publica solo una invalidación; cada cliente recupera el AST con autorización HTTP. */
  notifyDocumentChanged(diagramId: string, excludeSocketId?: string): void {
    const room = this.server?.to(`diagram_${diagramId}`);
    if (!room) return;
    if (excludeSocketId) {
      room.except(excludeSocketId).emit('document_invalidated', { diagramId });
    } else {
      room.emit('document_invalidated', { diagramId });
    }
  }

  /** Publica una invalidación del catálogo de diagramas del proyecto; cada cliente recarga con autorización HTTP. */
  notifyProjectDiagramsChanged(
    projectId: string,
    action: 'created' | 'deleted',
    diagramId: string,
  ): void {
    if (!projectId) return;
    this.server?.to(`project_${projectId}`).emit('project_diagrams_invalidated', {
      projectId,
      action,
      diagramId,
    });
  }

  @SubscribeMessage('join_project')
  async handleJoinProject(
    @MessageBody() data: { projectId: string },
    @ConnectedSocket() client: Socket,
  ): Promise<{ success: boolean }> {
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!data?.projectId || !uuidRegex.test(data.projectId)) {
      return { success: false };
    }
    await client.join(`project_${data.projectId}`);
    return { success: true };
  }

  @SubscribeMessage('leave_project')
  async handleLeaveProject(
    @MessageBody() data: { projectId: string },
    @ConnectedSocket() client: Socket,
  ): Promise<{ success: boolean }> {
    if (data?.projectId) {
      try {
        await client.leave(`project_${data.projectId}`);
      } catch (_) {}
    }
    return { success: true };
  }

  /** Detecta ediciones activas ajenas antes de aceptar un reemplazo completo del documento. */
  hasForeignNodeLocks(diagramId: string, userId: string): boolean {
    return Array.from(this.nodeLocks.values()).some(lock => lock.diagramId === diagramId && lock.userId !== userId);
  }

  @SubscribeMessage('leave_room')
  async handleLeaveRoom(
    @MessageBody()
    data: { diagramId?: string; roomCode?: string; userId?: string; sessionId?: string },
    @ConnectedSocket() client: Socket,
  ): Promise<{ success: boolean }> {
    await this.processClientDeparture(client, data);
    return { success: true };
  }

  @SubscribeMessage('cursor_move')
  handleCursorMove(
    @MessageBody()
    data: {
      diagramId?: string;
      roomCode?: string;
      userId: string;
      userName: string;
      x: number;
      y: number;
      color?: string;
    },
    @ConnectedSocket() client: Socket,
  ): void {
    const payload = {
      userId: data.userId,
      userName: data.userName,
      x: data.x,
      y: data.y,
      color: data.color || '#007ACC',
    };

    this.getBroadcastTarget(client, data.diagramId, data.roomCode).emit('cursor_moved', payload);
  }

  @SubscribeMessage('node_drag')
  handleNodeDrag(
    @MessageBody()
    data: {
      diagramId?: string;
      roomCode?: string;
      nodeId: string;
      position: { x: number; y: number };
      userId: string;
    },
    @ConnectedSocket() client: Socket,
  ): void {
    const payload = {
      nodeId: data.nodeId,
      position: data.position,
      userId: data.userId,
    };

    this.getBroadcastTarget(client, data.diagramId, data.roomCode).emit('node_dragged', payload);
  }

  @SubscribeMessage('diagram_sync')
  handleDiagramSync(
    @MessageBody()
    data: {
      diagramId?: string;
      roomCode?: string;
      nodes: any[];
      connections: any[];
      userId: string;
      action?: string;
      defaultLineStyle?: string;
      diagramType?: string;
    },
    @ConnectedSocket() client: Socket,
  ): void {
    const payload = {
      nodes: data.nodes,
      connections: data.connections,
      userId: data.userId,
      action: data.action || 'update',
      defaultLineStyle: data.defaultLineStyle,
      diagramType: data.diagramType,
    };

    this.getBroadcastTarget(client, data.diagramId, data.roomCode).emit('diagram_synced', payload);

    // Auto-guardado en base de datos en tiempo real (Google Docs style)
    if (data.diagramId && data.nodes) {
      this.scheduleAutoSave(
        data.diagramId,
        data.nodes,
        data.connections || [],
        data.userId,
        data.roomCode,
        data.defaultLineStyle,
        data.diagramType,
      );
    }
  }

  /**
   * Mapea nodos y conexiones arbitrarios del frontend al DTO formal esperado por DiagramService
   */
  private mapToSaveAstDto(nodes: any[], connections: any[], defaultLineStyle = 'segment', diagramType?: string) {
    return {
      ...(diagramType ? { type: diagramType as any } : {}),
      defaultLineStyle: defaultLineStyle || 'segment',
      nodes: (nodes || []).map((n) => {
        let nodeType = n.nodeType;
        if (!nodeType || nodeType === 'class') {
          if (n.id?.startsWith('actor_')) nodeType = 'actor';
          else if (n.id?.startsWith('use_case_')) nodeType = 'use_case';
          else if (n.id?.startsWith('boundary_box_')) nodeType = 'boundary_box';
          else if (n.id?.startsWith('package_') || n.id?.startsWith('pkg_')) nodeType = 'package';
          else if (n.id?.startsWith('boundary_')) nodeType = 'boundary';
          else if (n.id?.startsWith('control_')) nodeType = 'control';
          else if (n.id?.startsWith('entity_')) nodeType = 'entity';
          else if (n.id?.startsWith('component_') || n.id?.startsWith('comp_')) nodeType = 'component';
          else if (n.id?.startsWith('device_')) nodeType = 'device';
          else if (n.id?.startsWith('exec_env_') || n.id?.startsWith('exec_')) nodeType = 'executionEnvironment';
          else if (n.id?.startsWith('lifeline_')) nodeType = 'lifeline';
          else if (diagramType === 'sequence') nodeType = 'lifeline';
          else if (diagramType === 'package') nodeType = 'package';
          else nodeType = 'class';
        }

        const isBce = nodeType === 'boundary' || nodeType === 'control' || nodeType === 'entity';
        const defaultColor = nodeType === 'device' ? '#FFFDF8'
          : nodeType === 'executionEnvironment' ? '#CDE6F7'
          : nodeType === 'component' ? '#F8E5E5'
          : nodeType === 'node' ? '#D2E8F9'
          : nodeType === 'boundary_box' ? '#F8F9FA'
          : isBce ? '#D2EEF3'
          : nodeType === 'lifeline' ? '#D2EEF3'
          : '#FFFDDD';

        let nodeColor = n.color;
        if (!nodeColor || (nodeColor === '#FFFDDD' && ['device', 'executionEnvironment', 'component', 'node', 'boundary_box', 'boundary', 'control', 'entity', 'lifeline'].includes(nodeType))) {
          nodeColor = defaultColor;
        }
        const rawPosX = n.position?.x ?? n.positionX ?? 0;
        const rawPosY = n.position?.y ?? n.positionY ?? 0;
        const parsedX = Number(rawPosX);
        const parsedY = Number(rawPosY);

        return {
          id: String(n.id),
          name: n.name && String(n.name).trim() ? String(n.name) : (n.isAnchor ? 'Anchor' : (diagramType === 'sequence' ? (nodeType === 'actor' ? 'actor_1' : 'lifeline_1') : 'ClassName')),
          positionX: Number.isFinite(parsedX) ? Math.round(parsedX) : 0,
          positionY: Number.isFinite(parsedY) ? Math.round(parsedY) : 0,
          width: Number(n.width ?? (n.isAnchor ? 0 : (nodeType === 'lifeline' ? 140 : 220))),
          height: n.height ? Number(n.height) : (nodeType === 'lifeline' ? 48 : null),
          color: nodeColor,
          isAnchor: !!n.isAnchor,
          assocMainConnId: n.assocMainConnId || null,
          nodeType,
          stereotype: n.stereotype || null,
          properties: n.properties,
          extensionPoints: n.extensionPoints,
          activations: n.activations || [],
          attributes: (n.attributes || []).map((a: any, idx: number) => ({
            name: String(a.name || 'attr'),
            type: String(a.type || 'String'),
            orderIndex: a.orderIndex !== undefined ? Number(a.orderIndex) : idx,
            nullable:
              a.nullable !== undefined
                ? !!a.nullable
                : a.isNullable !== undefined
                  ? !!a.isNullable
                  : true,
            isPk: !!a.isPk,
            isFk: !!a.isFk,
            unique:
              a.unique !== undefined
                ? !!a.unique
                : a.isUnique !== undefined
                  ? !!a.isUnique
                  : false,
            length: a.length !== undefined && a.length !== null ? Number(a.length) : (a.length === null ? null : 255),
            defaultValue: a.defaultValue !== undefined ? (a.defaultValue === null ? null : String(a.defaultValue)) : (a.default !== undefined ? (a.default === null ? null : String(a.default)) : null),
            default: a.default !== undefined ? (a.default === null ? null : String(a.default)) : (a.defaultValue !== undefined ? (a.defaultValue === null ? null : String(a.defaultValue)) : null),
          })),
          methods: (n.methods || []).map((m: any, idx: number) => ({
            name: String(m.name || 'method'),
            parameters: String(m.parameters ?? ''),
            returnType: String(m.returnType || 'void'),
            orderIndex: m.orderIndex !== undefined ? Number(m.orderIndex) : idx,
          })),
        };
      }),
      connections: (connections || []).map((c) => {
        const baseSourceId =
          c.sourceNodeId ||
          (c.sourceId ? String(c.sourceId).replace(/_(top|bottom|left|right|slot_\d+)$/, '') : '');
        const baseTargetId =
          c.targetNodeId ||
          (c.targetId ? String(c.targetId).replace(/_(top|bottom|left|right|slot_\d+)$/, '') : '');
        return {
          id: String(c.id),
          sourceNodeId: baseSourceId,
          targetNodeId: baseTargetId,
          sourceId: c.sourceId || baseSourceId,
          targetId: c.targetId || baseTargetId,
          type: c.type || (diagramType === 'sequence' ? 'sync' : 'ASSOCIATION'),
          lineStyle: c.lineStyle || defaultLineStyle || 'segment',
          name: c.name || null,
          timing: c.timing ?? undefined,
          sourceQualifiers: c.sourceQualifiers,
          targetQualifiers: c.targetQualifiers,
          extensionLocationIds: c.extensionLocationIds,
          sourceNavigability: c.sourceNavigability ?? undefined,
          targetNavigability: c.targetNavigability ?? undefined,
          generalizationSet: c.generalizationSet ?? undefined,
          waypoints: Array.isArray(c.waypoints)
            ? c.waypoints
                .filter((p: any) => p && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y)))
                .map((p: any) => ({ x: Math.round(Number(p.x)), y: Math.round(Number(p.y)) }))
            : undefined,
          labelOffset:
            c.labelOffset &&
            Number.isFinite(Number(c.labelOffset.x)) &&
            Number.isFinite(Number(c.labelOffset.y))
              ? { x: Math.round(Number(c.labelOffset.x)), y: Math.round(Number(c.labelOffset.y)) }
              : undefined,
          sourceMultiplicity: diagramType === 'sequence' ? '' : (c.sourceMultiplicity || ''),
          targetMultiplicity: diagramType === 'sequence' ? '' : (c.targetMultiplicity || ''),
          assocAnchorNodeId: c.assocAnchorNodeId || null,
          messages: (c.messages || []).map((m: any, mIdx: number) => {
            let fn = m.functionName && String(m.functionName).trim() ? String(m.functionName).trim() : '';
            let params = m.parameters !== undefined ? String(m.parameters).trim() : '';
            const raw = String(m.name || m.text || m.label || '').trim();
            if (fn) {
              const fnSeqMatch = fn.match(/^(\d+(?:\.\d+)*)\s*[:.\s-]\s*(.*)$/);
              if (fnSeqMatch) {
                fn = fnSeqMatch[2].trim();
              }
              const fnParenMatch = fn.match(/^(.*?)\((.*?)\)$/);
              if (fnParenMatch) {
                fn = fnParenMatch[1].trim();
                if (!params && fnParenMatch[2] !== undefined) {
                  params = fnParenMatch[2].trim();
                }
              }
              fn = fn.replace(/\(\)/g, '').trim();
            }
            if ((!fn || fn === 'msj') && raw) {
              const parenMatch = raw.match(/^(?:(?:\d+(?:\.\d+)*)\s*[:.\s-]\s*)?([a-zA-Z0-9_]+)(?:\((.*?)\))?/);
              if (parenMatch) {
                fn = parenMatch[1];
                if (parenMatch[2] !== undefined && !params) params = parenMatch[2];
              }
            }
            if (!fn || fn.toLowerCase() === 'msj' || fn.toLowerCase() === 'mensaje') {
              if (raw && raw !== 'msj' && raw !== 'mensaje()' && raw !== 'mensaje') {
                const parenMatch = raw.match(/^(?:(?:\d+(?:\.\d+)*)\s*[:.\s-]\s*)?([a-zA-Z0-9_]+)(?:\((.*?)\))?/);
                if (parenMatch && parenMatch[1] !== 'msj' && parenMatch[1] !== 'mensaje') {
                  fn = parenMatch[1];
                  if (parenMatch[2] !== undefined && !params) params = parenMatch[2];
                }
              }
            }
            if (!fn || fn.toLowerCase() === 'mensaje') fn = 'msj';
            const inheritedType = ['reply', 'async', 'create'].includes(c.type) ? c.type : 'sync';
            const messageType = m.type || inheritedType;
            const isReturn = m.isReturn === true || messageType === 'reply';
            return {
              id: m.id || `msg_${Date.now()}_${mIdx}`,
              sequenceNumber: m.sequenceNumber || `${mIdx + 1}`,
              functionName: fn,
              parameters: params,
              returnType: m.returnType ? String(m.returnType).trim() : undefined,
              direction: m.direction || (isReturn ? 'reverse' : 'forward'),
              type: isReturn ? 'reply' : messageType,
              isReturn,
              orderIndex: typeof m.orderIndex === 'number' ? m.orderIndex : mIdx,
              positionY: typeof m.positionY === 'number' ? m.positionY : undefined,
              offsetX: typeof m.offsetX === 'number' ? m.offsetX : undefined,
              offsetY: typeof m.offsetY === 'number' ? m.offsetY : undefined,
              color: m.color || undefined,
            };
          }),
        };
      }),
    };
  }

  /**
   * Ejecuta inmediatamente el guardado pendiente en BD y notifica a los clientes
   */
  async flushAutoSave(diagramId: string): Promise<void> {
    const timer = this.autoSaveTimers.get(diagramId);
    if (timer) {
      clearTimeout(timer);
      this.autoSaveTimers.delete(diagramId);
    }

    const pending = this.pendingAutoSaves.get(diagramId);
    if (!pending || !this.diagramService) {
      return;
    }
    this.pendingAutoSaves.delete(diagramId);

    try {
      const astDto = this.mapToSaveAstDto(pending.nodes, pending.connections, pending.lineStyle, pending.diagramType);
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const validUserId = pending.userId && uuidRegex.test(pending.userId) ? pending.userId : undefined;

      await this.diagramService.saveAst(diagramId, astDto, validUserId);
      this.logger.log(`[AutoSave] Diagrama ${diagramId} persistido exitosamente en PostgreSQL.`);

      const savePayload = {
        diagramId,
        savedAt: new Date().toISOString(),
      };

      this.getServerBroadcastTarget(diagramId, pending.roomCode).emit('diagram_saved', savePayload);
    } catch (err) {
      this.logger.error(`[AutoSave] Error al auto-guardar diagrama ${diagramId}: ${err}`);
    }
  }

  /**
   * Programa un auto-guardado en base de datos con debounce de 1000ms
   */
  scheduleAutoSave(
    diagramId: string,
    nodes: any[],
    connections: any[],
    userId?: string,
    roomCode?: string,
    lineStyle?: string,
    diagramType?: string,
  ): void {
    if (!this.diagramService) return;

    this.pendingAutoSaves.set(diagramId, { nodes, connections, userId, roomCode, lineStyle, diagramType });

    const existingTimer = this.autoSaveTimers.get(diagramId);
    if (existingTimer) {
      clearTimeout(existingTimer);
    }

    const timer = setTimeout(() => {
      this.autoSaveTimers.delete(diagramId);
      this.flushAutoSave(diagramId);
    }, 1000);

    this.autoSaveTimers.set(diagramId, timer);
  }

  /**
   * Retorna la lista de usuarios únicos conectados a la sala de un diagrama.
   */
  getActiveUsersForDiagram(diagramId: string): Array<{ userId: string; userName: string }> {
    const clients = Array.from(this.clientMap.values()).filter(
      (c) => c.diagramId === diagramId,
    );
    const uniqueUsers = new Map<string, { userId: string; userName: string }>();
    for (const c of clients) {
      if (c.userId) {
        uniqueUsers.set(c.userId, { userId: c.userId, userName: c.userName });
      }
    }
    return Array.from(uniqueUsers.values());
  }

  /**
   * Retorna el número de usuarios únicos conectados editando el diagrama.
   */
  getActiveUserCount(diagramId: string): number {
    return this.getActiveUsersForDiagram(diagramId).length;
  }
}

