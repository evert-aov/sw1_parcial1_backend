import { HttpException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isUUID } from 'class-validator';

export type ConversationEvent = { type: 'reset' } | { type: 'changed'; diagramId: string; revision: number };

/** Adaptador HTTP interno; no ejecuta modelos ni expone credenciales al navegador. */
@Injectable()
export class AiServiceClient {
  /** Recibe la configuración central, sin leer archivos de secretos por cuenta propia. */
  constructor(private readonly config: ConfigService) {}

  /** Ejecuta una petición acotada y transforma errores sin filtrar respuestas internas. */
  async request<T>(path: string, method = 'GET', body?: unknown, timeoutMs = 15000): Promise<T> {
    const response = await this.fetch(path, method, body, timeoutMs);
    return response.json() as Promise<T>;
  }

  /** Lee avisos SSE acotados y aborta conexiones sin latidos; no ejecuta inferencias. */
  async events(receive: (event: ConversationEvent) => void, signal: AbortSignal): Promise<void> {
    const idle = new AbortController();
    let timer = setTimeout(() => idle.abort(), 45_000);
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
      const response = await this.fetch('/internal/conversation-events', 'GET', undefined, 15000,
        AbortSignal.any([signal, idle.signal]));
      if (!response.headers.get('content-type')?.includes('text/event-stream') || !response.body) throw new Error('Invalid event stream');
      reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (!signal.aborted) {
        const chunk = await reader.read();
        if (chunk.done) break;
        clearTimeout(timer);
        timer = setTimeout(() => idle.abort(), 45_000);
        buffer += decoder.decode(chunk.value, { stream: true });
        if (buffer.length > 65_536) throw new Error('Event stream capacity exceeded');
        let end: number;
        while ((end = buffer.indexOf('\n\n')) >= 0) {
          const frame = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const data = frame.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('\n');
          if (!data) continue;
          const event = JSON.parse(data) as Partial<ConversationEvent>;
          if (event.type === 'reset') receive({ type: 'reset' });
          else if (event.type === 'changed' && typeof event.diagramId === 'string' && isUUID(event.diagramId)
            && Number.isSafeInteger(event.revision) && event.revision! >= 0) {
            receive({ type: 'changed', diagramId: event.diagramId, revision: event.revision! });
          } else throw new Error('Invalid conversation event');
        }
      }
    } finally {
      clearTimeout(timer);
      idle.abort();
      await reader?.cancel().catch(() => undefined);
      reader?.releaseLock();
    }
  }

  /** Recupera un adjunto privado conservando el tipo verificado por FastAPI. */
  async attachment(path: string, method = 'GET', body?: unknown, timeoutMs = 15000): Promise<{ data: Buffer; mimeType: string }> {
    const response = await this.fetch(path, method, body, timeoutMs);
    return { data: Buffer.from(await response.arrayBuffer()), mimeType: response.headers.get('content-type') || 'application/octet-stream' };
  }

  /** Autentica el servicio y limita la espera; nunca reintenta una mutación automáticamente. */
  private async fetch(path: string, method = 'GET', body?: unknown, timeoutMs = 15000, signal?: AbortSignal): Promise<Response> {
    const token = this.config.get<string>('AI_SERVICE_TOKEN')?.trim();
    if (!token) throw new ServiceUnavailableException('AI service authentication is not configured');
    const baseUrl = this.config.get<string>('AI_SERVICE_URL') || 'http://127.0.0.1:8000';
    let response: Response;
    try {
      response = await fetch(`${baseUrl.replace(/\/$/, '')}${path}`, {
        method, headers: { 'content-type': 'application/json', 'x-ai-service-token': token },
        body: body === undefined ? undefined : JSON.stringify(body), signal: signal ?? AbortSignal.timeout(timeoutMs),
      });
    } catch { throw new ServiceUnavailableException('Conversation service is unavailable'); }
    if (!response.ok) {
      const status = [404, 409, 413, 422, 429].includes(response.status) ? response.status : 503;
      throw new HttpException('Conversation request could not be completed', status);
    }
    return response;
  }
}
