import { Injectable } from '@nestjs/common';
import {
  JavaClassMeta,
  JavaField,
  JavaRelationship,
  ProjectContext,
  toCamelCase,
  toPascalCase,
  toSnakeCase,
  toSingular,
  mapTypeToSql,
  normalizeJavaType,
} from '../templates/spring_boot/template-models';
import { renderEntity } from '../templates/spring_boot/entity.template';
import { renderRepository } from '../templates/spring_boot/repository.template';
import {
  renderCreateDto,
  renderUpdateDto,
  renderResponseDto,
} from '../templates/spring_boot/dto.template';
import { renderService } from '../templates/spring_boot/service.template';
import { renderController } from '../templates/spring_boot/controller.template';
import {
  renderResourceNotFoundException,
  renderGlobalExceptionHandler,
} from '../templates/spring_boot/exception.template';
import { renderFlywayMigration } from '../templates/spring_boot/flyway.template';
import { renderBuildGradle, renderSettingsGradle } from '../templates/spring_boot/gradle.template';
import { renderApplicationYml } from '../templates/spring_boot/application-yml.template';
import { renderMainApplication } from '../templates/spring_boot/main-application.template';
import {
  renderDockerfile,
  renderDockerCompose,
  renderDockerfileLocal,
  renderDockerComposeLocal,
} from '../templates/spring_boot/docker.template';
import { renderReadme } from '../templates/spring_boot/readme.template';
import { generateProjectSeedData } from '../templates/spring_boot/fake-data.helper';
import { renderFlywaySeedData } from '../templates/spring_boot/flyway-seed.template';
import { renderPostmanCollection } from '../templates/spring_boot/postman.template';
import { GeneratedFileDto } from '../dtos/code-generation-preview-response.dto';
import { GenerateCodeRequestDto } from '../dtos/generate-code-request.dto';

interface InheritanceMaps {
  childToParentMap: Map<string, string>;
  parentToChildrenMap: Map<string, string[]>;
}

@Injectable()
export class SpringTemplateEngineService {
  /**
   * Orquestador principal: procesa el AST del diagrama UML y genera
   * todos los artefactos de código del microservicio Spring Boot.
   */
  generateProjectFiles(
    dto: GenerateCodeRequestDto,
    nodes: any[],
    connections: any[],
  ): { context: ProjectContext; files: GeneratedFileDto[] } {
    // 1. Filtrar nodos válidos (excluyendo notas flotantes de comunicación) y sus conexiones
    const validNodes = this.filterValidNodes(nodes);
    const validConnections = this.filterCodegenConnections(nodes, connections);
    const inheritanceMaps = this.buildInheritanceMaps(validConnections);
    const classes = this.buildClassMetadataList(
      validNodes,
      validConnections,
      inheritanceMaps,
      dto.packageName || 'com.app.studio',
    );

    // 2. Construir contexto del proyecto
    const context = this.createProjectContext(dto, classes);
    const packagePath = 'src/main/java/' + context.packageName.replace(/\./g, '/');

    // 3. Renderizar cada capa de manera modular
    const files: GeneratedFileDto[] = [
      ...this.renderEntityFiles(classes, packagePath),
      ...this.renderRepositoryFiles(classes, packagePath),
      ...this.renderDtoFiles(classes, packagePath),
      ...this.renderServiceFiles(classes, packagePath),
      ...this.renderControllerFiles(classes, packagePath),
      ...this.renderConfigurationFiles(context, packagePath),
      ...this.renderDatabaseMigrationFiles(context, classes),
      ...this.renderBuildAndDevOpsFiles(context, classes),
    ];

    return { context, files };
  }

  // ===========================================================================
  // FASE 1: FILTRADO Y EXTRACCIÓN DE GRAFOS
  // ===========================================================================

  /** Determina si un nodo representa únicamente una nota flotante de comunicación. */
  private isNoteNode(node: any): boolean {
    return (node?.nodeType || '').toLowerCase().trim() === 'note';
  }

