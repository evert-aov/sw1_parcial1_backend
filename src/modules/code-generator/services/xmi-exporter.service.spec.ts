import { Test, TestingModule } from '@nestjs/testing';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { XmiUtils } from './xmi/xmi-utils';
import { XmiExporterService, DiagramAstData } from './xmi-exporter.service';

describe('XmiExporterService', () => {
  let service: XmiExporterService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [XmiExporterService],
    }).compile();

    service = module.get<XmiExporterService>(XmiExporterService);
  });

  it.each([
    ['straight', '1', undefined], ['bezier', '4', undefined],
    ['segment', '3', undefined], ['orthogonal_square', '3', 'OS'],
    ['orthogonal_rounded', '3', 'OR'], ['tree_vertical', '3', 'V'],
    ['tree_horizontal', '3', 'H'], ['lateral_vertical', '3', 'LV'],
    ['lateral_horizontal', '3', 'LH'], ['adaptive-curve', '3', 'OR'],
  ])('exports EA routing for %s and inherits the diagram default', (lineStyle, mode, tree) => {
    const diagram: DiagramAstData = {
      name: 'Routing', defaultLineStyle: lineStyle,
      nodes: ['a', 'b'].map((id, index) => ({
        id, name: id, position: { x: index * 300, y: 100 }, attributes: [], methods: [],
      })),
      connections: [{ id: 'link', sourceId: 'a', targetId: 'b', type: 'association' }],
    };
    const expected = `Mode=${mode};${tree ? `TREE=${tree};` : ''}EOID=`;
    expect(service.exportToXmi(diagram)).toContain(expected);
    diagram.defaultLineStyle = 'segment';
    diagram.connections[0].lineStyle = lineStyle;
    expect(service.exportToXmi(diagram)).toContain(expected);
    expect(XmiUtils.mapLineStyleToEaMode(lineStyle?.replace(/_/g, '-')))
      .toEqual(XmiUtils.mapLineStyleToEaMode(lineStyle));
  });

  it.each([[174, '484:-205$', 'EDGE=3'], [11, '484:-51$', 'EDGE=1']])(
    'exports explicit lateral elbows matching the EA reference at y=%s', (y, path, edge) => {
      const xml = service.exportToXmi({
        name: 'EA communication reference', diagramType: 'communication',
        nodes: [
          { id: 'source', name: 'Controller', position: { x: 459, y: 73 } },
          { id: 'target', name: 'Repository', position: { x: 706, y: Number(y) } },
        ],
        connections: [{ id: 'link', sourceNodeId: 'source', targetNodeId: 'target',
          type: 'association', lineStyle: 'lateral_horizontal', messages: [
            { sequenceNumber: '1', functionName: 'create', direction: 'forward' },
            { sequenceNumber: '2', functionName: 'update', direction: 'forward' },
            { sequenceNumber: '3', functionName: 'result', direction: 'reverse' },
          ] }],
      });
      expect(XMLValidator.validate(xml)).toBe(true);
      expect(xml).toContain(`Path=${path};`);
      expect(xml).toContain(`${edge};$LLB=`);
      const geometries = [...xml.matchAll(/privatedata5="([^"]+)"/g)].map(match => match[1]);
      expect(new Set(geometries).size).toBe(3);
      for (const geometry of geometries) {
        expect(xml).toContain(`geometry="${geometry}$LLB=`);
        const fields = Object.fromEntries(geometry.split(';').filter(Boolean).map(field => field.split('=')));
        expect(Math.abs(Number(fields.EX) - Number(fields.SX))).toBe(30);
        expect(fields.SY).toBe(fields.EY);
      }
    },
  );

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should export a UML diagram to complete XMI 2.1 with herramientas CASE (XMI 2.1) diagrams section', () => {
    const mockDiagram: DiagramAstData = {
      name: 'SistemaVentas',
      defaultLineStyle: 'segment',
      nodes: [
        {
          id: 'node_user',
          name: 'Usuario',
          position: { x: 100, y: 150 },
          width: 220,
          height: 140,
          attributes: [
            { name: 'id', type: 'UUID', visibility: 'private', isPk: true },
            { name: 'email', type: 'String', visibility: 'private' },
          ],
          methods: [
            { name: 'getEmail', returnType: 'String', visibility: 'public', parameters: '' },
          ],
        },
        {
          id: 'node_order',
          name: 'Pedido',
          position: { x: 450, y: 150 },
          width: 220,
          height: 140,
          attributes: [
            { name: 'id', type: 'UUID', visibility: 'private', isPk: true },
            { name: 'total', type: 'Double', visibility: 'private' },
          ],
          methods: [],
        },
      ],
      connections: [
        {
          id: 'conn_1',
          sourceNodeId: 'node_user',
          targetNodeId: 'node_order',
          type: 'composition',
          name: 'realiza',
          sourceMultiplicity: '1',
          targetMultiplicity: '0..*',
        },
      ],
    };

    const xml = service.exportToXmi(mockDiagram);

    expect(xml).toContain('<?xml version="1.0" encoding="windows-1252"?>');
    expect(xml).toContain('<xmi:XMI xmlns:xmi="http://schema.omg.org/spec/XMI/2.1"');
    expect(xml).toContain('<xmi:Documentation exporter="Enterprise Architect"');
    expect(xml).toContain('<uml:Model xmi:type="uml:Model"');
    expect(xml).toContain('<packagedElement xmi:type="uml:Class"');
    expect(xml).toContain('name="Usuario"');
    expect(xml).toContain('name="Pedido"');
    expect(xml).toContain('name="id"');
    expect(xml).toContain('name="total"');
    expect(xml).toContain('name="email" visibility="private" isStatic="false" isReadOnly="false" isDerived="false" isOrdered="false" isUnique="true"');
    expect(xml).not.toContain('isUnique="false"');
    expect(xml).toContain('<packagedElement xmi:type="uml:Association"');
    expect(xml).toContain('<xmi:Extension extender="Enterprise Architect"');
    expect(xml).toContain('<connectors>');
    expect(xml).toContain('<connector');
    expect(xml).toContain('<diagrams>');
    expect(xml).toContain('<diagram');
    expect(xml).toContain('Left=100;Top=150;Right=320;Bottom=290;');
    expect(xml).toContain('Left=450;Top=150;Right=670;Bottom=290;');
  });

  it('should export an AssociationClass intermediate table with EA associationclass links and metadata', () => {
    const mockDiagram: DiagramAstData = {
      name: 'VentasAssoc',
      nodes: [
        {
          id: 'node_order',
          name: 'Order',
          position: { x: 50, y: 100 },
          width: 200,
          height: 120,
          attributes: [{ name: 'id', type: 'UUID', isPk: true }],
        },
        {
          id: 'node_prod',
          name: 'Products',
          position: { x: 500, y: 100 },
          width: 200,
          height: 120,
          attributes: [{ name: 'id', type: 'UUID', isPk: true }],
        },
        {
          id: 'anchor_1',
          name: '',
          position: { x: 300, y: 160 },
          width: 14,
          height: 14,
          isAnchor: true,
        },
        {
          id: 'node_order_prod',
          name: 'OrderProduct',
          position: { x: 250, y: 300 },
          width: 220,
          height: 120,
          attributes: [
            { name: 'orderId', type: 'UUID' },
            { name: 'productId', type: 'UUID' },
            { name: 'quantity', type: 'int' },
          ],
          assocMainConnId: 'conn_order_prod_main',
        },
      ],
      connections: [
        {
          id: 'conn_order_prod_main',
          sourceNodeId: 'node_order',
          targetNodeId: 'node_prod',
          type: 'association',
          name: 'Order_Products',
          sourceMultiplicity: '*',
          targetMultiplicity: '*',
          assocAnchorNodeId: 'anchor_1',
        },
        {
          id: 'conn_dashed_1',
          sourceNodeId: 'anchor_1',
          targetNodeId: 'node_order_prod',
          type: 'association_class',
          name: '«link»',
        },
      ],
    };

    const xml = service.exportToXmi(mockDiagram);

    // AssociationClass packagedElement in uml:Model
    expect(xml).toContain('<packagedElement xmi:type="uml:AssociationClass"');
    expect(xml).toContain('name="OrderProduct"');
    expect(xml).toContain('name="quantity"');

    // Should NOT emit a duplicate uml:Association in uml:Model
    expect(xml).not.toContain('<packagedElement xmi:type="uml:Association"');

    // Element in EA extension with sType="Class", nType="17" and conID pointing to connector
    expect(xml).toContain('sType="Class" nType="17"');
    expect(xml).toContain('conID="');

    // Connector in EA extension with ea_type="Association", subtype="Class", and extendedProperties associationclass
    expect(xml).toContain('properties ea_type="Association" subtype="Class"');
    expect(xml).toContain('<extendedProperties virtualInheritance="0" associationclass="');
    expect(xml).toContain('<labels/>');
  });

  it('should export a Class Analysis diagram with Actor, BCE stereotypes, and custom profiles correctly', () => {
    const mockDiagram: DiagramAstData = {
      name: 'AnalisisCU02',
      diagramType: 'class_analysis',
      nodes: [
        {
          id: 'actor_anfitrion',
          name: 'Ingeniero Anfitrión',
          nodeType: 'actor',
          position: { x: 50, y: 100 },
          width: 65,
          height: 95,
          attributes: [],
          methods: [],
        },
        {
          id: 'node_view',
          name: 'ProjectView',
          nodeType: 'boundary',
          position: { x: 200, y: 80 },
          width: 180,
          height: 120,
          attributes: [],
          methods: [],
        },
        {
          id: 'node_controller',
          name: 'ProjectController',
          nodeType: 'control',
          position: { x: 450, y: 80 },
          width: 180,
          height: 120,
          attributes: [],
          methods: [],
        },
        {
          id: 'node_project',
          name: 'Project',
          nodeType: 'entity',
          position: { x: 700, y: 80 },
          width: 180,
          height: 120,
          attributes: [{ name: 'id', type: 'UUID', isPk: true }],
          methods: [],
        },
      ],
      connections: [
        {
          id: 'conn_actor_view',
          sourceNodeId: 'actor_anfitrion',
          targetNodeId: 'node_view',
          type: 'association',
        },
        {
          id: 'conn_view_ctrl',
          sourceNodeId: 'node_view',
          targetNodeId: 'node_controller',
          type: 'association',
        },
        {
          id: 'conn_ctrl_proj',
          sourceNodeId: 'node_controller',
          targetNodeId: 'node_project',
          type: 'association',
        },
      ],
    };

    const xml = service.exportToXmi(mockDiagram);

    // Actor in uml:Model and EA Extension
    expect(xml).toContain('<packagedElement xmi:type="uml:Actor"');
    expect(xml).toContain('name="Ingeniero Anfitrión"');
    expect(xml).toContain('sType="Actor"');

    // BCE Classes with proper EA stereotypes
    expect(xml).toContain('stereotype="boundary"');
    expect(xml).toContain('stereotype="control"');
    expect(xml).toContain('stereotype="entity"');

    const tree = new XMLParser({ ignoreAttributes: false }).parse(xml)['xmi:XMI'];
    expect(tree['uml:Model'].packagedElement.profileApplication['@_appliedProfile'])
      .toBe(tree['uml:Profile']['@_xmi:id']);
    expect(tree['thecustomprofile:boundary']['@_base_Class']).toBeTruthy();
    // Custom profile application and declaration
    expect(xml).toContain('xmlns:thecustomprofile="http://www.sparxsystems.com/profiles/thecustomprofile/1.0"');
    expect(xml).toContain('<thecustomprofile:boundary base_Class="');
    expect(xml).toContain('<thecustomprofile:control base_Class="');
    expect(xml).toContain('<thecustomprofile:entity base_Class="');
    expect(xml).toContain('<uml:Profile');

    // Connectors linking Actor to Boundary
    expect(xml).toContain('type="Actor"');
    expect(xml).toContain('type="Class"');
    expect(xml).toContain('<properties ea_type="Association"');
  });

  it('should export a Use Case diagram with Actor, UseCase, extend, include, and EA extensions', () => {
    const mockDiagram: DiagramAstData = {
      name: 'DiagramaCasosDeUso',
      diagramType: 'use_case',
      nodes: [
        {
          id: 'actor_1',
          name: 'Cliente',
          nodeType: 'actor',
          position: { x: 50, y: 100 },
        },
        {
          id: 'uc_1',
          name: 'CU-01. Realizar Pedido',
          nodeType: 'use_case',
          position: { x: 250, y: 100 },
          width: 140,
          height: 70,
        },
        {
          id: 'uc_2',
          name: 'CU-02. Validar Stock',
          nodeType: 'use_case',
          position: { x: 450, y: 50 },
          width: 140,
          height: 70,
        },
        {
          id: 'uc_3',
          name: 'CU-03. Aplicar Cupon',
          nodeType: 'use_case',
          position: { x: 450, y: 180 },
          width: 140,
          height: 70,
        },
      ],
      connections: [
        {
          id: 'c_assoc',
          sourceNodeId: 'actor_1',
          targetNodeId: 'uc_1',
          type: 'association',
        },
        {
          id: 'c_inc',
          sourceNodeId: 'uc_1',
          targetNodeId: 'uc_2',
          type: 'include',
          name: '«include»',
        },
        {
          id: 'c_ext',
          sourceNodeId: 'uc_3',
          targetNodeId: 'uc_1',
          type: 'extend',
          name: '«extend»',
        },
      ],
    };

    const xml = service.exportToXmi(mockDiagram);

    // UML Model packaged elements
    expect(xml).toContain('<packagedElement xmi:type="uml:Actor"');
    expect(xml).toContain('name="Cliente"');
    expect(xml).toContain('<packagedElement xmi:type="uml:UseCase"');
    expect(xml).toContain('name="CU-01. Realizar Pedido"');

    // Child extend and include elements inside Use Cases
    expect(xml).toContain('<include xmi:type="uml:Include"');
    expect(xml).toContain('addition="');
    expect(xml).toContain('<extend xmi:type="uml:Extend"');
    expect(xml).toContain('extendedCase="');

    // EA Extension elements
    expect(xml).toContain('sType="UseCase"');
    expect(xml).toContain('sType="Actor"');

    // EA Connectors
    expect(xml).toContain('ea_type="UseCase" subtype="Includes" stereotype="include"');
    expect(xml).toContain('ea_type="UseCase" subtype="Extends" stereotype="extend"');
    expect(xml).toContain('mb="«include»"');
    expect(xml).toContain('mb="«extend»"');

    // EA Diagram section
    expect(xml).toContain('type="Use Case"');
    expect(xml).toContain('Left=250;Top=100;Right=455;Bottom=170;');

    // Custom profile tags for extend and include
    expect(xml).toContain('<thecustomprofile:include base_Include="');
    expect(xml).toContain('<thecustomprofile:extend base_Extend="');
    expect(xml).toContain('<packagedElement xmi:type="uml:Stereotype" xmi:id="include" name="include"');
    expect(xml).toContain('<packagedElement xmi:type="uml:Stereotype" xmi:id="extend" name="extend"');
  });

  it('should export communication diagram with vertically stacked messages and privatedata5 geometries', () => {
    const mockDiagram: DiagramAstData = {
      name: 'DiagramaComunicacion',
      diagramType: 'communication',
      nodes: [
        {
          id: 'actor_1',
          name: 'Ingeniero Anfitrion',
          nodeType: 'actor',
          position: { x: 50, y: 100 },
          width: 60,
          height: 100,
        },
        {
          id: 'boundary_1',
          name: 'ExportMenu',
          nodeType: 'boundary',
          position: { x: 300, y: 100 },
          width: 70,
          height: 70,
        },
      ],
      connections: [
        {
          id: 'conn_1',
          sourceNodeId: 'actor_1',
          targetNodeId: 'boundary_1',
          type: 'association',
          messages: [
            {
              id: 'm1',
              sequenceNumber: '1',
              functionName: 'omgXmi',
              parameters: 'diagramId',
              direction: 'forward',
            },
            {
              id: 'm2',
              sequenceNumber: '2',
              functionName: 'importXmi',
              parameters: 'file, projectId',
              direction: 'forward',
            },
            {
              id: 'm3',
              sequenceNumber: '1.3',
              functionName: 'downloadXMI',
              parameters: "'model.xmi'",
              direction: 'reverse',
              isReturn: true,
            },
          ],
        },
      ],
    };

    const xml = service.exportToXmi(mockDiagram);

    // Verify Collaboration packaged elements
    expect(xml).toContain('<packagedElement xmi:type="uml:Collaboration"');
    expect(xml).toContain('name="EA_Collaboration1"');

    // Verify EA connectors for collaboration messages
    expect(xml).toContain('ea_type="Collaboration"');
    expect(xml).toContain('labels lt="1: omgXmi(diagramId)"');
    expect(xml).toContain('labels lt="2: importXmi(file, projectId)"');
    expect(xml).toContain('labels lt="1.3: downloadXMI(&apos;model.xmi&apos;)"');

    // Verify distinct SY offsets in privatedata5 so messages are not superimposed
    expect(xml).toContain('privatedata5="SX=-25;SY=18;EX=15;EY=18;EDGE=2;"');
    expect(xml).toContain('privatedata5="SX=-25;SY=40;EX=15;EY=40;EDGE=2;"');
    expect(xml).toContain('privatedata5="SX=30;SY=-48;EX=30;EY=-48;EDGE=4;"');

    // Verify diagram elements also contain these non-zero geometry offsets
    expect(xml).toContain('geometry="SX=-25;SY=18;EX=15;EY=18;EDGE=2;$LLB=;');
    expect(xml).toContain('geometry="SX=-25;SY=40;EX=15;EY=40;EDGE=2;$LLB=;');
    expect(xml).toContain('geometry="SX=30;SY=-48;EX=30;EY=-48;EDGE=4;$LLB=;');
  });

  describe('sequence message ordering', () => {
    const makeDiagram = (): DiagramAstData => ({
      name: 'SequenceOrdering',
      diagramType: 'sequence',
      nodes: [
        { id: 'actor_1', name: 'Actor', nodeType: 'actor', position: { x: 50, y: 100 } },
        { id: 'service_1', name: 'Service', position: { x: 300, y: 100 } },
      ],
      connections: [
        {
          id: 'reply', sourceNodeId: 'service_1', targetNodeId: 'actor_1',
          sourceId: 'service_1_slot_1', targetId: 'actor_1_slot_1', type: 'reply',
          messages: [{ functionName: 'result', isReturn: true, orderIndex: 2, sequenceNumber: '1.2' }],
        },
        {
          id: 'call', sourceNodeId: 'actor_1', targetNodeId: 'service_1',
          sourceId: 'actor_1_slot_9', targetId: 'service_1_slot_9', type: 'sync',
          messages: [{ functionName: 'start', parameters: 'a < b & c', orderIndex: 0, sequenceNumber: '2' }],
        },
        {
          id: 'self', sourceNodeId: 'service_1', targetNodeId: 'service_1',
          targetId: 'service_1_slot_4', type: 'self',
          messages: [{ functionName: 'work', orderIndex: 1, sequenceNumber: '2.1' }],
        },
      ],
    });

    const parseSequence = (diagram: DiagramAstData) => {
      const xml = service.exportToXmi(diagram);
      const root = new XMLParser({
        ignoreAttributes: false,
        isArray: (name) => ['packagedElement', 'message', 'fragment', 'connector', 'element', 'lifeline', 'ownedAttribute', 'Sequence'].includes(name),
      }).parse(xml)['xmi:XMI'];
      const collaboration = root['uml:Model'].packagedElement[0].packagedElement
        .find((element: any) => element['@_xmi:type'] === 'uml:Collaboration');
      const interaction = collaboration.ownedBehavior;
      const extension = root['xmi:Extension'];
      return {
        xml,
        root,
        collaboration,
        interaction,
        extension,
        nodes: extension.diagrams.diagram.elements.element.filter((element: any) => element['@_geometry'].startsWith('Left=')),
        messages: interaction.message || [],
        fragments: interaction.fragment,
        connectors: extension.connectors.connector,
        geometry: extension.diagrams.diagram.elements.element
          .filter((element: any) => element['@_geometry'].startsWith('SX=')),
      };
    };

    const expectConsistentOrder = (result: ReturnType<typeof parseSequence>, names: string[]) => {
      expect(result.messages.map((message: any) => message['@_name'])).toEqual(names);
      expect(result.connectors.map((connector: any) => connector.properties['@_name'])).toEqual(names);
      let visualSeqNo = 0;
      result.messages.forEach((message: any, index: number) => {
        const connector = result.connectors[index];
        const geometry = result.geometry[index];
        const seqNo = index + 1;
        expect(connector['@_xmi:idref']).toBe(message['@_xmi:id']);
        expect(connector.appearance['@_seqno']).toBe(String(seqNo));
        visualSeqNo += message['@_messageSort'] === 'reply' ? 2 : 1;
        expect(connector.extendedProperties['@_privatedata5']).toContain(`SeqNo=${visualSeqNo};`);
        expect(geometry['@_subject']).toBe(message['@_xmi:id']);
        expect(geometry['@_geometry']).toBe(`${connector.extendedProperties['@_privatedata5']}Path=;`);
        expect(geometry['@_geometry']).toContain(`SeqNo=${visualSeqNo};`);
        expect(result.fragments[index * 2]['@_xmi:id']).toBe(message['@_sendEvent']);
        expect(result.fragments[index * 2 + 1]['@_xmi:id']).toBe(message['@_receiveEvent']);
      });
    };

    it('uses persisted global order, including zero, instead of slots or hierarchical labels', () => {
      const diagram = makeDiagram();
      const original = JSON.stringify(diagram);
      const result = parseSequence(diagram);
      expectConsistentOrder(result, ['start(a < b & c)', 'work', 'result()']);
      expect(result.connectors.map((connector: any) => connector.labels['@_mt'])).toEqual([
        '2: start(a < b & c)', '2.1: work', '1.2: result()',
      ]);
      expect(result.xml).toContain('labels mt="2: start(a &lt; b &amp; c)"');
      const reply = result.connectors[2].extendedProperties;
      expect(reply['@_privatedata1']).toBe('Synchronous');
      expect(reply['@_privatedata4']).toBe('1');
      expect(reply['@_stateflags']).toBe('IsReturn=true;Activation=0;');
      expect(reply['@_privatedata5']).toContain('SX=0;SY=-35;EX=0;EY=0;');
      expect(result.geometry[2]['@_geometry']).toContain('SX=0;SY=-35;EX=0;EY=0;');
      expect(JSON.stringify(diagram)).toBe(original);
    });

    it('falls back to source or target slots for legacy messages and connection names', () => {
      const diagram = makeDiagram();
      diagram.connections.forEach((connection) => {
        delete connection.messages![0].orderIndex;
        delete connection.messages![0].sequenceNumber;
      });
      diagram.connections[2].name = 'legacyWork(value)';
      delete diagram.connections[2].messages;
      const result = parseSequence(diagram);
      expectConsistentOrder(result, ['result()', 'legacyWork(value)', 'start(a < b & c)']);
      expect(result.connectors.every((connector: any) => !connector.labels)).toBe(true);
    });

    it.each([null, -1, 1.5, '0', NaN, Infinity])('ignores invalid orderIndex %p and uses slots', (invalidOrder) => {
      const diagram = makeDiagram();
      diagram.connections.forEach((connection) => {
        connection.messages![0].orderIndex = invalidOrder;
      });
      expectConsistentOrder(parseSequence(diagram), ['result()', 'work', 'start(a < b & c)']);
    });

    it('orders legacy messages with all orderIndex values zero by unordered slots', () => {
      const diagram = makeDiagram();
      diagram.connections.forEach((connection) => {
        connection.messages![0].orderIndex = 0;
      });
      expectConsistentOrder(parseSequence(diagram), ['result()', 'work', 'start(a < b & c)']);
    });

    it('preserves input order when both orderIndex and slot are equal', () => {
      const diagram = makeDiagram();
      diagram.connections.forEach((connection) => {
        connection.messages![0].orderIndex = 0;
        connection.sourceId = `${connection.sourceNodeId}_slot_4`;
        connection.targetId = `${connection.targetNodeId}_slot_4`;
      });
      expectConsistentOrder(parseSequence(diagram), ['result()', 'start(a < b & c)', 'work']);
    });

    it('uses slot fallback per message and breaks equal chronological keys by slot', () => {
      const diagram = makeDiagram();
      delete diagram.connections[0].messages![0].orderIndex;
      const result = parseSequence(diagram);
      expectConsistentOrder(result, ['start(a < b & c)', 'result()', 'work']);
    });

    const fields = (value: string): Record<string, string> => Object.fromEntries(
      value.split(';').filter(Boolean).map((field) => {
        const separator = field.indexOf('=');
        return [field.slice(0, separator), field.slice(separator + 1)];
      }),
    );

    const readEaFixture = () => new XMLParser({
      ignoreAttributes: false,
      isArray: (name) => ['packagedElement', 'message', 'fragment', 'connector', 'element', 'lifeline', 'ownedAttribute', 'Sequence'].includes(name),
    }).parse(new TextDecoder('windows-1252').decode(readFileSync(
      resolve(__dirname, '../../../../../docs/ea/ejemplos_xmi/secuencia.xml'),
    )))['xmi:XMI'];

    it('matches the real EA fixture ordering, return gaps, points, flags and element references', () => {
      const fixture = readEaFixture();
      const extension = fixture['xmi:Extension'];
      const diagramElements = extension.diagrams.diagram.elements.element;
      const eaNodes = extension.elements.element.filter((node: any) => node.properties['@_sType'] !== 'Package');
      const eaConnectors = extension.connectors.connector;
      const diagram: DiagramAstData = {
        name: 'EA fixture sequence', diagramType: 'sequence',
        nodes: eaNodes.map((node: any) => {
          const geometry = fields(diagramElements.find((e: any) => e['@_subject'] === node['@_xmi:idref'])['@_geometry']);
          return {
            id: node['@_xmi:idref'], name: node['@_name'],
            nodeType: node.properties['@_sType'] === 'Actor' ? 'actor' : 'lifeline',
            position: { x: Number(geometry.Left), y: Number(geometry.Top) },
            width: Number(geometry.Right) - Number(geometry.Left),
          };
        }),
        // El fixture agrupa por emisor, no por cronología: el exportador debe reordenarlo.
        connections: eaConnectors.map((connector: any) => {
          const props = connector.extendedProperties;
          return {
            id: connector['@_xmi:idref'], sourceNodeId: connector.source['@_xmi:idref'],
            targetNodeId: connector.target['@_xmi:idref'],
            type: props['@_privatedata4'] === '1' ? 'reply' : 'sync',
            messages: [{
              functionName: connector.properties['@_name'],
              parameters: fields(props['@_privatedata2'] || '').paramsDlg || '',
              orderIndex: Number(connector.appearance['@_seqno']) - 1,
            }],
          };
        }),
      };
      const original = JSON.stringify(diagram);
      const result = parseSequence(diagram);
      const chronological = [...eaConnectors].sort((a: any, b: any) => Number(a.appearance['@_seqno']) - Number(b.appearance['@_seqno']));
      expect(chronological.map((c: any) => Number(c.appearance['@_seqno']))).toEqual(Array.from({ length: 14 }, (_, i) => i + 1));
      expect(chronological.map((c: any) => Number(fields(c.extendedProperties['@_privatedata5']).SeqNo)))
        .toEqual([1, 2, 3, 4, 5, 7, 8, 9, 10, 12, 13, 14, 15, 17]);
      expectConsistentOrder(result, chronological.map((c: any) => c.labels['@_mt'].trim()));
      chronological.forEach((reference: any, index: number) => {
        const connector = result.connectors[index];
        const props = connector.extendedProperties;
        const expected = reference.extendedProperties;
        expect(props['@_diagram']).toBe(result.extension.diagrams.diagram['@_xmi:id']);
        expect(fields(props['@_privatedata5']).SeqNo).toBe(fields(expected['@_privatedata5']).SeqNo);
        expect(props['@_sequence_points']).toBe(expected['@_sequence_points']);
        expect(props['@_privatedata1']).toBe(expected['@_privatedata1']);
        expect(props['@_privatedata3']).toBe(expected['@_privatedata3']);
        expect(props['@_privatedata4']).toBe(expected['@_privatedata4']);
        expect(fields(props['@_stateflags'])).toMatchObject(fields(expected['@_stateflags']));
        const style = fields(result.geometry[index]['@_style']);
        expect(style.SOID).toBe(connector.source['@_xmi:idref'].slice(5, 13));
        expect(style.EOID).toBe(connector.target['@_xmi:idref'].slice(5, 13));
        // En el fixture también son fragmentos del GUID, no hashes DUID.
        const referenceGeometry = diagramElements.find((e: any) => e['@_subject'] === reference['@_xmi:idref']);
        expect(fields(referenceGeometry['@_style']).SOID).toBe(reference.source['@_xmi:idref'].slice(5, 13));
        expect(fields(referenceGeometry['@_style']).EOID).toBe(reference.target['@_xmi:idref'].slice(5, 13));
      });
      expect(XMLValidator.validate(result.xml)).toBe(true);
      expect(JSON.stringify(diagram)).toBe(original);
    });

    it('separates the Actor classifier from its lifeline and resolves all UML and EA references', () => {
      const result = parseSequence(makeDiagram());
      const packagedElements = result.root['uml:Model'].packagedElement[0].packagedElement;
      const actor = packagedElements.find((e: any) => e['@_xmi:type'] === 'uml:Actor');
      const lifeline = result.interaction.lifeline.find((e: any) => e['@_name'] === 'Actor');
      expect(lifeline['@_xmi:id']).not.toBe(actor['@_xmi:id']);
      expect(lifeline['@_xmi:id']).toMatch(/^EAID_LL_/);
      const property = result.collaboration.ownedAttribute.find((e: any) => e['@_xmi:id'] === lifeline['@_represents']);
      expect(property.type['@_xmi:idref']).toBe(actor['@_xmi:id']);
      const fixture = readEaFixture();
      const fixtureElements = fixture['uml:Model'].packagedElement[0].packagedElement;
      const fixtureActor = fixtureElements.find((e: any) => e['@_xmi:type'] === 'uml:Actor');
      const fixtureCollaboration = fixtureElements.find((e: any) => e['@_xmi:type'] === 'uml:Collaboration');
      const fixtureProperty = fixtureCollaboration.ownedAttribute.find((e: any) => e.type);
      expect(fixtureProperty.type['@_xmi:idref']).toBe(fixtureActor['@_xmi:id']);
      const fixtureLifeline = fixtureCollaboration.ownedBehavior.lifeline.find((e: any) => e['@_represents'] === fixtureProperty['@_xmi:id']);
      expect(fixtureLifeline['@_xmi:id']).not.toBe(fixtureActor['@_xmi:id']);

      const ids: string[] = [];
      const refs: string[] = [];
      const visit = (value: any) => {
        if (!value || typeof value !== 'object') return;
        if (value['@_xmi:id']) ids.push(value['@_xmi:id']);
        for (const key of ['@_xmi:idref', '@_represents', '@_covered', '@_sendEvent', '@_receiveEvent']) {
          if (value[key]) refs.push(value[key]);
        }
        Object.values(value).forEach(visit);
      };
      visit(result.root['uml:Model']);
      expect(new Set(ids).size).toBe(ids.length);
      expect(refs.every((ref) => ids.includes(ref))).toBe(true);
      const actorElement = result.extension.elements.element.find((e: any) => e['@_xmi:idref'] === actor['@_xmi:id']);
      expect(actorElement.links.Association).toBeUndefined();
      expect(actorElement.links.Sequence).toHaveLength(2);
      const connectorIds = result.connectors.map((c: any) => c['@_xmi:idref']);
      actorElement.links.Sequence.forEach((link: any) => expect(connectorIds).toContain(link['@_xmi:id']));
      expect(result.fragments[0]['@_covered']).toBe(lifeline['@_xmi:id']);
      expect(result.connectors[0].source['@_xmi:idref']).toBe(actor['@_xmi:id']);
      expect(result.connectors.every((c: any) => !c['@_xmi:id'])).toBe(true);
    });

    it('exports async calls, creation lifecycle and self calls without confusing function names with message types', () => {
      const diagram = makeDiagram();
      diagram.connections[1].type = 'async';
      diagram.connections[2].messages![0].type = 'create';
      diagram.connections[2].sourceNodeId = 'actor_1';
      const result = parseSequence(diagram);
      expect(result.messages.map((m: any) => m['@_messageSort'])).toEqual(['asynchCall', 'createMessage', 'reply']);
      expect(result.connectors[0].extendedProperties['@_privatedata1']).toBe('Asynchronous');
      expect(result.connectors[1].extendedProperties['@_privatedata1']).toBe('Synchronous');
      expect(result.connectors[1].properties['@_subtype']).toBe('New');
      expect(result.connectors[1].extendedProperties['@_privatedata3']).toBe('Call');
      expect(result.connectors[1].extendedProperties['@_stateflags']).toContain('Initiate=1;');
      expect(fields(result.geometry[1]['@_geometry']).SY).toBe('1');
      const createdNode = result.nodes.find((n: any) => n['@_subject'] === result.connectors[1].target['@_xmi:idref']);
      expect(Number(fields(createdNode['@_geometry']).Top)).toBe(144);
      expect(result.connectors[0].properties['@_subtype']).toBeUndefined();
      expect(result.connectors[2].extendedProperties['@_privatedata4']).toBe('1');
      expect(XMLValidator.validate(result.xml)).toBe(true);

      const self = parseSequence(makeDiagram());
      const points = fields(self.connectors[1].extendedProperties['@_sequence_points']);
      expect(points.PtStartX).toBe(points.PtEndX);
      expect(Number(points.PtEndY)).toBe(Number(points.PtStartY) - 20);
      expect(self.messages[1]['@_messageSort']).toBe('synchCall');
      const namedCreate = makeDiagram();
      namedCreate.connections[1].messages![0].functionName = 'create';
      expect(parseSequence(namedCreate).messages[0]['@_messageSort']).toBe('synchCall');
    });

    it('keeps hierarchical group colors consistent in EA appearance and diagram styles without sorting by labels', () => {
      const diagram = makeDiagram();
      const result = parseSequence(diagram);
      expectConsistentOrder(result, ['start(a < b & c)', 'work', 'result()']);
      const colors = result.connectors.map((c: any) => c.appearance['@_linecolor']);
      expect(colors).toEqual(['2', '2.1', '1.2'].map((label) => String(XmiUtils.hexToEaColor(XmiUtils.getGroupColor(label)))));
      expect(colors[0]).toBe(colors[1]);
      expect(colors[0]).not.toBe(colors[2]);
      result.geometry.forEach((geometry: any, index: number) => expect(fields(geometry['@_style']).Color).toBe(colors[index]));
    });

    it('ordena el seqno de participantes de izquierda a derecha aunque los nodos lleguen invertidos', () => {
      const diagram = makeDiagram();
      diagram.nodes.reverse();
      const result = parseSequence(diagram);
      expect(result.nodes.map((node: any) => Number(node['@_geometry'].match(/Left=(\d+)/)[1]))).toEqual([50, 300]);
      expect(result.nodes.map((node: any) => node['@_seqno'])).toEqual(['1', '2']);
      expect(diagram.nodes.map((node) => node.id)).toEqual(['service_1', 'actor_1']);
    });

    it('extends lifelines past the final message and preserves zero positions and node colors', () => {
      const diagram = makeDiagram();
      diagram.nodes[0].position.x = 0;
      diagram.nodes[0].color = '#123456';
      diagram.nodes[1].color = '#abcdef';
      diagram.connections = Array.from({ length: 30 }, (_, index) => ({
        id: `call_${index}`, sourceNodeId: 'actor_1', targetNodeId: 'service_1', type: 'sync',
        messages: [{ functionName: `call${index}`, orderIndex: index }],
      }));
      const result = parseSequence(diagram);
      expect(fields(result.nodes[0]['@_geometry']).Left).toBe('0');
      const lastPoints = fields(result.connectors[29].extendedProperties['@_sequence_points']);
      result.nodes.forEach((node: any, index: number) => {
        expect(Number(fields(node['@_geometry']).Bottom)).toBeGreaterThan(-Number(lastPoints.PtEndY));
        expect(fields(node['@_style']).BCol).toBe(String(XmiUtils.hexToEaColor(diagram.nodes[index].color)));
      });
      expect(fields(result.connectors[1].extendedProperties['@_stateflags']).Initiate).toBe('1');
      expect(result.connectors[0].appearance['@_linecolor']).toBe('-1');
      diagram.connections = [];
      expect(XMLValidator.validate(service.exportToXmi(diagram))).toBe(true);
    });

    it('exports Spanish accents correctly and encodes cleanly into Windows-1252', () => {
      const diagram: DiagramAstData = {
        name: 'Gestión de Proyectos',
        nodes: [
          {
            id: 'actor_anfitrion',
            name: 'Ingeniero Anfitrión',
            nodeType: 'actor',
            position: { x: 50, y: 100 },
          },
        ],
        connections: [],
      };
      const xml = service.exportToXmi(diagram);
      expect(xml).toContain('encoding="windows-1252"');
      expect(xml).toContain('Ingeniero Anfitrión');
      expect(xml).toContain('Gestión de Proyectos');

      const encoded = XmiUtils.encodeWindows1252(xml);
      // 'ó' in Windows-1252 must be 0xF3
      const textDecoded = new TextDecoder('windows-1252').decode(encoded);
      expect(textDecoded).toContain('Ingeniero Anfitrión');
      expect(textDecoded).toContain('Gestión de Proyectos');
      expect(textDecoded).not.toContain('AnfitriÃ³n');
    });

    it('exports a Package diagram with uml:Package nodes and Dependency connectors', () => {
      const packageDiagram: DiagramAstData = {
        name: 'Arquitectura de Paquetes',
        diagramType: 'package',
        nodes: [
          {
            id: 'pkg_auth',
            name: 'Autenticación y Seguridad',
            nodeType: 'package',
            position: { x: 50, y: 100 },
            width: 210,
            height: 130,
            color: '#FAF1EC',
          },
          {
            id: 'pkg_core',
            name: 'Gestión Principal',
            nodeType: 'package',
            position: { x: 350, y: 100 },
            width: 220,
            height: 140,
            color: '#FAF1EC',
          },
        ],
        connections: [
          {
            id: 'dep_core_auth',
            sourceNodeId: 'pkg_core',
            targetNodeId: 'pkg_auth',
            type: 'dependency',
            name: 'use-security',
          },
        ],
      };

      const xml = service.exportToXmi(packageDiagram);
      expect(XMLValidator.validate(xml)).toBe(true);
      expect(xml).toContain('type="Package"');
      expect(xml).toContain('xmi:type="uml:Package"');
      expect(xml).toContain('Autenticación y Seguridad');
      expect(xml).toContain('Gestión Principal');
      expect(xml).toContain('xmi:type="uml:Dependency"');
      expect(xml).toContain('ea_type="Dependency"');
      expect(xml).toContain('direction="Source -&gt; Destination"');

      const parser = new XMLParser({ ignoreAttributes: false });
      const doc = parser.parse(xml);
      const pkgElements = doc['xmi:XMI']['uml:Model']['packagedElement']['packagedElement'];
      const packages = (Array.isArray(pkgElements) ? pkgElements : [pkgElements]).filter(
        (p: any) => p['@_xmi:type'] === 'uml:Package',
      );
      expect(packages.length).toBeGreaterThanOrEqual(2);

      const eaDiagram = doc['xmi:XMI']['xmi:Extension']['diagrams']['diagram'];
      expect(eaDiagram['properties']['@_type']).toBe('Package');
    });

    it('exports package relationships import, access, merge, and trace as dashed Dependency connectors with EA stereotypes and EAUML profile applications', () => {
      const diagram: DiagramAstData = {
        name: 'Relaciones de Paquete',
        diagramType: 'package',
        nodes: [
          { id: 'pkg_a', name: 'Paquete A', nodeType: 'package', position: { x: 50, y: 50 } },
          { id: 'pkg_b', name: 'Paquete B', nodeType: 'package', position: { x: 300, y: 50 } },
          { id: 'pkg_c', name: 'Paquete C', nodeType: 'package', position: { x: 50, y: 250 } },
          { id: 'pkg_d', name: 'Paquete D', nodeType: 'package', position: { x: 300, y: 250 } },
        ],
        connections: [
          { id: 'c1', sourceNodeId: 'pkg_a', targetNodeId: 'pkg_b', type: 'import' },
          { id: 'c2', sourceNodeId: 'pkg_a', targetNodeId: 'pkg_c', type: 'access' },
          { id: 'c3', sourceNodeId: 'pkg_b', targetNodeId: 'pkg_d', type: 'merge' },
          { id: 'c4', sourceNodeId: 'pkg_c', targetNodeId: 'pkg_d', type: 'trace' },
        ],
      };

      const xml = service.exportToXmi(diagram);
      expect(XMLValidator.validate(xml)).toBe(true);

      // Verify that all 4 are exported as Dependency, NOT Association
      expect(xml).toContain('stereotype="import"');
      expect(xml).toContain('stereotype="access"');
      expect(xml).toContain('stereotype="merge"');
      expect(xml).toContain('stereotype="trace"');

      // Verify that connectors do NOT output duplicate stereotype labels in <labels> (EA renders stereotypes automatically)
      expect(xml).not.toContain('mb="«import»"');
      expect(xml).not.toContain('mb="«access»"');
      expect(xml).not.toContain('mb="«merge»"');
      expect(xml).not.toContain('mb="«trace»"');

      // Verify that all 4 use ea_type="Dependency" and direction="Source -> Destination"
      expect(xml).not.toContain('ea_type="Association"');
      expect(xml).toContain('ea_type="Dependency" stereotype="import" direction="Source -&gt; Destination"');
      expect(xml).toContain('ea_type="Dependency" stereotype="access" direction="Source -&gt; Destination"');
      expect(xml).toContain('ea_type="Dependency" stereotype="merge" direction="Source -&gt; Destination"');
      expect(xml).toContain('ea_type="Dependency" stereotype="trace" direction="Source -&gt; Destination"');

      // Verify EAUML profile applications
      expect(xml).toContain('xmlns:EAUML="http://www.sparxsystems.com/profiles/EAUML/1.0"');
      expect(xml).toContain('<EAUML:import base_Dependency="');
      expect(xml).toContain('<EAUML:access base_Dependency="');
      expect(xml).toContain('<EAUML:merge base_Dependency="');
      expect(xml).toContain('<EAUML:trace base_Dependency="');
    });

    it('exports package attributes as EA Text note elements (uml:Text) and parses them back', () => {
      const diagram: DiagramAstData = {
        name: 'Paquetes con Texto',
        diagramType: 'package',
        nodes: [
          {
            id: 'pkg_projects',
            name: 'Projects',
            position: { x: 100, y: 180 },
            width: 200,
            height: 120,
            nodeType: 'package',
            attributes: [
              {
                name: 'Gestión de Proyectos, Equipos y Modelado en Tiempo Real',
                type: 'String',
              },
            ],
            methods: [],
          },
        ],
        connections: [],
      };

      const xml = service.exportToXmi(diagram);
      expect(XMLValidator.validate(xml)).toBe(true);

      // Verify uml:Model contains placeholder packagedElement uml:Class
      expect(xml).toContain('<packagedElement xmi:type="uml:Class" xmi:id="EAID_');

      // Verify uml:Text element in EA Extension
      expect(xml).toContain('xmi:type="uml:Text"');
      expect(xml).toContain('sType="Text"');
      expect(xml).toContain('documentation="Gestión de Proyectos, Equipos y Modelado en Tiempo Real"');

      // Verify Diagram contains the Text element with geometry and top Z-order (seqno="1" in EA)
      expect(xml).toMatch(/<element geometry="Left=110;Top=205;Right=290;Bottom=\d+;" subject="EAID_[0-9A-F_]+" seqno="1"/);
      expect(xml).toMatch(/<element geometry="Left=100;Top=180;Right=300;Bottom=300;" subject="EAID_[0-9A-F_]+" seqno="2"/);
    });
  });

  describe('component diagram export', () => {
    it('exports component diagram with Component, BoundaryBox, and Assembly connectors', () => {
      const diagram: DiagramAstData = {
        name: 'Subsistema de Componentes',
        diagramType: 'component',
        nodes: [
          {
            id: 'comp_gateway',
            name: 'collaboration.gateway.ts',
            position: { x: 50, y: 80 },
            width: 190,
            height: 70,
            nodeType: 'component',
            stereotype: 'file',
            attributes: [],
            methods: [],
          },
          {
            id: 'comp_service',
            name: 'project.service.ts',
            position: { x: 350, y: 80 },
            width: 190,
            height: 70,
            nodeType: 'component',
            attributes: [],
            methods: [],
          },
          {
            id: 'bbox_layer',
            name: 'Capa de Negocio',
            position: { x: 20, y: 30 },
            width: 600,
            height: 250,
            nodeType: 'boundary_box',
            attributes: [],
            methods: [],
          },
        ],
        connections: [
          {
            id: 'conn_assembly_1',
            sourceNodeId: 'comp_gateway',
            targetNodeId: 'comp_service',
            type: 'assembly',
          },
        ],
      };

      const xml = service.exportToXmi(diagram);
      expect(XMLValidator.validate(xml)).toBe(true);

      // Verify Diagram properties
      expect(xml).toContain('type="Component"');

      // Verify uml:Model packagedElements and stereotypes
      expect(xml).toContain('<packagedElement xmi:type="uml:Component"');
      expect(xml).toContain('name="collaboration.gateway.ts"');
      expect(xml).toContain('name="project.service.ts"');
      expect(xml).toContain('<packagedElement xmi:type="uml:Class"');
      expect(xml).toContain('name="Capa de Negocio"');
      expect(xml).toContain('<packagedElement xmi:type="uml:Connector"');
      expect(xml).toContain('kind="assembly"');
      expect(xml).toMatch(/<thecustomprofile:file base_Component="EAID_[0-9A-F_]+"\/>/);

      // Verify EA Extension elements
      expect(xml).toContain('xmi:type="uml:Component"');
      expect(xml).toContain('sType="Component"');
      expect(xml).toContain('stereotype="file"');
      expect(xml).toContain('xmi:type="uml:Boundary"');
      expect(xml).toContain('sType="Boundary"');
      expect(xml).toContain('ea_type="Assembly"');
      expect(xml).toContain('direction="Source -&gt; Destination"');

      // Verify Profile contains Component stereotype extension
      expect(xml).toContain('<packagedElement xmi:type="uml:Stereotype" xmi:id="file" name="file">');
      expect(xml).toContain('<type href="http://schema.omg.org/spec/UML/2.1/Component"/>');

      // Verify Diagram elements with Z-order (components have lower seqno = top, boundary box has higher seqno = bottom)
      expect(xml).toMatch(/<element geometry="Left=50;Top=80;Right=240;Bottom=150;" subject="EAID_[0-9A-F_]+" seqno="1"/);
      expect(xml).toMatch(/<element geometry="Left=350;Top=80;Right=540;Bottom=150;" subject="EAID_[0-9A-F_]+" seqno="2"/);
      expect(xml).toMatch(/<element geometry="Left=20;Top=30;Right=620;Bottom=280;" subject="EAID_[0-9A-F_]+" seqno="3"/);
    });

    it('ensures components have top Z-order over BoundaryBox even when BoundaryBox is defined first', () => {
      const diagram: DiagramAstData = {
        name: 'Subsistema de Componentes Z-Order',
        diagramType: 'component',
        nodes: [
          {
            id: 'bbox_layer',
            name: 'Capa Contenedora',
            position: { x: 10, y: 10 },
            width: 800,
            height: 400,
            nodeType: 'boundary_box',
            attributes: [],
            methods: [],
          },
          {
            id: 'comp_auth',
            name: 'auth.service.ts',
            position: { x: 50, y: 50 },
            width: 190,
            height: 70,
            nodeType: 'component',
            attributes: [],
            methods: [],
          },
        ],
        connections: [],
      };

      const xml = service.exportToXmi(diagram);
      expect(XMLValidator.validate(xml)).toBe(true);

      // Component must have seqno="1" (top Z-order) and BoundaryBox seqno="2" (bottom Z-order)
      expect(xml).toMatch(/<element geometry="Left=50;Top=50;Right=240;Bottom=120;" subject="EAID_[0-9A-F_]+" seqno="1"/);
      expect(xml).toMatch(/<element geometry="Left=20;Top=20;Right=820;Bottom=420;" subject="EAID_[0-9A-F_]+" seqno="2"/);
    });
  });
});
