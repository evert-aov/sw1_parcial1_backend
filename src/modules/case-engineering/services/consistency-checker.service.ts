import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DiagramRepository } from '../../diagrams/repositories/diagram.repository';
import { ProjectRuleConfig } from '../entities/project-rule-config.entity';
import { CaseSeverity, CustomRuleDto, UpdateRuleConfigDto } from '../dtos/case-engineering.dto';
import { extractCanonicalEntityName } from './data-dictionary.service';

export interface BuiltInRuleMetadata {
  id: string;
  name: string;
  description: string;
  category: 'cross_diagram' | 'completeness' | 'uml_semantics';
  defaultSeverity: CaseSeverity;
}

export interface ConsistencyIssue {
  id: string;
  ruleId: string;
  ruleName: string;
  severity: CaseSeverity;
  category: 'cross_diagram' | 'completeness' | 'uml_semantics' | 'custom_rule';
  diagramId: string;
  diagramName: string;
  diagramType: string;
  nodeId?: string;
  nodeName?: string;
  connectionId?: string;
  message: string;
}

export interface RuleEngineConfigResponse {
  projectId: string;
  autoCheckEnabled: boolean;
  disabledBuiltInRules: string[];
  builtInRules: BuiltInRuleMetadata[];
  customRules: CustomRuleDto[];
}

export interface ConsistencyCheckReport {
  projectId: string;
  checkedAt: string;
  autoCheckEnabled: boolean;
  totalDiagrams: number;
  summary: {
    errors: number;
    warnings: number;
    info: number;
    total: number;
  };
  issues: ConsistencyIssue[];
}

const VALID_MULTIPLICITY_RE = /^(\*|\d+(\.\.(\d+|\*))?)$/;

export const BUILT_IN_RULES: BuiltInRuleMetadata[] = [
  { id: 'REQUIREMENT_DESIGN', name: 'Trazabilidad de requisitos', description: 'Requisito sin diseño asociado',
    category: 'cross_diagram', defaultSeverity: 'warning' },
  {
    id: 'CROSS_SEQUENCE_CLASS_MISSING',
    name: 'Participante de Secuencia/Comunicación sin Clase',
    description: 'Verifica que los participantes tipados en Secuencia o Comunicación existan en algún Diagrama de Clases.',
    category: 'cross_diagram',
    defaultSeverity: 'warning',
  },
  {
    id: 'CROSS_SEQUENCE_METHOD_MISSING',
    name: 'Mensaje de Secuencia sin Método en Clase destino',
    description: 'Verifica que el método invocado en un mensaje exista en la clase destino del Diagrama de Clases.',
    category: 'cross_diagram',
    defaultSeverity: 'info',
  },
  {
    id: 'CLASS_DUPLICATE_NAME',
    name: 'Nombres duplicados en el mismo diagrama',
    description: 'Detecta elementos con el mismo nombre dentro de un mismo diagrama.',
    category: 'uml_semantics',
    defaultSeverity: 'error',
  },
  {
    id: 'CLASS_EMPTY',
    name: 'Clase sin atributos ni métodos',
    description: 'Detecta clases vacías que carecen de atributos y operaciones definidas.',
    category: 'completeness',
    defaultSeverity: 'warning',
  },
  {
    id: 'NODE_ORPHAN',
    name: 'Elemento aislado sin relaciones',
    description: 'Detecta clases, componentes o casos de uso sin ninguna conexión entrante ni saliente.',
    category: 'completeness',
    defaultSeverity: 'info',
  },
  {
    id: 'INHERITANCE_CYCLE',
    name: 'Ciclo de herencia detectado',
    description: 'Impide jerarquías circulares en relaciones de generalización/herencia.',
    category: 'uml_semantics',
    defaultSeverity: 'error',
  },
  {
    id: 'MULTIPLICITY_INVALID',
    name: 'Sintaxis de multiplicidad inválida',
    description: 'Valida que las multiplicidades sigan el estándar UML 2.5 (1, *, 0..1, 1..*, 0..*, n..m).',
    category: 'uml_semantics',
    defaultSeverity: 'error',
  },
  {
    id: 'ROBUSTNESS_BCE_VIOLATION',
    name: 'Regla de Análisis de Robustez (BCE)',
    description: 'En Análisis de Clases, los Actores no deben conectarse directamente a Entidades ni dos Entidades entre sí.',
    category: 'uml_semantics',
    defaultSeverity: 'warning',
  },
  {
    id: 'EMPTY_DIAGRAM',
    name: 'Diagrama vacío',
    description: 'Advierte sobre diagramas del proyecto que aún no contienen nodos.',
    category: 'completeness',
    defaultSeverity: 'info',
  },
  {
    id: 'ER_ENTITY_NO_PK',
    name: 'Entidad ER sin llave primaria (PK)',
    description: 'En Diagramas Entidad-Relación, cada entidad/tabla debería definir al menos una columna PK.',
    category: 'completeness',
    defaultSeverity: 'warning',
  },
  {
    id: 'ER_UNRESOLVED_MANY_TO_MANY',
    name: 'Relación N:M sin tabla intermedia en ER',
    description: 'En Diagramas Entidad-Relación, las relaciones muchos-a-muchos deben resolverse mediante una tabla intermedia o clase asociación.',
    category: 'uml_semantics',
    defaultSeverity: 'warning',
  },
];

