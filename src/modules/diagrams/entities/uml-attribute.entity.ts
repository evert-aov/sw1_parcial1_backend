import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import type { UmlNode } from './uml-node.entity';

@Entity('uml_attributes')
export class UmlAttribute {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'node_id', type: 'varchar', length: 100 })
  nodeId: string;

  @Column({ type: 'varchar', length: 150 })
  name: string;

  @Column({ type: 'varchar', length: 100, default: 'String' })
  type: string;

  @Column({ name: 'order_index', type: 'int', default: 0 })
  orderIndex: number;

  @Column({ type: 'boolean', default: true })
  nullable: boolean;

  @Column({ name: 'is_pk', type: 'boolean', default: false })
  isPk: boolean;

  @Column({ name: 'is_fk', type: 'boolean', default: false })
  isFk: boolean;

  @Column({ name: 'is_unique', type: 'boolean', default: false })
  unique: boolean;

  @Column({ type: 'int', nullable: true, default: 255 })
  length: number | null;

  @Column({ name: 'default_value', type: 'varchar', length: 255, nullable: true, default: null })
  defaultValue: string | null;

  get default(): string | null {
    return this.defaultValue;
  }

  set default(val: string | null) {
    this.defaultValue = val;
  }

  @ManyToOne('UmlNode', (node: UmlNode) => node.attributes, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'node_id' })
  node: UmlNode;
}
