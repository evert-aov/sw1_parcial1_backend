import { UmlNode } from '../../diagrams/entities/uml-node.entity';
import { UmlConnection } from '../../diagrams/entities/uml-connection.entity';
import { isDeepStrictEqual } from 'node:util';
import { ProjectModelElement } from '../entities/project-model-element.entity';
import { ProjectRuleConfig } from '../entities/project-rule-config.entity';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { Diagram, DiagramType } from '../../diagrams/entities/diagram.entity';
import { DiagramRepository } from '../../diagrams/repositories/diagram.repository';
import { DiagramService } from '../../diagrams/services/diagram.service';
import { DiagramResponseDto } from '../../diagrams/dtos/diagram-response.dto';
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
  approvedBy: string | null;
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
  modifiedConnections?: number;
  removedConnections: number;
}

export interface BaselineDiffReport {
  baselineId: string;
  baselineTag: string;
  repositoryChanged?: boolean;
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
      approvedBy: entity.approvedBy,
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
    return this.baselineRepo.manager.transaction('SERIALIZABLE', async manager => {
      const diagrams = await manager.find(Diagram, {
        where: { projectId }, relations: { nodes: { attributes: true, methods: true }, connections: true },
      });
      const elements = await manager.findBy(ProjectModelElement, { projectId });
      const rules = await manager.findOneBy(ProjectRuleConfig, { projectId });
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
        repositoryJson: JSON.stringify({ elements, rules }),
      });

