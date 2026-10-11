import {
  Entity,
  PrimaryColumn,
  Column,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import type { Diagram } from './diagram.entity';
import type { UmlNode } from './uml-node.entity';

export type UmlMessageType = 'sync' | 'async' | 'reply' | 'create';
export type UmlMessageDirection = 'forward' | 'reverse';

export interface UmlMessage {
  id: string;
  sequenceNumber: string;
  functionName: string;
  parameters?: string;
  returnType?: string;
  isReturn?: boolean;
  type?: UmlMessageType | string;
  direction?: UmlMessageDirection | string;
  orderIndex?: number;
  positionY?: number;
  color?: string;
}

@Entity('uml_connections')
export class UmlConnection {
  @PrimaryColumn({ type: 'varchar', length: 100 })
  id: string;

  @Column({ name: 'diagram_id', type: 'uuid' })
  diagramId: string;

  @Column({ name: 'source_node_id', type: 'varchar', length: 100 })
  sourceNodeId: string;

  @Column({ name: 'target_node_id', type: 'varchar', length: 100 })
  targetNodeId: string;

  @Column({ name: 'source_id', type: 'varchar', length: 120 })
  sourceId: string;

  @Column({ name: 'target_id', type: 'varchar', length: 120 })
  targetId: string;

  @Column({ type: 'varchar', length: 50 })
  type: string;

  @Column({ name: 'line_style', type: 'varchar', length: 30, default: 'segment' })
  lineStyle: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  name: string | null;

  @Column({ name: 'source_multiplicity', type: 'varchar', length: 20, default: '', nullable: true })
  sourceMultiplicity: string | null;

  @Column({ name: 'target_multiplicity', type: 'varchar', length: 20, default: '', nullable: true })
  targetMultiplicity: string | null;

  @Column({ name: 'assoc_anchor_node_id', type: 'varchar', length: 100, nullable: true })
  assocAnchorNodeId: string | null;

  @Column({
    type: ['sqlite', 'better-sqlite3'].includes((process.env.DB_TYPE || '').toLowerCase()) ? 'simple-json' : 'jsonb',
    default: () => (['sqlite', 'better-sqlite3'].includes((process.env.DB_TYPE || '').toLowerCase()) ? "('[]')" : "'[]'"),
    nullable: true,
  })
  messages: UmlMessage[];

  @ManyToOne('Diagram', (diagram: Diagram) => diagram.connections, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'diagram_id' })
  diagram: Diagram;

  @ManyToOne('UmlNode', (node: UmlNode) => node.outgoingConnections, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'source_node_id' })
  sourceNode: UmlNode;

  @ManyToOne('UmlNode', (node: UmlNode) => node.incomingConnections, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'target_node_id' })
  targetNode: UmlNode;
}
