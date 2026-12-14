import { ElementPropertiesDto } from './element-properties.dto';
import {
  IsArray,
  ArrayUnique,
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsIn,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Type, Transform } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { DiagramType } from '../entities/diagram.entity';
import { UmlStereotype } from '../entities/uml-stereotype.enum';
import { UmlNodeType } from '../entities/uml-node-type.enum';

export class UmlAttributeDto {
  @ApiProperty({ example: 'id' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiProperty({ example: 'UUID' })
  @IsString()
  @IsNotEmpty()
  type: string;

  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @IsNumber()
  orderIndex?: number = 0;

  @ApiPropertyOptional({ example: true, default: true })
  @IsOptional()
  @IsBoolean()
  nullable?: boolean = true;

  @ApiPropertyOptional({ example: false, default: false })
  @IsOptional()
  @IsBoolean()
  unique?: boolean = false;

  @ApiPropertyOptional({ example: 255, default: 255 })
  @IsOptional()
  @ValidateIf((_, val) => val !== null && val !== undefined)
  @IsNumber()
  length?: number | null = 255;

  @ApiPropertyOptional({ example: null, nullable: true })
  @IsOptional()
  @ValidateIf((_, val) => val !== null && val !== undefined)
  @IsString()
  defaultValue?: string | null = null;

  @ApiPropertyOptional({ example: null, nullable: true })
  @IsOptional()
  @ValidateIf((_, val) => val !== null && val !== undefined)
  @IsString()
  default?: string | null = null;

  @ApiPropertyOptional({ example: '+' })
  @IsOptional()
  @IsString()
  visibility?: string;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  isPk?: boolean;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  isFk?: boolean;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isNullable?: boolean;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  isUnique?: boolean;
}

export class UmlMethodDto {
  @ApiProperty({ example: 'calcularTotal' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiPropertyOptional({ example: 'descuento: double' })
  @IsOptional()
  @IsString()
  parameters?: string = '';

  @ApiProperty({ example: 'BigDecimal' })
  @IsString()
  @IsNotEmpty()
  returnType: string;

  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @IsNumber()
  orderIndex?: number = 0;

  @ApiPropertyOptional({ example: '+' })
  @IsOptional()
  @IsString()
  visibility?: string;
}

export class ExtensionPointDto {
  @IsString()
  @IsNotEmpty()
  id: string;

  @IsString()
  @IsNotEmpty()
  name: string;
}

export class UmlNodeDto {
  @ApiPropertyOptional({ type: ElementPropertiesDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ElementPropertiesDto)
  properties?: ElementPropertiesDto;

  @ApiPropertyOptional({ type: [ExtensionPointDto] })
  @IsOptional()
  @IsArray()
  @ArrayUnique((point: ExtensionPointDto) => point?.id)
  @ValidateNested({ each: true })
  @Type(() => ExtensionPointDto)
  extensionPoints?: ExtensionPointDto[];

  @ApiProperty({ example: 'node_1740000000' })
  @IsString()
  @IsNotEmpty()
  id: string;

  @ApiPropertyOptional({ example: null })
  @IsOptional()
  @IsString()
  modelElementId?: string | null;

  @ApiProperty({ example: 'Factura' })
  @ValidateIf((o: UmlNodeDto) => !o.isAnchor)
  @IsNotEmpty()
  @IsString()
  name: string;

  @ApiProperty({ example: 100 })
  @IsNumber()
  positionX: number;

  @ApiProperty({ example: 150 })
  @IsNumber()
  positionY: number;

  @ApiPropertyOptional({ example: 220, default: 220 })
  @IsOptional()
  @IsNumber()
  width?: number = 220;

  @ApiPropertyOptional({ example: 180 })
  @IsOptional()
  @IsNumber()
  height?: number | null;

  @ApiPropertyOptional({ example: '#ffffff' })
  @IsOptional()
  @IsString()
  color?: string | null;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  isAnchor?: boolean = false;

  @ApiPropertyOptional({ example: null })
  @IsOptional()
  @IsString()
  assocMainConnId?: string | null;

  @ApiPropertyOptional({ enum: UmlNodeType, example: UmlNodeType.CLASS, default: UmlNodeType.CLASS })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === null || value === undefined || value === '') return UmlNodeType.CLASS;
    if (typeof value === 'string') {
      const trimmed = value.trim();
      const lower = trimmed.toLowerCase();
      if (lower === 'artifact') return UmlNodeType.ARTIFACT;
      if (lower === 'class') return UmlNodeType.CLASS;
      if (lower === 'actor') return UmlNodeType.ACTOR;
      if (lower === 'use_case' || lower === 'usecase') return UmlNodeType.USE_CASE;
      if (lower === 'package') return UmlNodeType.PACKAGE;
      if (lower === 'boundary') return UmlNodeType.BOUNDARY;
      if (lower === 'control') return UmlNodeType.CONTROL;
      if (lower === 'entity') return UmlNodeType.ENTITY;
      if (lower === 'lifeline') return UmlNodeType.LIFELINE;
      if (lower === 'component') return UmlNodeType.COMPONENT;
      if (lower === 'node') return UmlNodeType.NODE;
      if (lower === 'device') return UmlNodeType.DEVICE;
      if (
        lower === 'executionenvironment' ||
        lower === 'exec_env' ||
        lower === 'execution_environment' ||
        lower === 'execution-environment'
      )
        return UmlNodeType.EXECUTION_ENVIRONMENT;
      if (lower === 'boundary_box' || lower === 'layer' || lower === 'boundarybox')
        return UmlNodeType.BOUNDARY_BOX;
      if (lower === 'note' || lower === 'sticky_note' || lower === 'nota')
        return UmlNodeType.NOTE;
      if (
        lower === 'combined_fragment' ||
        lower === 'combinedfragment' ||
        lower === 'fragment' ||
        lower === 'alt' ||
        lower === 'opt' ||
        lower === 'loop' ||
        lower === 'break' ||
        lower === 'par' ||
        lower === 'critical' ||
        lower === 'neg' ||
        lower === 'ref' ||
        lower === 'seq' ||
        lower === 'strict' ||
        lower === 'assert' ||
        lower === 'ignore' ||
        lower === 'consider'
      )
        return UmlNodeType.COMBINED_FRAGMENT;
      const match = Object.values(UmlNodeType).find(
        (v) => (v as string).toLowerCase() === lower,
      );
      if (match) return match;
      return trimmed;
    }
    return value;
  })
  @IsEnum(UmlNodeType, {
    message: `nodeType must be a valid UmlNodeType enum value (${Object.values(UmlNodeType).join(', ')})`,
  })
  nodeType?: UmlNodeType = UmlNodeType.CLASS;

  @ApiPropertyOptional({ enum: UmlStereotype, example: UmlStereotype.BOUNDARY, nullable: true, default: null })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === null || value === undefined || value === '') return null;
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (!trimmed) return null;
      const lower = trimmed.toLowerCase();
      // Alias heredados normalizados a la nomenclatura PUDS / UML 2.5.1.
      if (lower === 'ui' || lower === 'boundary.' || lower === 'boundary') return UmlStereotype.BOUNDARY;
      if (lower === 'entity.') return UmlStereotype.ENTITY;
      if (lower === 'controller.' || lower === 'controller') return UmlStereotype.CONTROL;
      const match = Object.values(UmlStereotype).find(
        (v) => (v as string).toLowerCase() === lower,
      );
      if (match) return match;
      return trimmed;
    }
    return value;
  })
  @ValidateIf((_, val) => val !== null && val !== undefined)
  @IsEnum(UmlStereotype, {
    message: `stereotype must be a valid UmlStereotype enum value (${Object.values(UmlStereotype).join(', ')})`,
  })
  stereotype?: UmlStereotype | string | null = null;

  @ApiPropertyOptional({ type: [UmlAttributeDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UmlAttributeDto)
  attributes?: UmlAttributeDto[] = [];

  @ApiPropertyOptional({ type: [UmlMethodDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UmlMethodDto)
  methods?: UmlMethodDto[] = [];

  @ApiPropertyOptional({ example: [] })
  @IsOptional()
  @IsArray()
  activations?: any[] = [];
}

export class UmlMessageDto {
  @ApiProperty({ example: 'msg_1740000000_1' })
  @IsString()
  @IsNotEmpty()
  id: string;

  @ApiProperty({ example: '1.1', description: 'Etiqueta numérica plana o jerárquica. En secuencia, el backend conserva la etiqueta explícita y genera grupos por actor si no es válida; el orden cronológico se guarda por separado.' })
  @IsString()
  @IsNotEmpty()
  sequenceNumber: string;

  @ApiProperty({ example: 'register' })
  @IsString()
  @IsNotEmpty()
  functionName: string;

  @ApiPropertyOptional({ example: 'data' })
  @IsOptional()
  @IsString()
  parameters?: string = '';

  @ApiPropertyOptional({ example: 'void' })
  @IsOptional()
  @IsString()
  returnType?: string;

  @ApiPropertyOptional({ example: false, default: false })
  @IsOptional()
  @IsBoolean()
  isReturn?: boolean = false;

  @ApiPropertyOptional({ example: 'sync', default: 'sync' })
  @IsOptional()
  @IsString()
  type?: string = 'sync';

  @ApiPropertyOptional({ example: 'forward', default: 'forward' })
  @IsOptional()
  @IsString()
  direction?: string = 'forward';

  @ApiPropertyOptional({ example: 0, description: 'En secuencia, orden cronológico global (base 0) calculado por el backend al guardar; en comunicación, orden local del mensaje.' })
  @IsOptional()
  @IsNumber()
  orderIndex?: number = 0;

  @ApiPropertyOptional({ example: 100 })
  @IsOptional()
  @IsNumber()
  positionY?: number;

  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @IsNumber()
  offsetX?: number;

  @ApiPropertyOptional({ example: -36 })
  @IsOptional()
  @IsNumber()
  offsetY?: number;

  @ApiPropertyOptional({ example: '#241C18' })
  @IsOptional()
  @IsString()
  color?: string;

  @ApiPropertyOptional({ example: 'mensaje()' })
  @IsOptional()
  @IsString()
  name?: string;
}

export class TimingOccurrenceDto {
  @IsNumber()
  send: number;

  @IsNumber()
  receive: number;

  @ApiPropertyOptional({ enum: ['async', 'sync', 'reply', 'destroy'] })
  @IsOptional()
  @IsIn(['async', 'sync', 'reply', 'destroy'])
  kind?: 'async' | 'sync' | 'reply' | 'destroy';
}

export class GeneralizationSetDto {
  @ApiPropertyOptional({ example: 'TipoPago' })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isCovering?: boolean;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isDisjoint?: boolean;

  @ApiPropertyOptional({ example: 'MetodoPago' })
  @IsOptional()
  @IsString()
  powertype?: string;
}

export class WaypointDto {
  @ApiProperty({ example: 240 })
  @IsNumber()
  x: number;

  @ApiProperty({ example: 160 })
  @IsNumber()
  y: number;
}

export class UmlConnectionDto {
  @ApiPropertyOptional({ type: TimingOccurrenceDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => TimingOccurrenceDto)
  timing?: TimingOccurrenceDto;

  @ApiPropertyOptional({ enum: ['unspecified', 'navigable', 'non_navigable'] })
  @IsOptional()
  @IsIn(['unspecified', 'navigable', 'non_navigable'])
  sourceNavigability?: 'unspecified' | 'navigable' | 'non_navigable';

  @ApiPropertyOptional({ enum: ['unspecified', 'navigable', 'non_navigable'] })
  @IsOptional()
  @IsIn(['unspecified', 'navigable', 'non_navigable'])
  targetNavigability?: 'unspecified' | 'navigable' | 'non_navigable';

  @ApiPropertyOptional({ type: GeneralizationSetDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => GeneralizationSetDto)
  generalizationSet?: GeneralizationSetDto;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  sourceQualifiers?: string[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  targetQualifiers?: string[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  extensionLocationIds?: string[];


  @ApiProperty({ example: 'conn_1740000000' })
  @IsString()
  @IsNotEmpty()
  id: string;

  @ApiProperty({ example: 'node_1' })
  @IsString()
  @IsNotEmpty()
  sourceNodeId: string;

  @ApiProperty({ example: 'node_2' })
  @IsString()
  @IsNotEmpty()
  targetNodeId: string;

  @ApiProperty({ example: 'node_1_right' })
  @IsString()
  @IsNotEmpty()
  sourceId: string;

  @ApiProperty({ example: 'node_2_left' })
  @IsString()
  @IsNotEmpty()
  targetId: string;

  @ApiProperty({ example: 'association' })
  @IsString()
  @IsNotEmpty()
  type: string;

  @ApiPropertyOptional({ example: 'segment', default: 'segment' })
  @IsOptional()
  @IsString()
  lineStyle?: string = 'segment';

  @ApiPropertyOptional({ example: 'posee' })
  @IsOptional()
  @IsString()
  name?: string | null;

  @ApiPropertyOptional({ example: '' })
  @IsOptional()
  @IsString()
  sourceMultiplicity?: string = '';

  @ApiPropertyOptional({ example: '' })
  @IsOptional()
  @IsString()
  targetMultiplicity?: string = '';

  @ApiPropertyOptional({ example: null })
  @IsOptional()
  @IsString()
  assocAnchorNodeId?: string | null;

  @ApiPropertyOptional({ type: [WaypointDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WaypointDto)
  waypoints?: WaypointDto[];

  @ApiPropertyOptional({ type: WaypointDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => WaypointDto)
  labelOffset?: WaypointDto;

  @ApiPropertyOptional({ type: [UmlMessageDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UmlMessageDto)
  messages?: UmlMessageDto[] = [];
}

export class SaveDiagramAstDto {
  @ApiPropertyOptional({ enum: DiagramType, example: DiagramType.CLASS })
  @IsOptional()
  @IsEnum(DiagramType)
  type?: DiagramType;

  @ApiPropertyOptional({ example: 'segment' })
  @IsOptional()
  @IsString()
  defaultLineStyle?: string;

  @ApiProperty({ type: [UmlNodeDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UmlNodeDto)
  nodes: UmlNodeDto[];

  @ApiProperty({ type: [UmlConnectionDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UmlConnectionDto)
  connections: UmlConnectionDto[];
}
