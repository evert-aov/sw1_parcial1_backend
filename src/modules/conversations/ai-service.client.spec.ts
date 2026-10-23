import { ConfigService } from '@nestjs/config';
import { AiServiceClient } from './ai-service.client';
import { ChatSubmissionDto } from './conversation.dto';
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

  it('rejects client-supplied author and history fields', async () => {
    const dto = plainToInstance(ChatSubmissionDto, { clientMessageId: 'b1319d29-69cb-4c2c-9835-94f21804ffb1', content: 'Hi',
      provider: 'ollama', askAssistant: false, sender: { userId: 'forged' }, history: [] });
    const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
    expect(errors.map(error => error.property)).toEqual(expect.arrayContaining(['sender', 'history']));
  });
});
