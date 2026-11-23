import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ProjectBaseline } from './entities/project-baseline.entity';
import { ProjectRuleConfig } from './entities/project-rule-config.entity';
import { ProjectModelElement } from './entities/project-model-element.entity';
import { Diagram } from '../diagrams/entities/diagram.entity';
import { UmlNode } from '../diagrams/entities/uml-node.entity';
import { UmlAttribute } from '../diagrams/entities/uml-attribute.entity';
import { UmlMethod } from '../diagrams/entities/uml-method.entity';
import { UmlConnection } from '../diagrams/entities/uml-connection.entity';
import { DiagramsModule } from '../diagrams/diagrams.module';
import { ProjectsModule } from '../projects/projects.module';
import { AuthModule } from '../auth/auth.module';
import { ModelRepositoryService } from './services/model-repository.service';
import { DataDictionaryService } from './services/data-dictionary.service';
import { ConsistencyCheckerService } from './services/consistency-checker.service';
import { BaselineService } from './services/baseline.service';
import { ReverseEngineeringService } from './services/reverse-engineering.service';
import { CaseEngineeringController } from './controllers/case-engineering.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ProjectBaseline,
      ProjectRuleConfig,
      ProjectModelElement,
      Diagram,
      UmlNode,
      UmlAttribute,
      UmlMethod,
      UmlConnection,
    ]),
    forwardRef(() => DiagramsModule),
    forwardRef(() => ProjectsModule),
    AuthModule,
  ],
  controllers: [CaseEngineeringController],
  providers: [
    ModelRepositoryService,
    DataDictionaryService,
    ConsistencyCheckerService,
    BaselineService,
    ReverseEngineeringService,
  ],
  exports: [
    ModelRepositoryService,
    DataDictionaryService,
    ConsistencyCheckerService,
    BaselineService,
    ReverseEngineeringService,
  ],
})
export class CaseEngineeringModule {}
