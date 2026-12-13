import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  ParseUUIDPipe,
  NotFoundException,
  ForbiddenException,
  Optional,
  Inject,
  forwardRef,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { User } from '../../auth/entities/user.entity';
import { ProjectRepository } from '../../projects/repositories/project.repository';
import { ProjectMemberRepository } from '../../projects/repositories/project-member.repository';
import { ProjectRole } from '../../projects/entities/project-role.enum';
import { CollaborationGateway } from '../../projects/gateways/collaboration.gateway';
import { ModelRepositoryService } from '../services/model-repository.service';
import { DataDictionaryService } from '../services/data-dictionary.service';
import { ConsistencyCheckerService } from '../services/consistency-checker.service';
import { BaselineService } from '../services/baseline.service';
import { ReverseEngineeringService } from '../services/reverse-engineering.service';
import { DocumentationGeneratorService } from '../services/documentation-generator.service';
import { TestCaseGeneratorService } from '../services/test-case-generator.service';
import { ProjectManagementService } from '../services/project-management.service';
import { PrototypeGeneratorService } from '../services/prototype-generator.service';
import {
  CreateBaselineDto,
  UpdateRelationDto,
  PrototypeEditDto,
  CreateProjectReviewDto,
  CreateProjectTaskDto,
  InstantiateModelElementDto,
  RenameDictionaryEntityDto,
  ReverseEngineerDto,
  UpdateModelElementDto,
  UpdateProjectTaskDto,
  UpdateRuleConfigDto,
} from '../dtos/case-engineering.dto';

@ApiTags('case-engineering')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('projects/:projectId/case')
export class CaseEngineeringController {
  constructor(
    private readonly projectRepository: ProjectRepository,
    private readonly projectMemberRepository: ProjectMemberRepository,
    private readonly modelRepositoryService: ModelRepositoryService,
    private readonly dataDictionaryService: DataDictionaryService,
    private readonly consistencyCheckerService: ConsistencyCheckerService,
    private readonly baselineService: BaselineService,
    private readonly reverseEngineeringService: ReverseEngineeringService,
    private readonly documentationGeneratorService: DocumentationGeneratorService,
    private readonly testCaseGeneratorService: TestCaseGeneratorService,
    private readonly projectManagementService: ProjectManagementService,
    private readonly prototypeGeneratorService: PrototypeGeneratorService,
    @Optional()
    @Inject(forwardRef(() => CollaborationGateway))
    private readonly collaborationGateway?: CollaborationGateway,
  ) {}

  private async checkProjectAccess(
    projectId: string,
    userId: string,
    requireWrite = false,
  ): Promise<void> {
    const project = await this.projectRepository.findAccessById(projectId);
    if (!project) {
      throw new NotFoundException('El proyecto no existe');
    }
    const role = await this.projectMemberRepository.findRole(projectId, userId);
    const isOwner = role === ProjectRole.OWNER || project.createdBy === userId;
    const isEditor = role === ProjectRole.EDITOR;
    if (!role && !isOwner) {
      throw new ForbiddenException('No tienes acceso a este proyecto');
    }
    if (requireWrite && !isOwner && !isEditor) {
      throw new ForbiddenException('Solo propietarios y editores pueden realizar esta acción');
    }
  }

  // ==================== 1. DICCIONARIO DE DATOS & ANÁLISIS DE IMPACTO ====================

  @Get('dictionary')
  @ApiOperation({ summary: 'Consultar el Diccionario de Datos central y referencias cruzadas del proyecto' })
  async getDictionary(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUser() user: User,
    @Query('q') q?: string,
    @Query('nodeType') nodeType?: string,
    @Query('stereotype') stereotype?: string,
    @Query('diagramId') diagramId?: string,
    @Query('minRefs') minRefs?: string,
  ) {
    await this.checkProjectAccess(projectId, user.id, false);
    return this.dataDictionaryService.getProjectDictionary(projectId, {
      q,
      nodeType,
      stereotype,
      diagramId,
      minRefs: minRefs ? parseInt(minRefs, 10) : undefined,
    });
  }

