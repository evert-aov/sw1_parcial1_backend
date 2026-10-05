import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { DiagramType } from '../entities/diagram.entity';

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
}

export class UmlNodeDto {
  @ApiProperty({ example: 'node_1740000000' })
  @IsString()
  @IsNotEmpty()
  id: string;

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

  @ApiPropertyOptional({ example: 'class', default: 'class' })
  @IsOptional()
  @IsString()
  nodeType?: string = 'class';

  @ApiPropertyOptional({ example: 'subsystem', nullable: true, default: null })
  @IsOptional()
  @IsString()
  stereotype?: string | null = null;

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

  @ApiProperty({ example: '1.1' })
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

  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @IsNumber()
  orderIndex?: number = 0;

  @ApiPropertyOptional({ example: 100 })
  @IsOptional()
  @IsNumber()
  positionY?: number;

  @ApiPropertyOptional({ example: '#241C18' })
  @IsOptional()
  @IsString()
  color?: string;

  @ApiPropertyOptional({ example: 'mensaje()' })
  @IsOptional()
  @IsString()
  name?: string;
}

export class UmlConnectionDto {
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
