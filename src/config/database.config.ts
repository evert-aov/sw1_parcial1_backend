import { DiagramProposalReceipt } from '../modules/diagrams/entities/diagram-proposal-receipt.entity';
import { registerAs } from '@nestjs/config';
import { TypeOrmModuleOptions } from '@nestjs/typeorm';

import { User } from '../modules/auth/entities/user.entity';
import { Project } from '../modules/projects/entities/project.entity';
import { ProjectMember } from '../modules/projects/entities/project-member.entity';
import { Diagram } from '../modules/diagrams/entities/diagram.entity';
import { UmlNode } from '../modules/diagrams/entities/uml-node.entity';
import { UmlAttribute } from '../modules/diagrams/entities/uml-attribute.entity';
import { UmlMethod } from '../modules/diagrams/entities/uml-method.entity';
import { UmlConnection } from '../modules/diagrams/entities/uml-connection.entity';
import { CollaborationSession } from '../modules/projects/entities/collaboration-session.entity';
import { SessionParticipant } from '../modules/projects/entities/session-participant.entity';
import { ProjectBaseline } from '../modules/case-engineering/entities/project-baseline.entity';
import { ProjectRuleConfig } from '../modules/case-engineering/entities/project-rule-config.entity';
import { ProjectModelElement } from '../modules/case-engineering/entities/project-model-element.entity';
import { ProjectTask } from '../modules/case-engineering/entities/project-task.entity';
import { ProjectReview } from '../modules/case-engineering/entities/project-review.entity';

export const ALL_ENTITIES = [
  DiagramProposalReceipt,
  User,
  Project,
  ProjectMember,
  Diagram,
  UmlNode,
  UmlAttribute,
  UmlMethod,
  UmlConnection,
  CollaborationSession,
  SessionParticipant,
  ProjectBaseline,
  ProjectRuleConfig,
  ProjectModelElement,
  ProjectTask,
  ProjectReview,
];

export default registerAs(
  'database',
  (): TypeOrmModuleOptions => {
    const dbType = (process.env.DB_TYPE || 'postgres').toLowerCase().trim();
    if (dbType === 'sqlite' || dbType === 'sqljs') {
      const dbPath = process.env.SQLITE_PATH || 'database.sqlite';
      return {
        type: 'sqljs',
        location: dbPath,
        autoSave: true,
        entities: ALL_ENTITIES,
        autoLoadEntities: true,
        synchronize: true,
        logging: process.env.DB_LOGGING === 'true',
      };
    }

    return {
      type: 'postgres',
      host: process.env.DB_HOST || 'localhost',
      port: parseInt(process.env.DB_PORT || '5432', 10),
      username: process.env.DB_USER || 'postgres',
      password: process.env.DB_PASS || '',
      database: process.env.DB_NAME || 'uml_studio_db',
      entities: ALL_ENTITIES,
      autoLoadEntities: true,
      synchronize: process.env.DB_SYNCHRONIZE === 'true' || process.env.NODE_ENV !== 'production',
      logging: process.env.DB_LOGGING === 'true',
    };
  },
);
