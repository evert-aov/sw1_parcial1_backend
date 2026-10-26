import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Subject } from 'rxjs';
import { AiServiceClient, ConversationEvent } from './ai-service.client';

/** Mantiene un único flujo interno de avisos por proceso NestJS, compartido por todos los paneles. */
@Injectable()
export class ConversationEventsService implements OnModuleInit, OnModuleDestroy {
  readonly changes$ = new Subject<ConversationEvent>();
  private readonly stop = new AbortController();
  private readonly logger = new Logger(ConversationEventsService.name);
  private running?: Promise<void>;

  /** Inyecta transporte interno sin depender de MongoDB ni de proveedores de modelos. */
  constructor(private readonly ai: AiServiceClient) {}

  /** Inicia el flujo después de componer los consumidores del módulo. */
  onModuleInit(): void { this.running = this.listen(); }

  /** Cancela lectura y espera de reconexión para liberar recursos del proceso. */
  async onModuleDestroy(): Promise<void> {
    this.stop.abort();
    await this.running;
    this.changes$.complete();
  }

  /** Reconecta con demora creciente; el evento reset del servidor recupera avisos perdidos. */
  private async listen(): Promise<void> {
    let delay = 1000;
    while (!this.stop.signal.aborted) {
      try {
        await this.ai.events(event => {
          delay = 1000;
          this.changes$.next(event);
        }, this.stop.signal);
      } catch {
        if (!this.stop.signal.aborted) this.logger.warn('Conversation notifications disconnected; reconnecting');
      }
      if (this.stop.signal.aborted) return;
      await this.pause(delay);
      delay = Math.min(delay * 2, 30_000);
    }
  }

  /** Espera sin bloquear el event loop y responde inmediatamente al cierre del servicio. */
  private pause(milliseconds: number): Promise<void> {
    return new Promise(resolve => {
      const finish = () => {
        clearTimeout(timer);
        this.stop.signal.removeEventListener('abort', finish);
        resolve();
      };
      const timer = setTimeout(finish, milliseconds);
      timer.unref();
      this.stop.signal.addEventListener('abort', finish, { once: true });
      if (this.stop.signal.aborted) finish();
    });
  }
}