      const saved = await manager.save(entity);
      return this.toSummary(saved);
    });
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

    let targetRepository: string | null = null;
    if (compareToId) {
      const other = await this.baselineRepo.findOne({
        where: { id: compareToId, projectId },
      });
      if (!other) {
        throw new NotFoundException('Línea base de comparación no encontrada');
      }
      targetRepository = other.repositoryJson;
      targetSnapshots = JSON.parse(other.snapshotJson || '[]');
      comparedAgainst = `${other.tag} — ${other.name}`;
    } else {
      if (baseline.repositoryJson) {
        const manager = this.baselineRepo.manager;
        const elements = await manager.findBy(ProjectModelElement, { projectId });
        const rules = await manager.findOneBy(ProjectRuleConfig, { projectId });
        targetRepository = JSON.stringify({ elements, rules });
      }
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
            !isDeepStrictEqual(JSON.parse(JSON.stringify(bn)), JSON.parse(JSON.stringify(tn)))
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

        const baseEdges = new Map(b.connections.map(edge => [edge.id, edge]));
        const modifiedConnections = t.connections.filter(edge => baseEdges.has(edge.id) &&
          !isDeepStrictEqual(JSON.parse(JSON.stringify(edge)), baseEdges.get(edge.id))).length;
        const changed = modifiedConnections > 0 || b.version !== t.version ||
          b.type !== t.type || b.defaultLineStyle !== t.defaultLineStyle ||
          addedNodes.length > 0 ||
          removedNodes.length > 0 ||
          modifiedNodes.length > 0 ||
          addedConnections > 0 ||
          removedConnections > 0 ||
          b.name !== t.name;

        if (changed) modifiedDiagrams++;
        totalNodeChanges += addedNodes.length + removedNodes.length + modifiedNodes.length;
        totalConnectionChanges += addedConnections + modifiedConnections + removedConnections;

        diagramsDiff.push({
          diagramId: t.id,
          diagramName: t.name,
          diagramType: t.type,
          status: changed ? 'modified' : 'unchanged',
          addedNodes,
          removedNodes,
          modifiedNodes,
          addedConnections,
          modifiedConnections,
          removedConnections,
        });
      }
    }

    return {
      baselineId: baseline.id,
      baselineTag: baseline.tag,
      repositoryChanged: baseline.repositoryJson && targetRepository
        ? !isDeepStrictEqual(this.repositoryState(baseline.repositoryJson), this.repositoryState(targetRepository))
        : undefined,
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

  private repositoryState(raw: string) {
    const { elements, rules } = JSON.parse(raw, (key, value) =>
      key === 'createdAt' || key === 'updatedAt' ? undefined : value) as {
      elements: ProjectModelElement[]; rules: ProjectRuleConfig | null;
    };
    return { elements: elements.sort((a, b) => a.id.localeCompare(b.id)), rules };
  }

  async restoreBaseline(
    projectId: string,
    baselineId: string,
    userId: string,
  ): Promise<{ restoredDiagramIds: string[]; recreatedCount: number; removedDiagramIds: string[]; recreatedDiagramIds: string[] }> {
    const baseline = await this.baselineRepo.findOne({
      where: { id: baselineId, projectId },
    });
    if (!baseline) {
      throw new NotFoundException('Línea base no encontrada');
    }

    const snapshots: BaselineDiagramSnapshot[] = JSON.parse(baseline.snapshotJson || '[]');
    await this.diagramService.assertProjectWriteAccess(projectId, userId);
    return this.baselineRepo.manager.transaction('SERIALIZABLE', async manager => {
      const existing = await manager.findBy(Diagram, { projectId });
      const snapshotIds = new Set(snapshots.map(diagram => diagram.id));
      const removedDiagramIds = existing.filter(diagram => !snapshotIds.has(diagram.id)).map(diagram => diagram.id);
      if (removedDiagramIds.length) await manager.delete(Diagram, { id: In(removedDiagramIds), projectId });
      if (baseline.repositoryJson) {
        const repository = JSON.parse(baseline.repositoryJson) as {
          elements: ProjectModelElement[]; rules: ProjectRuleConfig | null;
        };
        await manager.delete(ProjectModelElement, { projectId });
        await manager.delete(ProjectRuleConfig, { projectId });
        if (repository.elements.length) await manager.insert(ProjectModelElement, repository.elements);
        if (repository.rules) await manager.insert(ProjectRuleConfig, repository.rules);
      }
      // Liberar los IDs del proyecto antes de reconstruir el conjunto completo de vistas.
      const existingIds = existing.map(diagram => diagram.id);
      if (existingIds.length) {
        await manager.delete(UmlConnection, { diagramId: In(existingIds) });
        await manager.delete(UmlNode, { diagramId: In(existingIds) });
      }
      for (const snap of snapshots) {
        const nodeIds = snap.nodes.map(node => node.id);
        const edgeIds = snap.connections.map(edge => edge.id);
        if ((nodeIds.length && await manager.existsBy(UmlNode, { id: In(nodeIds) })) ||
            (edgeIds.length && await manager.existsBy(UmlConnection, { id: In(edgeIds) }))) {
          throw new ConflictException('Un identificador de la línea base pertenece a otro proyecto');
        }
      }
      const recreatedDiagramIds: string[] = [];
      for (const snap of snapshots) {
        const metadata = { name: snap.name, type: snap.type as DiagramType, version: snap.version,
          defaultLineStyle: snap.defaultLineStyle, yjsBinaryState: null };
        if (existing.some(diagram => diagram.id === snap.id)) {
          await manager.update(Diagram, { id: snap.id, projectId }, metadata);
        } else {
          await manager.insert(Diagram, { id: snap.id, projectId, ...metadata });
          recreatedDiagramIds.push(snap.id);
        }
        const diagram = manager.create(Diagram, { id: snap.id, projectId, ...metadata });
        await this.diagramService.persistAst(manager, diagram, {
          nodes: snap.nodes, connections: snap.connections, defaultLineStyle: snap.defaultLineStyle,
        }, userId);
      }
      return { restoredDiagramIds: Array.from(snapshotIds), recreatedCount: recreatedDiagramIds.length, removedDiagramIds, recreatedDiagramIds };
    });
  }

  async approveBaseline(projectId: string, id: string, userId: string): Promise<BaselineSummary> {
    await this.baselineRepo.createQueryBuilder().update().set({ approvedBy: userId })
      .where({ projectId, id }).andWhere('approved_by IS NULL').execute();
    const baseline = await this.baselineRepo.findOneBy({ projectId, id });
    if (!baseline) throw new NotFoundException('Línea base no encontrada');
    return this.toSummary(baseline);
  }

  async deleteBaseline(projectId: string, baselineId: string): Promise<void> {
    const res = await this.baselineRepo.createQueryBuilder().delete()
      .where({ id: baselineId, projectId }).andWhere('approved_by IS NULL').execute();
    if (!res.affected) {
      if (await this.baselineRepo.existsBy({ id: baselineId, projectId })) {
        throw new ConflictException('Una línea base aprobada se conserva para auditoría');
      }
      throw new NotFoundException('Línea base no encontrada');
    }
  }
}
