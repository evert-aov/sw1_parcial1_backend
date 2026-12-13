import { UmlStereotype } from '../../../diagrams/entities/uml-stereotype.enum';
import { BadRequestException } from '@nestjs/common';
import type { Database, SqlValue } from 'sql.js';
import { DiagramAstData, UmlNodeData } from '../xmi/xmi-shared.types';
import { XmiConnectionExtractor } from '../xmi/xmi-connection-extractor';
import { XmiUtils } from '../xmi/xmi-utils';
import {
  UML_NODE_DEFAULT_COLORS,
  UmlNodeType,
} from '../../../diagrams/entities/uml-node-type.enum';

type Row = Record<string, SqlValue>;
export interface QeaDiagramPreview {
  id: number;
  name: string;
  packageName: string;
  type: string;
  nodeCount: number;
  connectionCount: number;
  warnings: string[];
  supported: boolean;
}
const DIAGRAM_TYPES: Record<string, string> = {
  Logical: 'class',
  'Use Case': 'use_case',
  Sequence: 'sequence',
  Collaboration: 'communication',
  Component: 'component',
  Deployment: 'deployment',
  Package: 'package',
};
const NODE_TYPES: Record<string, UmlNodeType> = {
  Class: UmlNodeType.CLASS,
  Object: UmlNodeType.CLASS,
  Actor: UmlNodeType.ACTOR,
  UseCase: UmlNodeType.USE_CASE,
  Package: UmlNodeType.PACKAGE,
  Sequence: UmlNodeType.LIFELINE,
  Component: UmlNodeType.COMPONENT,
  Node: UmlNodeType.NODE,
  Device: UmlNodeType.DEVICE,
  ExecutionEnvironment: UmlNodeType.EXECUTION_ENVIRONMENT,
  Boundary: UmlNodeType.BOUNDARY_BOX,
  Text: UmlNodeType.NOTE,
  Note: UmlNodeType.NOTE,
};
/** Lee texto nullable de SQLite sin interpretar contenido como código. */
function text(row: Row, key: string): string {
  return String(row[key] ?? '');
}
/** Conserva el GUID de XMI/QEA; utiliza la identidad local solo si el repositorio carece de GUID. */
function identity(row: Row, key: string, prefix: string): string {
  const guid = text(row, 'ea_guid').replace(/[{}]/g, '');
  if (guid && !/^[\da-f-]{36}$/i.test(guid))
    throw new BadRequestException('Invalid EA GUID');
  return guid ? `EAID_${guid.replace(/-/g, '_')}` : `${prefix}_${row[key]}`;
}
/** Lee propiedades gráficas serializadas por EA. */
function style(value: string): Record<string, string> {
  return Object.fromEntries(
    value
      .split(';')
      .filter((x) => x.includes('='))
      .map((x) => {
        const i = x.indexOf('=');
        return [x.slice(0, i), x.slice(i + 1)];
      }),
  );
}
/** Interpreta una copia QEA en memoria; nunca ejecuta SQL suministrado por el archivo. */
export class QeaReader {
  constructor(private readonly db: Database) {
    db.run('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON');
    const tables = new Set(
      this.rows("SELECT name FROM sqlite_master WHERE type='table'").map(
        (r) => r.name,
      ),
    );
    for (const table of [
      't_diagram',
      't_object',
      't_connector',
      't_diagramobjects',
      't_diagramlinks',
      't_package',
      't_attribute',
      't_operation',
      't_operationparams',
    ]) {
      if (!tables.has(table))
        throw new BadRequestException(`Missing QEA table: ${table}`);
    }
    if (this.rows('PRAGMA quick_check')[0]?.quick_check !== 'ok')
      throw new BadRequestException('Invalid QEA database');
  }
  /** Ejecuta consultas constantes con parámetros enlazados y libera cada sentencia. */
  private rows(sql: string, params: SqlValue[] = []): Row[] {
    const query = this.db.prepare(sql);
    try {
      query.bind(params);
      const result: Row[] = [];
      while (query.step()) {
        if (result.length >= 20000)
          throw new BadRequestException('QEA table exceeds import limit');
        result.push(query.getAsObject());
      }
      return result;
    } finally {
      query.free();
    }
  }
  /** Enumera diagramas sin crear registros en el proyecto. */
  preview(): QeaDiagramPreview[] {
    const diagrams = this.rows(
      'SELECT d.*, p.Name AS PackageName FROM t_diagram d LEFT JOIN t_package p ON p.Package_ID=d.Package_ID ORDER BY d.Diagram_ID',
    );
    if (diagrams.length > 500)
      throw new BadRequestException('QEA exceeds 500 diagrams');
    return diagrams.map((d) => this.read(Number(d.Diagram_ID)).preview);
  }
  /** Reconstruye únicamente objetos visibles y relaciones del diagrama seleccionado. */
  read(id: number): { preview: QeaDiagramPreview; ast: DiagramAstData } {
    const diagram = this.rows(
      'SELECT d.*, p.Name AS PackageName FROM t_diagram d LEFT JOIN t_package p ON p.Package_ID=d.Package_ID WHERE Diagram_ID=?',
      [id],
    )[0];
    if (!diagram) throw new BadRequestException('QEA diagram not found');
    const eaType = text(diagram, 'Diagram_Type');
    let diagramType = DIAGRAM_TYPES[eaType];
    const warnings: string[] = [];
    let supported = !!diagramType;
    const objects = this.rows(
      'SELECT o.*, d.RectLeft, d.RectRight, d.RectTop, d.RectBottom, d.ObjectStyle FROM t_diagramobjects d JOIN t_object o ON o.Object_ID=d.Object_ID WHERE d.Diagram_ID=? ORDER BY d.Sequence DESC',
      [id],
    );
    if (objects.length > 2000)
      throw new BadRequestException('QEA diagram exceeds 2000 objects');
    const nodes = new Map<string, UmlNodeData>();
    const objectIds = new Map<number, string>();
    for (const row of objects) {
      const objectType = text(row, 'Object_Type');
      let nodeType = NODE_TYPES[objectType];
      const stereo = text(row, 'Stereotype');
      // EA también representa dispositivos y entornos mediante Node + estereotipo.
      if (objectType === 'Node' && stereo === 'executionEnvironment') nodeType = UmlNodeType.EXECUTION_ENVIRONMENT;
      if (objectType === 'Node' && stereo === 'device') nodeType = UmlNodeType.DEVICE;
      if (
        stereo &&
        !Object.values(UmlStereotype).includes(stereo as UmlStereotype)
      ) {
        warnings.push(
          `Estereotipo no compatible: ${stereo} (${text(row, 'Name')})`,
        );
        supported = false;
      }
      if (
        diagramType === 'communication' &&
        ['boundary', 'control', 'entity'].includes(stereo.toLowerCase())
      )
        nodeType = stereo.toLowerCase() as UmlNodeType;
      if (
        diagramType === 'sequence' &&
        nodeType !== UmlNodeType.ACTOR &&
        nodeType !== UmlNodeType.NOTE
      )
        nodeType = UmlNodeType.LIFELINE;
      if (!nodeType) {
        warnings.push(
          `Objeto no compatible: ${text(row, 'Name')} (${objectType})`,
        );
        continue;
      }
      const nodeId = identity(row, 'Object_ID', 'object');
      if (nodes.has(nodeId))
        throw new BadRequestException(
          'Duplicate object occurrence or GUID in QEA diagram',
        );
      objectIds.set(Number(row.Object_ID), nodeId);
      const appearance = style(text(row, 'ObjectStyle'));
      const color = Number(appearance.BCol ?? row.Backcolor ?? -1);
      const operations = this.rows(
        'SELECT * FROM t_operation WHERE Object_ID=? ORDER BY Pos,OperationID',
        [row.Object_ID],
      );
      const node: UmlNodeData = {
        id: nodeId,
        name:
          nodeType === UmlNodeType.NOTE
            ? text(row, 'Note') || text(row, 'Name')
            : text(row, 'Name'),
        nodeType,
        stereotype: stereo || null,
        position: { x: Number(row.RectLeft), y: -Number(row.RectTop) },
        width: Math.max(20, Number(row.RectRight) - Number(row.RectLeft)),
        height:
          nodeType === UmlNodeType.LIFELINE
            ? 60
            : Math.max(20, Number(row.RectTop) - Number(row.RectBottom)),
        color:
          color >= 0
            ? XmiUtils.eaColorToHex(color)
            : UML_NODE_DEFAULT_COLORS[nodeType],
        attributes: this.rows(
          'SELECT * FROM t_attribute WHERE Object_ID=? ORDER BY Pos,ID',
          [row.Object_ID],
        ).map((a) => ({
          name: text(a, 'Name'),
          type: text(a, 'Type') || 'String',
        })),
        methods: operations.map((o) => ({
          name: text(o, 'Name'),
          returnType: text(o, 'Type') || 'void',
          parameters: this.rows(
            'SELECT * FROM t_operationparams WHERE OperationID=? ORDER BY Pos',
            [o.OperationID],
          )
            .filter((p) => text(p, 'Kind') !== 'return')
            .map((p) => `${text(p, 'Name')}: ${text(p, 'Type')}`)
            .join(', '),
        })),
      };
      nodes.set(nodeId, node);
    }
    if (
      diagramType === 'class' &&
      [...nodes.values()].some((n) =>
        ['UI', 'Controller.', 'Entity.', 'boundary', 'control', 'entity'].includes(n.stereotype ?? ''),
      )
    )
      diagramType = 'class_analysis';
    const links = this.rows(
      "SELECT c.*, l.Style AS LinkStyle, l.Geometry, l.Path FROM t_connector c LEFT JOIN t_diagramlinks l ON l.ConnectorID=c.Connector_ID AND l.DiagramID=? WHERE (l.DiagramID=? AND COALESCE(l.Hidden,0)=0) OR (l.ConnectorID IS NULL AND (c.DiagramID=? OR (c.Connector_Type NOT IN ('Sequence','Collaboration') AND c.Start_Object_ID IN (SELECT Object_ID FROM t_diagramobjects WHERE Diagram_ID=?) AND c.End_Object_ID IN (SELECT Object_ID FROM t_diagramobjects WHERE Diagram_ID=?)))) ORDER BY c.SeqNo,c.Connector_ID",
      [id, id, id, id, id],
    );
    const connectorIds = new Map(
      links.map((r) => [
        Number(r.Connector_ID),
        identity(r, 'Connector_ID', 'connector'),
      ]),
    );
    const connectors = links
      .filter((r) => {
        const recognized = [
          'Association',
          'CommunicationPath',
          'Dependency',
          'Generalization',
          'Realisation',
          'Assembly',
          'Sequence',
          'Collaboration',
          'UseCase',
          'Package',
        ].includes(text(r, 'Connector_Type'));
        if (!recognized) {
          warnings.push(
            `Tipo de relación no compatible: ${text(r, 'Connector_Type')}`,
          );
          return false;
        }
        const valid =
          objectIds.has(Number(r.Start_Object_ID)) &&
          objectIds.has(Number(r.End_Object_ID));
        if (!valid)
          warnings.push(
            `Relación omitida por extremo no visible o no compatible: ${r.Connector_ID}`,
          );
        return valid;
      })
      .map((r) => {
        const extra: Record<string, string> = {
          '@_stateflags': text(r, 'StateFlags'),
        };
        for (let i = 1; i <= 5; i++)
          extra[`@_privatedata${i}`] = text(r, `PDATA${i}`);
        if (r.Connector_Type === 'Collaboration')
          extra['@_message_link'] =
            connectorIds.get(Number(r.SourceIsAggregate)) ?? '';
        const aggregation =
          r.Connector_Type === 'Collaboration'
            ? 'none'
            : Number(r.SourceIsAggregate) === 2
              ? 'composite'
              : Number(r.SourceIsAggregate) === 1
                ? 'shared'
                : 'none';
        return {
          '@_xmi:idref': connectorIds.get(Number(r.Connector_ID)),
          '@_name': text(r, 'Name'),
          source: {
            '@_xmi:idref': objectIds.get(Number(r.Start_Object_ID)),
            type: {
              '@_multiplicity': text(r, 'SourceCard'),
              '@_aggregation': aggregation,
            },
          },
          target: {
            '@_xmi:idref': objectIds.get(Number(r.End_Object_ID)),
            type: { '@_multiplicity': text(r, 'DestCard') },
          },
          properties: {
            '@_ea_type':
              r.Connector_Type === 'Package'
                ? 'Dependency'
                : text(r, 'Connector_Type'),
            '@_name': text(r, 'Name'),
            '@_subtype': text(r, 'SubType'),
            '@_stereotype': text(r, 'Stereotype'),
          },
          labels: {
            '@_lt':
              text(r, 'Top_Start_Label') ||
              `${text(r, 'PDATA4')}: ${text(r, 'Name')}`,
            '@_mt': text(r, 'Top_Mid_Label'),
            '@_mb': text(r, 'Btm_Mid_Label') || text(r, 'Name'),
          },
          appearance: { '@_seqno': text(r, 'SeqNo') },
          extendedProperties: extra,
        };
      });
    const connections = new XmiConnectionExtractor().extractConnections(
      [],
      { 'xmi:Extension': { connectors: { connector: connectors } } },
      nodes,
      new Map(),
    );
    for (const connection of connections) {
      const row = links.find(
        (r) => connectorIds.get(Number(r.Connector_ID)) === connection.id,
      )!;
      const appearance = style(text(row, 'LinkStyle'));
      const tree: Record<string, string> = {
        V: 'tree_vertical',
        H: 'tree_horizontal',
        LV: 'lateral_vertical',
        LH: 'lateral_horizontal',
        OS: 'orthogonal_square',
        OR: 'orthogonal_rounded',
      };
      connection.lineStyle =
        tree[appearance.TREE] ??
        ({ '1': 'straight', '2': 'segment', '3': 'segment', '4': 'bezier' }[
          appearance.Mode ?? text(row, 'RouteStyle')
        ] ||
          connection.lineStyle);
    }
    for (const connection of connections) {
      for (const [index, message] of (connection.messages ?? []).entries()) {
        const original = links.find(
          (row) =>
            row.Connector_Type === 'Collaboration' &&
            connectorIds.get(Number(row.SourceIsAggregate)) === connection.id &&
            text(row, 'PDATA4') === message.sequenceNumber,
        );
        message.id = original
          ? connectorIds.get(Number(original.Connector_ID))
          : `${connection.id}:message:${index}`;
        if (
          original &&
          original.LineColor !== null &&
          Number(original.LineColor) >= 0
        )
          message.color = XmiUtils.eaColorToHex(Number(original.LineColor));
      }
    }
    const missing = links.filter(
      (r) =>
        r.Connector_Type !== 'Collaboration' &&
        !connections.some(
          (c) => c.id === connectorIds.get(Number(r.Connector_ID)),
        ),
    );
    if (missing.length)
      warnings.push(
        `${missing.length} relaciones no se pueden representar en el editor.`,
      );
    const ast = {
      name: text(diagram, 'Name'),
      diagramType,
      nodes: [...nodes.values()],
      connections,
      defaultLineStyle: 'segment',
    };
    return {
      ast,
      preview: {
        id,
        name: ast.name,
        packageName: text(diagram, 'PackageName'),
        type: diagramType || eaType,
        nodeCount: nodes.size,
        connectionCount: connections.length,
        warnings: [...new Set(warnings)],
        supported,
      },
    };
  }
}