  @Put('dictionary/diagrams/:diagramId/relations/:connectionId')
  async updateRelation(@Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('diagramId', ParseUUIDPipe) diagramId: string, @Param('connectionId') connectionId: string,
    @Body() dto: UpdateRelationDto, @CurrentUser() user: User) {
    await this.checkProjectAccess(projectId, user.id, true);
    await this.modelRepositoryService.renameRelation(projectId, diagramId, connectionId, dto);
    this.collaborationGateway?.notifyDocumentChanged(diagramId);
    return { id: connectionId };
  }

  @Get('dictionary/impact')
  @ApiOperation({ summary: 'Ejecutar análisis de impacto de una entidad en todo el proyecto' })
  async analyzeImpact(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Query('entityName') entityName: string,
    @CurrentUser() user: User,
  ) {
    await this.checkProjectAccess(projectId, user.id, false);
    return this.dataDictionaryService.analyzeImpact(projectId, entityName || '');
  }

  @Post('dictionary/rename')
  @ApiOperation({ summary: 'Propagar el renombrado de una entidad a través de todos los diagramas del proyecto' })
  async renameEntity(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Body() dto: RenameDictionaryEntityDto,
    @CurrentUser() user: User,
  ) {
    await this.checkProjectAccess(projectId, user.id, true);
    const result = await this.dataDictionaryService.renameEntityAcrossProject(
      projectId,
      dto.oldName,
      dto.newName,
    );
    for (const diagramId of result.updatedDiagramIds) {
      this.collaborationGateway?.notifyDocumentChanged(diagramId);
    }
    return result;
  }

  @Put('repository/elements/:elementId')
  @ApiOperation({ summary: 'Editar una entidad del Repositorio Central y propagar cambios a todas sus vistas' })
  async updateModelElement(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('elementId', ParseUUIDPipe) elementId: string,
    @Body() dto: UpdateModelElementDto,
    @CurrentUser() user: User,
  ) {
    await this.checkProjectAccess(projectId, user.id, true);
    const result = await this.modelRepositoryService.updateModelElement(projectId, elementId, dto);
    for (const diagramId of result.updatedDiagramIds) {
      this.collaborationGateway?.notifyDocumentChanged(diagramId);
    }
    return result;
  }

  @Delete('repository/elements/:elementId')
  @ApiOperation({ summary: 'Eliminar una entidad del Repositorio Central y todas sus vistas en el proyecto' })
  async deleteModelElement(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('elementId', ParseUUIDPipe) elementId: string,
    @CurrentUser() user: User,
  ) {
    await this.checkProjectAccess(projectId, user.id, true);
    const result = await this.modelRepositoryService.deleteModelElement(projectId, elementId);
    for (const diagramId of result.updatedDiagramIds) {
      this.collaborationGateway?.notifyDocumentChanged(diagramId);
    }
    return result;
  }

  @Post('repository/elements/:elementId/instantiate')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Reutilizar/instanciar una entidad del Repositorio Central dentro de un diagrama' })
  async instantiateModelElement(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('elementId', ParseUUIDPipe) elementId: string,
    @Body() dto: InstantiateModelElementDto,
    @CurrentUser() user: User,
  ) {
    await this.checkProjectAccess(projectId, user.id, true);
    const result = await this.modelRepositoryService.instantiateInDiagram(
      projectId,
      elementId,
      dto.diagramId,
    );
    this.collaborationGateway?.notifyDocumentChanged(result.diagramId);
    return result;
  }

  // ==================== 2. CONSISTENCIA, COMPLETITUD Y MOTOR DE REGLAS ====================

  @Post('consistency/check')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Ejecutar verificación de consistencia, completitud y reglas personalizadas del proyecto' })
  async checkConsistency(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUser() user: User,
  ) {
    await this.checkProjectAccess(projectId, user.id, false);
    return this.consistencyCheckerService.checkProjectConsistency(projectId);
  }

  @Get('rules')
  @ApiOperation({ summary: 'Obtener configuración del motor de reglas y verificación automática del proyecto' })
  async getRules(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUser() user: User,
  ) {
    await this.checkProjectAccess(projectId, user.id, false);
    return this.consistencyCheckerService.getRuleConfig(projectId);
  }