  /** Filtra nodos generables descartando anclas auxiliares, vacíos y notas flotantes. */
  private filterValidNodes(nodes: any[]): any[] {
    return (nodes || []).filter(
      (n) => !n.isAnchor && !this.isNoteNode(n) && n.name && n.name.trim().length > 0,
    );
  }

  /** Excluye conexiones incidentes sobre notas flotantes para no generar FKs ni herencia artificial. */
  private filterCodegenConnections(nodes: any[], connections: any[]): any[] {
    const noteIds = new Set(
      (nodes || []).filter((n) => this.isNoteNode(n)).map((n) => n.id),
    );
    if (noteIds.size === 0) return connections || [];
    return (connections || []).filter((conn) => {
      const sId = conn.sourceNodeId || conn.sourceId?.replace(/_(top|bottom|left|right)$/, '');
      const tId = conn.targetNodeId || conn.targetId?.replace(/_(top|bottom|left|right)$/, '');
      return !noteIds.has(sId) && !noteIds.has(tId);
    });
  }

  private buildInheritanceMaps(connections: any[]): InheritanceMaps {
    const childToParentMap = new Map<string, string>();
    const parentToChildrenMap = new Map<string, string[]>();

    for (const conn of connections || []) {
      if (conn.type === 'generalization' || conn.type === 'inheritance') {
        const sId = conn.sourceNodeId || conn.sourceId?.replace(/_(top|bottom|left|right)$/, '');
        const tId = conn.targetNodeId || conn.targetId?.replace(/_(top|bottom|left|right)$/, '');
        if (sId && tId && sId !== tId) {
          childToParentMap.set(sId, tId);
          const children = parentToChildrenMap.get(tId) || [];
          children.push(sId);
          parentToChildrenMap.set(tId, children);
        }
      }
    }

    return { childToParentMap, parentToChildrenMap };
  }

  // ===========================================================================
  // FASE 2: CONSTRUCCIÓN DE METADATOS DE CLASES
  // ===========================================================================

  private buildClassMetadataList(
    validNodes: any[],
    connections: any[],
    inheritanceMaps: InheritanceMaps,
    rawPackageName: string,
  ): JavaClassMeta[] {
    const packageName = rawPackageName.trim().toLowerCase();

    // Mapeo id de nodo -> nombre de clase
    const nodeIdToNameMap = new Map<string, string>();
    for (const node of validNodes) {
      nodeIdToNameMap.set(node.id, toPascalCase(node.name));
    }

    // Construir metadatos individuales para cada clase
    const classes: JavaClassMeta[] = validNodes.map((node) =>
      this.buildSingleClassMeta(node, validNodes, connections, nodeIdToNameMap, inheritanceMaps, packageName),
    );

    // Enlazar jerarquías de herencia (SINGLE_TABLE)
    this.linkInheritanceHierarchy(classes);

    // Resolver tipos de ID y accesores para relaciones foráneas
    this.resolveRelationshipIdTypes(classes);

    return classes;
  }

