import {
  Entity,
  PrimaryColumn,
  Column,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import type { Diagram } from './diagram.entity';
import type { UmlNode } from './uml-node.entity';
import { isSqliteFamily } from '../../../config/database.helper';

/**
 * Normaliza ambos extremos al leer documentos anteriores o escribir un AST desde HTTP o WebSocket.
 */
export function endMultiplicities(connection: { type: string; sourceMultiplicity?: string | null; targetMultiplicity?: string | null }) {
  const type = connection.type.toLowerCase();
  const omit = ['object_link', 'instance_value_link', 'connector', 'delegation', 'extension', 'control_flow', 'object_flow', 'transition', 'timing_message', 'general_ordering', 'usage', 'substitution', 'realization', 'interface_realization', 'component_realization'].includes(type) || type === 'dependency' || type === 'generalization' || type === 'inheritance';
  return {
    sourceMultiplicity: omit ? '' : connection.sourceMultiplicity ?? '',
    targetMultiplicity: omit ? '' : connection.targetMultiplicity ?? '',
  };
}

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
  offsetX?: number;
  offsetY?: number;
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
    type: isSqliteFamily() ? 'simple-json' : 'jsonb',
    default: () => (isSqliteFamily() ? "('[]')" : "'[]'"),
    nullable: true,
  })
  messages: UmlMessage[];

  @Column({ name: 'timing', type: isSqliteFamily() ? 'simple-json' : 'jsonb', nullable: true })
  timing?: { send: number; receive: number; kind?: 'async' | 'sync' | 'reply' | 'destroy' } | null;

  @Column({ name: 'source_qualifiers', type: isSqliteFamily() ? 'simple-json' : 'jsonb', nullable: true })
  sourceQualifiers?: string[] | null;

  @Column({ name: 'target_qualifiers', type: isSqliteFamily() ? 'simple-json' : 'jsonb', nullable: true })
  targetQualifiers?: string[] | null;

  @Column({ name: 'extension_location_ids', type: isSqliteFamily() ? 'simple-json' : 'jsonb', nullable: true })
  extensionLocationIds?: string[] | null;

  @Column({ name: 'source_navigability', type: 'varchar', length: 20, nullable: true })
  sourceNavigability?: 'unspecified' | 'navigable' | 'non_navigable' | null;

  @Column({ name: 'target_navigability', type: 'varchar', length: 20, nullable: true })
  targetNavigability?: 'unspecified' | 'navigable' | 'non_navigable' | null;

  @Column({ name: 'generalization_set', type: isSqliteFamily() ? 'simple-json' : 'jsonb', nullable: true })
  generalizationSet?: { name?: string; isCovering?: boolean; isDisjoint?: boolean; powertype?: string } | null;

  @Column({ name: 'waypoints', type: isSqliteFamily() ? 'simple-json' : 'jsonb', nullable: true })
  waypoints?: Array<{ x: number; y: number }> | null;

  @Column({ name: 'label_offset', type: isSqliteFamily() ? 'simple-json' : 'jsonb', nullable: true })
  labelOffset?: { x: number; y: number } | null;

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