  @Put('rules')
  @ApiOperation({ summary: 'Actualizar configuración del motor de reglas personalizadas y toggle de verificación' })
  async updateRules(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Body() dto: UpdateRuleConfigDto,
    @CurrentUser() user: User,
  ) {
    await this.checkProjectAccess(projectId, user.id, true);
    return this.consistencyCheckerService.updateRuleConfig(projectId, dto);
  }

  // ==================== 3. GESTIÓN DE CONFIGURACIÓN / LÍNEAS BASE ====================

  @Get('baselines')
  @ApiOperation({ summary: 'Listar líneas base (baselines) registradas del proyecto' })
  async listBaselines(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUser() user: User,
  ) {
    await this.checkProjectAccess(projectId, user.id, false);
    return this.baselineService.listBaselines(projectId);
  }

  @Post('baselines')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Crear una nueva línea base (snapshot completo de todos los diagramas del proyecto)' })
  async createBaseline(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Body() dto: CreateBaselineDto,
    @CurrentUser() user: User,
  ) {
    await this.checkProjectAccess(projectId, user.id, true);
    return this.baselineService.createBaseline(projectId, user.id, dto);
  }

  @Get('baselines/:baselineId/diff')
  @ApiOperation({ summary: 'Comparar una línea base contra el estado actual o contra otra línea base' })
  async diffBaseline(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('baselineId', ParseUUIDPipe) baselineId: string,
    @Query('compareToId') compareToId: string | undefined,
    @CurrentUser() user: User,
  ) {
    await this.checkProjectAccess(projectId, user.id, false);
    return this.baselineService.diffBaseline(projectId, baselineId, compareToId);
  }

  @Post('baselines/:baselineId/restore')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Restaurar todos los diagramas del proyecto al estado guardado en una línea base' })
  async restoreBaseline(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('baselineId', ParseUUIDPipe) baselineId: string,
    @CurrentUser() user: User,
  ) {
    await this.checkProjectAccess(projectId, user.id, true);
    const result = await this.baselineService.restoreBaseline(projectId, baselineId, user.id);
    for (const diagramId of result.restoredDiagramIds) {
      this.collaborationGateway?.notifyDocumentChanged(diagramId);
    }
    for (const id of result.recreatedDiagramIds) this.collaborationGateway?.notifyProjectDiagramsChanged(projectId, 'created', id);
    for (const id of result.removedDiagramIds) this.collaborationGateway?.notifyProjectDiagramsChanged(projectId, 'deleted', id);
    return result;
  }

  @Post('baselines/:baselineId/approve')
  async approveBaseline(@Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('baselineId', ParseUUIDPipe) baselineId: string, @CurrentUser() user: User) {
    await this.checkProjectAccess(projectId, user.id, true);
    return this.baselineService.approveBaseline(projectId, baselineId, user.id);
  }