  private buildSingleClassMeta(
    node: any,
    validNodes: any[],
    connections: any[],
    nodeIdToNameMap: Map<string, string>,
    inheritanceMaps: InheritanceMaps,
    packageName: string,
  ): JavaClassMeta {
    const className = toPascalCase(node.name);
    const { isInheritanceChild, isInheritanceParent, superClassName, parentNode } =
      this.resolveInheritanceInfo(node, validNodes, inheritanceMaps);

    // En SINGLE_TABLE, la subclase comparte la tabla de la entidad padre
    const tableName = isInheritanceChild && parentNode ? toSnakeCase(parentNode.name) : toSnakeCase(node.name);
    const endpointPath = toSnakeCase(node.name).replace(/_/g, '-');

    const { discriminatorColumnName, discriminatorValue, discriminatorFieldName } =
      this.resolveDiscriminatorMeta(node, isInheritanceParent, isInheritanceChild);

    // Extraer campos y asegurar PK
    const { fields, idField } = this.extractFields(node.attributes || [], tableName);

    // Extraer métodos
    const methods = this.extractMethods(node.methods || []);

    // Extraer relaciones UML
    const relationships = this.extractRelationships(
      node,
      className,
      connections,
      nodeIdToNameMap,
      packageName,
      fields,
    );

    // Marcar campos foráneos que coincidan con columnas de unión
    this.markForeignKeyFields(fields, relationships);

    const hasDates = fields.some((f) => f.javaType === 'LocalDate' || f.javaType === 'LocalDateTime');
    const hasUuids = true;
    const hasBigDecimals = fields.some((f) => f.javaType === 'BigDecimal');

    return {
      className,
      tableName,
      packageName: `${packageName}.entities`,
      basePackage: packageName,
      idField,
      fields,
      methods,
      relationships,
      hasDates,
      hasUuids,
      hasBigDecimals,
      endpointPath,
      isInheritanceParent,
      isInheritanceChild,
      superClassName,
      discriminatorColumnName,
      discriminatorValue,
      discriminatorFieldName,
    };
  }

  private resolveInheritanceInfo(node: any, validNodes: any[], inheritanceMaps: InheritanceMaps) {
    const isInheritanceChild = inheritanceMaps.childToParentMap.has(node.id);
    const isInheritanceParent = inheritanceMaps.parentToChildrenMap.has(node.id);
    const parentNodeId = inheritanceMaps.childToParentMap.get(node.id);
    const parentNode = parentNodeId ? validNodes.find((n) => n.id === parentNodeId) : undefined;
    const superClassName = parentNode ? toPascalCase(parentNode.name) : undefined;

    return { isInheritanceChild, isInheritanceParent, superClassName, parentNode };
  }

  private resolveDiscriminatorMeta(node: any, isParent: boolean, isChild: boolean) {
    let discriminatorColumnName: string | undefined;
    let discriminatorValue: string | undefined;
    let discriminatorFieldName: string | undefined;

    if (isParent) {
      discriminatorColumnName = `tipo_${toSnakeCase(toSingular(node.name))}`;
      discriminatorValue = `${toSnakeCase(toSingular(node.name)).toUpperCase()}_BASE`;
      discriminatorFieldName = toCamelCase(discriminatorColumnName);
    } else if (isChild) {
      discriminatorValue = toSnakeCase(toSingular(node.name)).toUpperCase();
    }

    return { discriminatorColumnName, discriminatorValue, discriminatorFieldName };
  }

  // ===========================================================================
  // FASE 3: EXTRACCIÓN DE ATRIBUTOS, MÉTODOS Y PK
  // ===========================================================================

  private extractFields(rawAttrs: any[], tableName: string): { fields: JavaField[]; idField: JavaField } {
    const fields: JavaField[] = [];
    let hasId = false;

    for (const attr of rawAttrs) {
      const rawName = attr.name || 'campo';
      const isId = Boolean(attr.isPk) || this.isIdentifierField(rawName, tableName);
      const javaType = normalizeJavaType(attr.type || (isId ? 'UUID' : 'String'));
      const fieldName = toCamelCase(rawName);

      if (isId) hasId = true;

      fields.push({
        name: fieldName,
        javaType,
        sqlColumnName: toSnakeCase(rawName),
        sqlType: mapTypeToSql(javaType),
        isId,
        isNullable: isId ? false : (attr.nullable !== undefined ? attr.nullable : (attr.isNullable ?? true)),
        isUnique: isId ? true : (attr.unique !== undefined ? attr.unique : (attr.isUnique ?? false)),
        isAutoIncrement: attr.isAutoIncrement ?? false,
        getterName: 'get' + fieldName.charAt(0).toUpperCase() + fieldName.slice(1),
        setterName: 'set' + fieldName.charAt(0).toUpperCase() + fieldName.slice(1),
      });
    }

    // Garantizar exactamente un campo clave primaria (idField)
    let idField: JavaField;
    if (!hasId) {
      idField = {
        name: 'id',
        javaType: 'UUID',
        sqlColumnName: 'id',
        sqlType: 'UUID',
        isId: true,
        isNullable: false,
        isUnique: true,
        isAutoIncrement: false,
        getterName: 'getId',
        setterName: 'setId',
      };
      fields.unshift(idField);
    } else {
      const idCandidates = fields.filter((f) => f.isId);
      const preferredId = idCandidates.find((f) => f.name.toLowerCase() === 'id') || idCandidates[0];
      for (const f of fields) {
        f.isId = (f === preferredId);
      }
      idField = preferredId;
    }

    return { fields, idField };
  }

