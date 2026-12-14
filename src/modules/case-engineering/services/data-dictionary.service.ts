import { Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Diagram } from '../../diagrams/entities/diagram.entity';
import { UmlNode } from '../../diagrams/entities/uml-node.entity';
import { DiagramRepository } from '../../diagrams/repositories/diagram.repository';
import {
  ModelElementAttributeDef,
  ModelElementMethodDef,
  ProjectModelElement,
} from '../entities/project-model-element.entity';
import { ModelRepositoryService } from './model-repository.service';

export interface DictionaryReference {
  sourceFile?: string;
  sourceLine?: string;
  diagramId: string;
  diagramName: string;
  diagramType: string;
  nodeId: string;
  nodeType: string;
  stereotype: string | null;
}

export interface DictionaryAttributeSummary {
  name: string;
  type: string;
  visibility: string;
  isPrimaryKey: boolean;
  isForeignKey?: boolean;
  nullable?: boolean;
  unique?: boolean;
}

export interface DictionaryMethodSummary {
  name: string;
  returnType: string;
  visibility: string;
  parameters: string;
}

export interface DataDictionaryEntry {
  elementId: string | null;
  key: string;
  name: string;
  primaryNodeType: string;
  stereotype: string | null;
  stereotypes: string[];
  description: string | null;
  references: DictionaryReference[];
  diagramCount: number;
  attributes: DictionaryAttributeSummary[];
  methods: DictionaryMethodSummary[];
  incomingConnections: number;
  outgoingConnections: number;
}

export interface DictionaryQueryFilter {
  q?: string;
  nodeType?: string;
  stereotype?: string;
  diagramId?: string;
  minRefs?: number;
}

export interface ImpactAnalysisResult {
  elementId: string | null;
  entityName: string;
  riskLevel: 'low' | 'medium' | 'high';
  totalOccurrences: number;
  affectedDiagrams: {
    diagramId: string;
    diagramName: string;
    diagramType: string;
    nodeIds: string[];
  }[];
  coupledEntities: {
    entityName: string;
    connectionId: string;
    name: string;
    relationType: string;
    direction: 'incoming' | 'outgoing';
    diagramId: string;
    diagramName: string;
  }[];
  affectedConnectionsCount: number;
}

/**
 * Extrae el nombre lógico canónico de un nodo (por ejemplo, "u: User" en secuencia → "User").
 */
export function extractCanonicalEntityName(rawName: string | null | undefined): string {
  const trimmed = (rawName || '').trim();
  if (!trimmed) return '';
  if (trimmed.includes(':')) {
    const parts = trimmed.split(':');
    const right = parts[parts.length - 1].trim();
    if (right) return right;
  }
  return trimmed;
}

@Injectable()
export class DataDictionaryService {
  constructor(
    private readonly diagramRepository: DiagramRepository,
    @InjectRepository(UmlNode)
    private readonly nodeRepo: Repository<UmlNode>,
    @InjectRepository(Diagram)
    private readonly diagramRepo: Repository<Diagram>,
    @Optional()
    private readonly modelRepositoryService?: ModelRepositoryService,
  ) {}

