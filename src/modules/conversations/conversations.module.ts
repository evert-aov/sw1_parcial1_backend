import { Module } from '@nestjs/common';
import { DiagramsModule } from '../diagrams/diagrams.module';
import { ProjectsModule } from '../projects/projects.module';
import { AiServiceClient } from './ai-service.client';
import { ConversationService } from './conversation.service';
import { ConversationController } from './conversation.controller';

/** Compone conversación sin acoplar el dominio a un SDK de modelos. */
@Module({ imports: [DiagramsModule, ProjectsModule], controllers: [ConversationController],
  providers: [AiServiceClient, ConversationService] })
export class ConversationsModule {}
