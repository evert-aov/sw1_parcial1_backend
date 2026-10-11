export interface UmlAttributeData {
  name: string;
  type: string;
  visibility?: string;
  isPk?: boolean;
  isNullable?: boolean;
}

export interface UmlMethodData {
  name: string;
  returnType?: string;
  parameters?: string;
  visibility?: string;
}

export interface UmlNodeData {
  id: string;
  name: string;
  position: { x: number; y: number };
  width?: number;
  height?: number;
  nodeType?: string;
  stereotype?: string | null;
  color?: string | null;
  attributes?: UmlAttributeData[];
  methods?: UmlMethodData[];
  isAnchor?: boolean;
  assocMainConnId?: string;
}

export interface UmlConnectionData {
  id: string;
  sourceNodeId: string;
  targetNodeId: string;
  sourceId?: string;
  targetId?: string;
  type: string;
  name?: string;
  sourceMultiplicity?: string;
  targetMultiplicity?: string;
  lineStyle?: string;
  assocAnchorNodeId?: string;
  messages?: any[];
}

export interface DiagramAstData {
  name: string;
  diagramType?: string;
  nodes: UmlNodeData[];
  connections: UmlConnectionData[];
  defaultLineStyle?: string;
}

export interface EaGeometry {
  left: number;
  top: number;
  width: number;
  height: number;
  color?: string;
}

export interface EaConnectorLabel {
  name?: string;
  sMult?: string;
  tMult?: string;
}

export interface EaElementMeta {
  sType?: string;
  stereotype?: string;
  name?: string;
  color?: string;
  documentation?: string;
}

export interface ProfileApplication {
  eaId: string;
  stereotype: string;
  baseType?: 'base_Class' | 'base_Extend' | 'base_Include' | 'base_Dependency' | string;
  prefix?: string;
}

export interface EaDiagramMeta {
  type?: string;
  name?: string;
}

export interface PackageTextNote {
  id: string;
  packageNodeId: string;
  eaId: string;
  duid: string;
  localId: number;
  text: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}
