import { Injectable, NotFoundException, ForbiddenException, ConflictException, Optional } from '@nestjs/common';
import { XmiExporterService, DiagramAstData } from './xmi-exporter.service';
import { XmiParserService } from './xmi-parser.service';
import { DiagramRepository } from '../../diagrams/repositories/diagram.repository';
import { DiagramService } from '../../diagrams/services/diagram.service';
import { ProjectRepository } from '../../projects/repositories/project.repository';
import { ProjectMemberRepository } from '../../projects/repositories/project-member.repository';
import { ProjectRole } from '../../projects/entities/project-role.enum';
import { CollaborationGateway } from '../../projects/gateways/collaboration.gateway';
import { YjsSyncService } from '../../projects/services/yjs-sync.service';
import {
  ImportXmiDto,
} from '../dtos/xmi-interop.dto';
import { UmlNodeType } from '../../diagrams/entities/uml-node-type.enum';
import { UmlStereotype } from '../../diagrams/entities/uml-stereotype.enum';

@Injectable()
export class XmiInteropService {
  constructor(
    private readonly exporterService: XmiExporterService,
    private readonly parserService: XmiParserService,
    private readonly diagramRepo: DiagramRepository,
    private readonly diagramService: DiagramService,
    private readonly projectRepo: ProjectRepository,
    private readonly projectMemberRepo: ProjectMemberRepository,
    @Optional() private readonly collaborationGateway?: CollaborationGateway,
    @Optional() private readonly yjsSyncService?: YjsSyncService,
  ) {}

  /**
   * Valida si el diagrama está siendo editado concurrentemente por 2 o más usuarios.
   * Si es así, bloquea operaciones críticas de exportación/importación para evitar estados inconsistentes.
   */
  async assertNoConcurrentEditing(diagramId: string, operation: 'export' | 'import'): Promise<void> {
    let activeUserCount = 0;

    if (this.collaborationGateway) {
      activeUserCount = this.collaborationGateway.getActiveUserCount(diagramId);
    }

    if (activeUserCount < 2 && this.yjsSyncService) {
      const session = await this.yjsSyncService.getActiveSessionByDiagram(diagramId);
      if (session && session.participants) {
        const connectedParticipants = session.participants.filter((p) => p.isConnected);
        const uniqueUserIds = new Set(connectedParticipants.map((p) => p.userId));
        activeUserCount = Math.max(activeUserCount, uniqueUserIds.size);
      }
    }

    if (activeUserCount >= 2) {
      const opText = operation === 'export' ? 'la exportación' : 'la importación';
      throw new ConflictException(
        `No se permite ${opText} del diagrama mientras existen 2 o más usuarios editándolo simultáneamente.`,
      );
    }
  }

  /**
   * Exporta un diagrama existente en la base de datos a formato XMI 2.1 estándar de Enterprise Architect.
   */
  async exportDiagramToXmi(diagramId: string, userId: string): Promise<{ filename: string; xmiContent: string }> {
    await this.assertNoConcurrentEditing(diagramId, 'export');

    const diagram = await this.diagramRepo.findById(diagramId);
    if (!diagram) {
      throw new NotFoundException(`Diagrama con ID ${diagramId} no encontrado.`);
    }

    if (diagram.projectId) {
      await this.validateProjectAccess(diagram.projectId, userId);
    }

    const astData: DiagramAstData = {
      name: diagram.name,
      diagramType: diagram.type,
      defaultLineStyle: diagram.defaultLineStyle || 'segment',
      nodes: (diagram.nodes || []).map(n => ({
        id: n.id,
        name: n.name,
        nodeType: n.nodeType,
        stereotype: n.stereotype,
        color: n.color,
        position: { x: Number(n.positionX), y: Number(n.positionY) },
        width: n.width || (n.nodeType === 'actor' ? 65 : 220),
        height: n.height || (n.nodeType === 'actor' ? 95 : 120),
        attributes: (n.attributes || []).map((a, idx) => ({
          name: a.name,
          type: a.type,
          visibility: 'private',
          isPk: (a.name.toLowerCase().endsWith('id') || a.name.toLowerCase() === 'id'),
          isNullable: false,
        })),
        methods: (n.methods || []).map((m, idx) => ({
          name: m.name,
          returnType: m.returnType || 'void',
          parameters: m.parameters || '',
          visibility: 'public',
        })),
        isAnchor: n.isAnchor,
        assocMainConnId: n.assocMainConnId || undefined,
      })),
      connections: (diagram.connections || []).map(c => ({
        id: c.id,
        sourceNodeId: c.sourceNodeId,
        targetNodeId: c.targetNodeId,
        sourceId: c.sourceId,
        targetId: c.targetId,
        type: c.type,
        name: c.name || undefined,
        sourceMultiplicity: c.sourceMultiplicity || '',
        targetMultiplicity: c.targetMultiplicity || '',
        lineStyle: c.lineStyle,
        assocAnchorNodeId: c.assocAnchorNodeId || undefined,
      })),
    };

    const xmiContent = this.exporterService.exportToXmi(astData);
    const filename = `${diagram.name.toLowerCase().replace(/[^a-z0-9_-]/g, '_')}_ea.xmi`;

    return { filename, xmiContent };
  }