  /**
   * Construye el Diccionario de Datos central del proyecto respaldado por `ProjectModelElement`
   * (Repositorio Central único) y sus vistas vinculadas en todos los diagramas (§12.2, §12.4.6).
   */
  async getProjectDictionary(
    projectId: string,
    filter: DictionaryQueryFilter = {},
  ): Promise<{
    totalEntries: number;
    totalDiagrams: number;
    entries: DataDictionaryEntry[];
  }> {
    let modelElements: ProjectModelElement[] = [];
    if (this.modelRepositoryService) {
      modelElements = await this.modelRepositoryService.ensureProjectRepositorySynced(projectId);
    }

    const diagrams = await this.diagramRepository.findAllByProjectId(projectId);
    const entriesMap = new Map<string, DataDictionaryEntry>();
    const byElementId = new Map<string, DataDictionaryEntry>();

    // 1. Sembrar desde el Repositorio Central (incluye entidades aunque tengan 0 vistas activas)
    for (const el of modelElements) {
      let attrs: ModelElementAttributeDef[] = [];
      let methods: ModelElementMethodDef[] = [];
      try {
        attrs = JSON.parse(el.attributesJson || '[]');
      } catch {
        attrs = [];
      }
      try {
        methods = JSON.parse(el.methodsJson || '[]');
      } catch {
        methods = [];
      }

      const entry: DataDictionaryEntry = {
        elementId: el.id,
        key: el.canonicalKey,
        name: el.name,
        primaryNodeType: el.nodeType || 'class',
        stereotype: el.stereotype ?? null,
        stereotypes: el.stereotype ? [el.stereotype] : [],
        description: el.description ?? null,
        references: [],
        diagramCount: 0,
        attributes: attrs.map((a) => ({
          name: a.name,
          type: a.type,
          visibility: '-',
          isPrimaryKey: !!a.isPk,
          isForeignKey: !!a.isFk,
          nullable: a.nullable !== false,
          unique: !!a.unique,
        })),
        methods: methods.map((m) => ({
          name: m.name,
          returnType: m.returnType,
          visibility: '+',
          parameters: m.parameters || '',
        })),
        incomingConnections: 0,
        outgoingConnections: 0,
      };
      entriesMap.set(el.canonicalKey, entry);
      byElementId.set(el.id, entry);
    }

    // 2. Vincular todas las vistas (UmlNode) y conexiones de cada diagrama
    for (const diagram of diagrams) {
      const nodes = (diagram.nodes || []).filter((n) => !n.isAnchor && n.nodeType !== 'note');
      const conns = diagram.connections || [];

      for (const node of nodes) {
        const canonical = extractCanonicalEntityName(node.name);
        if (!canonical) continue;
        const key = canonical.toLowerCase();

        let entry =
          (node.modelElementId ? byElementId.get(node.modelElementId) : undefined) ||
          entriesMap.get(key);

        if (!entry) {
          entry = {
            elementId: node.modelElementId ?? null,
            key,
            name: canonical,
            primaryNodeType: String(node.nodeType || 'class'),
            stereotype: node.stereotype ? String(node.stereotype) : null,
            stereotypes: [],
            description: null,
            references: [],
            diagramCount: 0,
            attributes: [],
            methods: [],
            incomingConnections: 0,
            outgoingConnections: 0,
          };
          entriesMap.set(key, entry);
        }

        if (node.nodeType === 'class' && entry.primaryNodeType !== 'class') {
          entry.primaryNodeType = 'class';
          entry.name = canonical;
        }

        if (node.stereotype && !entry.stereotypes.includes(String(node.stereotype))) {
          entry.stereotypes.push(String(node.stereotype));
        }

        entry.references.push({
          sourceFile: node.properties?.sourceFile,
          sourceLine: node.properties?.sourceLine,
          diagramId: diagram.id,
          diagramName: diagram.name,
          diagramType: String(diagram.type),
          nodeId: node.id,
          nodeType: String(node.nodeType || 'class'),
          stereotype: node.stereotype ? String(node.stereotype) : null,
        });

        for (const attr of node.attributes || []) {
          if (!entry.attributes.some((a) => a.name.toLowerCase() === attr.name.toLowerCase())) {
            entry.attributes.push({
              name: attr.name,
              type: attr.type,
              visibility: '-',
              isPrimaryKey: !!attr.isPk,
              isForeignKey: !!attr.isFk,
              nullable: attr.nullable !== false,
              unique: !!attr.unique,
            });
          }
        }

        for (const method of node.methods || []) {
          if (!entry.methods.some((m) => m.name.toLowerCase() === method.name.toLowerCase())) {
            entry.methods.push({
              name: method.name,
              returnType: method.returnType,
              visibility: '+',
              parameters: method.parameters || '',
            });
          }
        }

        entry.outgoingConnections += conns.filter((c) => c.sourceNodeId === node.id).length;
        entry.incomingConnections += conns.filter((c) => c.targetNodeId === node.id).length;
      }
    }

    let entries = Array.from(entriesMap.values()).map((e) => ({
      ...e,
      diagramCount: new Set(e.references.map((r) => r.diagramId)).size,
    }));

    // 3. Aplicar lenguaje de consulta estructurado (§12.4.6): ej. "refs>=2 attrs>0 type:class stereotype:entity user"
    const rawQ = (filter.q || '').trim();
    if (rawQ) {
      const tokens = rawQ.split(/\s+/).filter(Boolean);
      for (const token of tokens) {
        const lower = token.toLowerCase();
        const refsMatch = /^refs(>=|>|<=|<|=)(\d+)$/.exec(lower);
        if (refsMatch) {
          const val = parseInt(refsMatch[2], 10);
          entries = entries.filter((e) => this.compareNum(e.references.length, refsMatch[1], val));
          continue;
        }
        const attrsMatch = /^attrs(>=|>|<=|<|=)(\d+)$/.exec(lower);
        if (attrsMatch) {
          const val = parseInt(attrsMatch[2], 10);
          entries = entries.filter((e) => this.compareNum(e.attributes.length, attrsMatch[1], val));
          continue;
        }
        const typeMatch = /^type:(.+)$/.exec(lower);
        if (typeMatch) {
          entries = entries.filter(
            (e) =>
              e.primaryNodeType.toLowerCase() === typeMatch[1] ||
              e.references.some((r) => r.nodeType.toLowerCase() === typeMatch[1]),
          );
          continue;
        }
        const stereoMatch = /^stereotype:(.+)$/.exec(lower);
        if (stereoMatch) {
          entries = entries.filter((e) =>
            e.stereotypes.some((s) => s.toLowerCase().includes(stereoMatch[1])),
          );
          continue;
        }
        entries = entries.filter(
          (e) =>
            e.name.toLowerCase().includes(lower) ||
            (e.description || '').toLowerCase().includes(lower) ||
            e.stereotypes.some((s) => s.toLowerCase().includes(lower)) ||
            e.attributes.some(
              (a) => a.name.toLowerCase().includes(lower) || a.type.toLowerCase().includes(lower),
            ) ||
            e.methods.some((m) => m.name.toLowerCase().includes(lower)),
        );
      }
    }

    if (filter.nodeType) {
      const nt = filter.nodeType.toLowerCase();
      entries = entries.filter(
        (e) =>
          e.primaryNodeType.toLowerCase() === nt ||
          e.references.some((r) => r.nodeType.toLowerCase() === nt),
      );
    }

    if (filter.stereotype) {
      const st = filter.stereotype.toLowerCase();
      entries = entries.filter((e) => e.stereotypes.some((s) => s.toLowerCase().includes(st)));
    }

    if (filter.diagramId) {
      entries = entries.filter((e) => e.references.some((r) => r.diagramId === filter.diagramId));
    }

    if (filter.minRefs && filter.minRefs > 0) {
      entries = entries.filter((e) => e.references.length >= filter.minRefs!);
    }

    entries.sort((a, b) => b.diagramCount - a.diagramCount || a.name.localeCompare(b.name));

    return {
      totalEntries: entries.length,
      totalDiagrams: diagrams.length,
      entries,
    };
  }

