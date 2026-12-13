import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ProjectRuleConfig } from '../entities/project-rule-config.entity';
import { PrototypeEditDto } from '../dtos/case-engineering.dto';
import { BadRequestException, Optional, Injectable } from '@nestjs/common';
import { DataDictionaryService } from './data-dictionary.service';
import { DiagramRepository } from '../../diagrams/repositories/diagram.repository';

export type PrototypeInputKind = 'text' | 'number' | 'date' | 'checkbox' | 'email';

export interface PrototypeFieldDef {
  name: string;
  label: string;
  dataType: string;
  inputKind: PrototypeInputKind;
  required: boolean;
  isPrimaryKey: boolean;
  placeholder: string;
}

export interface PrototypeScreenDef {
  id: string;
  entityName: string;
  title: string;
  stereotype: string | null;
  fields: PrototypeFieldDef[];
  actions: string[];
  linkedScreens: string[];
}

export interface ProjectPrototypeSpec {
  projectId: string;
  generatedAt: string;
  screens: PrototypeScreenDef[];
  stateFlow: { from: string; to: string; trigger: string }[];
}

/**
 * Generador de Prototipos UI interactivos conectados al Diccionario de Datos (§12.3.1).
 */
@Injectable()
export class PrototypeGeneratorService {
  constructor(
    private readonly dataDictionaryService: DataDictionaryService,
    private readonly diagramRepository: DiagramRepository,
    @Optional() @InjectRepository(ProjectRuleConfig) private readonly configs?: Repository<ProjectRuleConfig>,
  ) {}

  async generatePrototypeSpec(projectId: string): Promise<ProjectPrototypeSpec> {
    const [dictionary, diagrams] = await Promise.all([
      this.dataDictionaryService.getProjectDictionary(projectId),
      this.diagramRepository.findAllByProjectId(projectId),
    ]);

    const classEntries = dictionary.entries.filter(
      (e) => e.primaryNodeType === 'class' || e.attributes.length > 0,
    );

    const screenNames = new Set(classEntries.map((e) => e.name.toLowerCase()));
    const linksByEntity = new Map<string, Set<string>>();

    for (const d of diagrams) {
      const nodeById = new Map((d.nodes || []).map((n) => [n.id, n]));
      for (const c of d.connections || []) {
        const src = nodeById.get(c.sourceNodeId);
        const tgt = nodeById.get(c.targetNodeId);
        if (!src || !tgt) continue;
        const sKey = src.name.trim().toLowerCase();
        const tKey = tgt.name.trim().toLowerCase();
        if (screenNames.has(sKey) && screenNames.has(tKey) && sKey !== tKey) {
          if (!linksByEntity.has(sKey)) linksByEntity.set(sKey, new Set());
          linksByEntity.get(sKey)!.add(tgt.name.trim());
        }
      }
    }

    const screens: PrototypeScreenDef[] = classEntries.map((entry) => ({
      id: entry.elementId || entry.key,
      entityName: entry.name,
      title: `Gestión de ${entry.name}`,
      stereotype: entry.stereotype || entry.stereotypes[0] || null,
      fields: entry.attributes.map((a) => ({
        name: a.name,
        label: this.humanizeLabel(a.name),
        dataType: a.type,
        inputKind: this.mapInputKind(a.name, a.type),
        required: a.nullable === false || a.isPrimaryKey,
        isPrimaryKey: a.isPrimaryKey,
        placeholder: `Ingrese ${this.humanizeLabel(a.name).toLowerCase()}`,
      })),
      actions: [
        'Crear Registro',
        ...entry.methods.map((m) => this.humanizeLabel(m.name)).slice(0, 4),
      ],
      linkedScreens: Array.from(linksByEntity.get(entry.name.toLowerCase()) || []),
    }));

    const stateFlow: { from: string; to: string; trigger: string }[] = [];
    for (const d of diagrams) {
      if (String(d.type) !== 'state_machine' && String(d.type) !== 'activity') continue;
      const nodeById = new Map((d.nodes || []).map((n) => [n.id, n]));
      for (const c of d.connections || []) {
        const src = nodeById.get(c.sourceNodeId);
        const tgt = nodeById.get(c.targetNodeId);
        if (src && tgt) {
          stateFlow.push({
            from: src.name,
            to: tgt.name,
            trigger: c.name || 'continuar',
          });
        }
      }
    }

    const config = await this.configs?.findOneBy({ projectId });
    const edits: PrototypeEditDto[] = JSON.parse(config?.prototypeEditsJson || '[]');
    for (const edit of edits) {
      const screen = screens.find(item => item.entityName === edit.screen);
      if (edit.kind === 'screen') {
        if (screen) screen.title = edit.label || edit.screen;
        else screens.push({ id: edit.screen, entityName: edit.screen, title: edit.label || edit.screen,
          fields: [], actions: [], linkedScreens: [], stereotype: null });
      } else if (edit.kind === 'field' && screen && edit.label) {
        const field = { name: edit.label, label: edit.label, inputKind: edit.inputKind || 'text' as const,
          required: !!edit.required, dataType: edit.inputKind || 'text', isPrimaryKey: false, placeholder: edit.label };
        const index = screen.fields.findIndex(item => item.name === edit.label);
        if (index >= 0) screen.fields[index] = field;
        else screen.fields.push(field);
      } else if (edit.kind === 'transition' && edit.target && edit.label) {
        const previous = stateFlow.find(edge => edge.from === edit.screen && edge.trigger === edit.label);
        if (previous) previous.to = edit.target;
        else stateFlow.push({ from: edit.screen, to: edit.target, trigger: edit.label });
      }
    }
    return {
      projectId,
      generatedAt: new Date().toISOString(),
      screens,
      stateFlow,
    };
  }

