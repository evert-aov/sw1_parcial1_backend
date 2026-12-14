import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { Diagram, DiagramType } from '../../diagrams/entities/diagram.entity';
import { UmlNode } from '../../diagrams/entities/uml-node.entity';
import { UmlAttribute } from '../../diagrams/entities/uml-attribute.entity';
import { UmlMethod } from '../../diagrams/entities/uml-method.entity';
import { UmlConnection } from '../../diagrams/entities/uml-connection.entity';
import { DiagramRepository } from '../../diagrams/repositories/diagram.repository';
import {
  ModelElementAttributeDef,
  ModelElementMethodDef,
  ProjectModelElement,
} from '../entities/project-model-element.entity';
import { UpdateModelElementDto } from '../dtos/case-engineering.dto';

const NON_REPOSITORY_NODE_TYPES = new Set([
  'note',
  'boundary_box',
  'combined_fragment',
  'activity_initial',
  'activity_final',
  'activity_flow_final',
  'activity_decision',
  'activity_merge',
  'activity_fork',
  'activity_join',
  'state_initial',
  'state_final',
  'state_choice',
  'state_machine_frame',
  'timing_frame',
]);

export function extractCanonicalName(rawName: string | null | undefined): string {
  const trimmed = (rawName || '').trim();
  if (!trimmed) return '';
  if (trimmed.includes(':')) {
    const parts = trimmed.split(':');
    const right = parts[parts.length - 1].trim();
    if (right) return right;
  }
  return trimmed;
}

export function normalizeCanonicalKey(rawName: string | null | undefined): string {
  return extractCanonicalName(rawName).toLowerCase();
}

/**
 * Object Management System (OMS — §12.6): administra las entidades únicas del Repositorio Central
 * (`ProjectModelElement`) y sincroniza todas sus vistas (`UmlNode`) a través de los diagramas del proyecto.
 */
@Injectable()
export class ModelRepositoryService {
  constructor(
    @InjectRepository(ProjectModelElement)
    private readonly modelElementRepo: Repository<ProjectModelElement>,
    @InjectRepository(UmlNode)
    private readonly nodeRepo: Repository<UmlNode>,
    @InjectRepository(UmlAttribute)
    private readonly attrRepo: Repository<UmlAttribute>,
    @InjectRepository(UmlMethod)
    private readonly methodRepo: Repository<UmlMethod>,
    @InjectRepository(UmlConnection)
    private readonly connRepo: Repository<UmlConnection>,
    @InjectRepository(Diagram)
    private readonly diagramRepo: Repository<Diagram>,
    private readonly diagramRepository: DiagramRepository,
  ) {}

  private parseAttrs(raw: string | null | undefined): ModelElementAttributeDef[] {
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private parseMethods(raw: string | null | undefined): ModelElementMethodDef[] {
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private isRepositoryTrackable(node: Pick<UmlNode, 'isAnchor' | 'nodeType' | 'name'>): boolean {
    if (node.isAnchor) return false;
    if (NON_REPOSITORY_NODE_TYPES.has(String(node.nodeType || '').toLowerCase())) return false;
    return !!extractCanonicalName(node.name);
  }

  private mapNodeAttrs(attrs: UmlAttribute[] | undefined): ModelElementAttributeDef[] {
    return (attrs || [])
      .slice()
      .sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0))
      .map((a, idx) => ({
        name: a.name,
        type: a.type,
        nullable: a.nullable !== false,
        isPk: !!a.isPk,
        isFk: !!a.isFk,
        unique: !!a.unique,
        length: a.length ?? 255,
        defaultValue: a.defaultValue ?? null,
        orderIndex: a.orderIndex ?? idx,
      }));
  }

