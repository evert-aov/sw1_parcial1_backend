import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsBoolean,
  IsArray,
  IsIn,
  ValidateNested,
  MaxLength,
  IsInt,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export type CaseSeverity = 'error' | 'warning' | 'info';

export type CustomRuleKind =
  | 'naming_regex'
  | 'require_attributes'
  | 'require_methods'
  | 'forbid_connection'
  | 'require_stereotype'
  | 'max_attributes';

export class RenameDictionaryEntityDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  oldName: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  newName: string;
}

export class CustomRuleDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  id: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name: string;

  @IsString()
  @IsOptional()
  @MaxLength(300)
  description?: string;

  @IsIn([
    'naming_regex',
    'require_attributes',
    'require_methods',
    'forbid_connection',
    'require_stereotype',
    'max_attributes',
  ])
  kind: CustomRuleKind;

  @IsIn(['error', 'warning', 'info'])
  severity: CaseSeverity;

  @IsBoolean()
  enabled: boolean;

  @IsString()
  @IsOptional()
  @MaxLength(60)
  targetNodeType?: string;

  @IsString()
  @IsOptional()
  @MaxLength(60)
  targetDiagramType?: string;

  @IsString()
  @IsOptional()
  @MaxLength(200)
  pattern?: string;

  @IsInt()
  @Min(0)
  @IsOptional()
  threshold?: number;

  @IsString()
  @IsOptional()
  @MaxLength(60)
  sourceStereotype?: string;

  @IsString()
  @IsOptional()
  @MaxLength(60)
  targetStereotype?: string;
}

export class UpdateRuleConfigDto {
  @IsBoolean()
  @IsOptional()
  autoCheckEnabled?: boolean;

  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  disabledBuiltInRules?: string[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CustomRuleDto)
  @IsOptional()
  customRules?: CustomRuleDto[];
}

export class CreateBaselineDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  tag: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name: string;

  @IsString()
  @IsOptional()
  @MaxLength(500)
  description?: string;
}

export class ReverseEngineerDto {
  @IsIn(['auto', 'sql', 'typescript', 'java', 'python'])
  language: 'auto' | 'sql' | 'typescript' | 'java' | 'python';

  @IsString()
  @IsNotEmpty()
  sourceCode: string;

  @IsString()
  @IsOptional()
  @MaxLength(150)
  diagramName?: string;

  @IsBoolean()
  @IsOptional()
  createDiagram?: boolean;
}

export class ModelElementAttributeDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  type: string;

  @IsBoolean()
  @IsOptional()
  nullable?: boolean;

  @IsBoolean()
  @IsOptional()
  unique?: boolean;
}

export class ModelElementMethodDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name: string;

  @IsString()
  @IsOptional()
  @MaxLength(255)
  parameters?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  returnType: string;
}

export class UpdateModelElementDto {
  @IsString()
  @IsOptional()
  @MaxLength(200)
  name?: string;

  @IsString()
  @IsOptional()
  @MaxLength(50)
  stereotype?: string | null;

  @IsString()
  @IsOptional()
  @MaxLength(1000)
  description?: string | null;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ModelElementAttributeDto)
  @IsOptional()
  attributes?: ModelElementAttributeDto[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ModelElementMethodDto)
  @IsOptional()
  methods?: ModelElementMethodDto[];
}

export class InstantiateModelElementDto {
  @IsString()
  @IsNotEmpty()
  diagramId: string;
}
