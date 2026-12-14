import { endMultiplicities } from '../entities/uml-connection.entity';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Diagram, DiagramType } from '../entities/diagram.entity';
import { UmlNodeDto, UmlConnectionDto } from './save-diagram-ast.dto';
import { UmlNodeType } from '../entities/uml-node-type.enum';
import { UmlStereotype } from '../entities/uml-stereotype.enum';

export class DiagramResponseDto {
  consistency?: import('../../case-engineering/services/consistency-checker.service').ConsistencyCheckReport;

  @ApiProperty({ example: '3fa85f64-5717-4562-b3fc-2c963f66afa6' })
  id: string;

  @ApiProperty({ example: '3fa85f64-5717-4562-b3fc-2c963f66afa6' })
  projectId: string;

  @ApiProperty({ example: 'UML Class Diagram' })
  name: string;

  @ApiProperty({ enum: DiagramType, example: DiagramType.CLASS })
  type: DiagramType;

  @ApiProperty({ example: '1.0.0' })
  version: string;

  @ApiProperty({ example: 'segment' })
  defaultLineStyle: string;

  @ApiProperty({ type: [UmlNodeDto] })
  nodes: UmlNodeDto[];

  @ApiProperty({ type: [UmlConnectionDto] })
  connections: UmlConnectionDto[];

  @ApiProperty({ example: '2026-08-28T14:00:00.000Z' })
  updatedAt: Date;

  @ApiProperty({ example: '2026-08-28T14:00:00.000Z' })
  createdAt: Date;

  static fromEntity(diagram: Diagram): DiagramResponseDto {
    const dto = new DiagramResponseDto();
    dto.id = diagram.id;
    dto.projectId = diagram.projectId;
    dto.name = diagram.name;
    dto.type = diagram.type || DiagramType.CLASS;
    dto.version = diagram.version;
    dto.defaultLineStyle = diagram.defaultLineStyle || 'segment';
    dto.updatedAt = diagram.updatedAt;
    dto.createdAt = diagram.createdAt;

    dto.nodes = (diagram.nodes || []).map((node) => ({
      id: node.id,
      modelElementId: node.modelElementId ?? null,
      name: node.name,
      positionX: Number(node.positionX),
      positionY: Number(node.positionY),
      width: node.width,
      height: node.height,
      color: node.color || null,
      isAnchor: node.isAnchor,
      properties: node.properties ?? undefined,
      extensionPoints: node.extensionPoints ?? undefined,
      assocMainConnId: node.assocMainConnId,
      nodeType: (node.nodeType as UmlNodeType) || UmlNodeType.CLASS,
      stereotype: (node.stereotype as UmlStereotype) || null,
      activations: node.activations || [],
      attributes: (node.attributes || [])
        .sort((a, b) => a.orderIndex - b.orderIndex)
        .map((a) => ({
          name: a.name,
          type: a.type,
          orderIndex: a.orderIndex,
          nullable: a.nullable !== undefined ? a.nullable : true,
          isPk: !!a.isPk,
          isFk: !!a.isFk,
          unique: a.unique !== undefined ? a.unique : false,
          length: a.length !== undefined ? a.length : 255,
          defaultValue: a.defaultValue ?? a.default ?? null,
          default: a.default ?? a.defaultValue ?? null,
        })),
      methods: (node.methods || [])
        .sort((a, b) => a.orderIndex - b.orderIndex)
        .map((m) => ({
          name: m.name,
          parameters: m.parameters,
          returnType: m.returnType,
          orderIndex: m.orderIndex,
        })),
    }));

    dto.connections = (diagram.connections || []).map((conn) => ({
      id: conn.id,
      sourceNodeId: conn.sourceNodeId,
      targetNodeId: conn.targetNodeId,
      sourceId: conn.sourceId,
      targetId: conn.targetId,
      type: conn.type,
      lineStyle: conn.lineStyle || 'segment',
      name: conn.name,
      timing: conn.timing ?? undefined,
      sourceQualifiers: conn.sourceQualifiers ?? undefined,
      targetQualifiers: conn.targetQualifiers ?? undefined,
      extensionLocationIds: conn.extensionLocationIds ?? undefined,
      sourceNavigability: conn.sourceNavigability ?? undefined,
      targetNavigability: conn.targetNavigability ?? undefined,
      generalizationSet: conn.generalizationSet ?? undefined,
      waypoints: conn.waypoints ?? undefined,
      labelOffset: conn.labelOffset ?? undefined,
      ...endMultiplicities(conn),
      assocAnchorNodeId: conn.assocAnchorNodeId,
      messages: conn.messages || [],
    }));

    return dto;
  }
}