  private isIdentifierField(rawName: string, tableName: string): boolean {
    const rawLower = rawName.toLowerCase();
    const tableLower = tableName.toLowerCase();

    let singularTable = tableLower;
    if (tableLower.endsWith('ies')) {
      singularTable = tableLower.slice(0, -3) + 'y';
    } else if (tableLower.endsWith('es')) {
      singularTable = tableLower.slice(0, -2);
    } else if (tableLower.endsWith('s')) {
      singularTable = tableLower.slice(0, -1);
    }

    const rawClean = rawLower.replace(/[^a-z0-9]/g, '');
    const tableClean = tableLower.replace(/[^a-z0-9]/g, '');
    const singularClean = singularTable.replace(/[^a-z0-9]/g, '');

    return (
      rawLower === 'id' ||
      rawLower === `${tableLower}_id` ||
      rawLower === `id_${tableLower}` ||
      rawLower === `${singularTable}_id` ||
      rawLower === `id_${singularTable}` ||
      rawClean === 'id' ||
      rawClean === `${tableClean}id` ||
      rawClean === `id${tableClean}` ||
      rawClean === `${singularClean}id` ||
      rawClean === `id${singularClean}` ||
      toSnakeCase(rawName) === 'id' ||
      toSnakeCase(rawName) === `${tableLower}_id` ||
      toSnakeCase(rawName) === `${singularTable}_id`
    );
  }

  private extractMethods(rawMethods: any[]): any[] {
    return rawMethods.map((m: any) => ({
      name: toCamelCase(m.name || 'operacion'),
      parameters: m.parameters || '',
      returnType: normalizeJavaType(m.returnType || 'void'),
    }));
  }

  // ===========================================================================
  // FASE 4: EXTRACCIÓN Y RESOLUCIÓN DE RELACIONES
  // ===========================================================================

  private extractRelationships(
    node: any,
    className: string,
    connections: any[],
    nodeIdToNameMap: Map<string, string>,
    packageName: string,
    fields: JavaField[],
  ): JavaRelationship[] {
    const relationships: JavaRelationship[] = [];

    for (const conn of connections || []) {
      if (conn.type === 'generalization' || conn.type === 'inheritance') continue;

      const sourceBaseId = conn.sourceNodeId || conn.sourceId?.replace(/_(top|bottom|left|right)$/, '');
      const targetBaseId = conn.targetNodeId || conn.targetId?.replace(/_(top|bottom|left|right)$/, '');

      const isSource = sourceBaseId === node.id;
      const isTarget = targetBaseId === node.id;
      if (!isSource && !isTarget) continue;

      const isSelf = sourceBaseId === targetBaseId;
      const targetNodeId = isSource ? targetBaseId : sourceBaseId;
      const targetClassName = nodeIdToNameMap.get(targetNodeId);
      if (!targetClassName) continue;

      const sourceMult = conn.sourceMultiplicity || '1';
      const sourceIsMany = sourceMult.includes('*') || sourceMult.includes('n') || sourceMult.includes('m');

      // 1. Relaciones Reflexivas / Recursivas (isSelf)
      if (isSelf) {
        const targetMult = conn.targetMultiplicity || '0..*';
        const targetIsMany = targetMult.includes('*') || targetMult.includes('n') || targetMult.includes('m');
        const selfRels = this.processSelfRelationship(
          className,
          packageName,
          sourceMult,
          targetMult,
          sourceIsMany,
          targetIsMany,
        );
        relationships.push(...selfRels);
        continue;
      }

      if (targetClassName === className) continue;

      // 2. Relaciones entre clases distintas
      const targetMult = conn.targetMultiplicity || '1..*';
      const targetIsMany = targetMult.includes('*') || targetMult.includes('n') || targetMult.includes('m');

      const stdRels = this.processStandardRelationship(
        className,
        targetClassName,
        packageName,
        isSource,
        sourceMult,
        targetMult,
        sourceIsMany,
        targetIsMany,
        fields,
      );
      relationships.push(...stdRels);
    }

    return relationships;
  }

