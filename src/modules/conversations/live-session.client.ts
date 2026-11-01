import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import WebSocket = require('ws');

export interface LivePacket {
  type: 'ready' | 'audio' | 'message' | 'interrupted' | 'turn_complete' | 'error' | 'diagram_update';
  data?: string;
  sampleRate?: number;
  message?: Record<string, unknown>;
  code?: string;
  ast?: Record<string, unknown>;
  summary?: string;
}

export interface LiveConnection {
  send(data: { type: 'audio'; data: string } | { type: 'end' }): boolean;
  close(): void;
}

/** Transporte interno de Live: solo conoce FastAPI, nunca claves ni SDK de Google. */
@Injectable()
export class LiveSessionClient {
  /** Inyecta URL y secreto del puente ya utilizado por el chat HTTP. */
  constructor(private readonly config: ConfigService) {}

  /** Abre una sesión acotada y devuelve controles de envío/cierre con contrapresión. */
  open(roomId: string, setup: unknown, receive: (packet: LivePacket) => void): LiveConnection {
    const token = this.config.get<string>('AI_SERVICE_TOKEN')?.trim();
    if (!token) throw new Error('Missing internal credential');
    const url = new URL(this.config.get<string>('AI_SERVICE_URL') || 'http://127.0.0.1:8000');
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    url.pathname = `${url.pathname.replace(/\/$/, '')}/internal/conversations/${roomId}/live`;
    const socket = new WebSocket(url, {
      headers: { 'x-ai-service-token': token }, maxPayload: 262144, handshakeTimeout: 10000,
    });
    let closed = false;
    let ready = false;
    const deadline = setTimeout(() => closeWithError(), 20000);
    /** Libera timers y socket; es seguro llamarlo varias veces. */
    const close = () => {
      if (closed) return;
      closed = true;
      clearTimeout(deadline);
      socket.terminate();
    };
    /** Publica un error de transporte sin exponer mensajes internos ni URL. */
    const closeWithError = () => {
      if (closed) return;
      receive({ type: 'error', code: 'live_unavailable' });
      close();
    };
    socket.on('open', () => { if (!closed) socket.send(JSON.stringify(setup)); });
    socket.on('message', raw => {
      if (closed) return;
      try {
        const packet = JSON.parse(raw.toString()) as LivePacket;
        if (!['ready', 'audio', 'message', 'interrupted', 'turn_complete', 'error', 'diagram_update'].includes(packet.type)) throw new Error();
        if (packet.type === 'ready') { ready = true; clearTimeout(deadline); }
        receive(packet);
        if (packet.type === 'error') close();
      } catch { closeWithError(); }
    });
    socket.on('error', closeWithError);
    socket.on('close', closeWithError);
    return {
      send: packet => {
        if (!ready || closed || socket.readyState !== WebSocket.OPEN) return false;
        if (socket.bufferedAmount > 128000) { closeWithError(); return false; }
        socket.send(JSON.stringify(packet));
        return true;
      },
      close,
    };
  }
}
