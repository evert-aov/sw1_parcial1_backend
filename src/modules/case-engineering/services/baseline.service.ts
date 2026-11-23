import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DiagramType } from '../../diagrams/entities/diagram.entity';
import { UmlNodeType } from '../../diagrams/entities/uml-node-type.enum';
import { DiagramRepository } from '../../diagrams/repositories/diagram.repository';
import { DiagramService } from '../../diagrams/services/diagram.service';
import { DiagramResponseDto } from '../../diagrams/dtos/diagram-response.dto';
import { SaveDiagramAstDto } from '../../diagrams/dtos/save-diagram-ast.dto';
import { ProjectBaseline } from '../entities/project-baseline.entity';
import { CreateBaselineDto } from '../dtos/case-engineering.dto';

export interface BaselineDiagramSnapshot {
  id: string;
  name: string;
  type: string;
  version: string;
  defaultLineStyle: string;
  nodes: DiagramResponseDto['nodes'];
  connections: DiagramResponseDto['connections'];
}

export interface BaselineSummary {
  id: string;
  projectId: string;
  tag: string;
  name: string;
  description: string | null;
  createdBy: string;
  diagramCount: number;
  nodeCount: number;
  connectionCount: number;
  createdAt: string;
}

export interface BaselineDiffDiagram {
  diagramId: string;
  diagramName: string;
  diagramType: string;
  status: 'added' | 'removed' | 'modified' | 'unchanged';
  addedNodes: string[];
  removedNodes: string[];
  modifiedNodes: string[];
  addedConnections: number;
  removedConnections: number;
}

export interface BaselineDiffReport {
  baselineId: string;
  baselineTag: string;
  comparedAgainst: string;
  summary: {
    addedDiagrams: number;
    removedDiagrams: number;
    modifiedDiagrams: number;
    totalNodeChanges: number;
    totalConnectionChanges: number;
  };
  diagrams: BaselineDiffDiagram[];
}

@Injectable()
export class BaselineService {
  constructor(
    @InjectRepository(ProjectBaseline)
    private readonly baselineRepo: Repository<ProjectBaseline>,
    private readonly diagramRepository: DiagramRepository,
    private readonly diagramService: DiagramService,
  ) {}

  private toSummary(entity: ProjectBaseline): BaselineSummary {
    return {
      id: entity.id,
      projectId: entity.projectId,
      tag: entity.tag,
      name: entity.name,
      description: entity.description,
      createdBy: entity.createdBy,
      diagramCount: entity.diagramCount,
      nodeCount: entity.nodeCount,
      connectionCount: entity.connectionCount,
      createdAt:
        entity.createdAt instanceof Date
          ? entity.createdAt.toISOString()
          : String(entity.createdAt),
    };
  }

  async listBaselines(projectId: string): Promise<BaselineSummary[]> {
    const items = await this.baselineRepo.find({
      where: { projectId },
      order: { createdAt: 'DESC' },
    });
    return items.map((item) => this.toSummary(item));
  }

  async createBaseline(
    projectId: string,
    userId: string,
    dto: CreateBaselineDto,
  ): Promise<BaselineSummary> {
    const diagrams = await this.diagramRepository.findAllByProjectId(projectId);
    const snapshots: BaselineDiagramSnapshot[] = diagrams.map((d) => {
      const serialized = DiagramResponseDto.fromEntity(d);
      return {
        id: serialized.id,
        name: serialized.name,
        type: String(serialized.type),
        version: serialized.version,
        defaultLineStyle: serialized.defaultLineStyle || 'segment',
        nodes: serialized.nodes || [],
        connections: serialized.connections || [],
      };
    });

    const nodeCount = snapshots.reduce((sum, d) => sum + d.nodes.length, 0);
    const connectionCount = snapshots.reduce((sum, d) => sum + d.connections.length, 0);

    const entity = this.baselineRepo.create({
      projectId,
      tag: dto.tag.trim(),
      name: dto.name.trim(),
      description: dto.description?.trim() || null,
      createdBy: userId,
      diagramCount: snapshots.length,
      nodeCount,
      connectionCount,
      snapshotJson: JSON.stringify(snapshots),
    });

    const saved = await this.baselineRepo.save(entity);
    return this.toSummary(saved);
  }

