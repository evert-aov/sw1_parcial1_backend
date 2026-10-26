import { AiServiceClient, ConversationEvent } from './ai-service.client';
import { ConversationEventsService } from './conversation-events.service';

/** Drena continuaciones de lectura y espera sin abrir conexiones reales. */
async function settle(): Promise<void> { for (let i = 0; i < 8; i++) await Promise.resolve(); }

describe('Shared conversation event subscription', () => {
  afterEach(() => jest.useRealTimers());

  it('shares one upstream connection, backs off and cancels reconnection on shutdown', async () => {
    jest.useFakeTimers();
    const ai = { events: jest.fn().mockRejectedValue(new Error('offline')) };
    const service = new ConversationEventsService(ai as unknown as AiServiceClient);
    service.onModuleInit();
    await settle();
    expect(ai.events).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1000);
    expect(ai.events).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(1999);
    expect(ai.events).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(1);
    expect(ai.events).toHaveBeenCalledTimes(3);
    await service.onModuleDestroy();
    await jest.advanceTimersByTimeAsync(60_000);
    expect(ai.events).toHaveBeenCalledTimes(3);
  });

  it('delivers the same reset and changes to consumers without per-panel upstream reads', async () => {
    const ai = { events: jest.fn((receive: (event: ConversationEvent) => void, signal: AbortSignal) => {
      receive({ type: 'reset' });
      return new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
    }) };
    const service = new ConversationEventsService(ai as unknown as AiServiceClient);
    const first = jest.fn();
    const second = jest.fn();
    service.changes$.subscribe(first);
    service.changes$.subscribe(second);
    service.onModuleInit();
    expect(first).toHaveBeenCalledWith({ type: 'reset' });
    expect(second).toHaveBeenCalledWith({ type: 'reset' });
    expect(ai.events).toHaveBeenCalledTimes(1);
    await service.onModuleDestroy();
  });
});
