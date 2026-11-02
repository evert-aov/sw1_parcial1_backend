import { FileInterceptor } from '@nestjs/platform-express';
import {
  QeaImporterService,
  QEA_MAX_BYTES,
} from '../services/qea-importer.service';
import { ImportQeaDto } from '../dtos/import-qea.dto';
import {
  Body,
  Controller,
  Get,
  Post,
  UploadedFile,
  UseInterceptors,
  Param,
  ParseUUIDPipe,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { User } from '../../auth/entities/user.entity';
import { XmiInteropService } from '../services/xmi-interop.service';
import { QeaExporterService } from '../services/qea-exporter.service';

@ApiTags('QEA export')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('qea')
export class QeaController {
  constructor(
    private readonly source: XmiInteropService,
    private readonly exporter: QeaExporterService,
    private readonly importer: QeaImporterService,
  ) {}

  /** Recibe el archivo en memoria y devuelve la selección disponible sin escribir en SQL. */
  @Post('preview')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: QEA_MAX_BYTES, files: 1, fields: 2 },
    }),
  )
  preview(@UploadedFile() file?: { buffer: Buffer }) {
    return this.importer.preview(file?.buffer ?? Buffer.alloc(0));
  }

  /** Importa una selección como diagramas nuevos; los permisos se validan en el servicio. */
  @Post('import')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: QEA_MAX_BYTES, files: 1, fields: 2 },
    }),
  )
  import(
    @UploadedFile() file: { buffer: Buffer } | undefined,
    @Body() dto: ImportQeaDto,
    @CurrentUser() user: User,
  ) {
    return this.importer.import(
      file?.buffer ?? Buffer.alloc(0),
      dto.projectId,
      dto.diagramIds,
      user.id,
    );
  }

  /** Exporta un diagrama aplicando los mismos permisos y bloqueos del intercambio XMI. */
  @Get('export/:diagramId')
  async exportDiagram(
    @Param('diagramId', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
    @Res() response: Response,
  ) {
    const document = await this.source.exportDiagramToXmi(id, user.id);
    const buffer = await this.exporter.export(
      document.filename.replace(/\.xmi$/, ''),
      [document.xmiContent],
    );
    return this.send(
      response,
      document.filename.replace(/\.xmi$/, '.qea'),
      buffer,
    );
  }

  /** Exporta todos los diagramas autorizados de un proyecto en una sola base de datos. */
  @Get('project/:projectId')
  async exportProject(
    @Param('projectId', ParseUUIDPipe) id: string,
    @CurrentUser() user: User,
    @Res() response: Response,
  ) {
    const project = await this.source.exportProjectDocuments(id, user.id);
    const buffer = await this.exporter.export(project.name, project.documents);
    return this.send(
      response,
      `${project.name.replace(/[^a-zA-Z0-9_-]/g, '_')}.qea`,
      buffer,
    );
  }

  /** Entrega bytes SQLite sin la envoltura JSON de las respuestas normales. */
  private send(response: Response, filename: string, buffer: Buffer) {
    response.setHeader('Content-Type', 'application/octet-stream');
    response.setHeader(
      'Content-Disposition',
      `attachment; filename="${filename}"`,
    );
    return response.send(buffer);
  }
}
