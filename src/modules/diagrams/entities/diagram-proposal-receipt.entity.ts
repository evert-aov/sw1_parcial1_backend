import { Column, Entity, PrimaryColumn } from 'typeorm';

/** Recibo durable escrito en la misma transacción que el AST para impedir reaplicaciones. */
@Entity('diagram_proposal_receipts')
export class DiagramProposalReceipt {
  @PrimaryColumn('uuid') proposalId: string;
  @Column('uuid') diagramId: string;
  @Column('uuid') userId: string;
  @Column() appliedAt: Date;
}
