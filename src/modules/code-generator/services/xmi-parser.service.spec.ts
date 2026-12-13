import { Test, TestingModule } from '@nestjs/testing';
import { XmiParserService } from './xmi-parser.service';
import { XmiExporterService } from './xmi-exporter.service';
import * as fs from 'fs';
import * as path from 'path';
import { XMLBuilder, XMLParser, XMLValidator } from 'fast-xml-parser';
import { DiagramAstData } from './xmi/xmi-shared.types';
import { XmiUtils } from './xmi/xmi-utils';

describe('XmiParserService', () => {
  let service: XmiParserService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [XmiParserService],
    }).compile();

    service = module.get<XmiParserService>(XmiParserService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should parse real estándar XMI 2.1 prueba.xml file correctly with positions and classes', () => {
    const filePath = '/home/evert/uagrm/8voSemestre/inf422/General project/prueba.xml';
    if (fs.existsSync(filePath)) {
      const xmlContent = fs.readFileSync(filePath, 'utf-8');
      const result = service.parseXmi(xmlContent);

      expect(result).toBeDefined();
      expect(result.nodes.length).toBeGreaterThanOrEqual(1);

      const aNode = result.nodes[0];
      expect(aNode).toBeDefined();
      expect(aNode.position).toBeDefined();
      expect(typeof aNode.position.x).toBe('number');
      expect(typeof aNode.position.y).toBe('number');

      expect(result.connections).toBeDefined();
    }
  });

  it('should throw BadRequestException if XML is empty or invalid', () => {
    expect(() => service.parseXmi('')).toThrow();
  });

  it('should reconstruct anchor node and dashed association_class link when importing AssociationClass from EA XMI', () => {
    const { XmiExporterService } = require('./xmi-exporter.service');
    const exporter = new XmiExporterService();

    const mockDiagram = {
      name: 'RoundTripTest',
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
          ],
          assocMainConnId: 'conn_main',
        },
      ],
      connections: [
        {
          id: 'conn_main',
          sourceNodeId: 'node_order',
          targetNodeId: 'node_prod',
          type: 'association',
          name: 'Order_Products',
          sourceMultiplicity: '*',
          targetMultiplicity: '*',
          assocAnchorNodeId: 'anchor_1',
        },
        {
          id: 'conn_dashed',
          sourceNodeId: 'anchor_1',
          targetNodeId: 'node_order_prod',
          type: 'association_class',
          name: '«link»',
        },
      ],
    };

    const xml = exporter.exportToXmi(mockDiagram);
    const parsed = service.parseXmi(xml);

    expect(parsed).toBeDefined();

    // Verify anchor node was created
    const anchor = parsed.nodes.find(n => n.isAnchor);
    expect(anchor).toBeDefined();

    // Verify intermediate class was associated
    const assocNode = parsed.nodes.find(n => n.name === 'OrderProduct');
    expect(assocNode).toBeDefined();
    expect(assocNode?.assocMainConnId).toBeDefined();

    // Verify main connection has assocAnchorNodeId set
    const mainConn = parsed.connections.find(c => c.id === assocNode?.assocMainConnId);
    expect(mainConn).toBeDefined();
    expect(mainConn?.assocAnchorNodeId).toBe(anchor?.id);

    // Verify dashed link was created
    const dashedLink = parsed.connections.find(c => c.type === 'association_class');
    expect(dashedLink).toBeDefined();
    expect(dashedLink?.name).toBe('«link»');
  });

  it('should parse real herramientas CASE (XMI 2.1) analisis_clase.xml file correctly with Actor, BCE stereotypes and associations', () => {
    const fs = require('fs');
    const path = require('path');
    const filePath = path.resolve(__dirname, '../../../../../docs/ea/ejemplos_xmi/analisis_clase.xml');

    if (fs.existsSync(filePath)) {
      const xml = fs.readFileSync(filePath, 'utf-8');
      const parsed = service.parseXmi(xml);

      expect(parsed).toBeDefined();
      expect(parsed.diagramType).toBe('class_analysis');

      // Debe incluir 6 nodos (1 actor y 5 clases)
      expect(parsed.nodes.length).toBe(6);

      // 1 Actor
      const actor = parsed.nodes.find(n => n.nodeType === 'actor');
      expect(actor).toBeDefined();
      expect(actor?.name).toContain('Ingeniero Anfitri');

      // Clases del modelo de análisis con sus estereotipos correspondientes (boundary, control, entity)
      const uiNode = parsed.nodes.find(n => n.name === 'ProjectView');
      expect(uiNode).toBeDefined();
      expect(uiNode?.stereotype).toBe('boundary');

      const controllerNode = parsed.nodes.find(n => n.name === 'ProjectController');
      expect(controllerNode).toBeDefined();
      expect(controllerNode?.stereotype).toBe('control');

      const entityNodes = parsed.nodes.filter(n => n.stereotype === 'entity');
      expect(entityNodes.length).toBe(3);
      const entityNames = entityNodes.map(n => n.name);
      expect(entityNames).toContain('Project');
      expect(entityNames).toContain('Diagram');
      expect(entityNames).toContain('ProjectMember');

      // 5 Conexiones
      expect(parsed.connections.length).toBe(5);

      // Conexión entre el Actor y ProjectView (sin multiplicidad ficticia)
      const actorConn = parsed.connections.find(
        c => (c.sourceNodeId === actor?.id && c.targetNodeId === uiNode?.id) ||
             (c.targetNodeId === actor?.id && c.sourceNodeId === uiNode?.id)
      );
      expect(actorConn).toBeDefined();
      expect(actorConn?.sourceMultiplicity).toBeFalsy();
      expect(actorConn?.targetMultiplicity).toBeFalsy();

      // Roundtrip export and re-import
      const exporter = new XmiExporterService();
      const exportedXml = exporter.exportToXmi(parsed);
      const reParsed = service.parseXmi(exportedXml);

      expect(reParsed.diagramType).toBe('class_analysis');
      expect(reParsed.nodes.length).toBe(6);
      expect(reParsed.connections.length).toBe(5);
      expect(reParsed.nodes.find(n => n.nodeType === 'actor')?.name).toBe(actor?.name);
    }
  });

  it('should parse real herramientas CASE (XMI 2.1) caso_uso.xml file correctly with actors, use cases, and extend relationships', () => {
    const fs = require('fs');
    const path = require('path');
    const filePath = path.resolve(__dirname, '../../../../../docs/ea/ejemplos_xmi/caso_uso.xml');

    if (fs.existsSync(filePath)) {
      const xml = fs.readFileSync(filePath);
      const parsed = service.parseXmi(xml);

      expect(parsed).toBeDefined();
      expect(parsed.diagramType).toBe('use_case');
      expect(parsed.nodes.length).toBe(4);

      // Verify actors
      const actors = parsed.nodes.filter((n) => n.nodeType === 'actor');
      expect(actors.length).toBe(2);
      expect(actors.some((a) => a.name.includes('Ingeniero Anfitrion'))).toBe(true);

      // Verify use cases
      const useCases = parsed.nodes.filter((n) => n.nodeType === 'use_case');
      expect(useCases.length).toBe(2);
      expect(useCases.some((uc) => uc.name.includes('CU-04') || uc.name.includes('CU-02'))).toBe(true);
      expect(useCases.some((uc) => uc.name.includes('CU-05') || uc.name.includes('CU-03'))).toBe(true);
      expect(useCases.some((uc) => uc.name.includes('Gestión'))).toBe(true);

      // Verify connections
      expect(parsed.connections.length).toBe(3);
      const assoc = parsed.connections.find((c) => c.type === 'association');
      expect(assoc).toBeDefined();
      expect(assoc?.sourceMultiplicity).toBeFalsy();
      expect(assoc?.targetMultiplicity).toBeFalsy();

      const relConn = parsed.connections.find((c) => c.type === 'include' || c.type === 'extend');
      expect(relConn).toBeDefined();
      expect(relConn?.name).toMatch(/«(include|extend)»/);

      // Roundtrip export and re-parse
      const exporter = new XmiExporterService();
      const exportedXml = exporter.exportToXmi(parsed);
      const reParsed = service.parseXmi(exportedXml);

      expect(reParsed.diagramType).toBe('use_case');
      expect(reParsed.nodes.length).toBe(4);
      expect(reParsed.connections.length).toBe(3);
      expect(reParsed.connections.some((c) => c.type === 'include' || c.type === 'extend')).toBe(true);
    }
  });

  it('should parse real herramientas CASE (XMI 2.1) comunicacion.xml file correctly with actor, BCE objects, and communication messages', () => {
    const fs = require('fs');
    const path = require('path');
    const filePath = path.resolve(__dirname, '../../../../../docs/ea/ejemplos_xmi/comunicacion.xml');

    if (fs.existsSync(filePath)) {
      const xml = fs.readFileSync(filePath);
      const parsed = service.parseXmi(xml);

      expect(parsed).toBeDefined();
      expect(parsed.diagramType).toBe('communication');
      expect(parsed.nodes.length).toBe(5);

      const actor = parsed.nodes.find((n) => n.nodeType === 'actor');
      expect(actor).toBeDefined();
      expect(actor?.name).toContain('Ingeniero');

      const boundary = parsed.nodes.find((n) => n.nodeType === 'boundary' || n.stereotype === 'boundary');
      expect(boundary).toBeDefined();

      const control = parsed.nodes.find((n) => n.nodeType === 'control' || n.stereotype === 'control');
      expect(control).toBeDefined();

      const entities = parsed.nodes.filter((n) => n.nodeType === 'entity' || n.stereotype === 'entity');
      expect(entities.length).toBe(2);

      // Verify connections and messages
      expect(parsed.connections.length).toBe(4);
      const totalMessages = parsed.connections.reduce((acc, c) => acc + (c.messages?.length || 0), 0);
      expect(totalMessages).toBe(13);

      // Check messages on the actor <-> boundary link
      const actorConn = parsed.connections.find(
        (c) =>
          (c.sourceNodeId === actor?.id && c.targetNodeId === boundary?.id) ||
          (c.targetNodeId === actor?.id && c.sourceNodeId === boundary?.id),
      );
      expect(actorConn).toBeDefined();
      expect(actorConn?.messages?.length).toBe(6);
      expect(actorConn?.messages?.some((m) => m.direction === 'forward')).toBe(true);
      expect(actorConn?.messages?.some((m) => m.direction === 'reverse')).toBe(true);

      // Check sequence numbers and colors on actorConn
      const seqNums = actorConn?.messages?.map((m) => m.sequenceNumber);
      expect(seqNums).toEqual(['1', '1.4', '2', '2.3', '3', '3.3']);

      // Check group colors
      const msg1 = actorConn?.messages?.find((m) => m.sequenceNumber === '1');
      const msg2 = actorConn?.messages?.find((m) => m.sequenceNumber === '2');
      const msg3 = actorConn?.messages?.find((m) => m.sequenceNumber === '3');
      expect(msg1?.color).toBe('#241C18');
      expect(msg2?.color).toBe('#8B0000');
      expect(msg3?.color).toBe('#15803D');

      // Roundtrip export and re-parse
      const exporter = new XmiExporterService();
      const exportedXml = exporter.exportToXmi(parsed);
      const reParsed = service.parseXmi(exportedXml);

      expect(reParsed.diagramType).toBe('communication');
      expect(reParsed.nodes.length).toBe(5);
      expect(reParsed.connections.length).toBe(4);
      const reMessages = reParsed.connections.reduce((acc, c) => acc + (c.messages?.length || 0), 0);
      expect(reMessages).toBe(13);
    }
  });

  describe('sequence import', () => {
    const xmlParser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' });
    const xmlBuilder = new XMLBuilder({ ignoreAttributes: false, attributeNamePrefix: '@_' });
    const sequenceSnapshot = (diagram: DiagramAstData) => diagram.connections.map((connection, index) => {
      const message = connection.messages?.[0];
      expect(connection.sourceId).toBe(`${connection.sourceNodeId}_slot_${index}`);
      expect(connection.targetId).toBe(`${connection.targetNodeId}_slot_${index}`);
      expect(message.orderIndex).toBe(index);
      expect(message.direction).toBe('forward');
      expect(message.type).toBe(connection.type);
      expect(message.isReturn).toBe(connection.type === 'reply');
      return {
        source: diagram.nodes.find((node) => node.id === connection.sourceNodeId)?.name,
        target: diagram.nodes.find((node) => node.id === connection.targetNodeId)?.name,
        type: connection.type,
        sequenceNumber: message.sequenceNumber,
        functionName: message.functionName,
        parameters: message.parameters,
        returnType: message.returnType,
      };
    });
    const syntheticXml = (connectors: any[], messages: any[] = [], diagrams: any[] = []) => xmlBuilder.build({
      'xmi:XMI': {
        '@_xmlns:xmi': 'http://schema.omg.org/spec/XMI/2.1',
        '@_xmlns:uml': 'http://schema.omg.org/spec/UML/2.1',
        'uml:Model': {
          packagedElement: {
            '@_xmi:type': 'uml:Collaboration', '@_xmi:id': 'collaboration',
            ownedBehavior: {
              '@_xmi:type': 'uml:Interaction', '@_xmi:id': 'interaction',
              lifeline: ['a', 'b'].map((id) => ({ '@_xmi:type': 'uml:Lifeline', '@_xmi:id': id, '@_name': id })),
              fragment: ['a', 'b'].map((id) => ({ '@_xmi:type': 'uml:OccurrenceSpecification', '@_xmi:id': `event_${id}`, '@_covered': id })),
              message: messages,
            },
          },
        },
        'xmi:Extension': { connectors: { connector: connectors }, diagrams: { diagram: diagrams } },
      },
    });
    const connector = (id: string, extra: any = {}) => ({
      '@_xmi:idref': id,
      source: { '@_xmi:idref': 'a' }, target: { '@_xmi:idref': 'b' },
      properties: { '@_ea_type': 'Sequence', '@_name': id }, ...extra,
    });
    const message = (id: string, sort: string, extra: any = {}) => ({
      '@_xmi:type': 'uml:Message', '@_xmi:id': id, '@_name': id,
      '@_messageSort': sort, '@_sendEvent': 'event_a', '@_receiveEvent': 'event_b', ...extra,
    });

    it('imports the real EA Buffer fixture and preserves all 14 messages through export with reversed arrays', () => {
      // services -> code-generator -> modules -> src -> backend -> workspace root.
      const filePath = path.resolve(__dirname, '../../../../../docs/ea/ejemplos_xmi/secuencia.xml');
      const xml = fs.readFileSync(filePath);
      expect(Buffer.isBuffer(xml)).toBe(true);
      const parsed = service.parseXmi(xml);
      expect(parsed.diagramType).toBe('sequence');
      expect(parsed.nodes).toHaveLength(6);
      expect(parsed.nodes.filter((node) => node.nodeType === 'lifeline')).toHaveLength(5);
      expect(parsed.nodes.filter((node) => node.nodeType === 'lifeline').map((node) => node.color)).toEqual(Array(5).fill('#DDF4F5'));
      expect(parsed.nodes.filter((node) => node.nodeType === 'lifeline').map((node) => node.height)).toEqual(Array(5).fill(60));
      const actor = parsed.nodes.find((node) => node.nodeType === 'actor');
      expect(actor?.name).toBe('Ingeniero Anfitrión');
      expect(parsed.connections).toHaveLength(14);

      const view = 'UI: ProjectView';
      const controller = 'ProjectController';
      const rows = [
        [actor!.name, view, 'createProject', 'data', 'sync'],
        [view, controller, 'create', 'data', 'sync'],
        [controller, 'DB: Project', 'create', 'data', 'sync'],
        [controller, 'DB: ProjectMember', 'save', 'data', 'sync'],
        [controller, 'DB: Diagram', 'create', 'data', 'sync'],
        [view, actor!.name, 'showProjectCreated', undefined, 'reply'],
        [actor!.name, view, 'updateProject', 'id, updateData', 'sync'],
        [view, controller, 'update', 'id, updateData', 'sync'],
        [controller, 'DB: Project', 'update', 'id, data', 'sync'],
        [view, actor!.name, 'showProjectUpdated', undefined, 'reply'],
        [actor!.name, view, 'removeProject', 'id', 'sync'],
        [view, controller, 'remove', 'id', 'sync'],
        [controller, 'DB: Project', 'delete', 'id', 'sync'],
        [view, actor!.name, 'removeProjectCard', undefined, 'reply'],
      ];
      const groupedNumbers = ['1', '1.1', '1.2', '1.3', '1.4', '1.5', '2', '2.1', '2.2', '2.3', '3', '3.1', '3.2', '3.3'];
      const expected = rows.map(([source, target, functionName, parameters, type], index) => ({
        source, target, functionName, parameters, type,
        sequenceNumber: groupedNumbers[index], returnType: undefined,
      }));
      expect(sequenceSnapshot(parsed)).toEqual(expected);

      const document = xmlParser.parse(XmiUtils.autoDecodeXml(xml));
      document['xmi:XMI']['xmi:Extension'].connectors.connector.reverse();
      expect(sequenceSnapshot(service.parseXmi(xmlBuilder.build(document)))).toEqual(expected);
      for (const connector of document['xmi:XMI']['xmi:Extension'].connectors.connector) {
        connector.labels = { '@_mt': `${connector.appearance['@_seqno']}: ${connector.properties['@_name']}` };
      }
      expect(sequenceSnapshot(service.parseXmi(xmlBuilder.build(document)))).toEqual(expected);

      const exported = new XmiExporterService().exportToXmi({ ...parsed, connections: [...parsed.connections].reverse() });
      const exportedDocument = xmlParser.parse(exported);
      exportedDocument['xmi:XMI']['xmi:Extension'].connectors.connector.reverse();
      const roundTrip = service.parseXmi(xmlBuilder.build(exportedDocument));
      expect(roundTrip.diagramType).toBe('sequence');
      expect(roundTrip.nodes).toHaveLength(6);
      expect(roundTrip.nodes.filter((node) => node.nodeType === 'actor')).toHaveLength(1);
      expect(sequenceSnapshot(roundTrip)).toEqual(expected);

      delete document['xmi:XMI']['xmi:Extension'];
      const umlOnly = service.parseXmi(xmlBuilder.build(document));
      expect(umlOnly.nodes).toHaveLength(6);
      expect(umlOnly.nodes.filter((node) => node.nodeType === 'actor')).toHaveLength(1);
      expect(sequenceSnapshot(umlOnly)).toEqual(expected);
    });

    it('preserves explicit lifeline colors and uses the uniform default for uncolored sequence participants', () => {
      const xml = new XmiExporterService().exportToXmi({
        name: 'LifelineColors', diagramType: 'sequence', connections: [],
        nodes: [
          { id: 'ui', name: 'UI: View', nodeType: 'lifeline', position: { x: 100, y: 50 }, color: '#123456' },
          { id: 'control', name: 'ProjectController', nodeType: 'lifeline', position: { x: 300, y: 50 } },
          { id: 'db', name: 'DB: Project', nodeType: 'lifeline', position: { x: 500, y: 50 } },
        ],
      });
      const parsed = service.parseXmi(xml);
      expect(parsed.nodes.map((node) => node.color)).toEqual(['#123456', '#DDF4F5', '#DDF4F5']);
    });

    it('prioritizes primary geometry, private geometry, appearance and stable order, accepting zero', () => {
      const connectors = [
        connector('later', { appearance: { '@_seqno': '9' } }),
        connector('geometry', { appearance: { '@_seqno': '8' }, extendedProperties: { '@_privatedata5': 'SeqNo=7;' } }),
        connector('private', { appearance: { '@_seqno': '6' }, extendedProperties: { '@_privatedata5': 'SeqNo=0;' } }),
        connector('appearance', { appearance: { '@_seqno': '0' }, extendedProperties: { '@_privatedata5': 'SeqNo=invalid;' } }),
        connector('stable1'), connector('stable2'),
      ];
      const diagrams = [
        { elements: { element: [{ '@_subject': 'geometry', '@_geometry': 'SX=0;SeqNo=0;' }] } },
        { elements: { element: [{ '@_subject': 'later', '@_geometry': 'SeqNo=0;' }] } },
      ];
      const parsed = service.parseXmi(syntheticXml(connectors, [], diagrams));
      expect(parsed.connections.map((connection) => connection.id)).toEqual([
        'geometry', 'private', 'appearance', 'stable1', 'stable2', 'later',
      ]);
      expect(parsed.connections.map((connection) => connection.messages?.[0].sequenceNumber)).toEqual(['1', '1.1', '1.2', '1.3', '1.4', '1.5']);
      sequenceSnapshot(parsed);
    });

    it('preserves hierarchical labels independently of order and uses EA parameters before UML arguments or names', () => {
      const connectors = [
        connector('private', { labels: { '@_mt': ' 2.10.3: private(x)' }, extendedProperties: { '@_privatedata2': 'paramsDlg=ea, value;retval=Result;' }, appearance: { '@_seqno': '0' } }),
        connector('arguments', { labels: { '@_mt': '0: arguments' }, appearance: { '@_seqno': '1' } }),
        connector('name', { properties: { '@_ea_type': 'Sequence', '@_name': 'name(id, data)' }, labels: { '@_mt': '2..3: invalid' }, appearance: { '@_seqno': '2' } }),
      ];
      const messages = [
        message('private', 'synchCall', { argument: { '@_name': 'uml' } }),
        message('arguments', 'synchCall', { argument: [{ '@_name': 'id' }, { '@_value': ' data ' }] }),
      ];
      const parsed = service.parseXmi(syntheticXml(connectors, messages));
      expect(parsed.connections.map((connection) => connection.messages?.[0].sequenceNumber)).toEqual(['2.10.3', '0', '1.2']);
      expect(parsed.connections.map((connection) => connection.messages?.[0].parameters)).toEqual(['ea, value', 'id, data', 'id, data']);
      expect(parsed.connections[0].messages?.[0].returnType).toBe('Result');
      const roundTrip = service.parseXmi(new XmiExporterService().exportToXmi({ ...parsed, connections: [...parsed.connections].reverse() }));
      expect(sequenceSnapshot(roundTrip)).toEqual(sequenceSnapshot(parsed));
    });

    it('imports UML and EA reply, async and create types without reversing directed replies', () => {
      const connectors = [
        connector('umlReply', { source: { '@_xmi:idref': 'b' }, target: { '@_xmi:idref': 'a' } }),
        connector('umlAsync'), connector('umlSignal'), connector('umlCreate'),
        connector('eaReply', { extendedProperties: { '@_privatedata3': 'Return' } }),
        connector('eaAsync', { extendedProperties: { '@_privatedata1': 'Asynchronous' } }),
        connector('eaCreate', { extendedProperties: { '@_privatedata3': 'Create' } }),
        connector('eaNew', { properties: { '@_ea_type': 'Sequence', '@_name': 'eaNew', '@_subtype': 'New' } }),
        connector('eaReplyPrivate1', { extendedProperties: { '@_privatedata1': 'Reply' } }),
        connector('eaCreatePrivate1', { extendedProperties: { '@_privatedata1': 'Create' } }),
        connector('eaAsyncPrivate3', { extendedProperties: { '@_privatedata3': 'Asynchronous' } }),
      ];
      const messages = [message('umlReply', 'reply'), message('umlAsync', 'asynchCall'), message('umlSignal', 'asynchSignal'), message('umlCreate', 'createMessage')];
      const parsed = service.parseXmi(syntheticXml(connectors, messages));
      expect(parsed.connections.map((connection) => connection.type)).toEqual(['reply', 'async', 'async', 'create', 'reply', 'async', 'create', 'create', 'reply', 'create', 'async']);
      expect(parsed.connections[0].sourceNodeId).toBe('b');
      expect(parsed.connections[0].targetNodeId).toBe('a');
      expect(sequenceSnapshot(service.parseXmi(new XmiExporterService().exportToXmi(parsed)))).toEqual(sequenceSnapshot(parsed));
    });

    it('falls back to UML-only lifelines, occurrence endpoints, arguments and message sorts', () => {
      const document = xmlParser.parse(syntheticXml([], [
        message('async', 'asynchCall', { argument: { '@_name': 'data' } }),
        message('create', 'createMessage', { '@_name': 'make(id)' }),
        message('reply', 'reply', { '@_sendEvent': 'event_b', '@_receiveEvent': 'event_a' }),
      ]));
      delete document['xmi:XMI']['xmi:Extension'];
      const parsed = service.parseXmi(xmlBuilder.build(document));
      expect(parsed.diagramType).toBe('sequence');
      expect(parsed.nodes).toHaveLength(2);
      expect(parsed.connections.map((connection) => connection.type)).toEqual(['async', 'create', 'reply']);
      expect(parsed.connections.map((connection) => connection.messages?.[0].parameters)).toEqual(['data', 'id', undefined]);
      expect(parsed.connections[2].sourceNodeId).toBe('b');
      expect(parsed.connections[2].targetNodeId).toBe('a');
      sequenceSnapshot(parsed);
    });
  });

  describe('package import', () => {
    it('imports the real EA packages fixture, extracting packages and dependencies with diagramType package', () => {
      const fixturePath = path.resolve(__dirname, '../../../../../docs/ea/ejemplos_xmi/paquetes.xml');
      const xmlBuffer = fs.readFileSync(fixturePath);
      const parsed = service.parseXmi(xmlBuffer);

      expect(parsed.diagramType).toBe('package');
      const packageNodes = parsed.nodes.filter((n) => n.nodeType === 'package');
      expect(packageNodes.length).toBe(5);
      const useCaseNodes = parsed.nodes.filter((n) => n.nodeType === 'use_case');
      expect(useCaseNodes.length).toBe(8);
      expect(parsed.nodes.every((n) => n.nodeType === 'package' || n.nodeType === 'use_case' || n.nodeType === 'actor')).toBe(true);

      const pkgNames = packageNodes.map((n) => n.name);
      expect(pkgNames).toContain('AI-assistant');
      expect(pkgNames).toContain('Auth');
      expect(pkgNames).toContain('Code-generator');
      expect(pkgNames).toContain('Diagrams');
      expect(pkgNames).toContain('Projects');

      // Check dependency connections
      const dependencies = parsed.connections.filter((c) => c.type === 'dependency');
      expect(dependencies.length).toBeGreaterThan(0);

      // Verify round-trip export
      const exporter = new XmiExporterService();
      const reExported = exporter.exportToXmi(parsed);
      expect(XMLValidator.validate(reExported)).toBe(true);

      const reParsed = service.parseXmi(reExported);
      expect(reParsed.diagramType).toBe('package');
      expect(reParsed.nodes.length).toBe(parsed.nodes.length);
      expect(reParsed.connections.length).toBe(parsed.connections.length);
    });
  });

  describe('component import and export', () => {
    it('imports componente_2.xml correctly with diagramType component, components, boundaries, and assemblies', () => {
      const fixturePath = path.resolve(__dirname, '../../../../../docs/ea/ejemplos_xmi/componente_2.xml');
      const xmlBuffer = fs.readFileSync(fixturePath);
      const parsed = service.parseXmi(xmlBuffer);

      expect(parsed.diagramType).toBe('component');

      const components = parsed.nodes.filter((n) => n.nodeType === 'component');
      expect(components.length).toBe(11);

      const boundaries = parsed.nodes.filter((n) => n.nodeType === 'boundary_box');
      expect(boundaries.length).toBe(3);

      expect(parsed.nodes.every((n) => ['component', 'boundary_box', 'package', 'class'].includes(n.nodeType || ''))).toBe(true);

      const assemblies = parsed.connections.filter((c) => c.type === 'assembly');
      expect(assemblies.length).toBeGreaterThan(0);

      const dependencies = parsed.connections.filter((c) => c.type === 'dependency');
      expect(dependencies.length).toBeGreaterThan(0);

      const projectServiceComp = parsed.nodes.find((n) => n.name === 'project.service.ts');
      expect(projectServiceComp?.stereotype).toBe('class');

      // Round-trip export test
      const exporter = new XmiExporterService();
      const reExported = exporter.exportToXmi(parsed);
      expect(XMLValidator.validate(reExported)).toBe(true);
      expect(reExported).toContain('type="Component"');
      expect(reExported).toContain('xmi:type="uml:Component"');
      expect(reExported).toContain('kind="assembly"');
      expect(reExported).toContain('ea_type="Assembly"');

      const reParsed = service.parseXmi(reExported);
      expect(reParsed.diagramType).toBe('component');
      expect(reParsed.nodes.filter((n) => n.nodeType === 'component').length).toBe(components.length);
      expect(reParsed.nodes.filter((n) => n.nodeType === 'boundary_box').length).toBe(boundaries.length);
      expect(reParsed.connections.filter((c) => c.type === 'assembly').length).toBe(assemblies.length);
    });

    it('imports componentes.xml correctly with diagramType component', () => {
      const fixturePath = path.resolve(__dirname, '../../../../../docs/ea/ejemplos_xmi/componentes.xml');
      const xmlBuffer = fs.readFileSync(fixturePath);
      const parsed = service.parseXmi(xmlBuffer);

      expect(parsed.diagramType).toBe('component');
      const components = parsed.nodes.filter((n) => n.nodeType === 'component');
      expect(components.length).toBeGreaterThan(0);
    });
  });
});


