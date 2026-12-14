import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException, ForbiddenException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { DiagramService } from './diagram.service';
import { DiagramRepository } from '../repositories/diagram.repository';
import { UmlNodeRepository } from '../repositories/uml-node.repository';
import { UmlAttributeRepository } from '../repositories/uml-attribute.repository';
import { UmlMethodRepository } from '../repositories/uml-method.repository';
import { UmlConnectionRepository } from '../repositories/uml-connection.repository';
import { ProjectRepository } from '../../projects/repositories/project.repository';
import { ProjectMemberRepository } from '../../projects/repositories/project-member.repository';
import { ProjectRole } from '../../projects/entities/project-role.enum';
import { Diagram, DiagramType } from '../entities/diagram.entity';
import { UmlAttribute } from '../entities/uml-attribute.entity';
import { UmlMethod } from '../entities/uml-method.entity';
import { validateDiagramNotation } from './diagram-notation';
import { UmlConnection } from '../entities/uml-connection.entity';
import { UmlNodeType } from '../entities/uml-node-type.enum';
import { UmlNode } from '../entities/uml-node.entity';
import { Project } from '../../projects/entities/project.entity';

import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { SaveDiagramAstDto, UmlConnectionDto } from '../dtos/save-diagram-ast.dto';
import { XmiParserService } from '../../code-generator/services/xmi-parser.service';
import { XmiExporterService } from '../../code-generator/services/xmi-exporter.service';
import { readFileSync } from 'fs';
import { resolve } from 'path';

