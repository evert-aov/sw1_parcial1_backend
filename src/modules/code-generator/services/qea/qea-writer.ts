import { randomUUID } from 'node:crypto';
import type { Database, SqlValue } from 'sql.js';
import { XMLParser } from 'fast-xml-parser';

type XmlNode = Record<string, unknown>;
/** Lee colecciones XML sin depender de si contienen uno o varios elementos. */
function children(node: XmlNode, key: string): XmlNode[] {
  const value = node[key];
  return (Array.isArray(value) ? value : [value]).filter((item): item is XmlNode => !!item && typeof item === 'object');
}
/** Devuelve un hijo opcional del documento generado internamente. */
function child(node: XmlNode, key: string): XmlNode { return children(node, key)[0] ?? {}; }
/** Obtiene un atributo XML como texto. */
function attr(node: XmlNode, key: string, fallback = ''): string { return String(node[`@_${key}`] ?? fallback); }
/** Convierte una identidad XMI de XMI/QEA al GUID almacenado en SQLite. */
function guid(id: string): string { return `{${id.replace(/^(EAID_|EAPK_)/, '').replace(/_/g, '-')}}`; }
/** Descompone geometría y apariencia de XMI/QEA conservando sus valores de texto. */
function fields(value: string): Record<string, string> {
  return Object.fromEntries(value.split(';').filter(part => part.includes('=')).map(part => {
    const split = part.indexOf('='); return [part.slice(0, split), part.slice(split + 1)];
  }));
}

/** Indexa el modelo UML para recuperar parámetros y tipos que no aparecen en la extensión gráfica. */
function indexModel(node: XmlNode, result = new Map<string, XmlNode>()): Map<string, XmlNode> {
  const id = attr(node, 'xmi:id');
  if (id) result.set(id, node);
  for (const key of Object.keys(node)) {
    if (!key.startsWith('@_')) for (const nested of children(node, key)) indexModel(nested, result);
  }
  return result;
}

/** Materializa la extensión EA del XMI en una copia privada de la plantilla oficial. */
export class QeaWriter {
  constructor(private readonly db: Database) {}

  /** Inserta valores enlazados; los nombres de tablas y columnas son constantes internas. */
  private insert(table: string, values: Record<string, SqlValue>): number {
    const keys = Object.keys(values);
    this.db.run(`INSERT INTO ${table} (${keys.map(key => `"${key}"`).join(',')}) VALUES (${keys.map(() => '?').join(',')})`, Object.values(values));
    return Number(this.db.exec('SELECT last_insert_rowid()')[0].values[0][0]);
  }