  /** Guarda la edición como ajuste sobre la especificación generada desde UML. */
  async saveEdit(projectId: string, edit: PrototypeEditDto) {
    if (!edit.screen.trim() || (edit.kind !== 'screen' && !edit.label?.trim()) ||
        (edit.kind === 'transition' && !edit.target?.trim())) throw new BadRequestException('Edición incompleta');
    if (edit.kind !== 'screen') {
      const current = await this.generatePrototypeSpec(projectId);
      const screens = new Set(current.screens.map(item => item.entityName));
      const states = new Set(current.stateFlow.flatMap(edge => [edge.from, edge.to]));
      if ((!screens.has(edit.screen) && !(edit.kind === 'transition' && states.has(edit.screen))) ||
        (edit.kind === 'transition' && !screens.has(edit.target!) && !states.has(edit.target!))) {
        throw new BadRequestException('Pantalla o estado inexistente');
      }
    }
    const repo = this.configs!;
    await repo.manager.transaction(async manager => {
      await manager.createQueryBuilder().insert().into(ProjectRuleConfig).values({ projectId }).orIgnore().execute();
      const config = await manager.findOneOrFail(ProjectRuleConfig, { where: { projectId },
        ...(manager.connection.options.type === 'postgres' ? { lock: { mode: 'pessimistic_write' as const } } : {}) });
      const edits: PrototypeEditDto[] = JSON.parse(config.prototypeEditsJson || '[]');
      const index = edits.findIndex(item => item.kind === edit.kind && item.screen === edit.screen &&
        (edit.kind === 'screen' || item.label === edit.label));
      if (index >= 0) edits[index] = edit;
      else edits.push(edit);
      await manager.update(ProjectRuleConfig, config.id, { prototypeEditsJson: JSON.stringify(edits) });
    });
    return this.generatePrototypeSpec(projectId);
  }

  private humanizeLabel(raw: string): string {
    return raw
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/[_-]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase())
      .trim();
  }

  private mapInputKind(name: string, dataType: string): PrototypeInputKind {
    const n = name.toLowerCase();
    const t = dataType.toLowerCase();
    if (n.includes('email') || n.includes('correo')) return 'email';
    if (t.includes('bool')) return 'checkbox';
    if (t.includes('date') || t.includes('time')) return 'date';
    if (t.includes('int') || t.includes('long') || t.includes('double') || t.includes('float') || t.includes('decimal') || t.includes('number')) {
      return 'number';
    }
    return 'text';
  }
}
