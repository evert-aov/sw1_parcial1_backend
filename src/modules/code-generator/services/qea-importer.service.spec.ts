import { BadRequestException, ForbiddenException } from '@nestjs/common';
import initSqlJs from 'sql.js';
import { QeaImporterService } from './qea-importer.service';
import { QeaExporterService } from './qea-exporter.service';
import { XmiExporterService } from './xmi-exporter.service';
import { XmiInteropService } from './xmi-interop.service';
import { DiagramService } from '../../diagrams/services/diagram.service';
import { QeaReader } from './qea/qea-reader';
import { ImportQeaDto } from '../dtos/import-qea.dto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

describe('QEA import', () => {
  const persistence = {
    assertProjectWriteAccess: jest.fn(),
    importDiagrams: jest.fn(),
  };
  const service = new QeaImporterService(
    {
      mapAstToSaveDto: XmiInteropService.prototype.mapAstToSaveDto,
    } as XmiInteropService,
    persistence as unknown as DiagramService,
  );
  let buffer: Buffer;
  beforeAll(async () => {
    const xmi = new XmiExporterService().exportToXmi({
      name: 'Comunicación ñ',
      diagramType: 'communication',
      nodes: [
        {
          id: 'one',
          name: 'Pedido',
          position: { x: 100, y: 200 },
          color: '#123456',
          attributes: [{ name: 'id', type: 'UUID' }],
          methods: [
            { name: 'save', parameters: 'id: UUID', returnType: 'void' },
          ],
        },
        { id: 'two', name: 'Detalle', position: { x: 400, y: 400 } },
      ],
      connections: [
        {
          id: 'link',
          sourceNodeId: 'one',
          targetNodeId: 'two',
          type: 'association',
          lineStyle: 'lateral_vertical',
          messages: [
            {
              sequenceNumber: '1.2',
              functionName: 'save',
              direction: 'forward',
            },
          ],
        },
      ],
    });
    buffer = await new QeaExporterService().export('Project', [xmi]);
  });
  beforeEach(() => {
    jest.clearAllMocks();
    persistence.assertProjectWriteAccess.mockResolvedValue(undefined);
    persistence.importDiagrams.mockResolvedValue([
      { id: 'new', name: 'Comunicación ñ' },
    ]);
  });

  it('reconstructs colors, geometry, members, line style and communication messages', async () => {
    const before = Buffer.from(buffer);
    const preview = await service.preview(buffer);
    expect(preview[0]).toMatchObject({
      name: 'Comunicación ñ',
      supported: true,
      nodeCount: 2,
      connectionCount: 1,
    });
    const SQL = await initSqlJs();
    const db = new SQL.Database(buffer);
    try {
      const ast = new QeaReader(db).read(preview[0].id).ast;
      expect(ast.nodes.find((n) => n.name === 'Pedido')).toMatchObject({
        color: '#123456',
        position: { x: 100, y: 200 },
        attributes: [{ name: 'id', type: 'UUID' }],
        methods: [{ name: 'save', returnType: 'void' }],
      });
      expect(ast.connections[0]).toMatchObject({
        lineStyle: 'lateral_vertical',
        messages: [
          expect.objectContaining({
            sequenceNumber: '1.2',
            functionName: 'save',
          }),
        ],
      });
    } finally {
      db.close();
    }
    await service.import(buffer, 'project', [preview[0].id], 'user');
    expect(persistence.importDiagrams).toHaveBeenCalledWith('project', 'user', [
      expect.objectContaining({ name: 'Comunicación ñ' }),
    ]);
    expect(buffer.equals(before)).toBe(true);
  });
  it('preserves every supported EA routing mode and per-diagram black color', async () => {
    const SQL = await initSqlJs();
    const modes = { straight: 'Mode=1;', bezier: 'Mode=4;', segment: 'Mode=3;', tree_vertical: 'Mode=3;TREE=V;', tree_horizontal: 'Mode=3;TREE=H;', lateral_vertical: 'Mode=3;TREE=LV;', lateral_horizontal: 'Mode=3;TREE=LH;', orthogonal_square: 'Mode=3;TREE=OS;', orthogonal_rounded: 'Mode=3;TREE=OR;' };
    for (const [expected, style] of Object.entries(modes)) {
      const db = new SQL.Database(buffer);
      db.run('UPDATE t_diagramlinks SET Style=?', [style]);
      db.run("UPDATE t_diagramobjects SET ObjectStyle='BCol=0;'");
      try {
        const reader = new QeaReader(db);
        const ast = reader.read(reader.preview()[0].id).ast;
        expect(ast.connections[0].lineStyle).toBe(expected);
        expect(ast.nodes.every(node => node.color === '#000000')).toBe(true);
      } finally { db.close(); }
    }
  });

  it('rejects invalid files, missing schema and invalid selections without writes', async () => {
    await expect(service.preview(Buffer.from('not sqlite'))).rejects.toThrow(
      BadRequestException,
    );
    const SQL = await initSqlJs();
    const db = new SQL.Database();
    db.run('CREATE TABLE unrelated(id INTEGER)');
    const empty = Buffer.from(db.export());
    db.close();
    await expect(service.preview(empty)).rejects.toThrow(BadRequestException);
    await expect(service.import(buffer, 'project', [], 'user')).rejects.toThrow(
      BadRequestException,
    );
    await expect(
      service.import(buffer, 'project', [999999], 'user'),
    ).rejects.toThrow(BadRequestException);
    expect(persistence.importDiagrams).not.toHaveBeenCalled();
  });
  it('checks permissions before decoding the upload', async () => {
    persistence.assertProjectWriteAccess.mockRejectedValueOnce(
      new ForbiddenException(),
    );
    await expect(
      service.import(Buffer.from('invalid'), 'project', [1], 'viewer'),
    ).rejects.toThrow(ForbiddenException);
    expect(persistence.importDiagrams).not.toHaveBeenCalled();
  });
  it('validates multipart selections instead of accepting arbitrary JSON', async () => {
    for (const diagramIds of ['[1,1]', '["1"]', '[]', '[0]', '{}', 'invalid']) {
      expect(
        (
          await validate(
            plainToInstance(ImportQeaDto, {
              projectId: '1e011b94-5847-4c53-8c4c-2d9ebdd1bdee',
              diagramIds,
            }),
          )
        ).length,
      ).toBeGreaterThan(0);
    }
  });
  it('omits hidden links and reports unsupported stereotypes', async () => {
    const SQL = await initSqlJs();
    const db = new SQL.Database(buffer);
    db.run('UPDATE t_diagramlinks SET Hidden=1');
    db.run(
      "UPDATE t_object SET Stereotype='customMDG' WHERE Object_Type<>'Package'",
    );
    const bytes = Buffer.from(db.export());
    db.close();
    const preview = await service.preview(bytes);
    expect(preview[0].supported).toBe(false);
    expect(preview[0].connectionCount).toBe(0);
    expect(preview[0].warnings.join(' ')).toContain('customMDG');
    await expect(
      service.import(bytes, 'project', [preview[0].id], 'user'),
    ).rejects.toThrow(BadRequestException);
  });
});
