import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ProjectsModule } from '../projects/projects.module';
import { VertexAiService } from './services/vertex-ai.service';
import { AiAssistantService } from './services/ai-assistant.service';
import { AiLayoutCalculatorService } from './services/ai-layout-calculator.service';
import { AiAstMutationService } from './services/ai-ast-mutation.service';
import { AiAssistantController } from './controllers/ai-assistant.controller';

@Module({
  imports: [
    ConfigModule,
    ProjectsModule,
  ],
  controllers: [AiAssistantController],
  providers: [
    VertexAiService,
    AiLayoutCalculatorService,
    AiAstMutationService,
    AiAssistantService,
  ],
  exports: [
    AiAssistantService,
    AiLayoutCalculatorService,
    AiAstMutationService,
    VertexAiService,
  ],
})
export class AiAssistantModule {}
