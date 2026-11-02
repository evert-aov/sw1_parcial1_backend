import initSqlJs from 'sql.js';
import { QeaExporterService } from './qea-exporter.service';
import { XmiExporterService } from './xmi-exporter.service';

describe('QeaExporterService', () => {
  it('writes independent SQLite projects with members, geometry and communication links', async () => {
    const xmi = new XmiExporterService();
    const document = xmi.exportToXmi({ name: 'Comunicación ñ', diagramType: 'communication',
      nodes: [
        { id: 'a', name: 'Controller', position: { x: 100, y: 100 } },
        { id: 'b', name: 'Repository', position: { x: 400, y: 300 } },
      ], connections: [{ id: 'ab', sourceNodeId: 'a', targetNodeId: 'b', type: 'association', lineStyle: 'lateral_horizontal',
        messages: [{ sequenceNumber: '1', functionName: 'save', direction: 'forward' }] }],
    });
    const exporter = new QeaExporterService();
    const bytes = await exporter.export('Proyecto ñ', [document]);
    expect(bytes.subarray(0, 16).toString()).toBe('SQLite format 3\0');
    const SQL = await initSqlJs(); const db = new SQL.Database(bytes);
    try {
      expect(db.exec('PRAGMA integrity_check')[0].values).toEqual([['ok']]);
      expect(db.exec('SELECT count(*) FROM t_diagram')[0].values).toEqual([[1]]);
      expect(db.exec("SELECT Name FROM t_package WHERE Package_ID=1")[0].values).toEqual([['Proyecto ñ']]);
      expect(db.exec("SELECT count(*) FROM t_connector m JOIN t_connector p ON p.Connector_ID=m.SourceIsAggregate WHERE m.Connector_Type='Collaboration'")[0].values).toEqual([[1]]);
      expect(db.exec("SELECT Path FROM t_diagramlinks WHERE Style LIKE '%TREE=LH;%'")[0].values).toEqual([['125:-331$']]);
      expect(db.exec('SELECT count(*) FROM t_diagramobjects WHERE RectTop < 0')[0].values).toEqual([[2]]);
    } finally { db.close(); }
    const empty = new SQL.Database(await exporter.export('Empty', []));
    try { expect(empty.exec('SELECT count(*) FROM t_object')[0].values).toEqual([[0]]); }
    finally { empty.close(); }
  });

  it('preserves class members and separates diagrams in a project', async () => {
    const exporter = new XmiExporterService();
    const document = (name: string) => exporter.exportToXmi({ name, nodes: [{
      id: 'class', name: 'Cliente', position: { x: 80, y: 100 }, color: '#123456',
      attributes: [{ name: 'id', type: 'UUID' }, { name: 'name', type: 'String' }],
      methods: [{ name: 'save', returnType: 'boolean', parameters: 'id: UUID' }],
    }], connections: [] });
    const SQL = await initSqlJs();
    const db = new SQL.Database(await new QeaExporterService().export('Project', [document('One'), document('Two')]));
    try {
      expect(db.exec('SELECT count(*) FROM t_diagram')[0].values).toEqual([[2]]);
      expect(db.exec('SELECT count(DISTINCT Package_ID) FROM t_diagram')[0].values).toEqual([[2]]);
      expect(db.exec('SELECT Name, Type, Pos FROM t_attribute ORDER BY ID LIMIT 2')[0].values).toEqual([['id', 'UUID', 0], ['name', 'String', 1]]);
      expect(db.exec('SELECT Name, Type FROM t_operation LIMIT 1')[0].values).toEqual([['save', 'boolean']]);
      expect(db.exec('SELECT Name, Type FROM t_operationparams LIMIT 1')[0].values).toEqual([['id', 'uuid']]);
      expect(db.exec("SELECT Backcolor FROM t_object WHERE Name='Cliente' LIMIT 1")[0].values).toEqual([[0x563412]]);
    } finally { db.close(); }
  });

  it('exports package connector endpoints and diagram aliases in a mixed project', async () => {
    const xmi = new XmiExporterService();
    const documents = [
      xmi.exportToXmi({ name: 'Classes', nodes: [{ id: 'class', name: 'Class', position: { x: 50, y: 50 } }], connections: [] }),
      xmi.exportToXmi({ name: 'Packages', diagramType: 'package', nodes: [
        { id: 'domain', name: 'Domain', nodeType: 'package', position: { x: 100, y: 100 } },
        { id: 'api', name: 'API', nodeType: 'package', position: { x: 400, y: 100 } },
      ], connections: [{ id: 'dependency', sourceNodeId: 'api', targetNodeId: 'domain', type: 'dependency' }] }),
    ];
    const SQL = await initSqlJs();
    const db = new SQL.Database(await new QeaExporterService().export('Mixed project', documents));
    try {
      expect(db.exec('SELECT count(*) FROM t_diagram')[0].values).toEqual([[2]]);
      expect(db.exec(`SELECT s.Name, t.Name FROM t_connector c
        JOIN t_object s ON s.Object_ID=c.Start_Object_ID
        JOIN t_object t ON t.Object_ID=c.End_Object_ID`)[0].values).toEqual([['API', 'Domain']]);
      expect(db.exec("SELECT count(*) FROM t_object WHERE Name IN ('API','Domain')")[0].values).toEqual([[2]]);
      expect(db.exec(`SELECT count(*) FROM t_diagramobjects d JOIN t_object o ON o.Object_ID=d.Object_ID
        WHERE o.Name IN ('API','Domain')`)[0].values).toEqual([[2]]);
      expect(db.exec('PRAGMA integrity_check')[0].values).toEqual([['ok']]);
    } finally { db.close(); }
  });

  it('fails closed on malformed model extensions', async () => {
    await expect(new QeaExporterService().export('Invalid', ['<xmi:XMI/>'])).rejects.toThrow('Missing EA');
  });
});
