import initSqlJs from 'sql.js';
import { XmiExporterService } from './xmi-exporter.service';
import { QeaExporterService } from './qea-exporter.service';
import { QeaReader } from './qea/qea-reader';

describe('QEA deployment round trip', () => {
  it('keeps deployment type and physical shapes even when components are present', async () => {
    const document = new XmiExporterService().exportToXmi({
      name: 'AWS', diagramType: 'deployment',
      nodes: ['device', 'node', 'executionEnvironment', 'component'].map((nodeType, index) => ({
        id: `n${index}`, name: nodeType, nodeType, position: { x: 100 + index * 300, y: 100 },
        width: 260, height: 180, color: '#123456',
      })), connections: [],
    });
    const SQL = await initSqlJs();
    const db = new SQL.Database(await new QeaExporterService().export('Project', [document]));
    try {
      expect(db.exec('SELECT Diagram_Type FROM t_diagram')[0].values).toEqual([['Deployment']]);
      const reader = new QeaReader(db);
      const ast = reader.read(reader.preview()[0].id).ast;
      expect(ast.diagramType).toBe('deployment');
      for (const node of ast.nodes) expect(node).toMatchObject({ nodeType: node.name, width: 260, height: 180, color: '#123456' });
    } finally { db.close(); }
  });

  it('recognizes EA Node stereotypes without converting genuine components', async () => {
    const document = new XmiExporterService().exportToXmi({ name: 'EA', diagramType: 'deployment', nodes: [
      { id: 'runtime', name: 'Runtime', nodeType: 'node', stereotype: 'executionEnvironment', position: { x: 50, y: 50 } },
      { id: 'artifact', name: 'Application', nodeType: 'component', stereotype: 'artifact', position: { x: 80, y: 90 } },
    ], connections: [] });
    const SQL = await initSqlJs(); const db = new SQL.Database(await new QeaExporterService().export('Project', [document]));
    try {
      const reader = new QeaReader(db); const ast = reader.read(reader.preview()[0].id).ast;
      expect(ast.nodes.find(n => n.name === 'Runtime')?.nodeType).toBe('executionEnvironment');
      expect(ast.nodes.find(n => n.name === 'Application')?.nodeType).toBe('component');
    } finally { db.close(); }
  });
});
