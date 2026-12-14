import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import type { Project } from '../../projects/entities/project.entity';

export interface ModelElementAttributeDef {
  name: string;
  type: string;
  nullable: boolean;
  isPk?: boolean;
  isFk?: boolean;
  unique: boolean;
  length: number | null;
  defaultValue: string | null;
  orderIndex: number;
}

export interface ModelElementMethodDef {
  name: string;
  parameters: string;
  returnType: string;
  orderIndex: number;
}

/**
 * Entidad canónica del Repositorio Central / Diccionario de Datos (§12.2, §12.6).
 * Existe una sola vez por proyecto; los nodos en los diagramas (`uml_nodes`) actúan como vistas
 * vinculadas mediante `model_element_id`.
 */
@Entity('project_model_elements')
@Index(['projectId', 'canonicalKey'])
export class ProjectModelElement {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'project_id', type: 'uuid' })
  projectId: string;

  @Column({ name: 'canonical_key', type: 'varchar', length: 200 })
  canonicalKey: string;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Column({ name: 'node_type', type: 'varchar', length: 30, default: 'class' })
  nodeType: string;

  @Column({ type: 'varchar', length: 50, nullable: true, default: null })
  stereotype: string | null;

  @Column({ type: 'text', nullable: true, default: null })
  description: string | null;

  @Column({ name: 'attributes_json', type: 'text', default: '[]' })
  attributesJson: string;

  @Column({ name: 'methods_json', type: 'text', default: '[]' })
  methodsJson: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @ManyToOne('Project', { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'project_id' })
  project: Project;
}
