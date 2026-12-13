import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import type { Project } from '../../projects/entities/project.entity';

@Entity('project_baselines')
export class ProjectBaseline {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'project_id', type: 'uuid' })
  projectId: string;

  @Column({ type: 'varchar', length: 40 })
  tag: string;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ name: 'created_by', type: 'uuid' })
  createdBy: string;

  @Column({ name: 'diagram_count', type: 'int', default: 0 })
  diagramCount: number;

  @Column({ name: 'node_count', type: 'int', default: 0 })
  nodeCount: number;

  @Column({ name: 'connection_count', type: 'int', default: 0 })
  connectionCount: number;

  @Column({ name: 'snapshot_json', type: 'text' })
  snapshotJson: string;

  @Column({ name: 'repository_json', type: 'text', nullable: true })
  repositoryJson: string | null;

  @Column({ name: 'approved_by', type: 'uuid', nullable: true })
  approvedBy: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @ManyToOne('Project', { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'project_id' })
  project: Project;
}
