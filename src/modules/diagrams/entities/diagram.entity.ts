import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  OneToMany,
  JoinColumn,
} from 'typeorm';
import type { Project } from '../../projects/entities/project.entity';
import type { UmlNode } from './uml-node.entity';
import type { UmlConnection } from './uml-connection.entity';
import type { CollaborationSession } from '../../projects/entities/collaboration-session.entity';
import { isSqliteFamily } from '../../../config/database.helper';

export enum DiagramType {
  CLASS = 'class',
  USE_CASE = 'use_case',
  SEQUENCE = 'sequence',
  COMMUNICATION = 'communication',
  PACKAGE = 'package',
  COMPONENT = 'component',
  DEPLOYMENT = 'deployment',
  LAYERED = 'layered',
  OBJECT = 'object',
  COMPOSITE_STRUCTURE = 'composite_structure',
  PROFILE = 'profile',
  ACTIVITY = 'activity',
  STATE_MACHINE = 'state_machine',
  INTERACTION_OVERVIEW = 'interaction_overview',
  TIMING = 'timing',
  CLASS_ANALYSIS = 'class_analysis',
  CONCEPTUAL = 'conceptual',
  ENTITY_RELATIONSHIP = 'entity_relationship',
}

@Entity('diagrams')
export class Diagram {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'project_id', type: 'uuid' })
  projectId: string;

  @Column({ type: 'varchar', length: 150, default: 'UML Class Diagram' })
  name: string;

  @Column({ type: 'varchar', length: 30, default: DiagramType.CLASS })
  type: DiagramType;

  @Column({ type: 'varchar', length: 20, default: '1.0.0' })
  version: string;

  @Column({ name: 'default_line_style', type: 'varchar', length: 30, default: 'segment' })
  defaultLineStyle: string;

  @Column({
    name: 'yjs_binary_state',
    type: isSqliteFamily() ? 'blob' : 'bytea',
    nullable: true,
  })
  yjsBinaryState: Buffer | null;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @ManyToOne('Project', (project: Project) => project.diagrams, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'project_id' })
  project: Project;

  @OneToMany('UmlNode', (node: UmlNode) => node.diagram, { cascade: true })
  nodes: UmlNode[];

  @OneToMany('UmlConnection', (conn: UmlConnection) => conn.diagram, { cascade: true })
  connections: UmlConnection[];

  @OneToMany('CollaborationSession', (sess: CollaborationSession) => sess.diagram, { cascade: true })
  collaborationSessions: CollaborationSession[];
}
