import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import type { Project } from '../../projects/entities/project.entity';

export type ProjectReviewOutcome = 'approved' | 'changes_requested' | 'rejected';

/**
 * Registro de revisión técnica / auditoría de diseño (§12.4.3).
 */
@Entity('project_reviews')
export class ProjectReview {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'project_id', type: 'uuid' })
  projectId: string;

  @Column({ name: 'diagram_id', type: 'uuid', nullable: true, default: null })
  diagramId: string | null;

  @Column({ type: 'varchar', length: 180 })
  title: string;

  @Column({ name: 'reviewer_name', type: 'varchar', length: 120 })
  reviewerName: string;

  @Column({ name: 'review_date', type: 'varchar', length: 30 })
  reviewDate: string;

  @Column({ type: 'varchar', length: 30, default: 'approved' })
  outcome: ProjectReviewOutcome;

  @Column({ type: 'text', nullable: true, default: null })
  findings: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @ManyToOne('Project', { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'project_id' })
  project: Project;
}