  private compareNum(actual: number, op: string, target: number): boolean {
    if (op === '>=') return actual >= target;
    if (op === '>') return actual > target;
    if (op === '<=') return actual <= target;
    if (op === '<') return actual < target;
    return actual === target;
  }

  /**
   * Calcula el análisis de impacto de modificar o eliminar una entidad en el proyecto (§12.4.6).
   */
  async analyzeImpact(projectId: string, entityName: string): Promise<ImpactAnalysisResult> {
    const targetKey = extractCanonicalEntityName(entityName).toLowerCase();
    const diagrams = await this.diagramRepository.findAllByProjectId(projectId);

    const affectedDiagrams: ImpactAnalysisResult['affectedDiagrams'] = [];
    const coupledEntities: ImpactAnalysisResult['coupledEntities'] = [];
    let totalOccurrences = 0;
    let affectedConnectionsCount = 0;
    let resolvedElementId: string | null = null;

    for (const diagram of diagrams) {
      const nodeById = new Map((diagram.nodes || []).map((n) => [n.id, n]));
      const matchingNodes = (diagram.nodes || []).filter(
        (n) => !n.isAnchor && extractCanonicalEntityName(n.name).toLowerCase() === targetKey,
      );

      if (matchingNodes.length === 0) continue;
      if (!resolvedElementId) {
        resolvedElementId = matchingNodes.find((n) => n.modelElementId)?.modelElementId ?? null;
      }

      totalOccurrences += matchingNodes.length;
      const matchingIds = new Set(matchingNodes.map((n) => n.id));
      affectedDiagrams.push({
        diagramId: diagram.id,
        diagramName: diagram.name,
        diagramType: String(diagram.type),
        nodeIds: Array.from(matchingIds),
      });

      for (const conn of diagram.connections || []) {
        const isSource = matchingIds.has(conn.sourceNodeId);
        const isTarget = matchingIds.has(conn.targetNodeId);
        if (!isSource && !isTarget) continue;

        affectedConnectionsCount++;
        const otherNodeId = isSource ? conn.targetNodeId : conn.sourceNodeId;
        const otherNode = nodeById.get(otherNodeId);
        if (otherNode && !matchingIds.has(otherNode.id)) {
          coupledEntities.push({
            entityName: extractCanonicalEntityName(otherNode.name) || otherNode.name,
            connectionId: conn.id,
            name: conn.name || '',
            relationType: conn.type,
            direction: isSource ? 'outgoing' : 'incoming',
            diagramId: diagram.id,
            diagramName: diagram.name,
          });
        }
      }
    }

    const riskLevel: 'low' | 'medium' | 'high' =
      affectedDiagrams.length >= 3 || affectedConnectionsCount >= 5
        ? 'high'
        : affectedDiagrams.length >= 2 || affectedConnectionsCount >= 2
          ? 'medium'
          : 'low';

    return {
      elementId: resolvedElementId,
      entityName,
      riskLevel,
      totalOccurrences,
      affectedDiagrams,
      coupledEntities,
      affectedConnectionsCount,
    };
  }

