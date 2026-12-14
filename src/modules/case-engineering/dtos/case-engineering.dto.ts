import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsBoolean,
  IsArray,
  ArrayMaxSize,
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

export class PrototypeEditDto {
  @IsIn(['screen', 'field', 'transition']) kind: 'screen' | 'field' | 'transition';
  @IsString() @IsNotEmpty() @MaxLength(150) screen: string;
  @IsString() @IsOptional() @MaxLength(150) label?: string;
  @IsIn(['text','number','date','email','checkbox']) @IsOptional() inputKind?: 'text'|'number'|'date'|'email'|'checkbox';
  @IsOptional() @IsBoolean() required?: boolean;
  @IsOptional() @IsString() @MaxLength(150) target?: string;
}

export class UpdateRelationDto {
  @IsString() @MaxLength(100) name: string;
  @IsString() @MaxLength(255) previousName: string;
}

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

export class SourceFileDto {
  @IsString() @IsNotEmpty() @MaxLength(180) path: string;
  @IsString() @MaxLength(250000) content: string;
}

export class ReverseEngineerDto {
  @IsOptional() @IsArray() @ArrayMaxSize(80) @ValidateNested({ each: true }) @Type(() => SourceFileDto)
  files?: SourceFileDto[];

  @IsIn(['auto', 'sql', 'typescript', 'java', 'python'])
  language: 'auto' | 'sql' | 'typescript' | 'java' | 'python';

  @IsString()
  @IsNotEmpty()
  @IsOptional()
  @MaxLength(250000)
  sourceCode?: string;

  @IsString()
  @IsOptional()
  @MaxLength(150)
  diagramName?: string;

  @IsBoolean()
  @IsOptional()
  createDiagram?: boolean;
}

export class ModelElementAttributeDto {
  @IsOptional()
  @IsBoolean()
  isPk?: boolean;

  @IsOptional()
  @IsBoolean()
  isFk?: boolean;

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

export class CreateProjectTaskDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(180)
  title: string;

  @IsString()
  @IsOptional()
  @MaxLength(1000)
  description?: string;

  @IsString()
  @IsOptional()
  diagramId?: string;

  @IsString()
  @IsOptional()
  @MaxLength(120)
  assigneeName?: string;

  @IsIn(['todo', 'in_progress', 'review', 'done'])
  @IsOptional()
  status?: 'todo' | 'in_progress' | 'review' | 'done';

  @IsOptional()
  estimatedHours?: number;

  @IsString()
  @IsOptional()
  plannedStart?: string;

  @IsString()
  @IsOptional()
  plannedEnd?: string;
}

export class UpdateProjectTaskDto {
  @IsString()
  @IsOptional()
  @MaxLength(180)
  title?: string;

  @IsString()
  @IsOptional()
  @MaxLength(1000)
  description?: string | null;

  @IsString()
  @IsOptional()
  @MaxLength(120)
  assigneeName?: string | null;

  @IsIn(['todo', 'in_progress', 'review', 'done'])
  @IsOptional()
  status?: 'todo' | 'in_progress' | 'review' | 'done';

  @IsOptional()
  estimatedHours?: number;

  @IsString()
  @IsOptional()
  plannedStart?: string | null;

  @IsString()
  @IsOptional()
  plannedEnd?: string | null;

  @IsString()
  @IsOptional()
  actualStart?: string | null;

  @IsString()
  @IsOptional()
  actualEnd?: string | null;
}

export class CreateProjectReviewDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(180)
  title: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  reviewerName: string;

  @IsString()
  @IsOptional()
  reviewDate?: string;

  @IsIn(['approved', 'changes_requested', 'rejected'])
  outcome: 'approved' | 'changes_requested' | 'rejected';

  @IsString()
  @IsOptional()
  @MaxLength(1500)
  findings?: string;

  @IsString()
  @IsOptional()
  diagramId?: string;
}