  @Delete('baselines/:baselineId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Eliminar una línea base del proyecto' })
  async deleteBaseline(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('baselineId', ParseUUIDPipe) baselineId: string,
    @CurrentUser() user: User,
  ) {
    await this.checkProjectAccess(projectId, user.id, true);
    await this.baselineService.deleteBaseline(projectId, baselineId);
  }

  // ==================== 4. INGENIERÍA INVERSA DETERMINISTA ====================

  @Post('reverse-engineer')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Parsear SQL DDL, TypeScript, Java o Python a Diagrama de Clases UML' })
  async reverseEngineer(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Body() dto: ReverseEngineerDto,
    @CurrentUser() user: User,
  ) {
    await this.checkProjectAccess(projectId, user.id, !!dto.createDiagram);
    const result = await this.reverseEngineeringService.reverseEngineer(projectId, user.id, dto);
    if (result.createdDiagram) {
      this.collaborationGateway?.notifyProjectDiagramsChanged(
        projectId,
        'created',
        result.createdDiagram.id,
      );
    }
    return result;
  }

  // ==================== 5. GENERACIÓN DE DOCUMENTACIÓN FORMAL (SRS/SDD — §12.4.2) ====================

  @Get('documentation')
  @ApiOperation({ summary: 'Generar documentación formal SRS/SDD del proyecto en Markdown y HTML imprimible' })
  async generateDocumentation(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUser() user: User,
  ) {
    await this.checkProjectAccess(projectId, user.id, false);
    return this.documentationGeneratorService.generateProjectDocumentation(projectId);
  }

  // ==================== 6. GENERADOR DE CASOS DE PRUEBA (§12.3.4) ====================

  @Get('test-cases')
  @ApiOperation({ summary: 'Generar casos de prueba de requisitos y diseño + reporte ASCII para plan de pruebas' })
  async generateTestCases(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUser() user: User,
  ) {
    await this.checkProjectAccess(projectId, user.id, false);
    return this.testCaseGeneratorService.generateTestCases(projectId);
  }

  // ==================== 7. GESTIÓN DE PROYECTOS (§12.4.3) ====================

  @Get('pm/summary')
  @ApiOperation({ summary: 'Obtener resumen de gestión de proyectos (tareas, métricas y revisiones técnicas)' })
  async getProjectManagementSummary(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUser() user: User,
  ) {
    await this.checkProjectAccess(projectId, user.id, false);
    return this.projectManagementService.getProjectManagementSummary(projectId);
  }

  @Post('pm/tasks')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Crear una tarea planificada en el proyecto' })
  async createTask(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Body() dto: CreateProjectTaskDto,
    @CurrentUser() user: User,
  ) {
    await this.checkProjectAccess(projectId, user.id, true);
    return this.projectManagementService.createTask(projectId, dto);
  }

  @Put('pm/tasks/:taskId')
  @ApiOperation({ summary: 'Actualizar estado, fechas o estimación de una tarea del proyecto' })
  async updateTask(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('taskId', ParseUUIDPipe) taskId: string,
    @Body() dto: UpdateProjectTaskDto,
    @CurrentUser() user: User,
  ) {
    await this.checkProjectAccess(projectId, user.id, true);
    return this.projectManagementService.updateTask(projectId, taskId, dto);
  }

  @Delete('pm/tasks/:taskId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Eliminar una tarea del proyecto' })
  async deleteTask(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('taskId', ParseUUIDPipe) taskId: string,
    @CurrentUser() user: User,
  ) {
    await this.checkProjectAccess(projectId, user.id, true);
    await this.projectManagementService.deleteTask(projectId, taskId);
  }

  @Post('pm/reviews')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Registrar un acta de revisión técnica del diseño' })
  async createReview(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Body() dto: CreateProjectReviewDto,
    @CurrentUser() user: User,
  ) {
    await this.checkProjectAccess(projectId, user.id, true);
    return this.projectManagementService.createReview(projectId, dto);
  }

  @Delete('pm/reviews/:reviewId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Eliminar un acta de revisión técnica' })
  async deleteReview(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @Param('reviewId', ParseUUIDPipe) reviewId: string,
    @CurrentUser() user: User,
  ) {
    await this.checkProjectAccess(projectId, user.id, true);
    await this.projectManagementService.deleteReview(projectId, reviewId);
  }

  // ==================== 8. PROTOTIPADO UI INTERACTIVO (§12.3.1) ====================

  @Put('prototype')
  async editPrototype(@Param('projectId', ParseUUIDPipe) projectId: string, @CurrentUser() user: User,
    @Body() edit: PrototypeEditDto) {
    await this.checkProjectAccess(projectId, user.id, true);
    return this.prototypeGeneratorService.saveEdit(projectId, edit);
  }

  @Get('prototype')
  @ApiOperation({ summary: 'Generar especificación interactiva de pantallas y flujo UI desde el Diccionario de Datos' })
  async generatePrototype(
    @Param('projectId', ParseUUIDPipe) projectId: string,
    @CurrentUser() user: User,
  ) {
    await this.checkProjectAccess(projectId, user.id, false);
    return this.prototypeGeneratorService.generatePrototypeSpec(projectId);
  }
}