  async diffBaseline(
    projectId: string,
    baselineId: string,
    compareToId?: string,
  ): Promise<BaselineDiffReport> {
    const baseline = await this.baselineRepo.findOne({
      where: { id: baselineId, projectId },
    });
    if (!baseline) {
      throw new NotFoundException('Línea base no encontrada');
    }

    const baseSnapshots: BaselineDiagramSnapshot[] = JSON.parse(baseline.snapshotJson || '[]');
    let targetSnapshots: BaselineDiagramSnapshot[];
    let comparedAgainst = 'Estado actual del proyecto';

    if (compareToId) {
      const other = await this.baselineRepo.findOne({
        where: { id: compareToId, projectId },
      });
      if (!other) {
        throw new NotFoundException('Línea base de comparación no encontrada');
      }
      targetSnapshots = JSON.parse(other.snapshotJson || '[]');
      comparedAgainst = `${other.tag} — ${other.name}`;
    } else {
      const current = await this.diagramRepository.findAllByProjectId(projectId);
      targetSnapshots = current.map((d) => {
        const s = DiagramResponseDto.fromEntity(d);
        return {
          id: s.id,
          name: s.name,
          type: String(s.type),
          version: s.version,
          defaultLineStyle: s.defaultLineStyle || 'segment',
          nodes: s.nodes || [],
          connections: s.connections || [],
        };
      });
    }

    const baseById = new Map(baseSnapshots.map((d) => [d.id, d]));
    const targetById = new Map(targetSnapshots.map((d) => [d.id, d]));
    const allIds = new Set([...baseById.keys(), ...targetById.keys()]);

    const diagramsDiff: BaselineDiffDiagram[] = [];
    let addedDiagrams = 0;
    let removedDiagrams = 0;
    let modifiedDiagrams = 0;
    let totalNodeChanges = 0;
    let totalConnectionChanges = 0;

    for (const id of allIds) {
      const b = baseById.get(id);
      const t = targetById.get(id);

      if (!b && t) {
        addedDiagrams++;
        totalNodeChanges += t.nodes.length;
        totalConnectionChanges += t.connections.length;
        diagramsDiff.push({
          diagramId: t.id,
          diagramName: t.name,
          diagramType: t.type,
          status: 'added',
          addedNodes: t.nodes.map((n) => n.name),
          removedNodes: [],
          modifiedNodes: [],
          addedConnections: t.connections.length,
          removedConnections: 0,
        });
        continue;
      }

      if (b && !t) {
        removedDiagrams++;
        totalNodeChanges += b.nodes.length;
        totalConnectionChanges += b.connections.length;
        diagramsDiff.push({
          diagramId: b.id,
          diagramName: b.name,
          diagramType: b.type,
          status: 'removed',
          addedNodes: [],
          removedNodes: b.nodes.map((n) => n.name),
          modifiedNodes: [],
          addedConnections: 0,
          removedConnections: b.connections.length,
        });
        continue;
      }

      if (b && t) {
        const bNodes = new Map(b.nodes.map((n) => [n.id, n]));
        const tNodes = new Map(t.nodes.map((n) => [n.id, n]));
        const addedNodes: string[] = [];
        const removedNodes: string[] = [];
        const modifiedNodes: string[] = [];

        for (const [nid, tn] of tNodes) {
          const bn = bNodes.get(nid);
          if (!bn) {
            addedNodes.push(tn.name);
          } else if (
            bn.name !== tn.name ||
            (bn.attributes?.length || 0) !== (tn.attributes?.length || 0) ||
            (bn.methods?.length || 0) !== (tn.methods?.length || 0) ||
            bn.color !== tn.color ||
            bn.stereotype !== tn.stereotype
          ) {
            modifiedNodes.push(tn.name);
          }
        }
        for (const [nid, bn] of bNodes) {
          if (!tNodes.has(nid)) {
            removedNodes.push(bn.name);
          }
        }

        const bConnIds = new Set(b.connections.map((c) => c.id));
        const tConnIds = new Set(t.connections.map((c) => c.id));
        let addedConnections = 0;
        let removedConnections = 0;
        for (const cid of tConnIds) if (!bConnIds.has(cid)) addedConnections++;
        for (const cid of bConnIds) if (!tConnIds.has(cid)) removedConnections++;

        const changed =
          addedNodes.length > 0 ||
          removedNodes.length > 0 ||
          modifiedNodes.length > 0 ||
          addedConnections > 0 ||
          removedConnections > 0 ||
          b.name !== t.name;

        if (changed) modifiedDiagrams++;
        totalNodeChanges += addedNodes.length + removedNodes.length + modifiedNodes.length;
        totalConnectionChanges += addedConnections + removedConnections;

        diagramsDiff.push({
          diagramId: t.id,
          diagramName: t.name,
          diagramType: t.type,
          status: changed ? 'modified' : 'unchanged',
          addedNodes,
          removedNodes,
          modifiedNodes,
          addedConnections,
          removedConnections,
        });
      }
    }

    return {
      baselineId: baseline.id,
      baselineTag: baseline.tag,
      comparedAgainst,
      summary: {
        addedDiagrams,
        removedDiagrams,
        modifiedDiagrams,
        totalNodeChanges,
        totalConnectionChanges,
      },
      diagrams: diagramsDiff,
    };
  }