  /**
   * Propaga el renombrado de una entidad en todos los diagramas del proyecto preservando prefijos de instancia.
   */
  async renameEntityAcrossProject(
    projectId: string,
    oldName: string,
    newName: string,
  ): Promise<{ updatedNodes: number; updatedDiagramIds: string[] }> {
    const targetKey = extractCanonicalEntityName(oldName).toLowerCase();
    const cleanNew = newName.trim();
    const diagrams = await this.diagramRepository.findAllByProjectId(projectId);

    let updatedNodes = 0;
    const updatedDiagramIds = new Set<string>();

    for (const diagram of diagrams) {
      for (const node of diagram.nodes || []) {
        if (node.isAnchor) continue;
        const canonical = extractCanonicalEntityName(node.name);
        if (canonical.toLowerCase() !== targetKey) continue;

        let nextName = cleanNew;
        if (node.name.includes(':')) {
          const idx = node.name.lastIndexOf(':');
          const prefix = node.name.slice(0, idx + 1);
          nextName = `${prefix} ${cleanNew}`.replace(/:\s+/, ': ');
        }

        await this.nodeRepo.update({ id: node.id, diagramId: diagram.id }, { name: nextName });
        updatedNodes++;
        updatedDiagramIds.add(diagram.id);
      }
    }

    for (const diagramId of updatedDiagramIds) {
      await this.diagramRepo.update({ id: diagramId }, { updatedAt: new Date() });
    }

    return {
      updatedNodes,
      updatedDiagramIds: Array.from(updatedDiagramIds),
    };
  }
}
