import { Module } from '@nestjs/common';
import { DiagramsModule } from '../diagrams/diagrams.module';
import { ProjectsModule } from '../projects/projects.module';
import { AiServiceClient } from './ai-service.client';
import { ConversationService } from './conversation.service';
import { ConversationController } from './conversation.controller';
import { AuthModule } from '../auth/auth.module';
import { ConversationEventsService } from './conversation-events.service';
import { ConversationGateway } from './conversation.gateway';
import { LiveSessionClient } from './live-session.client';

/** Compone conversación sin acoplar el dominio a un SDK de modelos. */
@Module({ imports: [DiagramsModule, ProjectsModule, AuthModule], controllers: [ConversationController],
  providers: [AiServiceClient, LiveSessionClient, ConversationService, ConversationEventsService, ConversationGateway] })
export class ConversationsModule {}
