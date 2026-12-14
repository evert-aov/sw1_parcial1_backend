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
  it('restaura identidades y nombres y revierte toda la operación si falla la escritura del AST', async () => {
    const { BaselineService } = await import('../../case-engineering/services/baseline.service');
    const { ProjectBaseline } = await import('../../case-engineering/entities/project-baseline.entity');
    const { DiagramRepository } = await import('../repositories/diagram.repository');
    const repository = new DiagramRepository(db.getRepository(Diagram));
    const baselines = new BaselineService(db.getRepository(ProjectBaseline), repository, service);
    const [original] = await service.importDiagrams(projectId, userId, [document('Original')]);
    const baseline = await baselines.createBaseline(projectId, userId, { name: 'Entrega', tag: '1' });
    await db.getRepository(Diagram).delete(original.id);
    const [extra] = await service.importDiagrams(projectId, userId, [document('Posterior')]);
    const failure = jest.spyOn(service, 'persistAst').mockRejectedValueOnce(new Error('fallo de prueba'));
    await expect(baselines.restoreBaseline(projectId, baseline.id, userId)).rejects.toThrow('fallo de prueba');
    expect(await repository.findById(extra.id)).toBeTruthy();
    expect(await repository.findById(original.id)).toBeNull();
    failure.mockRestore();
    const result = await baselines.restoreBaseline(projectId, baseline.id, userId);
    expect(result.recreatedDiagramIds).toEqual([original.id]);
    expect(result.removedDiagramIds).toEqual([extra.id]);
    expect((await repository.findById(original.id))?.name).toBe('Original');
    expect((await baselines.diffBaseline(projectId, baseline.id)).summary.modifiedDiagrams).toBe(0);
  });
  it('persists timing changes and units through native import', async () => {
    const input = document('Timer');
    const { DiagramType } = await import('../entities/diagram.entity');
    const { UmlNodeType } = await import('../entities/uml-node-type.enum');
    input.ast.type = DiagramType.TIMING;
    const properties = { changes: '0 = idle\n40 = active', unit: 'ms' };
    input.ast.nodes.forEach(node => Object.assign(node, { nodeType: UmlNodeType.TIMING_LIFELINE, properties }));
    Object.assign(input.ast.connections[0], { type: 'timing_message', timing: { send: 15, receive: 20 } });
    const [saved] = await service.importDiagrams(projectId, userId, [input]);
    expect(await db.getRepository(Diagram).findOneByOrFail({ id: saved.id })).toMatchObject({ type: 'timing' });
    expect(await db.getRepository(UmlNode).findOneByOrFail({ diagramId: saved.id, nodeType: 'timing_lifeline' })).toMatchObject({ properties });
    expect(await db.getRepository(UmlConnection).findOneByOrFail({ diagramId: saved.id })).toMatchObject({ timing: { send: 15, receive: 20 } });
    input.ast.connections[0].timing!.receive = 5;
    await expect(service.importDiagrams(projectId, userId, [input])).rejects.toThrow();
    expect(await db.getRepository(Diagram).count()).toBe(1);
  });
  it('stores custom orthogonal waypoints on connections', async () => {
    const input = document('Orthogonal waypoints');
    const waypoints = [
      { x: 240, y: 140 },
      { x: 320, y: 80 },
      { x: 400, y: 140 },
    ];
    const labelOffset = { x: 28, y: -16 };
    Object.assign(input.ast.connections[0], { lineStyle: 'custom', waypoints, labelOffset });
    const [saved] = await service.importDiagrams(projectId, userId, [input]);
    expect(
      await db.getRepository(UmlConnection).findOneByOrFail({ diagramId: saved.id }),
    ).toMatchObject({ lineStyle: 'custom', waypoints, labelOffset });
  });
  it('stores qualifiers on their own ends and links extensions to points owned by the target', async () => {
    const useCases = document('Use cases');
    const points = [{ id: 'p1', name: 'Confirmación' }];
    useCases.ast.nodes.forEach(node => Object.assign(node, { nodeType: 'use_case' }));
    useCases.ast.nodes[1].extensionPoints = points;
    Object.assign(useCases.ast.connections[0], { type: 'extend', extensionLocationIds: ['p1'] });
    const classes = document('Classes');
    classes.ast.connections[0].sourceQualifiers = ['id : Integer'];
    classes.ast.connections[0].targetQualifiers = ['clave : String'];
    await service.importDiagrams(projectId, userId, [useCases, classes]);
    const links = await db.getRepository(UmlConnection).find();
    const extension = links.find(link => link.type === 'extend')!;
    const target = await db.getRepository(UmlNode).findOneByOrFail({ id: extension.targetNodeId });
    expect(target.extensionPoints).toEqual(points);
    expect(extension.extensionLocationIds).toEqual(['p1']);
    expect(links.find(link => link.type === 'association')).toMatchObject({
      sourceQualifiers: ['id : Integer'], targetQualifiers: ['clave : String'],
    });
    useCases.ast.connections[0].extensionLocationIds = ['missing'];
    await expect(service.importDiagrams(projectId, userId, [useCases])).rejects.toThrow();
    expect(await db.getRepository(UmlConnection).count()).toBe(2);
  });
  it('stores multiplicity only on the applicable relationships in an imported document', async () => {
    const input = document('End multiplicities');
    const example = input.ast.connections[0];
    input.ast.connections = ['dependency', 'generalization', 'association', 'aggregation', 'composition'].map(type => ({
      ...example, id: type, type, sourceMultiplicity: '1', targetMultiplicity: '0..*',
    }));
    await service.importDiagrams(projectId, userId, [input]);
    const rows = await db.getRepository(UmlConnection).find();
    expect(rows).toHaveLength(5);
    for (const row of rows) {
      const allowed = ['association', 'aggregation', 'composition'].includes(row.type);
      expect([row.sourceMultiplicity, row.targetMultiplicity]).toEqual(allowed ? ['1', '0..*'] : ['', '']);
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