describe('DiagramService', () => {
  let service: DiagramService;
  let diagramRepo: jest.Mocked<Partial<DiagramRepository>>;
  let nodeRepo: jest.Mocked<Partial<UmlNodeRepository>>;
  let attributeRepo: jest.Mocked<Partial<UmlAttributeRepository>>;
  let methodRepo: jest.Mocked<Partial<UmlMethodRepository>>;
  let connectionRepo: jest.Mocked<Partial<UmlConnectionRepository>>;
  let projectRepo: jest.Mocked<Partial<ProjectRepository>>;
  let memberRepo: jest.Mocked<Partial<ProjectMemberRepository>>;
  let dataSource: any;
  let mockManager: any;

  const mockUserId = '11111111-1111-1111-1111-111111111111';
  const mockProjectId = '22222222-2222-2222-2222-222222222222';
  const mockDiagramId = '33333333-3333-3333-3333-333333333333';

  const mockProject: Project = {
    id: mockProjectId,
    name: 'Test Project',
    description: null,
    basePackage: 'com.example.app',
    javaVersion: 21,
    springBootVersion: '3.4.0',
    createdBy: mockUserId,
    createdAt: new Date(),
    creator: {} as any,
    members: [],
    diagrams: [],
  };

  const mockDiagram: Diagram = {
    id: mockDiagramId,
    projectId: mockProjectId,
    name: 'Main Class Diagram',
    version: '1.0.0',
    defaultLineStyle: 'segment',
    yjsBinaryState: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    project: mockProject,
    nodes: [
      {
        id: 'node_1',
        diagramId: mockDiagramId,
        name: 'Usuario',
        positionX: 100,
        positionY: 200,
        width: 220,
        height: 150,
        isAnchor: false,
        assocMainConnId: null,
        diagram: {} as any,
        attributes: [
          {
            id: 'attr_1',
            nodeId: 'node_1',
            name: 'id',
            type: 'UUID',
            orderIndex: 0,
            node: {} as any,
          },
        ],
        methods: [
          {
            id: 'meth_1',
            nodeId: 'node_1',
            name: 'getId',
            parameters: '',
            returnType: 'UUID',
            orderIndex: 0,
            node: {} as any,
          },
        ],
        outgoingConnections: [],
        incomingConnections: [],
      },
    ],
    connections: [],
    collaborationSessions: [],
  };

  beforeEach(async () => {
    diagramRepo = {
      findAccessById: jest.fn(),
      create: jest.fn().mockImplementation((data) => ({ ...data, id: mockDiagramId } as Diagram)),
      save: jest.fn().mockResolvedValue(mockDiagram),
      findAllByProjectId: jest.fn(),
      findById: jest.fn(),
      update: jest.fn().mockResolvedValue(undefined),
      delete: jest.fn().mockResolvedValue(undefined),
    };

    nodeRepo = {
      create: jest.fn(),
      save: jest.fn(),
      findById: jest.fn(),
      findByDiagramId: jest.fn(),
      deleteByDiagramId: jest.fn(),
    };

    attributeRepo = {
      create: jest.fn(),
      save: jest.fn(),
      findByNodeId: jest.fn(),
      deleteByNodeIds: jest.fn(),
    };

    methodRepo = {
      create: jest.fn(),
      save: jest.fn(),
      findByNodeId: jest.fn(),
      deleteByNodeIds: jest.fn(),
    };

    connectionRepo = {
      create: jest.fn(),
      save: jest.fn(),
      findByDiagramId: jest.fn(),
      deleteByDiagramId: jest.fn(),
    };

    projectRepo = {
      findAccessById: jest.fn(),
    };

    memberRepo = {
      findRole: jest.fn(),
    };

    const mockQueryBuilder = {
      delete: jest.fn().mockReturnThis(),
      from: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue(undefined),
    };

    mockManager = {
      delete: jest.fn().mockResolvedValue(undefined),
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn().mockImplementation((entity, data) => data),
      save: jest.fn().mockImplementation((data) => Promise.resolve(data)),
      update: jest.fn().mockResolvedValue(undefined),
      createQueryBuilder: jest.fn().mockReturnValue(mockQueryBuilder),
    };

    dataSource = {
      transaction: jest.fn().mockImplementation((cb: any) => cb(mockManager)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DiagramService,
        { provide: DiagramRepository, useValue: diagramRepo },
        { provide: UmlNodeRepository, useValue: nodeRepo },
        { provide: UmlAttributeRepository, useValue: attributeRepo },
        { provide: UmlMethodRepository, useValue: methodRepo },
        { provide: UmlConnectionRepository, useValue: connectionRepo },
        { provide: ProjectRepository, useValue: projectRepo },
        { provide: ProjectMemberRepository, useValue: memberRepo },
        { provide: DataSource, useValue: dataSource },
      ],
    }).compile();

    service = module.get<DiagramService>(DiagramService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('lightweight read authorization', () => {
    it('checks current membership without loading the AST', async () => {
      diagramRepo.findAccessById!.mockResolvedValue({ id: mockDiagramId, projectId: mockProjectId });
      projectRepo.findAccessById!.mockResolvedValue(mockProject);
      memberRepo.findRole!.mockResolvedValue(ProjectRole.VIEWER);
      await expect(service.authorizeRead(mockDiagramId, mockUserId)).resolves.toBeUndefined();
      expect(diagramRepo.findById).not.toHaveBeenCalled();
    });

    it('rejects missing diagrams and revoked membership', async () => {
      diagramRepo.findAccessById!.mockResolvedValue(null);
      await expect(service.authorizeRead(mockDiagramId, mockUserId)).rejects.toThrow(NotFoundException);
      diagramRepo.findAccessById!.mockResolvedValue({ id: mockDiagramId, projectId: mockProjectId });
      projectRepo.findAccessById!.mockResolvedValue({ ...mockProject, createdBy: 'another-user' });
      memberRepo.findRole!.mockResolvedValue(null);
      await expect(service.authorizeRead(mockDiagramId, mockUserId)).rejects.toThrow(ForbiddenException);
    });
  });

  describe('create', () => {
    it('debe crear un nuevo diagrama si el usuario tiene rol OWNER/EDITOR', async () => {
      projectRepo.findAccessById!.mockResolvedValue(mockProject);
      memberRepo.findRole!.mockResolvedValue(ProjectRole.OWNER);
      diagramRepo.findById!.mockResolvedValue(mockDiagram);

      const result = await service.create(
        {
          projectId: mockProjectId,
          name: 'Main Class Diagram',
          version: '1.0.0',
        },
        mockUserId,
      );

      expect(diagramRepo.create).toHaveBeenCalled();
      expect(diagramRepo.save).toHaveBeenCalled();
      expect(result.id).toBe(mockDiagramId);
      expect(result.nodes).toHaveLength(1);
    });

    it('debe lanzar ForbiddenException si el usuario es VIEWER al crear', async () => {
      projectRepo.findAccessById!.mockResolvedValue(mockProject);
      memberRepo.findRole!.mockResolvedValue(ProjectRole.VIEWER);

      await expect(
        service.create(
          {
            projectId: mockProjectId,
            name: 'New Diagram',
          },
          'viewer-user-id',
        ),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('findOne', () => {
    it('debe retornar el diagrama completo con su AST', async () => {
      diagramRepo.findById!.mockResolvedValue(mockDiagram);
      projectRepo.findAccessById!.mockResolvedValue(mockProject);
      memberRepo.findRole!.mockResolvedValue(ProjectRole.VIEWER);

      const result = await service.findOne(mockDiagramId, mockUserId);

      expect(result.id).toBe(mockDiagramId);
      expect(result.name).toBe('Main Class Diagram');
      expect(result.nodes[0].name).toBe('Usuario');
    });

    it('debe lanzar NotFoundException si no existe el diagrama', async () => {
      diagramRepo.findById!.mockResolvedValue(null);

      await expect(service.findOne('invalid-id', mockUserId)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('saveAst', () => {
    const sequenceConnection = (id: string, sourceNodeId: string, slot: number, type = 'sync'): UmlConnectionDto => ({
      id,
      sourceNodeId,
      targetNodeId: 'service',
      sourceId: `${sourceNodeId}_slot_${slot}`,
      targetId: `service_slot_${slot}`,
      type,
      name: 'ejecutar',
      messages: [{ id: `msg_${id}`, sequenceNumber: 'pendiente', functionName: 'ejecutar', orderIndex: 0, parameters: 'dato', positionY: 240, color: '#123456', isReturn: type === 'reply' }],
    });

    const sequenceAst = (connections: UmlConnectionDto[]): SaveDiagramAstDto => ({
      nodes: [
        { id: 'actor', name: 'Usuario', nodeType: UmlNodeType.ACTOR, positionX: 0, positionY: 0 },
        { id: 'service', name: 'Servicio', nodeType: UmlNodeType.LIFELINE, positionX: 200, positionY: 0 },
      ],
      connections,
    });

    beforeEach(() => {
      diagramRepo.findById!.mockResolvedValue(mockDiagram);
    });

    it.each([true, false])('debe calcular y guardar el orden global y los grupos en backend (tipo en payload: %s)', async (explicitType) => {
      let savedConnections: UmlConnection[] = [];
      const diagram = { ...mockDiagram, type: explicitType ? DiagramType.CLASS : DiagramType.SEQUENCE };
      diagramRepo.findById!.mockImplementation(async () => ({ ...diagram, connections: savedConnections }));
      mockManager.save.mockImplementation(async (data: any) => {
        if (Array.isArray(data) && data[0]?.sourceNodeId) savedConnections = data;
        return data;
      });
      const ast = sequenceAst([
        sequenceConnection('second-group', 'actor', 8),
        sequenceConnection('reply', 'service', 5, 'reply'),
        sequenceConnection('child', 'service', 3, 'async'),
        sequenceConnection('first-group', 'actor', 1),
      ]);
      if (explicitType) ast.type = DiagramType.SEQUENCE;
      const original = JSON.parse(JSON.stringify(ast));
      const result = await service.saveAst(mockDiagramId, ast);
      const ordered = [...result.connections].sort((a, b) => a.messages![0].orderIndex! - b.messages![0].orderIndex!);
      expect(ordered.map((conn) => conn.id)).toEqual(['first-group', 'child', 'reply', 'second-group']);
      expect(ordered.map((conn) => conn.messages![0].sequenceNumber)).toEqual(['1', '1.1', '1.2', '2']);
      expect(ordered.map((conn) => conn.messages![0].orderIndex)).toEqual([0, 1, 2, 3]);
      expect(ordered[2].messages![0]).toMatchObject({ isReturn: true, parameters: 'dato', positionY: 240, color: '#123456' });
      expect(ast).toEqual(original);
      expect(mockManager.create).toHaveBeenCalledWith(UmlConnection, expect.objectContaining({ messages: expect.arrayContaining([expect.objectContaining({ sequenceNumber: '1.2', orderIndex: 2 })]) }));
    });

    it('debe recalcular al mover mensajes y eliminar conexiones', async () => {
      diagramRepo.findById!.mockResolvedValue({ ...mockDiagram, type: DiagramType.SEQUENCE });
      await service.saveAst(mockDiagramId, sequenceAst([
        sequenceConnection('actor-call', 'actor', 1),
        sequenceConnection('child', 'service', 2),
        sequenceConnection('deleted', 'service', 3),
      ]));
      mockManager.create.mockClear();
      await service.saveAst(mockDiagramId, sequenceAst([
        sequenceConnection('actor-call', 'actor', 5),
        sequenceConnection('child', 'service', 0),
      ]));
      const saved = mockManager.create.mock.calls.filter(([entity]: any[]) => entity === UmlConnection).map(([, data]: any[]) => data);
      expect(saved.find((conn: any) => conn.id === 'child').messages[0]).toMatchObject({ sequenceNumber: '1', orderIndex: 0 });
      expect(saved.find((conn: any) => conn.id === 'actor-call').messages[0]).toMatchObject({ sequenceNumber: '2', orderIndex: 1 });
    });

    it('debe usar el slot destino, resolver empates y crear mensajes faltantes después de deduplicar', async () => {
      diagramRepo.findById!.mockResolvedValue({ ...mockDiagram, type: DiagramType.SEQUENCE });
      const first = { ...sequenceConnection('first', 'service', 2), sourceId: 'service_right', messages: [] };
      await service.saveAst(mockDiagramId, sequenceAst([first, first, sequenceConnection('second', 'service', 2)]));
      const saved = mockManager.create.mock.calls.filter(([entity]: any[]) => entity === UmlConnection).map(([, data]: any[]) => data);
      expect(saved).toHaveLength(2);
      expect(saved[0].messages[0]).toMatchObject({ id: 'msg_first', functionName: 'ejecutar', sequenceNumber: '1', orderIndex: 0 });
      expect(saved[1].messages[0]).toMatchObject({ sequenceNumber: '1.1', orderIndex: 1 });
    });

    it('debe conservar etiquetas explícitas planas y jerárquicas al persistir el orden', async () => {
      diagramRepo.findById!.mockResolvedValue({ ...mockDiagram, type: DiagramType.SEQUENCE });
      const connections = [sequenceConnection('first', 'actor', 0), sequenceConnection('child', 'service', 1)];
      connections[0].messages![0].sequenceNumber = '7';
      connections[1].messages![0].sequenceNumber = '7.3';
      await service.saveAst(mockDiagramId, sequenceAst(connections));
      const saved = mockManager.create.mock.calls.filter(([entity]: any[]) => entity === UmlConnection).map(([, data]: any[]) => data);
      expect(saved.map((conn: any) => conn.messages[0].sequenceNumber)).toEqual(['7', '7.3']);
      expect(saved.map((conn: any) => conn.messages[0].orderIndex)).toEqual([0, 1]);
    });

    it('debe conservar el XML real de XMI/QEA al importar, guardar, exportar y reimportar', async () => {
      const parser = new XmiParserService();
      const imported = parser.parseXmi(readFileSync(resolve(__dirname, '../../../../../docs/ea/ejemplos_xmi/secuencia.xml')));
      let savedConnections: UmlConnection[] = [];
      let savedNodes: any[] = [];
      diagramRepo.findById!.mockImplementation(async () => ({ ...mockDiagram, type: DiagramType.SEQUENCE, nodes: savedNodes, connections: savedConnections }));
      mockManager.save.mockImplementation(async (data: any) => {
        if (Array.isArray(data) && data[0]?.sourceNodeId) savedConnections = data;
        else if (data?.positionX !== undefined) savedNodes.push(data);
        return data;
      });
      const dto: SaveDiagramAstDto = {
        type: DiagramType.SEQUENCE,
        nodes: imported.nodes.map((node) => ({
          id: node.id, name: node.name, nodeType: node.nodeType as UmlNodeType,
          positionX: node.position.x, positionY: node.position.y, width: node.width, height: node.height,
        })),
        connections: [...imported.connections].reverse() as UmlConnectionDto[],
      };
      const saved = await service.saveAst(mockDiagramId, dto);
      const exported = new XmiExporterService().exportToXmi({
        name: saved.name, diagramType: saved.type,
        nodes: saved.nodes.map((node) => ({ ...node, position: { x: node.positionX, y: node.positionY } })),
        connections: [...saved.connections].reverse(),
      });
      const reimported = parser.parseXmi(exported);
      const signature = (ast: typeof imported) => {
        const names = new Map(ast.nodes.map((node) => [node.id, node.name]));
        return [...ast.connections].sort((a, b) => a.messages![0].orderIndex! - b.messages![0].orderIndex!).map((conn) => ({
          from: names.get(conn.sourceNodeId), to: names.get(conn.targetNodeId),
          functionName: conn.messages![0].functionName, parameters: conn.messages![0].parameters || '',
          sequenceNumber: conn.messages![0].sequenceNumber, type: conn.type, orderIndex: conn.messages![0].orderIndex,
        }));
      };
      expect(reimported.nodes).toHaveLength(6);
      expect(reimported.connections).toHaveLength(14);
      expect(signature(reimported)).toEqual(signature(imported));
      expect([...savedConnections].sort((a, b) => a.messages[0].orderIndex! - b.messages[0].orderIndex!).map((conn) => conn.messages[0].sequenceNumber))
        .toEqual(['1', '1.1', '1.2', '1.3', '1.4', '1.5', '2', '2.1', '2.2', '2.3', '3', '3.1', '3.2', '3.3']);
    });

    it('persiste height 60 para lifelines sin fijar su ancho ni alterar la altura del actor', async () => {
      const ast = sequenceAst([]);
      ast.nodes[0].height = 95;
      ast.nodes[1].height = 200;
      ast.nodes[1].width = 315;
      await service.saveAst(mockDiagramId, ast);
      expect(mockManager.create).toHaveBeenCalledWith(UmlNode, expect.objectContaining({ id: 'service', height: 60, width: 315 }));
      expect(mockManager.create).toHaveBeenCalledWith(UmlNode, expect.objectContaining({ id: 'actor', height: 95 }));
    });

    it('guarda la longitud manual de la línea de vida en una secuencia extensa', async () => {
      const ast = sequenceAst([]);
      ast.type = DiagramType.SEQUENCE;
      ast.nodes[1].height = 6250;
      await service.saveAst(mockDiagramId, ast);
      expect(mockManager.create).toHaveBeenCalledWith(UmlNode, expect.objectContaining({ id: 'service', height: 6250 }));
    });

    it('persiste ancho y alto personalizados de lifelines en diagramas de comunicación', async () => {
      const ast = sequenceAst([]);
      ast.type = DiagramType.COMMUNICATION;
      ast.nodes[1].width = 240;
      ast.nodes[1].height = 115;
      await service.saveAst(mockDiagramId, ast);
      expect(mockManager.create).toHaveBeenCalledWith(UmlNode, expect.objectContaining({ id: 'service', width: 240, height: 115 }));
    });

    it('no debe renumerar mensajes de comunicación ni modificar su orden local', async () => {
      const conn = sequenceConnection('communication', 'actor', 3);
      await service.saveAst(mockDiagramId, { ...sequenceAst([conn]), type: DiagramType.COMMUNICATION });
      expect(mockManager.create).toHaveBeenCalledWith(UmlConnection, expect.objectContaining({ messages: conn.messages }));
    });

    it('debe persistir el AST del diagrama con nodos y conexiones', async () => {
      diagramRepo.findById!.mockResolvedValue(mockDiagram);
      projectRepo.findAccessById!.mockResolvedValue(mockProject);
      memberRepo.findRole!.mockResolvedValue(ProjectRole.EDITOR);

      const result = await service.saveAst(
        mockDiagramId,
        {
          defaultLineStyle: 'segment',
          nodes: [
            {
              id: 'node_1',
              name: 'Usuario',
              positionX: 100,
              positionY: 200,
              attributes: [{ name: 'id', type: 'UUID' }],
              methods: [],
            },
          ],
          connections: [],
        },
        mockUserId,
      );

      expect(dataSource.transaction).toHaveBeenCalled();
      expect(result.id).toBe(mockDiagramId);
    });

    it('debe persistir el AST que contiene nodos ancla con nombre vacío (isAnchor: true)', async () => {
      diagramRepo.findById!.mockResolvedValue(mockDiagram);
      projectRepo.findAccessById!.mockResolvedValue(mockProject);
      memberRepo.findRole!.mockResolvedValue(ProjectRole.EDITOR);

      const result = await service.saveAst(
        mockDiagramId,
        {
          defaultLineStyle: 'straight',
          nodes: [
            {
              id: 'anchor_1',
              name: '',
              positionX: 250,
              positionY: 200,
              width: 0,
              height: 0,
              isAnchor: true,
              attributes: [],
              methods: [],
            },
            {
              id: 'node_assoc',
              name: 'Tabla_7_Tabla_8',
              positionX: 250,
              positionY: 350,
              width: 220,
              isAnchor: false,
              attributes: [{ name: 'id', type: 'UUID' }],
              methods: [],
            },
          ],
          connections: [],
        },
        mockUserId,
      );

      expect(dataSource.transaction).toHaveBeenCalled();
      expect(result.id).toBe(mockDiagramId);
    });

    it('debe validar exitosamente SaveDiagramAstDto cuando un nodo ancla tiene nombre vacío', async () => {
      const payload = {
        defaultLineStyle: 'segment',
        nodes: [
          {
            id: 'anchor_1789591684321',
            name: '',
            positionX: 300,
            positionY: 200,
            width: 0,
            height: 0,
            isAnchor: true,
            attributes: [],
            methods: [],
          },
          {
            id: 'node_normal',
            name: 'Tabla_7',
            positionX: 100,
            positionY: 100,
            width: 220,
            isAnchor: false,
            attributes: [],
            methods: [],
          },
        ],
        connections: [],
      };

      const dto = plainToInstance(SaveDiagramAstDto, payload);
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('debe fallar la validación si un nodo normal (isAnchor: false) tiene nombre vacío', async () => {
      const payload = {
        defaultLineStyle: 'segment',
        nodes: [
          {
            id: 'node_invalid',
            name: '',
            positionX: 100,
            positionY: 100,
            width: 220,
            isAnchor: false,
            attributes: [],
            methods: [],
          },
        ],
        connections: [],
      };

      const dto = plainToInstance(SaveDiagramAstDto, payload);
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
      expect(JSON.stringify(errors)).toContain('name should not be empty');
    });
  });

  describe('normalizeNodeStereotype', () => {
    it('debe forzar null para actor, use_case y lifeline', () => {
      expect(service.normalizeNodeStereotype('usecase', 'actor', 'actor')).toBeNull();
      expect(service.normalizeNodeStereotype('usecase', 'use_case', 'custom')).toBeNull();
      expect(service.normalizeNodeStereotype('sequence', 'lifeline', 'UI')).toBeNull();
    });

    it('debe forzar estereotipos fijos en diagramas de comunicacion', () => {
      expect(service.normalizeNodeStereotype('communication', 'boundary', 'custom')).toBe('boundary');
      expect(service.normalizeNodeStereotype('communication', 'control', null)).toBe('control');
      expect(service.normalizeNodeStereotype('communication', 'entity', 'algo')).toBe('entity');
      expect(service.normalizeNodeStereotype('communication', 'class', 'custom')).toBeNull();
    });

    it('debe restringir solo a boundary, control, entity en diagramas de analisis de clases', () => {
      expect(service.normalizeNodeStereotype('class_analysis', 'class', 'ui')).toBe('boundary');
      expect(service.normalizeNodeStereotype('class_analysis', 'class', 'controller.')).toBe('control');
      expect(service.normalizeNodeStereotype('class_analysis', 'class', 'entity.')).toBe('entity');
      expect(service.normalizeNodeStereotype('class_analysis', 'boundary', null)).toBe('boundary');
      expect(service.normalizeNodeStereotype('class_analysis', 'control', null)).toBe('control');
      expect(service.normalizeNodeStereotype('class_analysis', 'entity', null)).toBe('entity');
      expect(service.normalizeNodeStereotype('class_analysis', 'class', 'service')).toBeNull();
      expect(service.normalizeNodeStereotype('class_analysis', 'class', 'class')).toBeNull();
    });

    it('no debe permitir ningun estereotipo a las clases en diagramas de clase estandar', () => {
      expect(service.normalizeNodeStereotype('class', 'class', 'class')).toBeNull();
      expect(service.normalizeNodeStereotype('class', 'class', 'service')).toBeNull();
      expect(service.normalizeNodeStereotype('class', 'class', 'subsystem')).toBeNull();
      expect(service.normalizeNodeStereotype('class', 'class', null)).toBeNull();
      expect(service.normalizeNodeStereotype('logical', 'class', 'service')).toBeNull();
      expect(service.normalizeNodeStereotype('conceptual', 'class', 'entity')).toBeNull();
      expect(service.normalizeNodeStereotype('entity_relationship', 'class', 'table')).toBeNull();
    });
  });

  describe('conceptual and entity_relationship persistence & notation', () => {
    it('debe limpiar métodos y banderas técnicas en diagramas conceptuales', async () => {
      const conceptualDiagram = {
        ...mockDiagram,
        type: DiagramType.CONCEPTUAL,
      };
      diagramRepo.findById!.mockResolvedValue(conceptualDiagram);
      projectRepo.findAccessById!.mockResolvedValue(mockProject);
      memberRepo.findRole!.mockResolvedValue(ProjectRole.OWNER);

      await service.saveAst(
        mockDiagramId,
        {
          defaultLineStyle: 'orthogonal',
          nodes: [
            {
              id: 'concept_1',
              name: 'Cliente',
              nodeType: UmlNodeType.CLASS,
              positionX: 100,
              positionY: 120,
              width: 200,
              attributes: [
                { name: 'nombreCompleto', type: 'String', isPk: true, isFk: true, nullable: false, unique: true },
              ],
              methods: [{ name: 'guardar', parameters: '', returnType: 'void' }],
            },
          ],
          connections: [],
        },
        mockUserId,
      );

      expect(mockManager.create).toHaveBeenCalledWith(
        UmlAttribute,
        expect.objectContaining({
          name: 'nombreCompleto',
          isPk: false,
          isFk: false,
          nullable: true,
          unique: false,
          defaultValue: null,
        }),
      );
      expect(mockManager.create).not.toHaveBeenCalledWith(UmlMethod, expect.anything());
    });

    it('debe persistir isPk e isFk sin métodos OOP en diagramas entity_relationship', async () => {
      const erDiagram = {
        ...mockDiagram,
        type: DiagramType.ENTITY_RELATIONSHIP,
      };
      diagramRepo.findById!.mockResolvedValue(erDiagram);
      projectRepo.findAccessById!.mockResolvedValue(mockProject);
      memberRepo.findRole!.mockResolvedValue(ProjectRole.OWNER);

      await service.saveAst(
        mockDiagramId,
        {
          defaultLineStyle: 'orthogonal',
          nodes: [
            {
              id: 'tbl_order',
              name: 'Pedido',
              nodeType: UmlNodeType.CLASS,
              positionX: 100,
              positionY: 120,
              width: 240,
              attributes: [
                { name: 'id', type: 'BIGINT', isPk: true, isFk: false, nullable: false, unique: true },
                { name: 'cliente_id', type: 'BIGINT', isPk: false, isFk: true, nullable: false, unique: false },
              ],
              methods: [{ name: 'calcularTotal', parameters: '', returnType: 'BigDecimal' }],
            },
          ],
          connections: [],
        },
        mockUserId,
      );

      expect(mockManager.create).toHaveBeenCalledWith(
        UmlAttribute,
        expect.objectContaining({ name: 'id', isPk: true, isFk: false, nullable: false, unique: true }),
      );
      expect(mockManager.create).toHaveBeenCalledWith(
        UmlAttribute,
        expect.objectContaining({ name: 'cliente_id', isPk: false, isFk: true, nullable: false, unique: false }),
      );
      expect(mockManager.create).not.toHaveBeenCalledWith(UmlMethod, expect.anything());
    });

    it('debe validar notación conceptual y entity_relationship en validateDiagramNotation', () => {
      expect(() =>
        validateDiagramNotation('conceptual', {
          nodes: [
            { id: 'c1', name: 'Proyecto', nodeType: UmlNodeType.CLASS, positionX: 0, positionY: 0, width: 200 },
            { id: 'c2', name: 'Diagrama', nodeType: UmlNodeType.CLASS, positionX: 300, positionY: 0, width: 200 },
          ],
          connections: [
            { id: 'rel1', type: 'association', sourceNodeId: 'c1', targetNodeId: 'c2', name: 'contiene' },
          ],
        }),
      ).not.toThrow();

      expect(() =>
        validateDiagramNotation('entity_relationship', {
          nodes: [
            { id: 'e1', name: 'Cliente', nodeType: UmlNodeType.CLASS, positionX: 0, positionY: 0, width: 220 },
            { id: 'e2', name: 'Actor', nodeType: UmlNodeType.ACTOR, positionX: 300, positionY: 0, width: 80 },
          ],
          connections: [],
        }),
      ).toThrow();
    });
  });
});
