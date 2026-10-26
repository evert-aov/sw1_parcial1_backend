import { ConfigService } from '@nestjs/config';
import { AiServiceClient } from './ai-service.client';
import { ChatSpeechDto, ChatSubmissionDto } from './conversation.dto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

describe('Internal AI bridge and public input contract', () => {
  const fetchMock = jest.fn();
  const originalFetch = global.fetch;
  beforeEach(() => { global.fetch = fetchMock; fetchMock.mockReset(); });
  afterEach(() => { global.fetch = originalFetch; });

  it('uses the explicit service token independently of the JWT signing key', async () => {
    const client = new AiServiceClient(new ConfigService({ JWT_SECRET: 'test-secret', AI_SERVICE_TOKEN: 'service-token' }));
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ models: [] }), { status: 200 }));
    await client.request('/internal/models');
    const headers = fetchMock.mock.calls[0][1].headers;
    expect(headers['x-ai-service-token']).toBe('service-token');
    expect(JSON.stringify(headers)).not.toContain('test-secret');
  });

  it('rejects calls without a service token even when JWT is configured', async () => {
    const client = new AiServiceClient(new ConfigService({ JWT_SECRET: 'test-secret' }));
    await expect(client.request('/internal/models')).rejects.toThrow('authentication is not configured');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not expose a provider error body to the browser', async () => {
    const client = new AiServiceClient(new ConfigService({ AI_SERVICE_TOKEN: 'test' }));
    fetchMock.mockResolvedValue(new Response('private upstream information', { status: 500 }));
    await expect(client.request('/internal/models')).rejects.toThrow('Conversation request could not be completed');
  });

  it('rejects arbitrary speech text and unsupported voice identifiers', async () => {
    for (const body of [{ voice: 'other' }, { voice: 'sofia', text: 'untrusted' }]) {
      const errors = await validate(plainToInstance(ChatSpeechDto, body), { whitelist: true, forbidNonWhitelisted: true });
      expect(errors.length).toBeGreaterThan(0);
    }
    expect(await validate(plainToInstance(ChatSpeechDto, { voice: 'marcelo' }))).toHaveLength(0);
  });

  it('forwards the speech command and returns raw bytes without a JSON envelope', async () => {
    const client = new AiServiceClient(new ConfigService({ AI_SERVICE_TOKEN: 'service-token' }));
    fetchMock.mockResolvedValue(new Response('mpeg', { headers: { 'content-type': 'audio/mpeg' } }));
    const asset = await client.attachment('/speech', 'POST', { voice: 'sofia' }, 40000);
    expect(asset).toEqual({ data: Buffer.from('mpeg'), mimeType: 'audio/mpeg' });
    expect(fetchMock.mock.calls[0][1]).toEqual(expect.objectContaining({ method: 'POST', body: '{"voice":"sofia"}' }));
  });

  it('parses split SSE frames and heartbeats without requesting history', async () => {
    const client = new AiServiceClient(new ConfigService({ AI_SERVICE_TOKEN: 'service-token' }));
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({ start(controller) {
      for (const chunk of ['data: {"type":"re', 'set"}\n\n: keepalive\n\n',
        'data: {"type":"changed","diagramId":"505dc0a9-8dd4-407c-b895-7ff8354ba5a0","revision":8}\n\n']) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    } });
    fetchMock.mockResolvedValue(new Response(stream, { headers: { 'content-type': 'text/event-stream' } }));
    const receive = jest.fn();
    await client.events(receive, new AbortController().signal);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toContain('/internal/conversation-events');
    expect(receive.mock.calls.map(call => call[0])).toEqual([
      { type: 'reset' }, { type: 'changed', diagramId: '505dc0a9-8dd4-407c-b895-7ff8354ba5a0', revision: 8 },
    ]);
  });

  it('rejects invalid or oversized event streams before broadcasting data', async () => {
    const client = new AiServiceClient(new ConfigService({ AI_SERVICE_TOKEN: 'service-token' }));
    for (const data of ['data: {"type":"changed","diagramId":"invalid","revision":1}\n\n', 'x'.repeat(65_537)]) {
      fetchMock.mockResolvedValue(new Response(data, { headers: { 'content-type': 'text/event-stream' } }));
      const receive = jest.fn();
      await expect(client.events(receive, new AbortController().signal)).rejects.toThrow();
      expect(receive).not.toHaveBeenCalled();
    }
  });

  it('rejects client-supplied author and history fields', async () => {
    const dto = plainToInstance(ChatSubmissionDto, { clientMessageId: 'b1319d29-69cb-4c2c-9835-94f21804ffb1', content: 'Hi',
      provider: 'ollama', askAssistant: false, sender: { userId: 'forged' }, history: [] });
    const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
    expect(errors.map(error => error.property)).toEqual(expect.arrayContaining(['sender', 'history']));
  });
});