  private mapNodeMethods(methods: UmlMethod[] | undefined): ModelElementMethodDef[] {
    return (methods || [])
      .slice()
      .sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0))
      .map((m, idx) => ({
        name: m.name,
        parameters: m.parameters || '',
        returnType: m.returnType,
        orderIndex: m.orderIndex ?? idx,
      }));
  }

  /**
   * Los diagramas conceptuales y ER operan en niveles de abstracción propios (sin métodos OOP ni
   * estereotipos de análisis), por lo que no comparten sobrescritura con el repositorio OOP.
   */
  private isIsolatedRepositoryDiagram(type: DiagramType | string | undefined): boolean {
    return type === DiagramType.CONCEPTUAL || type === DiagramType.ENTITY_RELATIONSHIP;
  }

  private async unlinkNodesFromRepository(diagramId: string, nodes: UmlNode[] | undefined): Promise<void> {
    for (const node of nodes || []) {
      if (node.modelElementId) {
        await this.nodeRepo.update({ id: node.id, diagramId }, { modelElementId: null });
        node.modelElementId = null;
      }
    }
  }

  /**
   * Migra y unifica automáticamente los diagramas existentes del proyecto en `project_model_elements`,
   * vinculando cada `UmlNode` a su entidad canónica única mediante `modelElementId`.
   */
  async ensureProjectRepositorySynced(projectId: string): Promise<ProjectModelElement[]> {
    const [existingElements, diagrams] = await Promise.all([
      this.modelElementRepo.find({ where: { projectId } }),
      this.diagramRepository.findAllByProjectId(projectId),
    ]);

    const byId = new Map(existingElements.map((e) => [e.id, e]));
    const byKey = new Map(existingElements.map((e) => [e.canonicalKey, e]));

    for (const diagram of diagrams) {
      if (this.isIsolatedRepositoryDiagram(diagram.type)) {
        await this.unlinkNodesFromRepository(diagram.id, diagram.nodes);
        continue;
      }
      for (const node of diagram.nodes || []) {
        if (!this.isRepositoryTrackable(node)) continue;

        const canonicalName = extractCanonicalName(node.name);
        const key = canonicalName.toLowerCase();
        let element =
          (node.modelElementId ? byId.get(node.modelElementId) : undefined) || byKey.get(key);

        const nodeAttrs = this.mapNodeAttrs(node.attributes);
        const nodeMethods = this.mapNodeMethods(node.methods);

        if (!element) {
          element = this.modelElementRepo.create({
            projectId,
            canonicalKey: key,
            name: canonicalName,
            nodeType: String(node.nodeType || 'class'),
            stereotype: node.stereotype ? String(node.stereotype) : null,
            description: null,
            attributesJson: JSON.stringify(nodeAttrs),
            methodsJson: JSON.stringify(nodeMethods),
          });
          element = await this.modelElementRepo.save(element);
          byId.set(element.id, element);
          byKey.set(key, element);
        } else {
          // Enriquecer la definición canónica si esta vista tiene más atributos/métodos o es una clase
          let dirty = false;
          const curAttrs = this.parseAttrs(element.attributesJson);
          const curMethods = this.parseMethods(element.methodsJson);
          if (nodeAttrs.length > curAttrs.length) {
            element.attributesJson = JSON.stringify(nodeAttrs);
            dirty = true;
          }
          if (nodeMethods.length > curMethods.length) {
            element.methodsJson = JSON.stringify(nodeMethods);
            dirty = true;
          }
          if (node.nodeType === 'class' && element.nodeType !== 'class') {
            element.nodeType = 'class';
            dirty = true;
          }
          if (!element.stereotype && node.stereotype) {
            element.stereotype = String(node.stereotype);
            dirty = true;
          }
          if (dirty) {
            element = await this.modelElementRepo.save(element);
            byId.set(element.id, element);
          }
        }

        if (node.modelElementId !== element.id) {
          await this.nodeRepo.update({ id: node.id, diagramId: diagram.id }, { modelElementId: element.id });
          node.modelElementId = element.id;
        }
      }
    }

    return Array.from(byId.values());
  }

  /**
   * Reconcilia las vistas tras guardar un diagrama (`saveAst`):
   * actualiza las entidades del Repositorio Central y propaga cambios a las demás vistas vinculadas.
   */
  async reconcileDiagramViews(projectId: string, sourceDiagramId: string): Promise<string[]> {
    // Asegurar que los demás diagramas del proyecto ya estén enlazados al Repositorio Central
    // antes de propagar renombrados o ediciones de cualquier tipo de nodo (actor, use_case, class, etc.).
    await this.ensureProjectRepositorySynced(projectId);

    const diagram = await this.diagramRepository.findById(sourceDiagramId);
    if (!diagram) return [];
    if (this.isIsolatedRepositoryDiagram(diagram.type)) {
      await this.unlinkNodesFromRepository(diagram.id, diagram.nodes);
      return [];
    }

    const existingElements = await this.modelElementRepo.find({ where: { projectId } });
    const byId = new Map(existingElements.map((e) => [e.id, e]));
    const byKey = new Map(existingElements.map((e) => [e.canonicalKey, e]));
    const affectedDiagramIds = new Set<string>();

    const isClassLikeDiagram =
      diagram.type === DiagramType.CLASS ||
      diagram.type === DiagramType.CLASS_ANALYSIS;
    const canEditStereotype = diagram.type === DiagramType.CLASS_ANALYSIS;

    for (const node of diagram.nodes || []) {
      if (!this.isRepositoryTrackable(node)) continue;

      const canonicalName = extractCanonicalName(node.name);
      const key = canonicalName.toLowerCase();
      let element =
        (node.modelElementId ? byId.get(node.modelElementId) : undefined) || byKey.get(key);

      const nodeAttrs = this.mapNodeAttrs(node.attributes);
      const nodeMethods = this.mapNodeMethods(node.methods);

      if (!element) {
        element = this.modelElementRepo.create({
          projectId,
          canonicalKey: key,
          name: canonicalName,
          nodeType: String(node.nodeType || 'class'),
          stereotype: node.stereotype ? String(node.stereotype) : null,
          description: null,
          attributesJson: JSON.stringify(nodeAttrs),
          methodsJson: JSON.stringify(nodeMethods),
        });
        element = await this.modelElementRepo.save(element);
        byId.set(element.id, element);
        byKey.set(key, element);
        await this.nodeRepo.update({ id: node.id, diagramId: diagram.id }, { modelElementId: element.id });
        continue;
      }

      if (node.modelElementId !== element.id) {
        await this.nodeRepo.update({ id: node.id, diagramId: diagram.id }, { modelElementId: element.id });
      }

      // Detectar si esta vista editó la definición del elemento (aplica a TODOS los tipos: class, actor, use_case, component, etc.)
      const nameChanged = element.name !== canonicalName;
      const stereoChanged =
        canEditStereotype && (node.stereotype || null) !== (element.stereotype || null);
      const attrsChanged =
        isClassLikeDiagram &&
        node.nodeType === 'class' &&
        JSON.stringify(nodeAttrs) !== element.attributesJson &&
        (nodeAttrs.length > 0 || diagram.type === DiagramType.CLASS);
      const methodsChanged =
        isClassLikeDiagram &&
        node.nodeType === 'class' &&
        JSON.stringify(nodeMethods) !== element.methodsJson &&
        (nodeMethods.length > 0 || diagram.type === DiagramType.CLASS);

      if (nameChanged || stereoChanged || attrsChanged || methodsChanged) {
        element.name = canonicalName;
        element.canonicalKey = key;
        if (stereoChanged) element.stereotype = node.stereotype ? String(node.stereotype) : null;
        if (attrsChanged) element.attributesJson = JSON.stringify(nodeAttrs);
        if (methodsChanged) element.methodsJson = JSON.stringify(nodeMethods);
        element = await this.modelElementRepo.save(element);

        const propagated = await this.propagateElementToOtherViews(element, sourceDiagramId);
        propagated.forEach((did) => affectedDiagramIds.add(did));
      }
    }

    return Array.from(affectedDiagramIds);
  }

  /**
   * Edita una entidad directamente en el Repositorio Central y propaga el cambio a todas sus vistas.
   */
  async renameRelation(projectId: string, diagramId: string, id: string,
    dto: { name: string; previousName: string }): Promise<void> {
    await this.modelElementRepo.manager.transaction(async manager => {
      const diagram = await manager.findOneBy(Diagram, { projectId, id: diagramId });
      if (!diagram) throw new NotFoundException('Diagrama no encontrado');
      const result = await manager.createQueryBuilder().update(UmlConnection).set({ name: dto.name || null })
        .where({ id, diagramId }).andWhere("COALESCE(name, '') = :previous", { previous: dto.previousName }).execute();
      if (!result.affected) throw new ConflictException('La relación cambió. Actualice el diccionario.');
      await manager.update(Diagram, { projectId, id: diagramId }, { updatedAt: new Date(), yjsBinaryState: null });
    });
  }

  async updateModelElement(
    projectId: string,
    elementId: string,
    dto: UpdateModelElementDto,
  ): Promise<{ element: ProjectModelElement; updatedDiagramIds: string[] }> {
    const element = await this.modelElementRepo.findOne({ where: { id: elementId, projectId } });
    if (!element) {
      throw new NotFoundException('Entidad no encontrada en el Repositorio Central');
    }

    if (dto.name !== undefined && dto.name.trim()) {
      element.name = dto.name.trim();
      element.canonicalKey = element.name.toLowerCase();
    }
    if (dto.stereotype !== undefined) {
      element.stereotype = dto.stereotype ? dto.stereotype.trim() : null;
    }
    if (dto.description !== undefined) {
      element.description = dto.description?.trim() || null;
    }
    if (dto.attributes !== undefined) {
      const normalizedAttrs: ModelElementAttributeDef[] = dto.attributes.map((a, idx) => ({
        name: a.name.trim(),
        type: a.type.trim() || 'String',
        nullable: a.nullable !== false,
        isPk: !!a.isPk,
        isFk: !!a.isFk,
        unique: !!a.unique,
        length: 255,
        defaultValue: null,
        orderIndex: idx,
      }));
      element.attributesJson = JSON.stringify(normalizedAttrs);
    }
    if (dto.methods !== undefined) {
      const normalizedMethods: ModelElementMethodDef[] = dto.methods.map((m, idx) => ({
        name: m.name.trim(),
        parameters: (m.parameters || '').trim(),
        returnType: m.returnType.trim() || 'void',
        orderIndex: idx,
      }));
      element.methodsJson = JSON.stringify(normalizedMethods);
    }

    const saved = await this.modelElementRepo.save(element);
    const updatedDiagramIds = await this.propagateElementToOtherViews(saved, null);
    return { element: saved, updatedDiagramIds };
  }

  /**
   * Elimina una entidad del Modelo Global y todas sus vistas + conexiones incidentes en todo el proyecto.
   */
  async deleteModelElement(
    projectId: string,
    elementId: string,
  ): Promise<{ deletedViews: number; updatedDiagramIds: string[] }> {
    const element = await this.modelElementRepo.findOne({ where: { id: elementId, projectId } });
    if (!element) {
      throw new NotFoundException('Entidad no encontrada en el Repositorio Central');
    }

    const views = await this.nodeRepo.find({ where: { modelElementId: element.id } });
    const updatedDiagramIds = new Set<string>();

    for (const view of views) {
      updatedDiagramIds.add(view.diagramId);
      await this.connRepo.delete({ diagramId: view.diagramId, sourceNodeId: view.id });
      await this.connRepo.delete({ diagramId: view.diagramId, targetNodeId: view.id });
      await this.nodeRepo.delete({ id: view.id, diagramId: view.diagramId });
    }

    await this.modelElementRepo.delete({ id: element.id, projectId });

    for (const diagramId of updatedDiagramIds) {
      await this.diagramRepo.update({ id: diagramId }, { updatedAt: new Date() });
    }

    return {
      deletedViews: views.length,
      updatedDiagramIds: Array.from(updatedDiagramIds),
    };
  }

  /**
   * Instancia/reutiliza una entidad del Repositorio Central dentro de un diagrama destino,
   * creando una vista vinculada por `modelElementId` con todos sus atributos y métodos.
   */
  async instantiateInDiagram(
    projectId: string,
    elementId: string,
    diagramId: string,
  ): Promise<{ nodeId: string; diagramId: string }> {
    const [element, diagram] = await Promise.all([
      this.modelElementRepo.findOne({ where: { id: elementId, projectId } }),
      this.diagramRepository.findById(diagramId),
    ]);
    if (!element) {
      throw new NotFoundException('Entidad no encontrada en el Repositorio Central');
    }
    if (!diagram || diagram.projectId !== projectId) {
      throw new NotFoundException('Diagrama destino no encontrado en este proyecto');
    }

    const existingNodes = diagram.nodes || [];
    const maxX = existingNodes.reduce((m, n) => Math.max(m, Number(n.positionX) || 0), 80);
    const posX = existingNodes.length === 0 ? 120 : Math.min(maxX + 260, 1400);
    const posY = existingNodes.length === 0 ? 100 : 120 + (existingNodes.length % 4) * 90;

    const isSequence = diagram.type === DiagramType.SEQUENCE;
    const effectiveNodeType = isSequence && element.nodeType !== 'actor' ? 'lifeline' : element.nodeType;
    const effectiveName =
      isSequence && element.nodeType !== 'actor'
        ? `${element.name.charAt(0).toLowerCase()}: ${element.name}`
        : element.name;

    const nodeId = `${effectiveNodeType}_${randomUUID()}`;
    const node = this.nodeRepo.create({
      id: nodeId,
      diagramId: diagram.id,
      modelElementId: element.id,
      name: effectiveName,
      positionX: posX,
      positionY: posY,
      width: effectiveNodeType === 'actor' ? 65 : 220,
      height: isSequence ? 320 : null,
      color: effectiveNodeType === 'class' ? '#F8EFDA' : null,
      isAnchor: false,
      nodeType: effectiveNodeType,
      stereotype: element.stereotype,
      activations: [],
    });
    await this.nodeRepo.save(node);

    if (effectiveNodeType === 'class') {
      const attrs = this.parseAttrs(element.attributesJson);
      if (attrs.length > 0) {
        await this.attrRepo.save(
          attrs.map((a, idx) =>
            this.attrRepo.create({
              nodeId,
              name: a.name,
              type: a.type,
              orderIndex: a.orderIndex ?? idx,
              nullable: a.nullable !== false,
              isPk: !!a.isPk,
              isFk: !!a.isFk,
              unique: !!a.unique,
              length: a.length ?? 255,
              defaultValue: a.defaultValue ?? null,
            }),
          ),
        );
      }

      const methods = this.parseMethods(element.methodsJson);
      if (methods.length > 0) {
        await this.methodRepo.save(
          methods.map((m, idx) =>
            this.methodRepo.create({
              nodeId,
              name: m.name,
              parameters: m.parameters || '',
              returnType: m.returnType,
              orderIndex: m.orderIndex ?? idx,
            }),
          ),
        );
      }
    }

    await this.diagramRepo.update({ id: diagram.id }, { updatedAt: new Date() });
    return { nodeId, diagramId: diagram.id };
  }

  private async propagateElementToOtherViews(
    element: ProjectModelElement,
    skipDiagramId: string | null,
  ): Promise<string[]> {
    const linkedViews = await this.nodeRepo.find({ where: { modelElementId: element.id } });
    const updatedDiagrams = new Set<string>();
    const attrs = this.parseAttrs(element.attributesJson);
    const methods = this.parseMethods(element.methodsJson);

    const viewDiagramIds = Array.from(new Set(linkedViews.map((v) => v.diagramId)));
    const targetDiagrams =
      viewDiagramIds.length > 0 && typeof this.diagramRepo.find === 'function'
        ? await this.diagramRepo.find({
            where: { id: In(viewDiagramIds) },
            select: { id: true, type: true },
          })
        : [];
    const diagramTypeById = new Map(targetDiagrams.map((d) => [d.id, d.type]));

    for (const view of linkedViews) {
      if (skipDiagramId && view.diagramId === skipDiagramId) continue;

      const targetDiagramType = diagramTypeById.get(view.diagramId);
      if (this.isIsolatedRepositoryDiagram(targetDiagramType)) continue;

      let nextName = element.name;
      if (view.name.includes(':')) {
        const idx = view.name.lastIndexOf(':');
        const prefix = view.name.slice(0, idx + 1);
        nextName = `${prefix} ${element.name}`.replace(/:\s+/, ': ');
      }

      // En diagramas de diseño `class` y en lifelines no se impone estereotipo de análisis («entity», etc.).
      const nextStereotype =
        targetDiagramType === DiagramType.CLASS && view.nodeType === 'class'
          ? null
          : targetDiagramType === DiagramType.COMMUNICATION || targetDiagramType === DiagramType.SEQUENCE
          ? view.stereotype
          : element.stereotype;

      await this.nodeRepo.update(
        { id: view.id, diagramId: view.diagramId },
        {
          name: nextName,
          stereotype: nextStereotype,
        },
      );

      if (view.nodeType === 'class') {
        await this.attrRepo.delete({ nodeId: view.id });
        if (attrs.length > 0) {
          await this.attrRepo.save(
            attrs.map((a, idx) =>
              this.attrRepo.create({
                nodeId: view.id,
                name: a.name,
                type: a.type,
                orderIndex: a.orderIndex ?? idx,
                nullable: a.nullable !== false,
                isPk: !!a.isPk,
                isFk: !!a.isFk,
                unique: !!a.unique,
                length: a.length ?? 255,
                defaultValue: a.defaultValue ?? null,
              }),
            ),
          );
        }

        await this.methodRepo.delete({ nodeId: view.id });
        if (methods.length > 0) {
          await this.methodRepo.save(
            methods.map((m, idx) =>
              this.methodRepo.create({
                nodeId: view.id,
                name: m.name,
                parameters: m.parameters || '',
                returnType: m.returnType,
                orderIndex: m.orderIndex ?? idx,
              }),
            ),
          );
        }
      }

      updatedDiagrams.add(view.diagramId);
    }

    for (const diagramId of updatedDiagrams) {
      await this.diagramRepo.update({ id: diagramId }, { updatedAt: new Date() });
    }

    return Array.from(updatedDiagrams);
  }
}
