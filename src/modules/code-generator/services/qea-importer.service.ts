import { BadRequestException, Injectable } from '@nestjs/common';
import initSqlJs from 'sql.js';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { QeaReader } from './qea/qea-reader';
import { XmiInteropService } from './xmi-interop.service';
import { DiagramService } from '../../diagrams/services/diagram.service';
import { SaveDiagramAstDto } from '../../diagrams/dtos/save-diagram-ast.dto';

export const QEA_MAX_BYTES = 30 * 1024 * 1024;
@Injectable()
export class QeaImporterService {
  private readonly engine = initSqlJs();
  constructor(
    private readonly interop: XmiInteropService,
    private readonly diagrams: DiagramService,
  ) {}

  /** Abre una copia SQLite limitada y garantiza su cierre incluso ante errores de formato. */
  private async withReader<T>(
    buffer: Buffer,
    read: (reader: QeaReader) => Promise<T> | T,
  ): Promise<T> {
    if (
      !buffer?.length ||
      buffer.length > QEA_MAX_BYTES ||
      buffer.subarray(0, 16).toString('binary') !== 'SQLite format 3\0'
    ) {
      throw new BadRequestException(
        'Expected a QEA SQLite file (maximum 30 MiB)',
      );
    }
    const SQL = await this.engine;
    let db: InstanceType<typeof SQL.Database> | undefined;
    try {
      db = new SQL.Database(buffer);
      return await read(new QeaReader(db));
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      // Los errores de autorización/persistencia no se ejecutan dentro de este bloque.
      throw new BadRequestException('Could not read this QEA database');
    } finally {
      db?.close();
    }
  }

  /** Presenta los diagramas y advertencias sin persistir ni modificar el archivo original. */
  preview(buffer: Buffer) {
    return this.withReader(buffer, (reader) => reader.preview());
  }

  /** Valida la selección y todos los AST antes de crear el lote autorizado. */
  async import(
    buffer: Buffer,
    projectId: string,
    selected: number[],
    userId: string,
  ) {
    await this.diagrams.assertProjectWriteAccess(projectId, userId);
    if (
      !selected.length ||
      selected.length > 100 ||
      new Set(selected).size !== selected.length ||
      selected.some((id) => !Number.isSafeInteger(id) || id < 1)
    )
      throw new BadRequestException('Invalid QEA diagram selection');
    const documents = await this.withReader(buffer, async (reader) => {
      const result: { name: string; ast: SaveDiagramAstDto }[] = [];
      for (const id of selected) {
        const { ast, preview } = reader.read(id);
        if (!preview.supported)
          throw new BadRequestException(
            `Unsupported diagram type: ${preview.type}`,
          );
        if (!ast.name.trim() || ast.name.length > 150)
          throw new BadRequestException(`Invalid diagram name: ${id}`);
        const dto = plainToInstance(
          SaveDiagramAstDto,
          this.interop.mapAstToSaveDto(ast),
        );
        const errors = await validate(dto, {
          whitelist: true,
          forbidNonWhitelisted: true,
        });
        if (errors.length)
          throw new BadRequestException(
            `Diagram ${id} does not satisfy the AST contract`,
          );
        const ids = new Set(dto.nodes.map((n) => n.id));
        if (
          ids.size !== dto.nodes.length ||
          new Set(dto.connections.map((c) => c.id)).size !==
            dto.connections.length ||
          dto.connections.some(
            (c) => !ids.has(c.sourceNodeId) || !ids.has(c.targetNodeId),
          )
        )
          throw new BadRequestException(
            `Invalid graph references in diagram ${id}`,
          );
        result.push({ name: ast.name, ast: dto });
      }
      return result;
    });
    return this.diagrams.importDiagrams(projectId, userId, documents);
  }
}
