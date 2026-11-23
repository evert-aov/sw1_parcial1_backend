import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import type { Project } from '../../projects/entities/project.entity';

export type ProjectTaskStatus = 'todo' | 'in_progress' | 'review' | 'done';

/**
 * Tarea planificada de ingeniería dentro de un proyecto CASE (§12.4.3).
 */
@Entity('project_tasks')
export class ProjectTask {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'project_id', type: 'uuid' })
  projectId: string;

  @Column({ name: 'diagram_id', type: 'uuid', nullable: true, default: null })
  diagramId: string | null;

  @Column({ type: 'varchar', length: 180 })
  title: string;

  @Column({ type: 'text', nullable: true, default: null })
  description: string | null;

  @Column({ name: 'assignee_name', type: 'varchar', length: 120, nullable: true, default: null })
  assigneeName: string | null;

  @Column({ type: 'varchar', length: 24, default: 'todo' })
  status: ProjectTaskStatus;

  @Column({ name: 'estimated_hours', type: 'float', default: 4 })
  estimatedHours: number;

  @Column({ name: 'planned_start', type: 'varchar', length: 30, nullable: true, default: null })
  plannedStart: string | null;

  @Column({ name: 'planned_end', type: 'varchar', length: 30, nullable: true, default: null })
  plannedEnd: string | null;

  @Column({ name: 'actual_start', type: 'varchar', length: 30, nullable: true, default: null })
  actualStart: string | null;

  @Column({ name: 'actual_end', type: 'varchar', length: 30, nullable: true, default: null })
  actualEnd: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @ManyToOne('Project', { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'project_id' })
  project: Project;
}