@Injectable()
export class ConsistencyCheckerService {
  constructor(
    private readonly diagramRepository: DiagramRepository,
    @InjectRepository(ProjectRuleConfig)
    private readonly ruleConfigRepo: Repository<ProjectRuleConfig>,
  ) {}

  async getRuleConfig(projectId: string): Promise<RuleEngineConfigResponse> {
    const entity = await this.ruleConfigRepo.findOne({ where: { projectId } });
    const disabledBuiltInRules: string[] = entity
      ? this.safeParseJson<string[]>(entity.disabledBuiltInRulesJson, [])
      : [];
    const customRules: CustomRuleDto[] = entity
      ? this.safeParseJson<CustomRuleDto[]>(entity.customRulesJson, [])
      : [];

    return {
      projectId,
      autoCheckEnabled: entity ? entity.autoCheckEnabled : true,
      disabledBuiltInRules,
      builtInRules: BUILT_IN_RULES,
      customRules,
    };
  }

  async updateRuleConfig(
    projectId: string,
    dto: UpdateRuleConfigDto,
  ): Promise<RuleEngineConfigResponse> {
    let entity = await this.ruleConfigRepo.findOne({ where: { projectId } });
    if (!entity) {
      entity = this.ruleConfigRepo.create({
        projectId,
        autoCheckEnabled: true,
        disabledBuiltInRulesJson: '[]',
        customRulesJson: '[]',
      });
    }

    if (dto.autoCheckEnabled !== undefined) {
      entity.autoCheckEnabled = dto.autoCheckEnabled;
    }
    if (dto.disabledBuiltInRules !== undefined) {
      entity.disabledBuiltInRulesJson = JSON.stringify(dto.disabledBuiltInRules);
    }
    if (dto.customRules !== undefined) {
      entity.customRulesJson = JSON.stringify(dto.customRules);
    }

    await this.ruleConfigRepo.save(entity);
    return this.getRuleConfig(projectId);
  }

