import { validateDiagramNotation } from './diagram-notation';
import { DiagramProposalReceipt } from '../entities/diagram-proposal-receipt.entity';
import {
  Injectable,
  ConflictException,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
  Logger,
  Optional,
  Inject,
  forwardRef,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { DiagramRepository } from '../repositories/diagram.repository';
import { ProjectRepository } from '../../projects/repositories/project.repository';
import { ProjectMemberRepository } from '../../projects/repositories/project-member.repository';
import { ConsistencyCheckerService } from '../../case-engineering/services/consistency-checker.service';
import { ModelRepositoryService } from '../../case-engineering/services/model-repository.service';
import { Diagram, DiagramType } from '../entities/diagram.entity';
import { UmlNode } from '../entities/uml-node.entity';
import { UmlAttribute } from '../entities/uml-attribute.entity';
import { UmlMethod } from '../entities/uml-method.entity';
import { endMultiplicities, UmlConnection } from '../entities/uml-connection.entity';
import { CreateDiagramDto } from '../dtos/create-diagram.dto';
import { UpdateDiagramDto } from '../dtos/update-diagram.dto';
import { SaveDiagramAstDto, UmlConnectionDto, UmlNodeDto } from '../dtos/save-diagram-ast.dto';
import { DiagramResponseDto } from '../dtos/diagram-response.dto';
import { ProjectRole } from '../../projects/entities/project-role.enum';

@Injectable()
export class DiagramService {
  private readonly logger = new Logger(DiagramService.name);
  private readonly lastPropagatedByDiagram = new Map<string, string[]>();

  consumeLastPropagatedDiagramIds(diagramId: string): string[] {
    const ids = this.lastPropagatedByDiagram.get(diagramId) || [];
    this.lastPropagatedByDiagram.delete(diagramId);
    return ids;
  }

  constructor(
    private readonly diagramRepository: DiagramRepository,
    private readonly projectRepository: ProjectRepository,
    private readonly projectMemberRepository: ProjectMemberRepository,
    private readonly dataSource: DataSource,
    @Optional()
    @Inject(forwardRef(() => ModelRepositoryService))
    private readonly modelRepositoryService?: ModelRepositoryService,
    @Optional() private readonly consistencyChecker?: ConsistencyCheckerService,
  ) {}

  /** Aplica la política de propietario, miembro y escritura usando solo metadatos de acceso. */
  private async checkProjectAccess(projectId: string, userId: string, requireWrite = false): Promise<void> {
    const project = await this.projectRepository.findAccessById(projectId);
    if (!project) {
      throw new NotFoundException('El proyecto asociado no existe');
    }

    const role = await this.projectMemberRepository.findRole(projectId, userId);
    const isOwnerOrCreator = role === ProjectRole.OWNER || project.createdBy === userId;
    const isEditor = role === ProjectRole.EDITOR;

    if (!role && !isOwnerOrCreator) {
      throw new ForbiddenException('No tienes acceso a este proyecto ni a sus diagramas');
    }

    if (requireWrite && !isOwnerOrCreator && !isEditor) {
      throw new ForbiddenException('Solo los editores y propietarios pueden modificar diagramas');
    }
  }

  /** Revalida acceso de lectura al proyecto sin materializar el AST del lienzo. */
  async authorizeRead(id: string, userId: string): Promise<void> {
    const diagram = await this.diagramRepository.findAccessById(id);
    if (!diagram?.projectId) throw new NotFoundException('Conversation requires a project diagram');
    await this.checkProjectAccess(diagram.projectId, userId);
  }

  async create(dto: CreateDiagramDto, userId: string): Promise<DiagramResponseDto> {
    await this.checkProjectAccess(dto.projectId, userId, true);

    const diagramEntity = this.diagramRepository.create({
      projectId: dto.projectId,
      name: dto.name.trim(),
      type: dto.type || DiagramType.CLASS,
      version: dto.version || '1.0.0',
      defaultLineStyle: dto.defaultLineStyle || 'segment',
    });

    const saved = await this.diagramRepository.save(diagramEntity);
    const fullDiagram = await this.diagramRepository.findById(saved.id);
    return DiagramResponseDto.fromEntity(fullDiagram!);
  }

  async findAllByProjectId(projectId: string, userId: string): Promise<DiagramResponseDto[]> {
    await this.checkProjectAccess(projectId, userId, false);
    const diagrams = await this.diagramRepository.findAllByProjectId(projectId);
    return diagrams.map((d) => DiagramResponseDto.fromEntity(d));
  }

  async findOne(id: string, userId: string): Promise<DiagramResponseDto> {
    const diagram = await this.diagramRepository.findById(id);
    if (!diagram) {
      throw new NotFoundException('Diagrama no encontrado');
    }

    if (diagram.projectId) {
      await this.checkProjectAccess(diagram.projectId, userId, false);
    }

    return DiagramResponseDto.fromEntity(diagram);
  }

  async update(id: string, dto: UpdateDiagramDto, userId: string): Promise<DiagramResponseDto> {
    const diagram = await this.diagramRepository.findById(id);
    if (!diagram) {
      throw new NotFoundException('Diagrama no encontrado');
    }

    if (diagram.projectId) {
      await this.checkProjectAccess(diagram.projectId, userId, true);
    }

    await this.diagramRepository.update(id, {
      ...(dto.name && { name: dto.name.trim() }),
      ...(dto.version && { version: dto.version }),
      ...(dto.defaultLineStyle && { defaultLineStyle: dto.defaultLineStyle }),
    });

    const updated = await this.diagramRepository.findById(id);
    return DiagramResponseDto.fromEntity(updated!);
  }

  /** Guarda el AST; las propuestas requieren revisión vigente y recibo atómico de aplicación. */
  async saveAst(id: string, astDto: SaveDiagramAstDto, userId?: string, proposal?: { expectedRevision: string; proposalId: string }): Promise<DiagramResponseDto> {
    const diagram = await this.diagramRepository.findById(id);
    if (!diagram) {
      throw new NotFoundException('Diagrama no encontrado');
    }

    if (diagram.projectId && userId) {
      await this.checkProjectAccess(diagram.projectId, userId, true);
    }

    await this.dataSource.transaction(manager => this.persistAst(manager, diagram, astDto, userId, proposal));

    if (diagram.projectId && this.modelRepositoryService) {
      try {
        const propagatedIds = await this.modelRepositoryService.reconcileDiagramViews(
          diagram.projectId,
          id,
        );
        if (propagatedIds.length > 0) {
          this.lastPropagatedByDiagram.set(id, propagatedIds);
        }
      } catch (err) {
        this.logger.warn(
          `[DiagramService.saveAst] Reconciliación OMS omitida: ${(err as Error).message}`,
        );
      }
    }

    const updatedDiagram = await this.diagramRepository.findById(id);
    const response = DiagramResponseDto.fromEntity(updatedDiagram!);
    if (diagram.projectId && this.consistencyChecker &&
        (await this.consistencyChecker.getRuleConfig(diagram.projectId)).autoCheckEnabled) {
      response.consistency = await this.consistencyChecker.checkProjectConsistency(diagram.projectId);
    }
    return response;
  }

  /** Escribe el grafo usando la transacción del guardado o de una importación completa. */
  async persistAst(manager: EntityManager, diagram: Diagram, astDto: SaveDiagramAstDto, userId?: string, proposal?: { expectedRevision: string; proposalId: string }): Promise<void> {
    const id = diagram.id;

      // Bloquear concurrent saves sobre este diagrama para evitar condiciones de carrera (PK duplicada)
      try {
        await manager.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`diagram_${id}`]);
      } catch (_) {}

      if (proposal) {
        const receipt = await manager.findOneBy(DiagramProposalReceipt, { proposalId: proposal.proposalId });
        if (receipt) {
          if (receipt.diagramId !== id) throw new ConflictException('Proposal belongs to another diagram');
          return;
        }
        const current = await manager.findOneBy(Diagram, { id });
        if (!current || current.updatedAt.toISOString() !== proposal.expectedRevision) {
          throw new ConflictException('Diagram has changed since this proposal was generated');
        }
        await manager.save(DiagramProposalReceipt, {
          proposalId: proposal.proposalId, diagramId: id, userId, appliedAt: new Date(),
        });
      }

      validateDiagramNotation(astDto.type ?? diagram.type, astDto);

      // 1. Limpiar conexiones y nodos existentes del diagrama
      await manager.delete(UmlConnection, { diagramId: id });

      const existingNodes = await manager.find(UmlNode, { where: { diagramId: id } });
      const previousModelElementByNodeId = new Map(
        existingNodes.filter((n) => n.modelElementId).map((n) => [n.id, n.modelElementId!]),
      );
      const nodeIds = existingNodes.map((n) => n.id);

      if (nodeIds.length > 0) {
        await manager
          .createQueryBuilder()
          .delete()
          .from(UmlAttribute)
          .where('node_id IN (:...nodeIds)', { nodeIds })
          .execute();

        await manager
          .createQueryBuilder()
          .delete()
          .from(UmlMethod)
          .where('node_id IN (:...nodeIds)', { nodeIds })
          .execute();

        await manager.delete(UmlNode, { diagramId: id });
      }

      // 2. Insertar nodos nuevos con atributos y métodos
      // Deduplicar defensivamente por ID para evitar violación de clave primaria (PK_0fe4b36033a47eef39dc4ddb473)
      const seenNodeIds = new Set<string>();
      const dedupedNodeDtos: typeof astDto.nodes = [];
      for (const nodeDto of astDto.nodes || []) {
        if (!nodeDto || !nodeDto.id) continue;
        if (!seenNodeIds.has(nodeDto.id)) {
          seenNodeIds.add(nodeDto.id);
          dedupedNodeDtos.push(nodeDto);
        } else {
          this.logger.warn(`[DiagramService.saveAst] Nodo con ID duplicado omitido en diagrama ${id}: ${nodeDto.id} (${nodeDto.name})`);
        }
      }

      // Verificar colisiones con nodos de OTROS diagramas en la base de datos
      const incomingNodeIds = dedupedNodeDtos.map((n) => n.id);
      const idRemap = new Map<string, string>();
      if (incomingNodeIds.length > 0) {
        try {
          const existingMatches = await manager.find(UmlNode, {
            where: incomingNodeIds.map((nodeId) => ({ id: nodeId })),
          });
          const foreignCollisions = (existingMatches || []).filter((fn) => fn.diagramId !== id);
          for (const collision of foreignCollisions) {
            const newUniqueId = `${collision.id}_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 6)}`;
            idRemap.set(collision.id, newUniqueId);
            this.logger.warn(`[DiagramService.saveAst] ID colisionaba con otro diagrama. Reasignado: ${collision.id} -> ${newUniqueId}`);
          }
        } catch (_) {}
      }

      const isSequence = (astDto.type || diagram.type) === DiagramType.SEQUENCE;
      const isCommunication = (astDto.type || diagram.type) === DiagramType.COMMUNICATION;
      for (const nodeDto of dedupedNodeDtos) {
        const effectiveId = idRemap.get(nodeDto.id) || nodeDto.id;
        const normalizedStereotype = this.normalizeNodeStereotype(
          diagram.type,
          nodeDto.nodeType,
          nodeDto.stereotype,
        );
        const node = manager.create(UmlNode, {
          id: effectiveId,
          diagramId: id,
          modelElementId:
            nodeDto.modelElementId || previousModelElementByNodeId.get(effectiveId) || null,
          name: nodeDto.name !== undefined && nodeDto.name !== null ? nodeDto.name : (nodeDto.isAnchor ? '' : 'ClassName'),
          positionX: nodeDto.positionX,
          positionY: nodeDto.positionY,
          width: nodeDto.width !== undefined ? nodeDto.width : (nodeDto.isAnchor ? 0 : 220),
          height: nodeDto.nodeType === 'lifeline'
            ? ((isSequence || isCommunication) && nodeDto.height && nodeDto.height > 0 ? nodeDto.height : 60)
            : nodeDto.height || null,
          color: nodeDto.color || null,
          isAnchor: nodeDto.isAnchor || false,
          properties: nodeDto.properties ?? undefined,
          extensionPoints: nodeDto.extensionPoints ?? undefined,
          assocMainConnId: nodeDto.assocMainConnId || null,
          nodeType: nodeDto.nodeType || 'class',
          stereotype: normalizedStereotype,
          activations: nodeDto.activations || [],
        });
        await manager.save(node);

        const diagramTypeStr = String(diagram.type);
        const isConceptualDiagram = diagramTypeStr === 'conceptual';
        const isEntityRelationshipDiagram = diagramTypeStr === 'entity_relationship';
        // PUDS: una clase de análisis «control» solo declara operaciones, nunca atributos.
        const isAnalysisControl =
          diagramTypeStr === 'class_analysis' && normalizedStereotype === 'control';
        if (!isAnalysisControl && nodeDto.attributes && nodeDto.attributes.length > 0) {
          const attributes = nodeDto.attributes.map((attr, index) =>
            manager.create(UmlAttribute, {
              nodeId: node.id,
              name: attr.name,
              type: isConceptualDiagram ? attr.type || 'String' : attr.type,
              orderIndex: attr.orderIndex !== undefined ? attr.orderIndex : index,
              nullable:
                isConceptualDiagram
                  ? true
                  : attr.nullable !== undefined
                  ? attr.nullable
                  : attr.isNullable !== undefined
                  ? attr.isNullable
                  : true,
              isPk: isConceptualDiagram ? false : !!attr.isPk,
              isFk: isConceptualDiagram ? false : !!attr.isFk,
              unique:
                isConceptualDiagram
                  ? false
                  : attr.unique !== undefined
                  ? attr.unique
                  : attr.isUnique !== undefined
                  ? attr.isUnique
                  : false,
              length: attr.length !== undefined ? attr.length : 255,
              defaultValue:
                isConceptualDiagram
                  ? null
                  : attr.defaultValue !== undefined
                  ? attr.defaultValue
                  : attr.default !== undefined
                  ? attr.default
                  : null,
            }),
          );
          await manager.save(attributes);
        }

        // En diagramas conceptuales y Entidad-Relación (DER) no existen métodos OOP.
        if (!isConceptualDiagram && !isEntityRelationshipDiagram && nodeDto.methods && nodeDto.methods.length > 0) {
          const methods = nodeDto.methods.map((method, index) =>
            manager.create(UmlMethod, {
              nodeId: node.id,
              name: method.name,
              parameters: method.parameters || '',
              returnType: method.returnType,
              orderIndex: method.orderIndex !== undefined ? method.orderIndex : index,
            }),
          );
          await manager.save(methods);
        }
      }

      // 3. Insertar conexiones nuevas (deduplicadas y con IDs de nodos remapeados si hubo colisión)
      if (astDto.connections && astDto.connections.length > 0) {
        const seenConnIds = new Set<string>();
        const dedupedConnDtos: typeof astDto.connections = [];
        for (const connDto of astDto.connections) {
          if (!connDto || !connDto.id) continue;
          if (!seenConnIds.has(connDto.id)) {
            seenConnIds.add(connDto.id);
            dedupedConnDtos.push(connDto);
          }
        }

        // Verificar colisiones con conexiones de OTROS diagramas en la base de datos
        const incomingConnIds = dedupedConnDtos.map((c) => c.id);
        const connIdRemap = new Map<string, string>();
        if (incomingConnIds.length > 0) {
          try {
            const existingConnMatches = await manager.find(UmlConnection, {
              where: incomingConnIds.map((cId) => ({ id: cId })),
            });
            const foreignConnCollisions = (existingConnMatches || []).filter((fc) => fc.diagramId !== id);
            for (const collision of foreignConnCollisions) {
              const newUniqueId = `${collision.id}_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 6)}`;
              connIdRemap.set(collision.id, newUniqueId);
              this.logger.warn(`[DiagramService.saveAst] Conn ID colisionaba con otro diagrama. Reasignado: ${collision.id} -> ${newUniqueId}`);
            }
          } catch (_) {}
        }

        const connectionDtos = isSequence
          ? this.normalizeSequenceMessages(dedupedConnDtos, dedupedNodeDtos)
          : dedupedConnDtos;

        const pointsByTarget = new Map(dedupedNodeDtos.map(node => [
          node.id, new Set((node.extensionPoints || []).map(point => point.id)),
        ]));
        const connections = connectionDtos.map((connDto) => {
          if (connDto.extensionLocationIds?.some(point =>
            connDto.type !== 'extend' || !pointsByTarget.get(connDto.targetNodeId)?.has(point))) {
            throw new BadRequestException('Punto de extensión ajeno al caso de uso destino');
          }
          const effectiveConnId = connIdRemap.get(connDto.id) || connDto.id;
          let sNodeId = connDto.sourceNodeId;
          let tNodeId = connDto.targetNodeId;
          let sId = connDto.sourceId;
          let tId = connDto.targetId;

          if (idRemap.has(sNodeId)) {
            const newS = idRemap.get(sNodeId)!;
            sId = sId.replace(sNodeId, newS);
            sNodeId = newS;
          }
          if (idRemap.has(tNodeId)) {
            const newT = idRemap.get(tNodeId)!;
            tId = tId.replace(tNodeId, newT);
            tNodeId = newT;
          }

          return manager.create(UmlConnection, {
            id: effectiveConnId,
            diagramId: id,
            sourceNodeId: sNodeId,
            targetNodeId: tNodeId,
            sourceId: sId,
            targetId: tId,
            type: connDto.type,
            lineStyle: connDto.lineStyle || 'segment',
            name: connDto.name || null,
            timing: ['timing_message', 'general_ordering'].includes(connDto.type) ? connDto.timing : undefined,
            sourceQualifiers: connDto.sourceQualifiers ?? undefined,
            targetQualifiers: connDto.targetQualifiers ?? undefined,
            extensionLocationIds: connDto.extensionLocationIds ?? undefined,
            sourceNavigability: connDto.sourceNavigability ?? null,
            targetNavigability: connDto.targetNavigability ?? null,
            generalizationSet: connDto.type === 'generalization' ? (connDto.generalizationSet ?? null) : null,
            waypoints: connDto.waypoints?.length ? connDto.waypoints.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })) : null,
            labelOffset:
              connDto.labelOffset &&
              Number.isFinite(connDto.labelOffset.x) &&
              Number.isFinite(connDto.labelOffset.y)
                ? { x: Math.round(connDto.labelOffset.x), y: Math.round(connDto.labelOffset.y) }
                : null,
            ...endMultiplicities(connDto),
            assocAnchorNodeId: connDto.assocAnchorNodeId || null,
            messages: connDto.messages || [],
          });
        });
        await manager.save(connections);
      }

      // 4. Actualizar fecha de modificación y estilo de línea por defecto
      await manager.update(Diagram, id, {
        ...(astDto.type && { type: astDto.type }),
        ...(astDto.defaultLineStyle && { defaultLineStyle: astDto.defaultLineStyle }),
        updatedAt: new Date(),
      });
  }

  /** Comprueba permiso de escritura antes de procesar un archivo de importación. */
  async assertProjectWriteAccess(projectId: string, userId: string): Promise<void> {
    await this.checkProjectAccess(projectId, userId, true);
  }

  /** Crea copias independientes y guarda todo el lote en una única transacción. */
  async importDiagrams(projectId: string, userId: string, documents: { name: string; ast: SaveDiagramAstDto }[]): Promise<{ id: string; name: string }[]> {
    await this.checkProjectAccess(projectId, userId, true);
    return this.dataSource.transaction(async manager => {
      const result: { id: string; name: string }[] = [];
      for (const document of documents) {
        const id = randomUUID();
        const ast = structuredClone(document.ast);
        // Una nueva copia requiere identidades propias: el sufijo conserva la identidad de XMI/QEA.
        const scoped = (value: string) => `${id}:${value}`;
        for (const node of ast.nodes) {
          node.id = scoped(node.id);
          if (node.assocMainConnId) node.assocMainConnId = scoped(node.assocMainConnId);
        }
        for (const connection of ast.connections) {
          connection.id = scoped(connection.id);
          connection.sourceId = scoped(connection.sourceId);
          connection.targetId = scoped(connection.targetId);
          connection.sourceNodeId = scoped(connection.sourceNodeId);
          connection.targetNodeId = scoped(connection.targetNodeId);
          if (connection.assocAnchorNodeId) connection.assocAnchorNodeId = scoped(connection.assocAnchorNodeId);
        }
        const diagram = await manager.save(manager.create(Diagram, { id, projectId, name: document.name, type: ast.type, defaultLineStyle: ast.defaultLineStyle, version: '1.0.0' }));
        await this.persistAst(manager, diagram, ast, userId);
        result.push({ id, name: document.name });
      }
      return result;
    });
  }

  private normalizeSequenceMessages(connections: UmlConnectionDto[], nodes: UmlNodeDto[]): UmlConnectionDto[] {
    const nodeMap = new Map(nodes.map((node) => [node.id, node]));
    const ordered = connections.map((conn, index) => {
      const slotMatch = conn.sourceId?.match(/_slot_(\d+)$/) || conn.targetId?.match(/_slot_(\d+)$/);
      const savedOrder = conn.messages?.[0]?.orderIndex;
      const slot = slotMatch ? Number(slotMatch[1])
        : Number.isSafeInteger(savedOrder) && savedOrder! >= 0 ? savedOrder! : index;
      return { conn, index, slot };
    });
    // Los slots son la posición cronológica del lienzo; el índice del mensaje es global, no por conexión.
    ordered.sort((a, b) => a.slot - b.slot || a.index - b.index);

    let group = 0;
    let child = 0;
    const normalized = new Map<string, UmlConnectionDto>();
    ordered.forEach(({ conn }, orderIndex) => {
      if (nodeMap.get(conn.sourceNodeId)?.nodeType === 'actor' || group === 0) {
        group++;
        child = 0;
      } else {
        child++;
      }
      const explicitSequence = conn.messages?.[0]?.sequenceNumber?.trim();
      // La etiqueta importada puede ser plana o jerárquica; no determina la cronología.
      const sequenceNumber = explicitSequence && /^\d+(\.\d+)*$/.test(explicitSequence)
        ? explicitSequence
        : child === 0 ? `${group}` : `${group}.${child}`;
      const firstMessage = conn.messages?.[0] || {
        id: `msg_${conn.id}`,
        sequenceNumber,
        functionName: conn.name && !/^\d+(\.\d+)*$/.test(conn.name.trim()) ? conn.name : 'msj',
        isReturn: conn.type === 'reply',
        type: conn.type === 'reply' ? 'reply' : conn.type === 'async' ? 'async' : conn.type === 'create' ? 'create' : 'sync',
        direction: 'forward',
      };
      normalized.set(conn.id, {
        ...conn,
        name: conn.name && /^\d+(\.\d+)*$/.test(conn.name.trim()) ? sequenceNumber : conn.name,
        messages: [{ ...firstMessage, sequenceNumber, orderIndex }, ...(conn.messages?.slice(1) || [])],
      });
    });
    return connections.map((conn) => normalized.get(conn.id)!);
  }

  public normalizeNodeStereotype(
    diagramType?: string | null,
    nodeType?: string | null,
    rawStereotype?: string | null,
  ): string | null {
    const nt = (nodeType || '').toLowerCase().trim();
    const dt = (diagramType || '').toLowerCase().trim();

    // 1. Nodos {actor, use_case, lifeline, note, combined_fragment} no permiten estereotipo
    if (
      nt === 'actor' ||
      nt === 'use_case' ||
      nt === 'lifeline' ||
      nt === 'note' ||
      nt === 'combined_fragment'
    ) {
      return null;
    }

    // 2. Diagramas de comunicación: boundary -> 'boundary', control -> 'control', entity -> 'entity', otros null
    if (dt === 'communication' || dt === 'collaboration') {
      if (nt === 'boundary' || nt === 'ui') return 'boundary';
      if (nt === 'control') return 'control';
      if (nt === 'entity') return 'entity';
      return null;
    }

    // 3. Diagramas de análisis de clase: solo estereotipos PUDS/UML 2.5.1 {boundary, control, entity}
    if (dt === 'class_analysis') {
      const s = (rawStereotype || '').toLowerCase().trim();
      if (s === 'ui' || s === 'boundary' || s === 'boundary.' || nt === 'boundary' || nt === 'ui') return 'boundary';
      if (s === 'controller.' || s === 'controller' || s === 'control' || nt === 'control') return 'control';
      if (s === 'entity.' || s === 'entity' || nt === 'entity') return 'entity';
      return null;
    }

    // 4. Diagramas de clase / lógicos / conceptuales / ER: no permitir estereotipo a las clases base
    if (dt === 'class' || dt === 'logical' || dt === 'conceptual' || dt === 'entity_relationship') {
      if (nt === 'class') {
        return null;
      }
    }

    let clean = rawStereotype && rawStereotype.trim() ? rawStereotype.trim() : null;
    if (clean && clean.toLowerCase() === 'class') {
      clean = null;
    }
    return clean;
  }

  async remove(id: string, userId: string): Promise<{ success: boolean; message: string; projectId?: string }> {
    const diagram = await this.diagramRepository.findById(id);
    if (!diagram) {
      throw new NotFoundException('Diagrama no encontrado');
    }

    if (diagram.projectId) {
      await this.checkProjectAccess(diagram.projectId, userId, true);
    }

    await this.diagramRepository.delete(id);
    return { success: true, message: 'Diagrama eliminado exitosamente', projectId: diagram.projectId };
  }
}