  async restoreBaseline(
    projectId: string,
    baselineId: string,
    userId: string,
  ): Promise<{ restoredDiagramIds: string[]; recreatedCount: number }> {
    const baseline = await this.baselineRepo.findOne({
      where: { id: baselineId, projectId },
    });
    if (!baseline) {
      throw new NotFoundException('Línea base no encontrada');
    }

    const snapshots: BaselineDiagramSnapshot[] = JSON.parse(baseline.snapshotJson || '[]');
    const existingDiagrams = await this.diagramRepository.findAllByProjectId(projectId);
    const existingIds = new Set(existingDiagrams.map((d) => d.id));

    const restoredDiagramIds: string[] = [];
    let recreatedCount = 0;

    for (const snap of snapshots) {
      let targetDiagramId = snap.id;
      if (!existingIds.has(snap.id)) {
        const created = await this.diagramService.create(
          {
            projectId,
            name: snap.name,
            type: (snap.type as DiagramType) || DiagramType.CLASS,
            version: snap.version,
            defaultLineStyle: snap.defaultLineStyle || 'segment',
          },
          userId,
        );
        targetDiagramId = created.id;
        recreatedCount++;
      }

      const astDto: SaveDiagramAstDto = {
        defaultLineStyle: snap.defaultLineStyle || 'segment',
        nodes: (snap.nodes || []).map((n) => ({
          id: n.id,
          name: n.name,
          positionX: n.positionX ?? 100,
          positionY: n.positionY ?? 100,
          width: n.width || 220,
          height: n.height ?? undefined,
          color: n.color ?? undefined,
          isAnchor: !!n.isAnchor,
          assocMainConnId: n.assocMainConnId ?? undefined,
          nodeType: (n.nodeType as UmlNodeType) || UmlNodeType.CLASS,
          stereotype: n.stereotype ?? undefined,
          activations: n.activations || [],
          properties: n.properties ?? undefined,
          extensionPoints: n.extensionPoints ?? undefined,
          attributes: (n.attributes || []).map((a, idx) => ({
            name: a.name,
            type: a.type,
            orderIndex: a.orderIndex ?? idx,
            nullable: a.nullable !== false,
            unique: !!a.unique,
            length: a.length ?? 255,
            defaultValue: a.defaultValue ?? null,
          })),
          methods: (n.methods || []).map((m, idx) => ({
            name: m.name,
            returnType: m.returnType,
            parameters: m.parameters || '',
            orderIndex: m.orderIndex ?? idx,
          })),
        })),
        connections: (snap.connections || []).map((c) => ({
          id: c.id,
          sourceNodeId: c.sourceNodeId,
          targetNodeId: c.targetNodeId,
          sourceId: c.sourceId || c.sourceNodeId,
          targetId: c.targetId || c.targetNodeId,
          type: c.type,
          lineStyle: c.lineStyle || 'segment',
          name: c.name ?? undefined,
          sourceMultiplicity: c.sourceMultiplicity ?? undefined,
          targetMultiplicity: c.targetMultiplicity ?? undefined,
          assocAnchorNodeId: c.assocAnchorNodeId ?? undefined,
          messages: c.messages || [],
          timing: c.timing ?? undefined,
          sourceQualifiers: c.sourceQualifiers ?? undefined,
          targetQualifiers: c.targetQualifiers ?? undefined,
          extensionLocationIds: c.extensionLocationIds ?? undefined,
        })),
      };

      await this.diagramService.saveAst(targetDiagramId, astDto, userId);
      restoredDiagramIds.push(targetDiagramId);
    }

    return { restoredDiagramIds, recreatedCount };
  }

  async deleteBaseline(projectId: string, baselineId: string): Promise<void> {
    const res = await this.baselineRepo.delete({ id: baselineId, projectId });
    if (!res.affected) {
      throw new NotFoundException('Línea base no encontrada');
    }
  }
}
