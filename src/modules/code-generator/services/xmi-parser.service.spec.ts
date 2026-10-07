import { Test, TestingModule } from '@nestjs/testing';
import { XmiParserService } from './xmi-parser.service';
import { XmiExporterService } from './xmi-exporter.service';
import * as fs from 'fs';
import * as path from 'path';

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

  it('should parse real Enterprise Architect v17 prueba.xml file correctly with positions and classes', () => {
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

  it('should parse real Enterprise Architect analisis_clase.xml file correctly with Actor, BCE stereotypes and associations', () => {
    const fs = require('fs');
    const path = require('path');
    const filePath = '/mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/docs/ea/ejemplos_xmi/analisis_clase.xml';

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

      // Clases del modelo de análisis con sus estereotipos correspondientes (UI, Controller., Entity.)
      const uiNode = parsed.nodes.find(n => n.name === 'ProjectView');
      expect(uiNode).toBeDefined();
      expect(uiNode?.stereotype).toBe('UI');

      const controllerNode = parsed.nodes.find(n => n.name === 'ProjectController');
      expect(controllerNode).toBeDefined();
      expect(controllerNode?.stereotype).toBe('Controller.');

      const entityNodes = parsed.nodes.filter(n => n.stereotype === 'Entity.');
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

  it('should parse real Enterprise Architect caso_uso.xml file correctly with actors, use cases, and extend relationships', () => {
    const fs = require('fs');
    const filePath = '/mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/docs/ea/ejemplos_xmi/caso_uso.xml';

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

  it('should parse real Enterprise Architect comunicacion.xml file correctly with actor, BCE objects, and communication messages', () => {
    const fs = require('fs');
    const filePath = '/mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/docs/ea/ejemplos_xmi/comunicacion.xml';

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

  it('should parse real Enterprise Architect secuencia.xml file correctly with actor, lifelines, and sequence messages', () => {
    const fs = require('fs');
    const filePath = '/mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/docs/ea/ejemplos_xmi/secuencia.xml';

    if (fs.existsSync(filePath)) {
      const xml = fs.readFileSync(filePath);
      const parsed = service.parseXmi(xml);

      expect(parsed).toBeDefined();
      expect(parsed.diagramType).toBe('sequence');
      expect(parsed.nodes.length).toBe(6);

      const actor = parsed.nodes.find((n) => n.nodeType === 'actor');
      expect(actor).toBeDefined();
      expect(actor?.name).toContain('Ingeniero');

      const lifelines = parsed.nodes.filter((n) => n.nodeType === 'lifeline');
      expect(lifelines.length).toBe(5);

      const view = lifelines.find((n) => n.name.includes('ProjectView'));
      const ctrl = lifelines.find((n) => n.name.includes('ProjectController'));
      const proj = lifelines.find((n) => n.name.includes('DB: Project'));
      expect(view).toBeDefined();
      expect(ctrl).toBeDefined();
      expect(proj).toBeDefined();

      // Verificar conexiones y mensajes
      expect(parsed.connections.length).toBe(14);

      // Verificar slots (0 a 13)
      const slots = parsed.connections.map((c) => {
        const m = c.sourceId?.match(/_slot_(\d+)$/);
        return m ? parseInt(m[1], 10) : -1;
      });
      expect(slots).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);

      // Verificar llamadas síncronas y respuestas
      const syncConns = parsed.connections.filter((c) => c.type === 'sync');
      const replyConns = parsed.connections.filter((c) => c.type === 'reply');
      expect(syncConns.length).toBe(11);
      expect(replyConns.length).toBe(3);

      // Verificar que los retornos tengan isReturn = true
      replyConns.forEach((rc) => {
        expect(rc.messages?.[0]?.isReturn).toBe(true);
      });

      // Verificar parámetros parseados
      const updateConn = parsed.connections.find((c) => c.messages?.[0]?.functionName === 'updateProject');
      expect(updateConn).toBeDefined();
      expect(updateConn?.messages?.[0]?.parameters).toBe('id, updateData');

      // Roundtrip export and re-parse
      const exporter = new XmiExporterService();
      const exportedXml = exporter.exportToXmi(parsed);
      const reParsed = service.parseXmi(exportedXml);

      expect(reParsed.diagramType).toBe('sequence');
      expect(reParsed.nodes.length).toBe(6);
      expect(reParsed.connections.length).toBe(14);

      const reSyncConns = reParsed.connections.filter((c) => c.type === 'sync');
      const reReplyConns = reParsed.connections.filter((c) => c.type === 'reply');
      expect(reSyncConns.length).toBe(11);
      expect(reReplyConns.length).toBe(3);
    }
  });
});

