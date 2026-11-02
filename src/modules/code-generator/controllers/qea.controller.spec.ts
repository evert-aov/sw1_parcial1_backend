import { QeaImporterService } from '../services/qea-importer.service';
import { ForbiddenException } from '@nestjs/common';
import type { Response } from 'express';
import type { User } from '../../auth/entities/user.entity';
import { QeaController } from './qea.controller';
import { XmiInteropService } from '../services/xmi-interop.service';
import { QeaExporterService } from '../services/qea-exporter.service';

describe('QeaController', () => {
  const user = { id: 'viewer' } as User;
  it('does not generate a repository when authorization fails', async () => {
    const source = { exportDiagramToXmi: jest.fn().mockRejectedValue(new ForbiddenException()) };
    const exporter = { export: jest.fn() };
    const controller = new QeaController(source as unknown as XmiInteropService, exporter as unknown as QeaExporterService, {} as QeaImporterService);
    await expect(controller.exportDiagram('diagram', user, {} as Response)).rejects.toThrow(ForbiddenException);
    expect(source.exportDiagramToXmi).toHaveBeenCalledWith('diagram', 'viewer');
    expect(exporter.export).not.toHaveBeenCalled();
  });
  it('returns binary attachments only after project authorization', async () => {
    const source = { exportProjectDocuments: jest.fn().mockResolvedValue({ name: 'Project', documents: ['one', 'two'] }) };
    const bytes = Buffer.from('SQLite format 3\0');
    const exporter = { export: jest.fn().mockResolvedValue(bytes) };
    const response = { setHeader: jest.fn(), send: jest.fn() };
    const controller = new QeaController(source as unknown as XmiInteropService, exporter as unknown as QeaExporterService, {} as QeaImporterService);
    await controller.exportProject('project', user, response as unknown as Response);
    expect(source.exportProjectDocuments).toHaveBeenCalledWith('project', 'viewer');
    expect(exporter.export).toHaveBeenCalledWith('Project', ['one', 'two']);
    expect(response.send).toHaveBeenCalledWith(bytes);
    expect(response.setHeader).toHaveBeenCalledWith('Content-Disposition', 'attachment; filename="Project.qea"');
  });
});
