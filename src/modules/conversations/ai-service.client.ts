import { HttpException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/** Adaptador HTTP interno; no ejecuta modelos ni expone credenciales al navegador. */
@Injectable()
export class AiServiceClient {
  /** Recibe la configuración central, sin leer archivos de secretos por cuenta propia. */
  constructor(private readonly config: ConfigService) {}

  /** Ejecuta una petición acotada y transforma errores sin filtrar respuestas internas. */
  async request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const response = await this.fetch(path, method, body);
    return response.json() as Promise<T>;
  }

  /** Recupera un adjunto privado conservando el tipo verificado por FastAPI. */
  async attachment(path: string): Promise<{ data: Buffer; mimeType: string }> {
    const response = await this.fetch(path);
    return { data: Buffer.from(await response.arrayBuffer()), mimeType: response.headers.get('content-type') || 'application/octet-stream' };
  }

  /** Autentica el servicio y limita la espera; nunca reintenta una mutación automáticamente. */
  private async fetch(path: string, method = 'GET', body?: unknown): Promise<Response> {
    const token = this.config.get<string>('AI_SERVICE_TOKEN')?.trim();
    if (!token) throw new ServiceUnavailableException('AI service authentication is not configured');
    const baseUrl = this.config.get<string>('AI_SERVICE_URL') || 'http://127.0.0.1:8000';
    let response: Response;
    try {
      response = await fetch(`${baseUrl.replace(/\/$/, '')}${path}`, {
        method, headers: { 'content-type': 'application/json', 'x-ai-service-token': token },
        body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000),
      });
    } catch { throw new ServiceUnavailableException('Conversation service is unavailable'); }
    if (!response.ok) {
      const status = [404, 409, 413, 422, 429].includes(response.status) ? response.status : 503;
      throw new HttpException('Conversation request could not be completed', status);
    }
    return response;
  }
}
