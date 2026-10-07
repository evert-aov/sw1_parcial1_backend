import { Test, TestingModule } from '@nestjs/testing';
import { XmiExporterService, DiagramAstData } from './xmi-exporter.service';

describe('XmiExporterService', () => {
  let service: XmiExporterService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [XmiExporterService],
    }).compile();

    service = module.get<XmiExporterService>(XmiExporterService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should export a UML diagram to complete XMI 2.1 with Enterprise Architect diagrams section', () => {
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

    expect(xml).toContain('<?xml version="1.0" encoding="utf-8"?>');
    expect(xml).toContain('<xmi:XMI xmlns:xmi="http://schema.omg.org/spec/XMI/2.1"');
    expect(xml).toContain('<xmi:Documentation exporter="Enterprise Architect"');
    expect(xml).toContain('<uml:Model xmi:type="uml:Model"');
    expect(xml).toContain('<packagedElement xmi:type="uml:Class"');
    expect(xml).toContain('name="Usuario"');
    expect(xml).toContain('name="Pedido"');
    expect(xml).toContain('name="id"');
    expect(xml).toContain('name="total"');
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
    expect(xml).toContain('stereotype="UI"');
    expect(xml).toContain('stereotype="Controller."');
    expect(xml).toContain('stereotype="Entity."');

    // Custom profile application and declaration
    expect(xml).toContain('xmlns:thecustomprofile="http://www.sparxsystems.com/profiles/thecustomprofile/1.0"');
    expect(xml).toContain('<thecustomprofile:UI base_Class="');
    expect(xml).toContain('<thecustomprofile:Controller. base_Class="');
    expect(xml).toContain('<thecustomprofile:Entity. base_Class="');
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
});
