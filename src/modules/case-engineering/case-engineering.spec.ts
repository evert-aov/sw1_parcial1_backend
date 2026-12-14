import { DataDictionaryService, extractCanonicalEntityName } from './services/data-dictionary.service';
import { ConsistencyCheckerService } from './services/consistency-checker.service';
import { BaselineService } from './services/baseline.service';
import { ReverseEngineeringService } from './services/reverse-engineering.service';
import { DocumentationGeneratorService } from './services/documentation-generator.service';
import { TestCaseGeneratorService } from './services/test-case-generator.service';
import { ProjectManagementService } from './services/project-management.service';
import { PrototypeGeneratorService } from './services/prototype-generator.service';
import { ModelRepositoryService } from './services/model-repository.service';
import { DiagramType } from '../diagrams/entities/diagram.entity';

describe('CaseEngineeringModule services', () => {
  const sampleDiagrams = [
    {
      id: 'd-class',
      projectId: 'p-1',
      name: 'Dominio Principal',
      type: DiagramType.CLASS,
      version: '1.0.0',
      defaultLineStyle: 'segment',
      nodes: [
        {
          id: 'n-user',
          name: 'User',
          nodeType: 'class',
          stereotype: null,
          isAnchor: false,
          attributes: [{ id: 'a1', name: 'id', type: 'UUID', visibility: '-', isPrimaryKey: true }],
          methods: [{ id: 'm1', name: 'authenticate', returnType: 'Boolean', visibility: '+', parameters: '' }],
        },
        {
          id: 'n-order',
          name: 'Order',
          nodeType: 'class',
          stereotype: null,
          isAnchor: false,
          attributes: [],
          methods: [],
        },
      ],
      connections: [
        {
          id: 'c1',
          sourceNodeId: 'n-user',
          targetNodeId: 'n-order',
          type: 'association',
          sourceMultiplicity: '1',
          targetMultiplicity: '*',
        },
      ],
    },
    {
      id: 'd-seq',
      projectId: 'p-1',
      name: 'Flujo Login',
      type: DiagramType.SEQUENCE,
      version: '1.0.0',
      defaultLineStyle: 'straight',
      nodes: [
        { id: 'l-user', name: 'u: User', nodeType: 'lifeline', stereotype: null, isAnchor: false, attributes: [], methods: [] },
        { id: 'l-auth', name: 's: AuthService', nodeType: 'lifeline', stereotype: null, isAnchor: false, attributes: [], methods: [] },
      ],
      connections: [
        {
          id: 'c-seq',
          sourceNodeId: 'l-auth',
          targetNodeId: 'l-user',
          type: 'sync_message',
          name: 'unknownMethod',
          messages: [{ id: 'msg1', sequenceNumber: '1', functionName: 'unknownMethod' }],
        },
      ],
    },
  ];

  describe('DataDictionaryService', () => {
    it('aggregates cross-references across diagrams and computes impact analysis', async () => {
      const diagramRepoMock = { findAllByProjectId: jest.fn().mockResolvedValue(sampleDiagrams) } as any;
      const nodeRepoMock = { update: jest.fn().mockResolvedValue({}) } as any;
      const diagRepoMock = { update: jest.fn().mockResolvedValue({}) } as any;
      const service = new DataDictionaryService(diagramRepoMock, nodeRepoMock, diagRepoMock);

      expect(extractCanonicalEntityName('u: User')).toBe('User');

      const dict = await service.getProjectDictionary('p-1');
      expect(dict.totalDiagrams).toBe(2);
      const userEntry = dict.entries.find((e) => e.name === 'User');
      expect(userEntry).toBeDefined();
      expect(userEntry!.diagramCount).toBe(2);
      expect(userEntry!.references).toHaveLength(2);

      const impact = await service.analyzeImpact('p-1', 'User');
      expect(impact.affectedDiagrams).toHaveLength(2);
      expect(impact.affectedConnectionsCount).toBe(2);
      expect(impact.riskLevel).toBe('medium');

      const rename = await service.renameEntityAcrossProject('p-1', 'User', 'Account');
      expect(rename.updatedNodes).toBe(2);
      expect(nodeRepoMock.update).toHaveBeenCalledWith(
        { id: 'l-user', diagramId: 'd-seq' },
        { name: 'u: Account' },
      );
    });
  });

  describe('ConsistencyCheckerService', () => {
    it('detects cross-diagram missing classes, missing methods, empty classes, and evaluates custom rules', async () => {
      const diagramRepoMock = { findAllByProjectId: jest.fn().mockResolvedValue(sampleDiagrams) } as any;
      const ruleConfigRepoMock = {
        findOne: jest.fn().mockResolvedValue({
          projectId: 'p-1',
          autoCheckEnabled: true,
          disabledBuiltInRulesJson: '[]',
          customRulesJson: JSON.stringify([
            {
              id: 'r-pascal',
              name: 'Nombres PascalCase',
              kind: 'naming_regex',
              severity: 'error',
              enabled: true,
              targetNodeType: 'class',
              pattern: '^[A-Z][a-zA-Z0-9]*$',
            },
            {
              id: 'r-min-attrs',
              name: 'Mínimo 1 atributo',
              kind: 'require_attributes',
              severity: 'warning',
              enabled: true,
              targetNodeType: 'class',
              threshold: 1,
            },
          ]),
        }),
      } as any;

      const checker = new ConsistencyCheckerService(diagramRepoMock, ruleConfigRepoMock);
      const report = await checker.checkProjectConsistency('p-1');

      const ruleIds = report.issues.map((i) => i.ruleId);
      expect(ruleIds).toContain('CROSS_SEQUENCE_CLASS_MISSING'); // AuthService missing in Class diagram
      expect(ruleIds).toContain('CROSS_SEQUENCE_METHOD_MISSING'); // unknownMethod missing on User
      expect(ruleIds).toContain('CLASS_EMPTY'); // Order has 0 attrs & 0 methods
      expect(ruleIds).toContain('r-min-attrs'); // Custom rule triggered on Order
    });
  });

  describe('BaselineService', () => {
    it('computes diff between a saved baseline and current project diagrams', async () => {
      const baselineSnapshot = [
        {
          id: 'd-class',
          name: 'Dominio Principal',
          type: 'class',
          version: '1.0.0',
          defaultLineStyle: 'segment',
          nodes: [
            { id: 'n-user', name: 'User', attributes: [{ id: 'a1' }], methods: [{ id: 'm1' }] },
          ],
          connections: [],
        },
      ];
      const baselineRepoMock = {
        findOne: jest.fn().mockResolvedValue({
          id: 'b-1',
          projectId: 'p-1',
          tag: 'v1.0',
          name: 'Entrega Inicial',
          snapshotJson: JSON.stringify(baselineSnapshot),
        }),
      } as any;
      const diagramRepoMock = { findAllByProjectId: jest.fn().mockResolvedValue(sampleDiagrams) } as any;
      const diagramServiceMock = {} as any;

      const service = new BaselineService(baselineRepoMock, diagramRepoMock, diagramServiceMock);
      const diff = await service.diffBaseline('p-1', 'b-1');

      expect(diff.summary.addedDiagrams).toBe(1); // d-seq added
      expect(diff.summary.modifiedDiagrams).toBe(1); // d-class modified (Order + c1 added)
      const classDiff = diff.diagrams.find((d) => d.diagramId === 'd-class');
      expect(classDiff?.addedNodes).toContain('Order');
      expect(classDiff?.addedConnections).toBe(1);
    });
  });

  describe('ReverseEngineeringService', () => {
    const diagramServiceMock = {} as any;
    const service = new ReverseEngineeringService(diagramServiceMock);

    it('parses SQL DDL tables, primary keys, and foreign keys into UML classes and associations', async () => {
      const sql = `
        CREATE TABLE customer (
          id UUID PRIMARY KEY,
          full_name VARCHAR(120) NOT NULL,
          email VARCHAR(150) UNIQUE
        );
        CREATE TABLE invoice (
          id BIGSERIAL PRIMARY KEY,
          total DECIMAL(10,2) NOT NULL,
          customer_id UUID NOT NULL REFERENCES customer(id)
        );
      `;
      const res = await service.reverseEngineer('p-1', 'u-1', {
        language: 'auto',
        sourceCode: sql,
        createDiagram: false,
      });

      expect(res.detectedLanguage).toBe('sql');
      expect(res.summary.classes).toBe(2);
      expect(res.summary.relationships).toBe(1);
      expect(res.nodes.map((n) => n.name)).toEqual(['Customer', 'Invoice']);
      expect(res.connections[0].type).toBe('association');
      expect(res.connections[0].sourceMultiplicity).toBe('*');
      expect(res.connections[0].targetMultiplicity).toBe('1');
    });

    it('parses TypeScript classes, interfaces, inheritance, and methods', async () => {
      const ts = `
        export interface Payable {
          pay(amount: number): boolean;
        }
        export class BaseEntity {
          id: string;
        }
        export class Payment extends BaseEntity implements Payable {
          private amount: number;
          public pay(amount: number): boolean { return true; }
        }
      `;
      const res = await service.reverseEngineer('p-1', 'u-1', {
        language: 'typescript',
        sourceCode: ts,
        createDiagram: false,
      });

      expect(res.summary.classes).toBe(3);
      expect(res.connections.some((c) => c.type === 'generalization')).toBe(true);
      expect(res.connections.some((c) => c.type === 'realization')).toBe(true);
    });

    it('parses Python classes with inheritance and typed attributes', async () => {
      const py = `
class Vehicle:
    plate: str
    def start(self) -> bool:
        return True

class Truck(Vehicle):
    capacity: float
`;
      const res = await service.reverseEngineer('p-1', 'u-1', {
        language: 'python',
        sourceCode: py,
        createDiagram: false,
      });

      expect(res.detectedLanguage).toBe('python');
      expect(res.summary.classes).toBe(2);
      expect(res.connections.some((c) => c.type === 'generalization')).toBe(true);
    });
  });

  describe('DocumentationGeneratorService, TestCaseGeneratorService, ProjectManagementService & PrototypeGeneratorService', () => {
    it('generates SRS/SDD markdown & HTML, test cases + ASCII report, PM metrics and interactive UI prototype', async () => {
      const diagramRepoMock = { findAllByProjectId: jest.fn().mockResolvedValue(sampleDiagrams) } as any;
      const projectRepoMock = {
        findById: jest.fn().mockResolvedValue({
          id: 'p-1',
          name: 'Sistema Ventas',
          description: 'Proyecto de prueba',
          basePackage: 'com.uagrm.ventas',
          javaVersion: 21,
          springBootVersion: '3.4.0',
        }),
      } as any;
      const nodeRepoMock = { update: jest.fn() } as any;
      const diagRepoMock = { update: jest.fn() } as any;
      const ruleConfigRepoMock = { findOne: jest.fn().mockResolvedValue(null) } as any;

      const dictService = new DataDictionaryService(diagramRepoMock, nodeRepoMock, diagRepoMock);
      const checkerService = new ConsistencyCheckerService(diagramRepoMock, ruleConfigRepoMock);

      // 1. Documentation (§12.4.2)
      const docService = new DocumentationGeneratorService(
        projectRepoMock,
        diagramRepoMock,
        dictService,
        checkerService,
      );
      const doc = await docService.generateProjectDocumentation('p-1');
      expect(doc.markdown).toContain('Sistema Ventas');
      expect(doc.markdown).toContain('### User');
      expect(doc.html).toContain('<!DOCTYPE html>');

      // 2. Test Cases (§12.3.4)
      const testService = new TestCaseGeneratorService(diagramRepoMock);
      const suite = await testService.generateTestCases('p-1');
      expect(suite.summary.total).toBeGreaterThanOrEqual(2);
      expect(suite.asciiReport).toContain('TC-001');

      // 3. Project Management (§12.4.3)
      const taskRepoMock = {
        find: jest.fn().mockResolvedValue([
          { id: 't1', status: 'done', estimatedHours: 6, plannedEnd: '2026-01-01' },
          { id: 't2', status: 'in_progress', estimatedHours: 4, plannedEnd: '2020-01-01' },
        ]),
      } as any;
      const reviewRepoMock = {
        find: jest.fn().mockResolvedValue([
          { id: 'r1', outcome: 'approved', title: 'Revisión Dominio' },
        ]),
      } as any;
      const pmService = new ProjectManagementService(taskRepoMock, reviewRepoMock);
      const pmSummary = await pmService.getProjectManagementSummary('p-1');
      expect(pmSummary.metrics.completionPercent).toBe(50);
      expect(pmSummary.metrics.totalEstimatedHours).toBe(10);
      expect(pmSummary.metrics.overdueTasks).toBe(1);
      expect(pmSummary.metrics.approvedReviews).toBe(1);

      // 4. UI Prototyping (§12.3.1)
      const protoService = new PrototypeGeneratorService(dictService, diagramRepoMock);
      const proto = await protoService.generatePrototypeSpec('p-1');
      expect(proto.screens.length).toBeGreaterThanOrEqual(2);
      const userScreen = proto.screens.find((s) => s.entityName === 'User');
      expect(userScreen?.fields.some((f) => f.name === 'id')).toBe(true);
      expect(userScreen?.linkedScreens).toContain('Order');
    });
  });

  describe('ModelRepositoryService isolation for conceptual and entity_relationship', () => {
    it('does not overwrite class_analysis/class elements when syncing or reconciling conceptual and ER diagrams', async () => {
      const existingUserElement = {
        id: 'el-user',
        projectId: 'p-1',
        canonicalKey: 'user',
        name: 'User',
        nodeType: 'class',
        stereotype: 'entity',
        description: null,
        attributesJson: JSON.stringify([{ name: 'id', type: 'UUID', isPk: true, isFk: false, nullable: false, unique: false, length: 255, defaultValue: null, orderIndex: 0 }]),
        methodsJson: JSON.stringify([{ name: 'findById', parameters: 'data', returnType: 'void', orderIndex: 0 }]),
      };
      const conceptualDiagram = {
        id: 'd-concept',
        projectId: 'p-1',
        type: DiagramType.CONCEPTUAL,
        nodes: [
          {
            id: 'c-user',
            modelElementId: 'el-user',
            name: 'User',
            nodeType: 'class',
            stereotype: null,
            isAnchor: false,
            attributes: [{ name: 'fullName', type: 'String', isPk: false, isFk: false, nullable: true, unique: false, orderIndex: 0 }],
            methods: [],
          },
        ],
      };
      const erDiagram = {
        id: 'd-er',
        projectId: 'p-1',
        type: DiagramType.ENTITY_RELATIONSHIP,
        nodes: [
          {
            id: 'er-user',
            modelElementId: 'el-user',
            name: 'User',
            nodeType: 'class',
            stereotype: null,
            isAnchor: false,
            attributes: [{ name: 'id', type: 'UUID', isPk: true, isFk: false, nullable: false, unique: false, orderIndex: 0 }],
            methods: [],
          },
        ],
      };

      const modelElementRepoMock = {
        find: jest.fn().mockResolvedValue([existingUserElement]),
        save: jest.fn().mockImplementation(async (e) => e),
        create: jest.fn((d) => d),
      } as any;
      const nodeRepoMock = {
        update: jest.fn().mockResolvedValue({}),
        find: jest.fn().mockResolvedValue([]),
      } as any;
      const attrRepoMock = { delete: jest.fn(), save: jest.fn(), create: jest.fn((d) => d) } as any;
      const methodRepoMock = { delete: jest.fn(), save: jest.fn(), create: jest.fn((d) => d) } as any;
      const connRepoMock = { delete: jest.fn() } as any;
      const diagramRepoMock = { find: jest.fn().mockResolvedValue([]), update: jest.fn() } as any;
      const diagramRepositoryMock = {
        findAllByProjectId: jest.fn().mockResolvedValue([conceptualDiagram, erDiagram]),
        findById: jest.fn().mockImplementation(async (id) => (id === 'd-concept' ? conceptualDiagram : erDiagram)),
      } as any;

      const repoService = new ModelRepositoryService(
        modelElementRepoMock,
        nodeRepoMock,
        attrRepoMock,
        methodRepoMock,
        connRepoMock,
        diagramRepoMock,
        diagramRepositoryMock,
      );

      await repoService.ensureProjectRepositorySynced('p-1');
      expect(modelElementRepoMock.save).not.toHaveBeenCalled();
      expect(nodeRepoMock.update).toHaveBeenCalledWith({ id: 'c-user', diagramId: 'd-concept' }, { modelElementId: null });
      expect(nodeRepoMock.update).toHaveBeenCalledWith({ id: 'er-user', diagramId: 'd-er' }, { modelElementId: null });

      const affectedConceptual = await repoService.reconcileDiagramViews('p-1', 'd-concept');
      const affectedEr = await repoService.reconcileDiagramViews('p-1', 'd-er');
      expect(affectedConceptual).toEqual([]);
      expect(affectedEr).toEqual([]);
      expect(modelElementRepoMock.save).not.toHaveBeenCalled();
    });

    it('preserves analysis stereotype when reconciling a class diagram and propagates null stereotype only to class views', async () => {
      const existingUserElement = {
        id: 'el-user',
        projectId: 'p-1',
        canonicalKey: 'user',
        name: 'User',
        nodeType: 'class',
        stereotype: 'entity',
        description: null,
        attributesJson: JSON.stringify([
          { name: 'id', type: 'UUID', nullable: false, isPk: true, isFk: false, unique: false, length: 255, defaultValue: null, orderIndex: 0 },
          { name: 'email', type: 'String', nullable: false, isPk: false, isFk: false, unique: true, length: 255, defaultValue: null, orderIndex: 1 },
        ]),
        methodsJson: JSON.stringify([{ name: 'findById', parameters: 'data', returnType: 'void', orderIndex: 0 }]),
      };
      const classDiagram = {
        id: 'd-class',
        projectId: 'p-1',
        type: DiagramType.CLASS,
        nodes: [
          {
            id: 'dc-user',
            modelElementId: 'el-user',
            name: 'User',
            nodeType: 'class',
            stereotype: null,
            isAnchor: false,
            attributes: [
              { name: 'id', type: 'UUID', isPk: true, isFk: false, nullable: false, unique: false, length: 255, defaultValue: null, orderIndex: 0 },
              { name: 'primaryEmail', type: 'String', isPk: false, isFk: false, nullable: false, unique: true, length: 255, defaultValue: null, orderIndex: 1 },
            ],
            methods: [{ name: 'findById', parameters: 'data', returnType: 'void', orderIndex: 0 }],
          },
        ],
      };
      const analysisDiagram = { id: 'd-ana', projectId: 'p-1', type: DiagramType.CLASS_ANALYSIS, nodes: [] };

      const modelElementRepoMock = {
        find: jest.fn().mockResolvedValue([existingUserElement]),
        save: jest.fn().mockImplementation(async (e) => e),
        create: jest.fn((d) => d),
      } as any;
      const nodeRepoMock = {
        update: jest.fn().mockResolvedValue({}),
        find: jest.fn().mockResolvedValue([
          { id: 'dc-user', diagramId: 'd-class', modelElementId: 'el-user', name: 'User', nodeType: 'class', stereotype: null },
          { id: 'ca-user', diagramId: 'd-ana', modelElementId: 'el-user', name: 'User', nodeType: 'class', stereotype: 'entity' },
        ]),
      } as any;
      const attrRepoMock = { delete: jest.fn(), save: jest.fn(), create: jest.fn((d) => d) } as any;
      const methodRepoMock = { delete: jest.fn(), save: jest.fn(), create: jest.fn((d) => d) } as any;
      const connRepoMock = { delete: jest.fn() } as any;
      const diagramRepoMock = {
        find: jest.fn().mockResolvedValue([
          { id: 'd-class', type: DiagramType.CLASS },
          { id: 'd-ana', type: DiagramType.CLASS_ANALYSIS },
        ]),
        update: jest.fn().mockResolvedValue({}),
      } as any;
      const diagramRepositoryMock = {
        findAllByProjectId: jest.fn().mockResolvedValue([classDiagram, analysisDiagram]),
        findById: jest.fn().mockResolvedValue(classDiagram),
      } as any;

      const repoService = new ModelRepositoryService(
        modelElementRepoMock,
        nodeRepoMock,
        attrRepoMock,
        methodRepoMock,
        connRepoMock,
        diagramRepoMock,
        diagramRepositoryMock,
      );

      const affected = await repoService.reconcileDiagramViews('p-1', 'd-class');
      expect(existingUserElement.stereotype).toBe('entity');
      expect(affected).toEqual(['d-ana']);
      expect(nodeRepoMock.update).toHaveBeenCalledWith(
        { id: 'ca-user', diagramId: 'd-ana' },
        { name: 'User', stereotype: 'entity' },
      );
    });
  });
});
