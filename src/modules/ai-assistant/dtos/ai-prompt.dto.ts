import { ApiProperty } from '@nestjs/swagger';
import { IsString, IsNotEmpty, IsOptional, IsArray } from 'class-validator';

export class AiPromptDto {
  @ApiProperty({
    description: 'Instrucción o comando en lenguaje natural para el asistente UML',
    example: 'Crea una tabla Producto con atributos id UUID, nombre String, precio Double y conéctala con Categoria con relación de asociación muchos a uno',
  })
  @IsString()
  @IsNotEmpty()
  prompt: string;

  @ApiProperty({
    description: 'Identificador del diagrama actual',
    example: 'd9b736b4-2b62-4217-a068-d0a5180f9702',
  })
  @IsString()
  @IsNotEmpty()
  diagramId: string;

  @ApiProperty({
    description: 'Código de sala de colaboración opcional',
    required: false,
    example: 'ROOM-FAC123',
  })
  @IsOptional()
  @IsString()
  roomCode?: string;

  @ApiProperty({
    description: 'Lista actual de nodos del diagrama para contexto',
    type: [Object],
    required: false,
  })
  @IsOptional()
  @IsArray()
  currentNodes?: any[];

  @ApiProperty({
    description: 'Lista actual de conexiones del diagrama para contexto',
    type: [Object],
    required: false,
  })
  @IsOptional()
  @IsArray()
  currentConnections?: any[];

  @ApiProperty({
    description: 'Historial de actividades realizadas en la sesión para contexto ampliado',
    type: [Object],
    required: false,
  })
  @IsOptional()
  @IsArray()
  sessionHistory?: any[];

  @ApiProperty({
    description: 'Proveedor de IA a utilizar (por defecto vertex con Google Gemini)',
    required: false,
    example: 'vertex',
  })
  @IsOptional()
  @IsString()
  provider?: string;

  @ApiProperty({
    description: 'Modelo de IA específico a utilizar (ej: gemini-2.5-flash)',
    required: false,
    example: 'gemini-2.5-flash',
  })
  @IsOptional()
  @IsString()
  model?: string;

  @ApiProperty({
    description: 'Tipo de diagrama UML (class, use_case, sequence, communication, package)',
    required: false,
    example: 'class',
  })
  @IsOptional()
  @IsString()
  diagramType?: string;
}