  private processSelfRelationship(
    className: string,
    packageName: string,
    sourceMult: string,
    targetMult: string,
    sourceIsMany: boolean,
    targetIsMany: boolean,
  ): JavaRelationship[] {
    if (sourceIsMany && targetIsMany) {
      return [
        {
          type: 'MANY_TO_MANY',
          targetClassName: className,
          targetPackage: `${packageName}.entities`,
          fieldName: 'related' + className + 'List',
          sourceMultiplicity: sourceMult,
          targetMultiplicity: targetMult,
        },
      ];
    }

    return [
      {
        type: 'MANY_TO_ONE',
        targetClassName: className,
        targetPackage: `${packageName}.entities`,
        fieldName: 'parent' + className,
        joinColumnName: 'parent_id',
        sourceMultiplicity: sourceMult,
        targetMultiplicity: targetMult,
      },
      {
        type: 'ONE_TO_MANY',
        targetClassName: className,
        targetPackage: `${packageName}.entities`,
        fieldName: 'child' + className + 'List',
        mappedBy: 'parent' + className,
        sourceMultiplicity: targetMult,
        targetMultiplicity: sourceMult,
      },
    ];
  }

  private processStandardRelationship(
    className: string,
    targetClassName: string,
    packageName: string,
    isSource: boolean,
    sourceMult: string,
    targetMult: string,
    sourceIsMany: boolean,
    targetIsMany: boolean,
    fields: JavaField[],
  ): JavaRelationship[] {
    // Caso N:M
    if (sourceIsMany && targetIsMany) {
      return [
        {
          type: 'MANY_TO_MANY',
          targetClassName,
          targetPackage: `${packageName}.entities`,
          fieldName: toCamelCase(targetClassName) + 'List',
          sourceMultiplicity: isSource ? sourceMult : targetMult,
          targetMultiplicity: isSource ? targetMult : sourceMult,
        },
      ];
    }

    // Lado Origen
    if (isSource) {
      if (targetIsMany) {
        return [
          {
            type: 'ONE_TO_MANY',
            targetClassName,
            targetPackage: `${packageName}.entities`,
            fieldName: toCamelCase(targetClassName) + 'List',
            mappedBy: toCamelCase(toSingular(className)),
            sourceMultiplicity: sourceMult,
            targetMultiplicity: targetMult,
          },
        ];
      }

      // N:1 o 1:1 en origen
      const { joinColumnName, matchedField } = findMatchingForeignKeyField(targetClassName, fields);
      if (matchedField) matchedField.isForeignKey = true;
      return [
        {
          type: 'MANY_TO_ONE',
          targetClassName,
          targetPackage: `${packageName}.entities`,
          fieldName: toCamelCase(toSingular(targetClassName)),
          joinColumnName,
          sourceMultiplicity: sourceMult,
          targetMultiplicity: targetMult,
        },
      ];
    }

    // Lado Destino (isTarget)
    if (targetIsMany) {
      const { joinColumnName, matchedField } = findMatchingForeignKeyField(targetClassName, fields);
      if (matchedField) matchedField.isForeignKey = true;
      return [
        {
          type: 'MANY_TO_ONE',
          targetClassName,
          targetPackage: `${packageName}.entities`,
          fieldName: toCamelCase(toSingular(targetClassName)),
          joinColumnName,
          sourceMultiplicity: targetMult,
          targetMultiplicity: sourceMult,
        },
      ];
    }

    if (sourceIsMany) {
      return [
        {
          type: 'ONE_TO_MANY',
          targetClassName,
          targetPackage: `${packageName}.entities`,
          fieldName: toCamelCase(targetClassName) + 'List',
          mappedBy: toCamelCase(toSingular(className)),
          sourceMultiplicity: targetMult,
          targetMultiplicity: sourceMult,
        },
      ];
    }

    // 1:1
    const { joinColumnName, matchedField } = findMatchingForeignKeyField(targetClassName, fields);
    if (matchedField) matchedField.isForeignKey = true;
    return [
      {
        type: 'ONE_TO_ONE',
        targetClassName,
        targetPackage: `${packageName}.entities`,
        fieldName: toCamelCase(toSingular(targetClassName)),
        joinColumnName,
        sourceMultiplicity: targetMult,
        targetMultiplicity: sourceMult,
      },
    ];
  }

