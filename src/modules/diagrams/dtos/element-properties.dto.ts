import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

/** Expresiones de notación editables en el AST de un elemento UML. */
export class ElementPropertiesDto {
  @IsOptional() @IsString() @MaxLength(255)
  sourceFile?: string;
  @IsOptional() @IsString() @MaxLength(255)
  sourceLine?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  requirementKind?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  specification?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  precondition?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  acceptance?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  designDiagramId?: string;
  @IsOptional() @IsString() @MaxLength(100)
  designElementId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  designDecision?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  classifier?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  slots?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  multiplicity?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  tags?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  entry?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  doActivity?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  exit?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  arguments?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  unit?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  changes?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  constraint?: string;

  @IsOptional()
  @IsIn(['horizontal', 'vertical'])
  orientation?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  interfaceName?: string;

  @IsOptional()
  @IsIn(['none', 'provided', 'required'])
  interfaceKind?: string;

  @IsOptional()
  @IsIn(['north', 'east', 'south', 'west'])
  side?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  destructionTime?: string;

  @IsOptional()
  @IsIn(['discrete', 'continuous'])
  valueKind?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  receptions?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  internalStructure?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  literals?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  ownerNodeId?: string;

  @IsOptional()
  @IsIn(['true', 'false'])
  hideLabel?: string;
}
