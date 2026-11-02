import type { DataSource as DataSourceType } from 'typeorm';
// Las entidades eligen tipos SQLite al evaluarse; esta suite usa una base aislada en memoria.
process.env.DB_TYPE = 'sqljs';
const { DataSource } = require('typeorm') as typeof import('typeorm');
const { ALL_ENTITIES } =
  require('../../../config/database.config') as typeof import('../../../config/database.config');
const { DiagramService } =
  require('./diagram.service') as typeof import('./diagram.service');
const { Diagram } =
  require('../entities/diagram.entity') as typeof import('../entities/diagram.entity');
const { UmlNode } =
  require('../entities/uml-node.entity') as typeof import('../entities/uml-node.entity');
const { UmlConnection } =
  require('../entities/uml-connection.entity') as typeof import('../entities/uml-connection.entity');
const { User } =
  require('../../auth/entities/user.entity') as typeof import('../../auth/entities/user.entity');
const { Project } =
  require('../../projects/entities/project.entity') as typeof import('../../projects/entities/project.entity');
import type { SaveDiagramAstDto } from '../dtos/save-diagram-ast.dto';

describe('Atomic diagram import', () => {
  let db: DataSourceType;
  let service: InstanceType<typeof DiagramService>;
  let projectId: string;
  let userId: string;
  beforeEach(async () => {
    db = await new DataSource({
      type: 'sqljs',
      entities: ALL_ENTITIES,
      synchronize: true,
    }).initialize();
    const user = await db
      .getRepository(User)
      .save({
        fullName: 'Test',
        email: 'test@example.test',
        passwordHash: 'test',
      });
    userId = user.id;
    const project = await db
      .getRepository(Project)
      .save({ name: 'Import', createdBy: userId });
    projectId = project.id;
    service = new DiagramService(
      {} as never,
      { findAccessById: async () => project } as never,
      { findRole: async () => 'owner' } as never,
      db,
    );
  });
  afterEach(async () => {
    await db?.destroy();
  });
  /** Construye dos extremos enlazados con identidades reutilizadas en diferentes diagramas EA. */
  function document(name: string) {
    return {
      name,
      ast: {
        nodes: ['a', 'b'].map((id) => ({
          id,
          name: id,
          positionX: 10,
          positionY: 20,
        })),
        connections: [
          {
            id: 'ab',
            sourceNodeId: 'a',
            targetNodeId: 'b',
            sourceId: 'a_right',
            targetId: 'b_left',
            type: 'association',
          },
        ],
      } as SaveDiagramAstDto,
    };
  }
  it('creates separate copies while keeping references scoped and existing content untouched', async () => {
    const result = await service.importDiagrams(projectId, userId, [
      document('One'),
      document('Two'),
    ]);
    expect(result).toHaveLength(2);
    expect(await db.getRepository(UmlNode).count()).toBe(4);
    for (const connection of await db.getRepository(UmlConnection).find()) {
      expect(connection.sourceNodeId).toBe(`${connection.diagramId}:a`);
      expect(connection.targetNodeId).toBe(`${connection.diagramId}:b`);
      expect(connection.sourceId).toBe(`${connection.diagramId}:a_right`);
    }
  });
  it('rolls back the entire batch if a later graph fails to persist', async () => {
    const broken = document('Broken');
    broken.ast.connections[0].targetNodeId = 'missing';
    await expect(
      service.importDiagrams(projectId, userId, [document('Valid'), broken]),
    ).rejects.toThrow();
    expect(await db.getRepository(Diagram).count()).toBe(0);
    expect(await db.getRepository(UmlNode).count()).toBe(0);
  });
});
