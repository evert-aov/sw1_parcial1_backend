import { Injectable } from '@nestjs/common';
import { DiagramRepository } from '../../diagrams/repositories/diagram.repository';

export type TestCaseCategory = 'requirement' | 'design' | 'state_transition' | 'boundary';
export type TestCasePriority = 'high' | 'medium' | 'low';

export interface GeneratedTestCase {
  id: string;
  category: TestCaseCategory;
  priority: TestCasePriority;
  sourceDiagramId: string;
  sourceDiagramName: string;
  sourceDiagramType: string;
  sourceElement: string;
  title: string;
  preconditions: string;
  steps: string[];
  expectedResult: string;
}

export interface TestSuiteGenerationResult {
  projectId: string;
  generatedAt: string;
  summary: {
    total: number;
    requirement: number;
    design: number;
    stateTransition: number;
    boundary: number;
  };
  testCases: GeneratedTestCase[];
  asciiReport: string;
}

/**
 * Generador automático de Casos de Prueba de Requisitos y Diseño (§12.3.4).
 * Produce casos de prueba trazables y un reporte ASCII importable a un Plan de Pruebas.
 */
@Injectable()
export class TestCaseGeneratorService {
  constructor(private readonly diagramRepository: DiagramRepository) {}

  async generateTestCases(projectId: string): Promise<TestSuiteGenerationResult> {
    const diagrams = await this.diagramRepository.findAllByProjectId(projectId);
    const testCases: GeneratedTestCase[] = [];
    let seq = 1;

    const addCase = (tc: Omit<GeneratedTestCase, 'id'>) => {
      testCases.push({
        id: `TC-${String(seq++).padStart(3, '0')}`,
        ...tc,
      });
    };

    for (const diagram of diagrams) {
      const dType = String(diagram.type);
      const nodes = (diagram.nodes || []).filter((n) => !n.isAnchor && n.nodeType !== 'note');
      const conns = diagram.connections || [];
      const nodeById = new Map(nodes.map((n) => [n.id, n]));

      // 1. Pruebas de Requisitos desde Casos de Uso
      if (dType === 'use_case') {
        const useCases = nodes.filter((n) => n.nodeType === 'use_case');
        for (const uc of useCases) {
          const linkedActors = conns
            .filter((c) => c.sourceNodeId === uc.id || c.targetNodeId === uc.id)
            .map((c) => nodeById.get(c.sourceNodeId === uc.id ? c.targetNodeId : c.sourceNodeId))
            .filter((n) => n && n.nodeType === 'actor')
            .map((n) => n!.name);

          const actorLabel = linkedActors.length ? linkedActors.join(', ') : 'Usuario autenticado';

          addCase({
            category: 'requirement',
            priority: 'high',
            sourceDiagramId: diagram.id,
            sourceDiagramName: diagram.name,
            sourceDiagramType: dType,
            sourceElement: `${uc.id} (${uc.name})`,
            title: `Flujo principal exitoso: ${uc.name}`,
            preconditions: uc.properties?.precondition || `El actor (${actorLabel}) tiene sesión activa y permisos válidos.`,
            steps: [
              `Iniciar el caso de uso "${uc.name}" como ${actorLabel}.`,
              'Ingresar datos válidos requeridos por el flujo principal.',
              'Confirmar la operación y verificar persistencia.',
            ],
            expectedResult: uc.properties?.acceptance || `El sistema completa "${uc.name}" sin errores y refleja el nuevo estado.`,
          });

          const extensions = conns.filter(
            (c) => (c.type === 'extend' || c.name?.toLowerCase().includes('extend')) && c.targetNodeId === uc.id,
          );
          for (const ext of extensions) {
            const extNode = nodeById.get(ext.sourceNodeId);
            if (!extNode) continue;
            addCase({
              category: 'requirement',
              priority: 'medium',
              sourceDiagramId: diagram.id,
              sourceDiagramName: diagram.name,
              sourceDiagramType: dType,
              sourceElement: `${uc.name} «extend» ${extNode.name}`,
              title: `Flujo alternativo / extensión: ${extNode.name}`,
              preconditions: `Se encuentra activo el caso de uso base "${uc.name}".`,
              steps: [
                `Ejecutar "${uc.name}" hasta el punto de extensión.`,
                `Activar la condición de extensión hacia "${extNode.name}".`,
              ],
              expectedResult: `El sistema dispara el comportamiento extendido "${extNode.name}" correctamente.`,
            });
          }
        }
      }

      // 2. Pruebas de Diseño y Frontera desde Diagramas de Clases
      if (dType === 'class' || dType === 'class_analysis') {
        const classes = nodes.filter((n) => n.nodeType === 'class');
        for (const cls of classes) {
          const attrs = cls.attributes || [];
          const requiredAttrs = attrs.filter((a) => a.nullable === false);
          const uniqueAttrs = attrs.filter((a) => a.unique === true);

          if (attrs.length > 0) {
            addCase({
              category: 'design',
              priority: 'high',
              sourceDiagramId: diagram.id,
              sourceDiagramName: diagram.name,
              sourceDiagramType: dType,
              sourceElement: cls.name,
              title: `Validación y persistencia de entidad ${cls.name}`,
              preconditions: `Repositorio/BD inicializado para ${cls.name}.`,
              steps: [
                `Construir instancia válida de ${cls.name} con atributos (${attrs.map((a) => a.name).slice(0, 5).join(', ')}).`,
                `Persistir y recuperar el registro de ${cls.name}.`,
              ],
              expectedResult: `La instancia de ${cls.name} se almacena con todos sus campos tipados correctamente.`,
            });
          }

          if (requiredAttrs.length > 0) {
            addCase({
              category: 'boundary',
              priority: 'high',
              sourceDiagramId: diagram.id,
              sourceDiagramName: diagram.name,
              sourceDiagramType: dType,
              sourceElement: cls.name,
              title: `Rechazo de campos obligatorios nulos en ${cls.name}`,
              preconditions: `Validaciones activas en ${cls.name}.`,
              steps: [
                `Intentar guardar ${cls.name} omitiendo campos NOT NULL (${requiredAttrs.map((a) => a.name).join(', ')}).`,
              ],
              expectedResult: 'El sistema rechaza la operación devolviendo error de validación (HTTP 400).',
            });
          }

          if (uniqueAttrs.length > 0) {
            addCase({
              category: 'boundary',
              priority: 'medium',
              sourceDiagramId: diagram.id,
              sourceDiagramName: diagram.name,
              sourceDiagramType: dType,
              sourceElement: cls.name,
              title: `Restricción de unicidad en ${cls.name}`,
              preconditions: `Existe un registro previo de ${cls.name}.`,
              steps: [
                `Intentar crear un segundo registro duplicando el valor de (${uniqueAttrs.map((a) => a.name).join(', ')}).`,
              ],
              expectedResult: 'El sistema impide el duplicado y devuelve conflicto (HTTP 409).',
            });
          }

          for (const method of cls.methods || []) {
            addCase({
              category: 'design',
              priority: 'medium',
              sourceDiagramId: diagram.id,
              sourceDiagramName: diagram.name,
              sourceDiagramType: dType,
              sourceElement: `${cls.name}.${method.name}()`,
              title: `Prueba unitaria de operación ${cls.name}.${method.name}(${method.parameters || ''})`,
              preconditions: `Instancia válida de ${cls.name} preparada.`,
              steps: [
                `Invocar ${cls.name}.${method.name}(${method.parameters || ''}) con argumentos válidos.`,
                `Verificar el valor retornado de tipo ${method.returnType}.`,
              ],
              expectedResult: `Retorna un resultado válido de tipo ${method.returnType} sin excepciones.`,
            });
          }
        }
      }

      // 3. Pruebas de Transición de Estados / Actividad
      if (dType === 'state_machine' || dType === 'activity') {
        for (const c of conns) {
          const src = nodeById.get(c.sourceNodeId);
          const tgt = nodeById.get(c.targetNodeId);
          if (!src || !tgt) continue;
          addCase({
            category: 'state_transition',
            priority: 'medium',
            sourceDiagramId: diagram.id,
            sourceDiagramName: diagram.name,
            sourceDiagramType: dType,
            sourceElement: `${src.name} -> ${tgt.name}`,
            title: `Transición ${src.name} → ${tgt.name}${c.name ? ` (${c.name})` : ''}`,
            preconditions: `El sistema se encuentra en el estado/actividad "${src.name}".`,
            steps: [
              `Disparar el evento/condición ${c.name || 'de transición'}.`,
              `Comprobar la llegada al estado/actividad "${tgt.name}".`,
            ],
            expectedResult: `La transición se completa válidamente hacia "${tgt.name}".`,
          });
        }
      }
    }

    const generatedAt = new Date().toISOString();
    const asciiReport = this.buildAsciiReport(projectId, generatedAt, testCases);

    return {
      projectId,
      generatedAt,
      summary: {
        total: testCases.length,
        requirement: testCases.filter((t) => t.category === 'requirement').length,
        design: testCases.filter((t) => t.category === 'design').length,
        stateTransition: testCases.filter((t) => t.category === 'state_transition').length,
        boundary: testCases.filter((t) => t.category === 'boundary').length,
      },
      testCases,
      asciiReport,
    };
  }