  /** Agrega un diagrama autorizado como paquete independiente bajo la raíz Model. */
  append(xmi: string): void {
    const root = child(new XMLParser({ ignoreAttributes: false, parseAttributeValue: false }).parse(xmi) as XmlNode, 'xmi:XMI');
    const modelIndex = indexModel(root);
    const ext = child(root, 'xmi:Extension');
    const elements = children(child(ext, 'elements'), 'element');
    const diagrams = children(child(ext, 'diagrams'), 'diagram');
    if (!elements.length || !diagrams.length) throw new Error('Missing EA model or diagram extension');
    const packages = new Map<string, number>();
    const objects = new Map<string, number>();
    const connectors = new Map<string, number>();
    const diagramIds = new Map<string, number>();
    // Los paquetes de XMI/QEA tienen registro propio y un objeto asociado que apunta a él mediante PDATA1.
    for (const element of elements) {
      if (attr(child(element, 'properties'), 'sType') !== 'Package') continue;
      const id = attr(element, 'xmi:idref');
      packages.set(id, this.insert('t_package', { Name: attr(element, 'name'), Parent_ID: 1, ea_guid: guid(id) }));
    }
    const firstPackage = packages.values().next().value;
    if (!firstPackage) throw new Error('Missing exported package');
    for (const element of elements) {
      const id = attr(element, 'xmi:idref');
      const props = child(element, 'properties');
      const model = child(element, 'model');
      const type = attr(props, 'sType', 'Class');
      const appearance = fields(attr(child(element, 'style'), 'appearance'));
      const packageId = packages.get(attr(model, 'package')) ?? firstPackage;
      if (packages.has(id)) this.db.run('UPDATE t_package SET Parent_ID=? WHERE Package_ID=?', [packageId === packages.get(id) ? 1 : packageId, packages.get(id)!]);
      const objectId = this.insert('t_object', {
        Object_Type: type, Name: attr(element, 'name'), ea_guid: guid(id),
        Package_ID: packages.get(id) === packageId ? 1 : packageId,
        PDATA1: packages.has(id) ? String(packages.get(id)) : '',
        Stereotype: attr(props, 'stereotype'), NType: Number(attr(props, 'nType', '0')),
        Note: attr(props, 'documentation'), Scope: attr(element, 'scope', 'Public'),
        Author: 'UML Studio', Status: 'Proposed', ParentID: 0,
        Backcolor: Number(appearance.BackColor ?? -1), Bordercolor: Number(appearance.BorderColor ?? -1),
        Fontcolor: Number(appearance.FontColor ?? -1), BorderWidth: Number(appearance.BorderWidth ?? -1),
      });
      objects.set(id, objectId);
      // EA distingue la identidad del paquete (EAPK) de la de su objeto gráfico (EAID).
      // Solo se admite el alias explícito del XMI, sin fabricar referencias inexistentes.
      const packageObjectId = attr(model, 'package2');
      if (type === 'Package' && packageObjectId) {
        const existing = objects.get(packageObjectId);
        if (existing && existing !== objectId) throw new Error(`Conflicting QEA package alias: ${packageObjectId}`);
        objects.set(packageObjectId, objectId);
      }
      for (const attribute of children(child(element, 'attributes'), 'attribute')) {
        this.insert('t_attribute', { Object_ID: objectId, Name: attr(attribute, 'name'), Scope: attr(attribute, 'scope', 'Private'),
          Type: attr(child(attribute, 'properties'), 'type'), ea_guid: guid(attr(attribute, 'xmi:idref')), Pos: Number(attr(child(attribute, 'containment'), 'position', '0')) });
      }
      for (const operation of children(child(element, 'operations'), 'operation')) {
        const operationId = this.insert('t_operation', { Object_ID: objectId, Name: attr(operation, 'name'), Scope: attr(operation, 'scope', 'Public'),
          Type: attr(child(operation, 'type'), 'type', 'void'), ea_guid: guid(attr(operation, 'xmi:idref')), Pos: Number(attr(child(operation, 'properties'), 'position', '0')) });
        const position = Number(attr(child(operation, 'properties'), 'position', '0'));
        const semantic = children(modelIndex.get(id) ?? {}, 'ownedOperation')[position] ?? {};
        for (const [index, parameter] of children(semantic, 'ownedParameter').entries()) {
          if (attr(parameter, 'direction') === 'return') continue;
          const typeRef = attr(parameter, 'type');
          this.insert('t_operationparams', { OperationID: operationId, Name: attr(parameter, 'name'),
            Type: attr(modelIndex.get(typeRef) ?? {}, 'name', typeRef.replace(/^EAJava_/, '')),
            Kind: attr(parameter, 'direction', 'in'), Pos: index, ea_guid: `{${randomUUID().toUpperCase()}}` });
        }
      }
    }
    for (const diagram of diagrams) {
      diagramIds.set(attr(diagram, 'xmi:id'), this.insert('t_diagram', {
        Package_ID: packages.get(attr(child(diagram, 'model'), 'package')) ?? firstPackage,
        Name: attr(child(diagram, 'properties'), 'name'), Diagram_Type: attr(child(diagram, 'properties'), 'type'),
        ea_guid: guid(attr(diagram, 'xmi:id')), Author: 'UML Studio',
        PDATA: attr(child(diagram, 'style1'), 'value'), StyleEx: attr(child(diagram, 'style2'), 'value'),
        Swimlanes: attr(child(diagram, 'swimlanes'), 'value'),
      }));
    }
    const links = children(child(ext, 'connectors'), 'connector');
    for (const link of links) {
      const source = child(link, 'source'); const target = child(link, 'target');
      const sourceId = objects.get(attr(source, 'xmi:idref')); const targetId = objects.get(attr(target, 'xmi:idref'));
      if (!sourceId || !targetId) {
        throw new Error(`QEA connector ${attr(link, 'xmi:idref')} references missing object(s): ${[
          !sourceId ? attr(source, 'xmi:idref') : '', !targetId ? attr(target, 'xmi:idref') : '',
        ].filter(Boolean).join(', ')}`);
      }
      const props = child(link, 'properties'); const appearance = child(link, 'appearance');
      const extra = child(link, 'extendedProperties'); const labels = child(link, 'labels');
      const aggregate = attr(child(source, 'type'), 'aggregation');
      const values: Record<string, SqlValue> = {
        Name: attr(props, 'name'), Connector_Type: attr(props, 'ea_type'), Direction: attr(props, 'direction'),
        Start_Object_ID: sourceId, End_Object_ID: targetId, ea_guid: guid(attr(link, 'xmi:idref')),
        SourceCard: attr(child(source, 'type'), 'multiplicity'), DestCard: attr(child(target, 'type'), 'multiplicity'),
        SourceRole: attr(child(source, 'role'), 'name'), DestRole: attr(child(target, 'role'), 'name'),
        SourceIsAggregate: aggregate === 'composite' ? 2 : aggregate === 'shared' ? 1 : 0,
        SourceStyle: attr(child(source, 'style'), 'value'), DestStyle: attr(child(target, 'style'), 'value'),
        RouteStyle: Number(attr(appearance, 'linemode', '3')), LineColor: Number(attr(appearance, 'linecolor', '-1')),
        SeqNo: Number(attr(appearance, 'seqno', '0')), StateFlags: attr(extra, 'stateflags'),
        DiagramID: diagramIds.get(attr(extra, 'diagram')) ?? 0,
        Top_Start_Label: attr(labels, 'lt'), Top_Mid_Label: attr(labels, 'mt'), Top_End_Label: attr(labels, 'rt'),
        Btm_Start_Label: attr(labels, 'lb'), Btm_Mid_Label: attr(labels, 'mb'), Btm_End_Label: attr(labels, 'rb'),
      };
      for (let i = 1; i <= 5; i++) values[`PDATA${i}`] = attr(extra, `privatedata${i}`);
      connectors.set(attr(link, 'xmi:idref'), this.insert('t_connector', values));
    }
    for (const link of links) {
      const parent = attr(child(link, 'extendedProperties'), 'message_link');
      if (!parent) continue;
      if (!connectors.has(parent)) throw new Error('Missing communication message parent');
      this.db.run('UPDATE t_connector SET SourceIsAggregate=? WHERE Connector_ID=?', [connectors.get(parent)!, connectors.get(attr(link, 'xmi:idref'))!]);
    }
    for (const diagram of diagrams) {
      const diagramId = diagramIds.get(attr(diagram, 'xmi:id'))!;
      for (const item of children(child(diagram, 'elements'), 'element')) {
        const subject = attr(item, 'subject'); const geometry = attr(item, 'geometry'); const position = fields(geometry);
        if (objects.has(subject)) {
          this.insert('t_diagramobjects', { Diagram_ID: diagramId, Object_ID: objects.get(subject)!,
            RectLeft: Number(position.Left), RectRight: Number(position.Right), RectTop: -Number(position.Top), RectBottom: -Number(position.Bottom),
            Sequence: Number(attr(item, 'seqno', '0')), ObjectStyle: attr(item, 'style') });
        } else if (connectors.has(subject)) {
          this.insert('t_diagramlinks', { DiagramID: diagramId, ConnectorID: connectors.get(subject)!,
            Geometry: geometry.replace(/(?:^|;)Path=[^;]*;?/, ';'), Path: position.Path ?? '', Style: attr(item, 'style'), Hidden: 0 });
        } else throw new Error('QEA diagram references an unknown subject');
      }
    }
  }

  /** Personaliza únicamente la raíz de la copia, sin alterar la plantilla distribuida. */
  setRootName(name: string): void {
    this.db.run('UPDATE t_package SET Name=?, ea_guid=? WHERE Package_ID=1', [name, `{${randomUUID().toUpperCase()}}`]);
  }
}