  /**
   * Parsea un archivo XMI 2.1 e inserta/actualiza el diagrama en BD si se solicitó.
   */
  async importXmi(dto: ImportXmiDto, userId: string): Promise<DiagramAstData & { diagramId?: string }> {
    const ast = this.parserService.parseXmi(dto.xmiContent);

    // Si se solicitó actualizar un diagrama existente
    if (dto.diagramId) {
      await this.assertNoConcurrentEditing(dto.diagramId, 'import');

      const diagram = await this.diagramRepo.findById(dto.diagramId);
      if (!diagram) {
        throw new NotFoundException(`Diagrama ${dto.diagramId} no encontrado para importar.`);
      }
      if (diagram.projectId) {
        await this.validateProjectAccess(diagram.projectId, userId, [ProjectRole.OWNER, ProjectRole.EDITOR]);
      }

      if (dto.diagramName || ast.name) {
        await this.diagramRepo.update(dto.diagramId, { name: dto.diagramName || ast.name });
      }

      await this.diagramService.saveAst(dto.diagramId, {
        defaultLineStyle: ast.defaultLineStyle || 'segment',
        type: (ast.diagramType as any) || undefined,
        nodes: ast.nodes.map(n => ({
          id: n.id,
          name: n.name,
          nodeType: (n.nodeType as UmlNodeType) || UmlNodeType.CLASS,
          stereotype: (n.stereotype as UmlStereotype) || null,
          color: n.color || (n.nodeType === 'actor' ? '#FEF2DD' : null),
          positionX: Number(n.position?.x ?? 50),
          positionY: Number(n.position?.y ?? 50),
          width: n.width || (n.nodeType === 'actor' ? 65 : 220),
          height: n.height || (n.nodeType === 'actor' ? 95 : 120),
          attributes: (n.attributes || []).map((a, i) => ({
            name: a.name,
            type: a.type,
            orderIndex: i,
          })),
          methods: (n.methods || []).map((m, i) => ({
            name: m.name,
            parameters: m.parameters || '',
            returnType: m.returnType || 'void',
            orderIndex: i,
          })),
          isAnchor: n.isAnchor || false,
          assocMainConnId: n.assocMainConnId || null,
        })),
        connections: ast.connections.map(c => ({
          id: c.id,
          sourceNodeId: c.sourceNodeId,
          targetNodeId: c.targetNodeId,
          sourceId: c.sourceId || `${c.sourceNodeId}_right`,
          targetId: c.targetId || `${c.targetNodeId}_left`,
          type: c.type,
          name: c.name || null,
          sourceMultiplicity: c.sourceMultiplicity || '',
          targetMultiplicity: c.targetMultiplicity || '',
          lineStyle: c.lineStyle || 'segment',
          assocAnchorNodeId: c.assocAnchorNodeId || null,
        })),
      });

      return { ...ast, diagramId: dto.diagramId };
    }

    // Si se solicitó crear un nuevo diagrama en un proyecto
    if (dto.projectId) {
      await this.validateProjectAccess(dto.projectId, userId, [ProjectRole.OWNER, ProjectRole.EDITOR]);

      const createdEntity = this.diagramRepo.create({
        projectId: dto.projectId,
        name: dto.diagramName || ast.name || 'Diagrama Importado XMI',
        type: (ast.diagramType as any) || undefined,
        defaultLineStyle: ast.defaultLineStyle || 'segment',
        version: '1.0.0',
      });
      const created = await this.diagramRepo.save(createdEntity);

      await this.diagramService.saveAst(created.id, {
        defaultLineStyle: ast.defaultLineStyle || 'segment',
        type: (ast.diagramType as any) || undefined,
        nodes: ast.nodes.map(n => ({
          id: n.id,
          name: n.name,
          nodeType: (n.nodeType as UmlNodeType) || UmlNodeType.CLASS,
          stereotype: (n.stereotype as UmlStereotype) || null,
          color: n.color || (n.nodeType === 'actor' ? '#FEF2DD' : null),
          positionX: Number(n.position?.x ?? 50),
          positionY: Number(n.position?.y ?? 50),
          width: n.width || (n.nodeType === 'actor' ? 65 : 220),
          height: n.height || (n.nodeType === 'actor' ? 95 : 120),
          attributes: (n.attributes || []).map((a, i) => ({
            name: a.name,
            type: a.type,
            orderIndex: i,
          })),
          methods: (n.methods || []).map((m, i) => ({
            name: m.name,
            parameters: m.parameters || '',
            returnType: m.returnType || 'void',
            orderIndex: i,
          })),
          isAnchor: n.isAnchor || false,
          assocMainConnId: n.assocMainConnId || null,
        })),
        connections: ast.connections.map(c => ({
          id: c.id,
          sourceNodeId: c.sourceNodeId,
          targetNodeId: c.targetNodeId,
          sourceId: c.sourceId || `${c.sourceNodeId}_right`,
          targetId: c.targetId || `${c.targetNodeId}_left`,
          type: c.type,
          name: c.name || null,
          sourceMultiplicity: c.sourceMultiplicity || '',
          targetMultiplicity: c.targetMultiplicity || '',
          lineStyle: c.lineStyle || 'segment',
          assocAnchorNodeId: c.assocAnchorNodeId || null,
        })),
      });

      return { ...ast, diagramId: created.id };
    }

    return ast;
  }



  private async validateProjectAccess(
    projectId: string,
    userId: string,
    allowedRoles: ProjectRole[] = [ProjectRole.OWNER, ProjectRole.EDITOR, ProjectRole.VIEWER],
  ): Promise<void> {
    const member = await this.projectMemberRepo.findByProjectIdAndUserId(projectId, userId);
    if (!member) {
      throw new ForbiddenException('No tienes acceso a este proyecto.');
    }
    if (!allowedRoles.includes(member.role)) {
      throw new ForbiddenException('No tienes los permisos requeridos para esta acción.');
    }
  }
}