  private markForeignKeyFields(fields: JavaField[], relationships: JavaRelationship[]): void {
    for (const rel of relationships) {
      if (rel.joinColumnName) {
        const colLower = rel.joinColumnName.toLowerCase();
        for (const f of fields) {
          if (!f.isId && f.sqlColumnName.toLowerCase() === colLower) {
            f.isForeignKey = true;
          }
        }
      }
    }
  }

  private linkInheritanceHierarchy(classes: JavaClassMeta[]): void {
    for (const cls of classes) {
      if (cls.isInheritanceChild && cls.superClassName) {
        const parentCls = classes.find((c) => c.className === cls.superClassName);
        if (parentCls) {
          cls.idField = { ...parentCls.idField };
          cls.discriminatorColumnName = parentCls.discriminatorColumnName;
          cls.discriminatorFieldName = parentCls.discriminatorFieldName;
          cls.inheritedFields = parentCls.fields.filter((f) => !f.isId);
          // Eliminar el id propio generado si la subclase no lo define como propio
          cls.fields = cls.fields.filter((f) => !f.isId);
        }
      }
    }
  }

  private resolveRelationshipIdTypes(classes: JavaClassMeta[]): void {
    for (const cls of classes) {
      for (const rel of cls.relationships) {
        const targetCls = classes.find((c) => c.className === rel.targetClassName);
        if (targetCls && targetCls.idField) {
          rel.targetIdType = targetCls.idField.javaType;
          rel.targetIdGetterName = targetCls.idField.getterName;
          rel.targetIdSetterName = targetCls.idField.setterName;
        } else {
          rel.targetIdType = 'UUID';
          rel.targetIdGetterName = 'getId';
          rel.targetIdSetterName = 'setId';
        }
      }
    }
  }

  // ===========================================================================
  // FASE 5: CONTEXTO DEL PROYECTO
  // ===========================================================================

  private createProjectContext(dto: GenerateCodeRequestDto, classes: JavaClassMeta[]): ProjectContext {
    return {
      packageName: (dto.packageName || 'com.app.studio').trim().toLowerCase(),
      artifactId: (dto.artifactId || 'spring-boot-uml-api').trim().toLowerCase(),
      groupId: (dto.groupId || 'com.app').trim().toLowerCase(),
      projectName: dto.projectName || 'Spring Boot UML Microservice',
      javaVersion: dto.javaVersion || '21',
      springBootVersion: dto.springBootVersion || '3.4.0',
      databaseName: dto.databaseName || 'app_db',
      databaseUser: dto.databaseUser || 'postgres',
      databasePassword: dto.databasePassword || 'postgres',
      databasePort: dto.databasePort || 5432,
      serverPort: dto.serverPort || 8080,
      classes,
    };
  }

