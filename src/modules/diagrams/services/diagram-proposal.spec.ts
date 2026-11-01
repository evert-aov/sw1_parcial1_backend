import { DiagramService } from './diagram.service';
import { DiagramProposalReceipt } from '../entities/diagram-proposal-receipt.entity';
import { Diagram } from '../entities/diagram.entity';

describe('Transactional proposal application', () => {
  const revision = new Date('2026-10-22T00:00:00Z');
  const diagram = { id: 'diagram', projectId: 'project', nodes: [], connections: [], updatedAt: revision };
  let receipt: { diagramId: string } | null;
  let currentRevision: Date;
  const manager = { query: jest.fn(), findOneBy: jest.fn(), save: jest.fn(), delete: jest.fn(), find: jest.fn(), update: jest.fn() };
  let service: DiagramService;
  beforeEach(() => {
    receipt = null;
    currentRevision = revision;
    Object.values(manager).forEach(mock => mock.mockReset());
    manager.find.mockResolvedValue([]);
    manager.findOneBy.mockImplementation(async (entity) => entity === DiagramProposalReceipt ? receipt : { updatedAt: currentRevision });
    manager.save.mockImplementation(async (entity, value) => { if (entity === DiagramProposalReceipt) receipt = value; });
    service = new DiagramService({ findById: jest.fn().mockResolvedValue(diagram) } as never,
      { findAccessById: jest.fn().mockResolvedValue({ createdBy: 'user' }) } as never,
      { findRole: jest.fn().mockResolvedValue('EDITOR') } as never,
      { transaction: async (callback: (value: unknown) => unknown) => callback(manager) } as never);
  });

  it('rejects obsolete revisions before deleting any nodes', async () => {
    await expect(service.saveAst('diagram', { nodes: [], connections: [] }, 'user', { expectedRevision: 'old', proposalId: 'proposal' })).rejects.toThrow('changed');
    expect(manager.delete).not.toHaveBeenCalled();
    expect(manager.save).not.toHaveBeenCalled();
  });

  it('persists the receipt in the same transaction and skips a repeated application even after later edits', async () => {
    const options = { expectedRevision: revision.toISOString(), proposalId: 'proposal' };
    await service.saveAst('diagram', { nodes: [], connections: [] }, 'user', options);
    const writes = manager.delete.mock.calls.length;
    currentRevision = new Date('2026-10-23T00:00:00Z');
    await service.saveAst('diagram', { nodes: [], connections: [] }, 'user', options);
    expect(manager.delete).toHaveBeenCalledTimes(writes);
    expect(manager.save).toHaveBeenCalledWith(DiagramProposalReceipt, expect.objectContaining({ proposalId: 'proposal', diagramId: 'diagram' }));
    expect(manager.update).toHaveBeenCalledWith(Diagram, 'diagram', expect.objectContaining({ updatedAt: expect.any(Date) }));
  });
});
