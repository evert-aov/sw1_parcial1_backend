import { Test, TestingModule } from '@nestjs/testing';
import { DiagramController } from './diagram.controller';
import { DiagramService } from '../services/diagram.service';
import { DiagramResponseDto } from '../dtos/diagram-response.dto';
import { User } from '../../auth/entities/user.entity';
import { CollaborationGateway } from '../../projects/gateways/collaboration.gateway';

describe('DiagramController', () => {
  let controller: DiagramController;
  let service: jest.Mocked<Partial<DiagramService>>;
  let collaborationGateway: {
    notifyDocumentChanged: jest.Mock;
    notifyProjectDiagramsChanged: jest.Mock;
  };

  const mockUser: User = {
    id: '11111111-1111-1111-1111-111111111111',
    fullName: 'Evert Rodriguez',
    email: 'evert@uagrm.edu.bo',
    passwordHash: 'hash',
    isActive: true,
    createdAt: new Date(),
    projectsCreated: [],
    projectMemberships: [],
    sessionParticipations: [],
  };

  const mockDiagramResponse: DiagramResponseDto = {
    id: '33333333-3333-3333-3333-333333333333',
    projectId: '22222222-2222-2222-2222-222222222222',
    name: 'Class Diagram',
    version: '1.0.0',
    defaultLineStyle: 'segment',
    nodes: [],
    connections: [],
    updatedAt: new Date(),
    createdAt: new Date(),
  };

  beforeEach(async () => {
    service = {
      create: jest.fn().mockResolvedValue(mockDiagramResponse),
      findAllByProjectId: jest.fn().mockResolvedValue([mockDiagramResponse]),
      findOne: jest.fn().mockResolvedValue(mockDiagramResponse),
      consumeLastPropagatedDiagramIds: jest.fn().mockReturnValue(['linked-diagram']),
      saveAst: jest.fn().mockResolvedValue(mockDiagramResponse),
      update: jest.fn().mockResolvedValue(mockDiagramResponse),
      remove: jest.fn().mockResolvedValue({
        success: true,
        message: 'Deleted',
        projectId: mockDiagramResponse.projectId,
      }),
    };
    collaborationGateway = {
      notifyDocumentChanged: jest.fn(),
      notifyProjectDiagramsChanged: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [DiagramController],
      providers: [
        { provide: DiagramService, useValue: service },
        { provide: CollaborationGateway, useValue: collaborationGateway },
      ],
    }).compile();

    controller = module.get<DiagramController>(DiagramController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('debe crear un diagrama y notificar al proyecto por WebSocket', async () => {
    const result = await controller.create(
      { projectId: '22222222-2222-2222-2222-222222222222', name: 'Class Diagram' },
      mockUser,
    );
    expect(service.create).toHaveBeenCalled();
    expect(collaborationGateway.notifyProjectDiagramsChanged).toHaveBeenCalledWith(
      mockDiagramResponse.projectId,
      'created',
      mockDiagramResponse.id,
    );
    expect(result.id).toBe(mockDiagramResponse.id);
  });

  it('debe guardar el AST del diagrama y excluir el socket emisor si se informa', async () => {
    const result = await controller.saveAst(
      mockDiagramResponse.id,
      { nodes: [], connections: [] },
      mockUser,
      'socket-123',
    );
    expect(collaborationGateway.notifyDocumentChanged).toHaveBeenCalledWith('linked-diagram');
    expect(service.saveAst).toHaveBeenCalled();
    expect(collaborationGateway.notifyDocumentChanged).toHaveBeenCalledWith(
      mockDiagramResponse.id,
      'socket-123',
    );
    expect(result.id).toBe(mockDiagramResponse.id);
  });

  it('debe eliminar un diagrama y notificar al proyecto por WebSocket', async () => {
    const result = await controller.remove(mockDiagramResponse.id, mockUser);
    expect(service.remove).toHaveBeenCalledWith(mockDiagramResponse.id, mockUser.id);
    expect(collaborationGateway.notifyProjectDiagramsChanged).toHaveBeenCalledWith(
      mockDiagramResponse.projectId,
      'deleted',
      mockDiagramResponse.id,
    );
    expect(result).toEqual({ success: true, message: 'Deleted' });
  });
});