  // ===========================================================================
  // FASE 6: RENDERIZACIÓN MODULAR DE ARCHIVOS
  // ===========================================================================

  private renderEntityFiles(classes: JavaClassMeta[], packagePath: string): GeneratedFileDto[] {
    return classes.map((meta) => ({
      path: `${packagePath}/entities/${meta.className}.java`,
      filename: `${meta.className}.java`,
      language: 'java',
      layer: 'entity',
      content: renderEntity(meta),
    }));
  }

  private renderRepositoryFiles(classes: JavaClassMeta[], packagePath: string): GeneratedFileDto[] {
    return classes.map((meta) => ({
      path: `${packagePath}/repositories/${meta.className}Repository.java`,
      filename: `${meta.className}Repository.java`,
      language: 'java',
      layer: 'repository',
      content: renderRepository(meta),
    }));
  }

  private renderDtoFiles(classes: JavaClassMeta[], packagePath: string): GeneratedFileDto[] {
    const files: GeneratedFileDto[] = [];
    for (const meta of classes) {
      files.push(
        {
          path: `${packagePath}/dtos/Create${meta.className}Dto.java`,
          filename: `Create${meta.className}Dto.java`,
          language: 'java',
          layer: 'dto',
          content: renderCreateDto(meta),
        },
        {
          path: `${packagePath}/dtos/Update${meta.className}Dto.java`,
          filename: `Update${meta.className}Dto.java`,
          language: 'java',
          layer: 'dto',
          content: renderUpdateDto(meta),
        },
        {
          path: `${packagePath}/dtos/${meta.className}ResponseDto.java`,
          filename: `${meta.className}ResponseDto.java`,
          language: 'java',
          layer: 'dto',
          content: renderResponseDto(meta),
        },
      );
    }
    return files;
  }

  private renderServiceFiles(classes: JavaClassMeta[], packagePath: string): GeneratedFileDto[] {
    return classes.map((meta) => ({
      path: `${packagePath}/services/${meta.className}Service.java`,
      filename: `${meta.className}Service.java`,
      language: 'java',
      layer: 'service',
      content: renderService(meta),
    }));
  }

  private renderControllerFiles(classes: JavaClassMeta[], packagePath: string): GeneratedFileDto[] {
    return classes.map((meta) => ({
      path: `${packagePath}/controllers/${meta.className}Controller.java`,
      filename: `${meta.className}Controller.java`,
      language: 'java',
      layer: 'controller',
      content: renderController(meta),
    }));
  }

  private renderConfigurationFiles(context: ProjectContext, packagePath: string): GeneratedFileDto[] {
    const appClassName = context.artifactId
      .split('-')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join('') + 'Application';

    return [
      {
        path: `${packagePath}/config/WebConfig.java`,
        filename: 'WebConfig.java',
        language: 'java',
        layer: 'config',
        content: `package ${context.packageName}.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
public class WebConfig implements WebMvcConfigurer {

    @Override
    public void addCorsMappings(CorsRegistry registry) {
        registry.addMapping("/**")
                .allowedOriginPatterns("*")
                .allowedMethods("GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH")
                .allowedHeaders("*")
                .allowCredentials(true);
    }
}
`,
      },
      {
        path: `${packagePath}/exceptions/ResourceNotFoundException.java`,
        filename: 'ResourceNotFoundException.java',
        language: 'java',
        layer: 'config',
        content: renderResourceNotFoundException(context.packageName),
      },
      {
        path: `${packagePath}/exceptions/GlobalExceptionHandler.java`,
        filename: 'GlobalExceptionHandler.java',
        language: 'java',
        layer: 'config',
        content: renderGlobalExceptionHandler(context.packageName),
      },
      {
        path: `${packagePath}/${appClassName}.java`,
        filename: `${appClassName}.java`,
        language: 'java',
        layer: 'config',
        content: renderMainApplication(context),
      },
    ];
  }