  private buildAsciiReport(
    projectId: string,
    generatedAt: string,
    testCases: GeneratedTestCase[],
  ): string {
    const sep = '='.repeat(78);
    const sub = '-'.repeat(78);
    const lines = [
      sep,
      'UML COLLABORATIVE STUDIO - TEST CASE REPORT (ASCII TEST PLAN)',
      `Project ID : ${projectId}`,
      `Generated  : ${generatedAt}`,
      `Total Cases: ${testCases.length}`,
      sep,
      '',
    ];

    for (const tc of testCases) {
      lines.push(`[${tc.id}] (${tc.category.toUpperCase()} | PRIORITY: ${tc.priority.toUpperCase()}) ${tc.title}`);
      lines.push(`  Source       : ${tc.sourceDiagramName} [${tc.sourceDiagramType}] -> ${tc.sourceElement}`);
      lines.push(`  Preconditions: ${tc.preconditions}`);
      lines.push('  Steps        :');
      tc.steps.forEach((s, i) => lines.push(`    ${i + 1}. ${s}`));
      lines.push(`  Expected     : ${tc.expectedResult}`);
      lines.push(sub);
    }

    return lines.join('\n')
      .replace(/→/g, '->')
      .replace(/[^\x00-\x7f]/gu, char => '\\u{' + char.codePointAt(0)!.toString(16) + '}');
  }
}