  /**
   * Ejecuta todas las verificaciones de consistencia, completitud y reglas personalizadas (§12.3.2 y §12.5).
   */
  async checkProjectConsistency(projectId: string): Promise<ConsistencyCheckReport> {
    const config = await this.getRuleConfig(projectId);
    const disabled = new Set(config.disabledBuiltInRules);
    const diagrams = await this.diagramRepository.findAllByProjectId(projectId);
    const issues: ConsistencyIssue[] = [];
    let seq = 1;

    const pushIssue = (issue: Omit<ConsistencyIssue, 'id'>) => {
      issues.push({ id: `issue_${seq++}`, ...issue });
    };

    // Índice global de clases del proyecto para verificación cruzada
    const classMethodsMap = new Map<string, Set<string>>();
    for (const d of diagrams) {
      if (String(d.type) !== 'class' && String(d.type) !== 'class_analysis') continue;
      for (const n of d.nodes || []) {
        if (n.isAnchor || n.nodeType !== 'class') continue;
        const key = extractCanonicalEntityName(n.name).toLowerCase();
        if (!key) continue;
        if (!classMethodsMap.has(key)) classMethodsMap.set(key, new Set());
        for (const m of n.methods || []) {
          classMethodsMap.get(key)!.add(m.name.trim().toLowerCase());
        }
      }
    }

    const hasClassDiagrams = classMethodsMap.size > 0;

    for (const diagram of diagrams) {
      const dType = String(diagram.type);
      const nodes = (diagram.nodes || []).filter((n) => !n.isAnchor);
      const conns = diagram.connections || [];
      const nodeById = new Map(nodes.map((n) => [n.id, n]));

      if (!disabled.has('REQUIREMENT_DESIGN')) {
        for (const node of nodes.filter(item => item.nodeType === 'use_case')) {
          if (diagrams.some(item => item.id === node.properties?.designDiagramId && String(item.type) !== 'use_case' &&
            (!node.properties.designElementId || item.nodes?.some(target => target.id === node.properties?.designElementId)))) continue;
          pushIssue({ ruleId: 'REQUIREMENT_DESIGN', ruleName: 'Trazabilidad de requisitos',
            severity: 'warning', category: 'cross_diagram', diagramId: diagram.id, diagramName: diagram.name,
            diagramType: dType, nodeId: node.id, nodeName: node.name, message: 'Falta un diagrama de diseño asociado.' });
        }
      }
      // 1. EMPTY_DIAGRAM
      if (!disabled.has('EMPTY_DIAGRAM') && nodes.length === 0) {
        pushIssue({
          ruleId: 'EMPTY_DIAGRAM',
          ruleName: 'Diagrama vacío',
          severity: 'info',
          category: 'completeness',
          diagramId: diagram.id,
          diagramName: diagram.name,
          diagramType: dType,
          message: `El diagrama "${diagram.name}" no tiene elementos todavía.`,
        });
        continue;
      }

      // 2. CLASS_DUPLICATE_NAME
      if (!disabled.has('CLASS_DUPLICATE_NAME')) {
        const seenNames = new Map<string, string>();
        for (const n of nodes) {
          if (n.nodeType === 'note' || n.nodeType === 'boundary_box') continue;
          const key = (n.name || '').trim().toLowerCase();
          if (!key) continue;
          if (seenNames.has(key)) {
            pushIssue({
              ruleId: 'CLASS_DUPLICATE_NAME',
              ruleName: 'Nombres duplicados',
              severity: 'error',
              category: 'uml_semantics',
              diagramId: diagram.id,
              diagramName: diagram.name,
              diagramType: dType,
              nodeId: n.id,
              nodeName: n.name,
              message: `El elemento "${n.name}" está duplicado dentro del diagrama "${diagram.name}".`,
            });
          } else {
            seenNames.set(key, n.id);
          }
        }
      }

      // 3. CLASS_EMPTY y NODE_ORPHAN
      const connectedIds = new Set<string>();
      for (const c of conns) {
        connectedIds.add(c.sourceNodeId);
        connectedIds.add(c.targetNodeId);
      }

      for (const n of nodes) {
        if (
          !disabled.has('CLASS_EMPTY') &&
          n.nodeType === 'class' &&
          (n.attributes || []).length === 0 &&
          (n.methods || []).length === 0
        ) {
          pushIssue({
            ruleId: 'CLASS_EMPTY',
            ruleName: 'Clase sin atributos ni métodos',
            severity: 'warning',
            category: 'completeness',
            diagramId: diagram.id,
            diagramName: diagram.name,
            diagramType: dType,
            nodeId: n.id,
            nodeName: n.name,
            message: `La clase "${n.name}" no define atributos ni métodos.`,
          });
        }

        const ignorableOrphanTypes = new Set([
          'note',
          'boundary_box',
          'package',
          'package_layer',
          'combined_fragment',
          'activity_partition',
          'state_machine_frame',
          'timing_frame',
        ]);
        if (
          !disabled.has('NODE_ORPHAN') &&
          !ignorableOrphanTypes.has(String(n.nodeType)) &&
          nodes.length > 1 &&
          !connectedIds.has(n.id)
        ) {
          pushIssue({
            ruleId: 'NODE_ORPHAN',
            ruleName: 'Elemento aislado',
            severity: 'info',
            category: 'completeness',
            diagramId: diagram.id,
            diagramName: diagram.name,
            diagramType: dType,
            nodeId: n.id,
            nodeName: n.name,
            message: `El elemento "${n.name}" no tiene relaciones en "${diagram.name}".`,
          });
        }

        if (
          !disabled.has('ER_ENTITY_NO_PK') &&
          dType === 'entity_relationship' &&
          n.nodeType === 'class' &&
          !(n.attributes || []).some((a) => !!a.isPk)
        ) {
          pushIssue({
            ruleId: 'ER_ENTITY_NO_PK',
            ruleName: 'Entidad ER sin llave primaria',
            severity: 'warning',
            category: 'completeness',
            diagramId: diagram.id,
            diagramName: diagram.name,
            diagramType: dType,
            nodeId: n.id,
            nodeName: n.name,
            message: `La entidad "${n.name}" en el Diagrama ER "${diagram.name}" no tiene ninguna columna marcada como PK.`,
          });
        }

        // 4. CROSS_SEQUENCE_CLASS_MISSING
        if (
          !disabled.has('CROSS_SEQUENCE_CLASS_MISSING') &&
          hasClassDiagrams &&
          (dType === 'sequence' || dType === 'communication') &&
          n.nodeType !== 'actor' &&
          n.nodeType !== 'note' &&
          n.nodeType !== 'combined_fragment'
        ) {
          const canonical = extractCanonicalEntityName(n.name);
          if (canonical && !classMethodsMap.has(canonical.toLowerCase())) {
            pushIssue({
              ruleId: 'CROSS_SEQUENCE_CLASS_MISSING',
              ruleName: 'Participante sin Clase correspondiente',
              severity: 'warning',
              category: 'cross_diagram',
              diagramId: diagram.id,
              diagramName: diagram.name,
              diagramType: dType,
              nodeId: n.id,
              nodeName: n.name,
              message: `El participante "${canonical}" en "${diagram.name}" no existe en ningún Diagrama de Clases del proyecto.`,
            });
          }
        }
      }

      // 5. MULTIPLICITY_INVALID, ROBUSTNESS_BCE_VIOLATION, CROSS_SEQUENCE_METHOD_MISSING
      for (const c of conns) {
        if (!disabled.has('MULTIPLICITY_INVALID')) {
          for (const [side, val] of [
            ['origen', c.sourceMultiplicity],
            ['destino', c.targetMultiplicity],
          ] as const) {
            const trimmed = (val || '').trim();
            if (trimmed && !VALID_MULTIPLICITY_RE.test(trimmed)) {
              pushIssue({
                ruleId: 'MULTIPLICITY_INVALID',
                ruleName: 'Multiplicidad inválida',
                severity: 'error',
                category: 'uml_semantics',
                diagramId: diagram.id,
                diagramName: diagram.name,
                diagramType: dType,
                connectionId: c.id,
                message: `Multiplicidad ${side} inválida "${trimmed}" en "${diagram.name}". Use notación UML (ej. 1, *, 0..1, 1..*).`,
              });
            }
          }
        }

        const src = nodeById.get(c.sourceNodeId);
        const tgt = nodeById.get(c.targetNodeId);

        if (
          !disabled.has('ER_UNRESOLVED_MANY_TO_MANY') &&
          dType === 'entity_relationship' &&
          c.type === 'association' &&
          !c.assocAnchorNodeId &&
          src &&
          tgt
        ) {
          const sm = (c.sourceMultiplicity || '').trim().toLowerCase();
          const tm = (c.targetMultiplicity || '').trim().toLowerCase();
          const manySrc = sm.includes('*') || sm.includes('n');
          const manyTgt = tm.includes('*') || tm.includes('n');
          if (manySrc && manyTgt) {
            pushIssue({
              ruleId: 'ER_UNRESOLVED_MANY_TO_MANY',
              ruleName: 'Relación N:M sin tabla intermedia en ER',
              severity: 'warning',
              category: 'uml_semantics',
              diagramId: diagram.id,
              diagramName: diagram.name,
              diagramType: dType,
              connectionId: c.id,
              message: `La relación N:M entre "${src.name}" y "${tgt.name}" en "${diagram.name}" requiere una tabla intermedia (association_class) en el modelo lógico/físico.`,
            });
          }
        }

        if (!disabled.has('ROBUSTNESS_BCE_VIOLATION') && dType === 'class_analysis' && src && tgt) {
          const kindOf = (node: typeof src) => {
            const nt = String(node.nodeType || '').toLowerCase();
            const st = String(node.stereotype || '').toLowerCase();
            if (nt === 'actor') return 'actor';
            if (nt === 'entity' || st === 'entity' || st === 'entity.') return 'entity';
            if (nt === 'boundary' || st === 'boundary' || st === 'ui') return 'boundary';
            if (nt === 'control' || st === 'control' || st === 'controller.') return 'control';
            return 'other';
          };
          const k1 = kindOf(src);
          const k2 = kindOf(tgt);
          if ((k1 === 'actor' && k2 === 'entity') || (k1 === 'entity' && k2 === 'actor')) {
            pushIssue({
              ruleId: 'ROBUSTNESS_BCE_VIOLATION',
              ruleName: 'Regla de Robustez BCE',
              severity: 'warning',
              category: 'uml_semantics',
              diagramId: diagram.id,
              diagramName: diagram.name,
              diagramType: dType,
              connectionId: c.id,
              message: `Violación BCE: Actor "${src.name}" no debe conectarse directamente con Entidad "${tgt.name}" sin pasar por Boundary/Control.`,
            });
          } else if (k1 === 'entity' && k2 === 'entity') {
            pushIssue({
              ruleId: 'ROBUSTNESS_BCE_VIOLATION',
              ruleName: 'Regla de Robustez BCE',
              severity: 'warning',
              category: 'uml_semantics',
              diagramId: diagram.id,
              diagramName: diagram.name,
              diagramType: dType,
              connectionId: c.id,
              message: `Violación BCE: Las entidades "${src.name}" y "${tgt.name}" no deben comunicarse directamente en análisis de robustez.`,
            });
          }
        }

        if (
          !disabled.has('CROSS_SEQUENCE_METHOD_MISSING') &&
          hasClassDiagrams &&
          (dType === 'sequence' || dType === 'communication') &&
          tgt
        ) {
          const targetClassKey = extractCanonicalEntityName(tgt.name).toLowerCase();
          const declaredMethods = classMethodsMap.get(targetClassKey);
          if (declaredMethods && declaredMethods.size > 0) {
            const msgs = Array.isArray(c.messages) ? c.messages : [];
            const msgNames = msgs
              .filter((m) => !m.isReturn && m.type !== 'reply' && m.functionName)
              .map((m) => m.functionName.replace(/\(.*\)$/, '').trim());
            if (msgNames.length === 0 && c.name && c.type !== 'return_message') {
              msgNames.push(c.name.replace(/\(.*\)$/, '').trim());
            }
            for (const fn of msgNames) {
              if (fn && !declaredMethods.has(fn.toLowerCase())) {
                pushIssue({
                  ruleId: 'CROSS_SEQUENCE_METHOD_MISSING',
                  ruleName: 'Mensaje sin Método en Clase',
                  severity: 'info',
                  category: 'cross_diagram',
                  diagramId: diagram.id,
                  diagramName: diagram.name,
                  diagramType: dType,
                  connectionId: c.id,
                  nodeId: tgt.id,
                  nodeName: tgt.name,
                  message: `El mensaje "${fn}()" hacia "${extractCanonicalEntityName(tgt.name)}" no está declarado como método en el Diagrama de Clases.`,
                });
              }
            }
          }
        }
      }

      // 6. INHERITANCE_CYCLE
      if (!disabled.has('INHERITANCE_CYCLE')) {
        const adj = new Map<string, string[]>();
        for (const c of conns) {
          if (c.type === 'generalization' || c.type === 'inheritance') {
            if (!adj.has(c.sourceNodeId)) adj.set(c.sourceNodeId, []);
            adj.get(c.sourceNodeId)!.push(c.targetNodeId);
          }
        }
        const visited = new Set<string>();
        const inStack = new Set<string>();
        const dfs = (id: string): boolean => {
          visited.add(id);
          inStack.add(id);
          for (const nxt of adj.get(id) || []) {
            if (!visited.has(nxt) && dfs(nxt)) return true;
            if (inStack.has(nxt)) return true;
          }
          inStack.delete(id);
          return false;
        };
        for (const id of adj.keys()) {
          if (!visited.has(id) && dfs(id)) {
            const node = nodeById.get(id);
            pushIssue({
              ruleId: 'INHERITANCE_CYCLE',
              ruleName: 'Ciclo de herencia',
              severity: 'error',
              category: 'uml_semantics',
              diagramId: diagram.id,
              diagramName: diagram.name,
              diagramType: dType,
              nodeId: id,
              nodeName: node?.name,
              message: `Se detectó un ciclo de herencia que involucra a "${node?.name || id}" en "${diagram.name}".`,
            });
          }
        }
      }

      // 7. Motor de Reglas Personalizadas (§12.5)
      for (const rule of config.customRules) {
        if (!rule.enabled) continue;
        if (rule.targetDiagramType && rule.targetDiagramType !== dType) continue;

        if (rule.kind === 'forbid_connection') {
          for (const c of conns) {
            const src = nodeById.get(c.sourceNodeId);
            const tgt = nodeById.get(c.targetNodeId);
            if (!src || !tgt) continue;
            const srcSt = (src.stereotype || src.nodeType || '').toString().toLowerCase();
            const tgtSt = (tgt.stereotype || tgt.nodeType || '').toString().toLowerCase();
            if (
              (!rule.sourceStereotype || srcSt === rule.sourceStereotype.toLowerCase()) &&
              (!rule.targetStereotype || tgtSt === rule.targetStereotype.toLowerCase())
            ) {
              pushIssue({
                ruleId: rule.id,
                ruleName: rule.name,
                severity: rule.severity,
                category: 'custom_rule',
                diagramId: diagram.id,
                diagramName: diagram.name,
                diagramType: dType,
                connectionId: c.id,
                message:
                  rule.description ||
                  `Regla "${rule.name}": conexión prohibida entre "${src.name}" y "${tgt.name}".`,
              });
            }
          }
          continue;
        }

        for (const n of nodes) {
          if (rule.targetNodeType && String(n.nodeType) !== rule.targetNodeType) continue;

          if (rule.kind === 'naming_regex' && rule.pattern) {
            try {
              const regex = new RegExp(rule.pattern);
              if (!regex.test(n.name || '')) {
                pushIssue({
                  ruleId: rule.id,
                  ruleName: rule.name,
                  severity: rule.severity,
                  category: 'custom_rule',
                  diagramId: diagram.id,
                  diagramName: diagram.name,
                  diagramType: dType,
                  nodeId: n.id,
                  nodeName: n.name,
                  message: `Regla "${rule.name}": "${n.name}" no cumple el patrón /${rule.pattern}/.`,
                });
              }
            } catch {
              // Ignorar regex mal formada
            }
          } else if (rule.kind === 'require_attributes') {
            const minAttrs = rule.threshold ?? 1;
            if ((n.attributes || []).length < minAttrs) {
              pushIssue({
                ruleId: rule.id,
                ruleName: rule.name,
                severity: rule.severity,
                category: 'custom_rule',
                diagramId: diagram.id,
                diagramName: diagram.name,
                diagramType: dType,
                nodeId: n.id,
                nodeName: n.name,
                message: `Regla "${rule.name}": "${n.name}" debe tener al menos ${minAttrs} atributo(s).`,
              });
            }
          } else if (rule.kind === 'require_methods') {
            const minMethods = rule.threshold ?? 1;
            if ((n.methods || []).length < minMethods) {
              pushIssue({
                ruleId: rule.id,
                ruleName: rule.name,
                severity: rule.severity,
                category: 'custom_rule',
                diagramId: diagram.id,
                diagramName: diagram.name,
                diagramType: dType,
                nodeId: n.id,
                nodeName: n.name,
                message: `Regla "${rule.name}": "${n.name}" debe tener al menos ${minMethods} método(s).`,
              });
            }
          } else if (rule.kind === 'max_attributes') {
            const maxAttrs = rule.threshold ?? 15;
            if ((n.attributes || []).length > maxAttrs) {
              pushIssue({
                ruleId: rule.id,
                ruleName: rule.name,
                severity: rule.severity,
                category: 'custom_rule',
                diagramId: diagram.id,
                diagramName: diagram.name,
                diagramType: dType,
                nodeId: n.id,
                nodeName: n.name,
                message: `Regla "${rule.name}": "${n.name}" supera el máximo de ${maxAttrs} atributos (${(n.attributes || []).length}).`,
              });
            }
          } else if (rule.kind === 'require_stereotype' && !n.stereotype) {
            pushIssue({
              ruleId: rule.id,
              ruleName: rule.name,
              severity: rule.severity,
              category: 'custom_rule',
              diagramId: diagram.id,
              diagramName: diagram.name,
              diagramType: dType,
              nodeId: n.id,
              nodeName: n.name,
              message: `Regla "${rule.name}": "${n.name}" debe declarar un estereotipo UML.`,
            });
          }
        }
      }
    }

    const errors = issues.filter((i) => i.severity === 'error').length;
    const warnings = issues.filter((i) => i.severity === 'warning').length;
    const info = issues.filter((i) => i.severity === 'info').length;

    return {
      projectId,
      checkedAt: new Date().toISOString(),
      autoCheckEnabled: config.autoCheckEnabled,
      totalDiagrams: diagrams.length,
      summary: { errors, warnings, info, total: issues.length },
      issues,
    };
  }

  private safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
    if (!raw) return fallback;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }
}