  private renderDatabaseMigrationFiles(context: ProjectContext, classes: JavaClassMeta[]): GeneratedFileDto[] {
    const seededData = generateProjectSeedData(classes);

    return [
      {
        path: 'src/main/resources/db/migration/V1__create_tables.sql',
        filename: 'V1__create_tables.sql',
        language: 'sql',
        layer: 'migration',
        content: renderFlywayMigration(context),
      },
      {
        path: 'src/main/resources/db/migration/V2__seed_data.sql',
        filename: 'V2__seed_data.sql',
        language: 'sql',
        layer: 'migration',
        content: renderFlywaySeedData(context, seededData),
      },
    ];
  }

  private renderBuildAndDevOpsFiles(context: ProjectContext, classes: JavaClassMeta[]): GeneratedFileDto[] {
    const seededData = generateProjectSeedData(classes);

    return [
      {
        path: 'postman/postman_collection.json',
        filename: 'postman_collection.json',
        language: 'json',
        layer: 'docs',
        content: renderPostmanCollection(context, seededData),
      },
      {
        path: 'src/main/resources/application.yml',
        filename: 'application.yml',
        language: 'yaml',
        layer: 'config',
        content: renderApplicationYml(context),
      },
      {
        path: 'build.gradle',
        filename: 'build.gradle',
        language: 'groovy',
        layer: 'config',
        content: renderBuildGradle(context),
      },
      {
        path: 'settings.gradle',
        filename: 'settings.gradle',
        language: 'groovy',
        layer: 'config',
        content: renderSettingsGradle(context),
      },
      {
        path: 'Dockerfile',
        filename: 'Dockerfile',
        language: 'dockerfile',
        layer: 'docker',
        content: renderDockerfile(context),
      },
      {
        path: 'docker-compose.yml',
        filename: 'docker-compose.yml',
        language: 'yaml',
        layer: 'docker',
        content: renderDockerCompose(context),
      },
      {
        path: 'Dockerfile.local',
        filename: 'Dockerfile.local',
        language: 'dockerfile',
        layer: 'docker',
        content: renderDockerfileLocal(context),
      },
      {
        path: 'docker-compose.local.yml',
        filename: 'docker-compose.local.yml',
        language: 'yaml',
        layer: 'docker',
        content: renderDockerComposeLocal(context),
      },
      {
        path: 'README.md',
        filename: 'README.md',
        language: 'markdown',
        layer: 'docs',
        content: renderReadme(context),
      },
    ];
  }
}

function findMatchingForeignKeyField(
  targetClassName: string,
  fields: JavaField[],
): { joinColumnName: string; matchedField?: JavaField } {
  const targetSnake = toSnakeCase(targetClassName);

  const candidates = new Set<string>();
  candidates.add(`${targetSnake}_id`);
  candidates.add(targetSnake);
  candidates.add(`id_${targetSnake}`);

  let singular = targetSnake;
  if (targetSnake.endsWith('ies')) {
    singular = targetSnake.slice(0, -3) + 'y';
  } else if (targetSnake.endsWith('es')) {
    singular = targetSnake.slice(0, -2);
  } else if (targetSnake.endsWith('s')) {
    singular = targetSnake.slice(0, -1);
  }
  if (singular !== targetSnake) {
    candidates.add(`${singular}_id`);
    candidates.add(singular);
    candidates.add(`id_${singular}`);
  }

  const matched = fields.find((f) => {
    if (f.isId) return false;
    const colName = f.sqlColumnName.toLowerCase();
    const cleanFieldName = f.name.toLowerCase().replace(/_/g, '');
    for (const cand of candidates) {
      if (colName === cand || cleanFieldName === cand.replace(/_/g, '')) {
        return true;
      }
    }
    return false;
  });

  if (matched) {
    return { joinColumnName: matched.sqlColumnName, matchedField: matched };
  }

  return { joinColumnName: `${singular}_id` };
}
