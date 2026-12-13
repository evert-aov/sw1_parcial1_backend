import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import type { Project } from '../../projects/entities/project.entity';

@Entity('project_rule_configs')
export class ProjectRuleConfig {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'project_id', type: 'uuid', unique: true })
  projectId: string;

  @Column({ name: 'auto_check_enabled', type: 'boolean', default: true })
  autoCheckEnabled: boolean;

  @Column({ name: 'disabled_built_in_rules_json', type: 'text', default: '[]' })
  disabledBuiltInRulesJson: string;

  @Column({ name: 'custom_rules_json', type: 'text', default: '[]' })
  customRulesJson: string;

  @Column({ name: 'prototype_edits_json', type: 'text', default: '[]' })
  prototypeEditsJson: string;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @ManyToOne('Project', { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'project_id' })
  project: Project;
}
