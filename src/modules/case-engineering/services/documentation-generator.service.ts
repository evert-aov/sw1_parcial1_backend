import { Injectable, NotFoundException } from '@nestjs/common';
import { ProjectRepository } from '../../projects/repositories/project.repository';
import { DiagramRepository } from '../../diagrams/repositories/diagram.repository';
import { DataDictionaryService } from './data-dictionary.service';
import { ConsistencyCheckerService } from './consistency-checker.service';
import { SvgDiagramInput } from './uml-svg-renderer';

export interface ProjectDocumentationResult {
  projectId: string;
  projectName: string;
  generatedAt: string;
  stats: {
    diagrams: number;
    entities: number;
    useCases: number;
    actors: number;
    relationships: number;
    consistencyErrors: number;
    consistencyWarnings: number;
  };
  markdown: string;
  html: string;
}

/**
 * Generador automático de Documentación Formal (SRS / SDD) desde el Repositorio Central (§12.4.2).
 * Incluye análisis textual completo, diccionario de datos, reporte de consistencia y renderizado
 * vectorial SVG de todos los diagramas UML del proyecto.
 */
@Injectable()
export class DocumentationGeneratorService {
  constructor(
    private readonly projectRepository: ProjectRepository,
    private readonly diagramRepository: DiagramRepository,
    private readonly dataDictionaryService: DataDictionaryService,
    private readonly consistencyCheckerService: ConsistencyCheckerService,
  ) {}

  async generateProjectDocumentation(projectId: string): Promise<ProjectDocumentationResult> {
    const project = await this.projectRepository.findById(projectId);
    if (!project) {
      throw new NotFoundException('Proyecto no encontrado');
    }

    const [diagrams, dictionary, consistency] = await Promise.all([
      this.diagramRepository.findAllByProjectId(projectId),
      this.dataDictionaryService.getProjectDictionary(projectId),
      this.consistencyCheckerService.checkProjectConsistency(projectId),
    ]);

    const useCases = dictionary.entries.filter((e) => e.primaryNodeType === 'use_case');
    const actors = dictionary.entries.filter((e) => e.primaryNodeType === 'actor');
    const classes = dictionary.entries.filter((e) => e.primaryNodeType === 'class');
    const totalRelationships = diagrams.reduce((s, d) => s + (d.connections?.length || 0), 0);
    const generatedAt = new Date().toISOString();

    const requirements = diagrams.flatMap(diagram => (diagram.nodes || [])
      .filter(node => node.nodeType === 'use_case')
      .map(node => {
        const props = node.properties;
        const target = diagrams.find(item => item.id === props?.designDiagramId);
        const element = target?.nodes?.find(item => item.id === props?.designElementId);
        const design = element ? target!.name + ' / ' + element.name + ' (' + element.id + ')' : target?.name;
        return [node.id, props?.requirementKind === 'nonfunctional' ? 'RNF' : 'RF', node.name,
          props?.specification || '', props?.precondition || '', props?.acceptance || '',
          design || 'Sin vincular', props?.designDecision || ''];
      }));
    const columns = ['ID', 'Tipo', 'Nombre', 'Especificación', 'Precondiciones', 'Aceptación', 'Diseño', 'Decisión'];
    const mdLines: string[] = [
      `# Especificación de Requisitos y Diseño de Software (SRS / SDD)`,
      `## Proyecto: ${project.name}`,
      '',
      `- **Fecha de generación:** ${generatedAt}`,
      `- **Paquete base:** \`${project.basePackage || 'com.example.app'}\``,
      `- **Stack configurado:** Java ${project.javaVersion || 21} · Spring Boot ${project.springBootVersion || '3.4.0'}`,
      `- **Descripción:** ${project.description || 'Sin descripción registrada.'}`,
      '',
      `---`,
      '',
      `## 1. Resumen Ejecutivo y Calidad del Modelo`,
      '',
      `| Métrica | Cantidad |`,
      `| --- | ---: |`,
      `| Diagramas UML | ${diagrams.length} |`,
      `| Entidades en Repositorio Central | ${dictionary.entries.length} |`,
      `| Clases de Dominio | ${classes.length} |`,
      `| Actores | ${actors.length} |`,
      `| Casos de Uso | ${useCases.length} |`,
      `| Relaciones totales | ${totalRelationships} |`,
      `| Errores de consistencia | ${consistency.summary.errors} |`,
      `| Alertas de consistencia | ${consistency.summary.warnings} |`,
      '',
      `## 2. Catálogo de Diagramas del Proyecto`,
      '',
      `| # | Diagrama | Tipo UML | Nodos | Relaciones | Versión |`,
      `| --- | --- | --- | ---: | ---: | --- |`,
      ...diagrams.map(
        (d, idx) =>
          `| ${idx + 1} | ${d.name} | \`${d.type}\` | ${(d.nodes || []).filter((n) => !n.isAnchor).length} | ${(d.connections || []).length} | ${d.version || '1.0.0'} |`,
      ),
      '',
      ...diagrams.flatMap((d, idx) => [
        `### 2.${idx + 1} ${d.name} (\`${d.type}\`)`,
        '',
        `<!-- MD_DIAGRAM_SLOT:${d.id || String(idx + 1)} -->`,
        '',
      ]),
    ];

    if (actors.length > 0 || useCases.length > 0) {
      mdLines.push(`## 3. Especificación Funcional (Actores y Casos de Uso)`, '');
      if (actors.length > 0) {
        mdLines.push(`### 3.1 Actores`, '');
        for (const a of actors) {
          const uniqueDiagrams = Array.from(new Set(a.references.map((r) => r.diagramName)));
          mdLines.push(`#### ${a.name} (${uniqueDiagrams.length})`, '');
          for (const diagName of uniqueDiagrams) {
            mdLines.push(`- ${diagName}`);
          }
          mdLines.push('');
        }
      }
      if (useCases.length > 0) {
        mdLines.push(`### 3.2 Casos de Uso`, '');
        mdLines.push(`| Código | Caso de Uso | Diagramas |`);
        mdLines.push(`| --- | --- | --- |`);
        requirements.forEach(row => mdLines.push(`| ${row[0]} | ${row[2]} | ${row[6]} |`));
        mdLines.push('');
      }
    }

    mdLines.push(`## 4. Diccionario de Datos y Modelo de Dominio`, '');
    if (classes.length === 0) {
      mdLines.push('_No se han definido clases en el repositorio todavía._', '');
    } else {
      for (const cls of classes) {
        const stereo = cls.stereotypes.length ? ` «${cls.stereotypes.join(', ')}»` : '';
        mdLines.push(`### ${cls.name}${stereo}`);
        if (cls.description) mdLines.push('', cls.description);
        mdLines.push(
          '',
          `**Referencias cruzadas:** ${cls.references.map((r) => r.diagramName).join(', ') || 'Sin vistas'}`,
          '',
        );
        if (cls.attributes.length > 0) {
          mdLines.push(`| Atributo | Tipo | PK | Único | Nulable |`);
          mdLines.push(`| --- | --- | :---: | :---: | :---: |`);
          for (const a of cls.attributes) {
            mdLines.push(
              `| \`${a.name}\` | \`${a.type}\` | ${a.isPrimaryKey ? 'Sí' : 'No'} | ${a.unique ? 'Sí' : 'No'} | ${a.nullable !== false ? 'Sí' : 'No'} |`,
            );
          }
          mdLines.push('');
        }
        if (cls.methods.length > 0) {
          mdLines.push(`**Operaciones:**`);
          for (const m of cls.methods) {
            mdLines.push(`- \`${m.name}(${m.parameters}): ${m.returnType}\``);
          }
          mdLines.push('');
        }
      }
    }

    if (consistency.issues.length > 0) {
      mdLines.push(`## 5. Hallazgos de Consistencia y Completitud`, '');
      mdLines.push(`| Severidad | Regla | Diagrama | Detalle |`);
      mdLines.push(`| --- | --- | --- | --- |`);
      for (const issue of consistency.issues.slice(0, 50)) {
        mdLines.push(
          `| ${issue.severity.toUpperCase()} | ${issue.ruleName} | ${issue.diagramName} | ${issue.message} |`,
        );
      }
      mdLines.push('');
    }

    mdLines.push('## Trazabilidad de requisitos y diseño', '',
      '| ' + columns.join(' | ') + ' |', '| ' + columns.map(() => '---').join(' | ') + ' |',
      ...requirements.map(row => '| ' + row.map(cell => cell.replaceAll('|', '\\|').replace(/\r?\n/g, ' ')).join(' | ') + ' |'));
    const markdown = mdLines.join('\n');
    const html = this.buildPrintableHtml(
      {
        name: project.name,
        description: project.description || '',
        basePackage: project.basePackage || 'com.example.app',
        javaVersion: project.javaVersion || 21,
        springBootVersion: project.springBootVersion || '3.4.0',
      },
      generatedAt,
      diagrams as SvgDiagramInput[],
      dictionary.entries.length,
      totalRelationships,
      consistency.summary,
      classes,
      actors,
      useCases,
      consistency.issues,
    );

    return {
      projectId,
      projectName: project.name,
      generatedAt,
      stats: {
        diagrams: diagrams.length,
        entities: dictionary.entries.length,
        useCases: useCases.length,
        actors: actors.length,
        relationships: totalRelationships,
        consistencyErrors: consistency.summary.errors,
        consistencyWarnings: consistency.summary.warnings,
      },
      markdown,
      html: html.replace('<section id="sec-diccionario">', () =>
        '<section><h2>Trazabilidad de requisitos y diseño</h2><table><thead><tr>' +
        columns.map(label => '<th>' + label + '</th>').join('') + '</tr></thead><tbody>' +
        requirements.map(row => '<tr>' + row.map(cell => '<td>' + this.esc(cell) + '</td>').join('') + '</tr>').join('') +
        '</tbody></table></section><section id="sec-diccionario">'),
    };
  }

  private esc(text: string): string {
    return (text || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  private slug(text: string): string {
    return (text || 'item')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
  }

  private buildPrintableHtml(
    project: {
      name: string;
      description: string;
      basePackage: string;
      javaVersion: number;
      springBootVersion: string;
    },
    generatedAt: string,
    diagrams: SvgDiagramInput[],
    totalEntities: number,
    totalRelationships: number,
    consistencySummary: { errors: number; warnings: number; info?: number },
    classes: {
      name: string;
      stereotypes: string[];
      description: string | null;
      references: { diagramName: string }[];
      attributes: { name: string; type: string; isPrimaryKey: boolean; unique?: boolean; nullable?: boolean }[];
      methods: { name: string; parameters: string; returnType: string }[];
    }[],
    actors: { name: string; references: { diagramName: string }[] }[],
    useCases: { name: string; references: { diagramName: string; nodeId?: string }[] }[],
    issues: { severity: string; ruleName: string; diagramName: string; message: string }[],
  ): string {
    const diagramRows = diagrams
      .map(
        (d, i) =>
          `<tr><td>${i + 1}</td><td><a href="#diagram-${i + 1}" data-view="diagram" data-target="diagram-${i + 1}" data-label="${this.esc(d.name)}"><strong>${this.esc(d.name)}</strong></a></td><td><code>${this.esc(String(d.type))}</code></td><td class="num">${(d.nodes || []).filter((n) => !n.isAnchor).length}</td><td class="num">${(d.connections || []).length}</td><td>${this.esc(d.version || '1.0.0')}</td></tr>`,
      )
      .join('');

    const extractCuKey = (name: string): string => {
      const m = /\b(CU|UC|RF)[-\s]?(\d+)\b/i.exec(name || '');
      return m ? `${m[1].toUpperCase()}-${String(parseInt(m[2], 10)).padStart(2, '0')}` : '';
    };

    const visualDiagramsHtml = diagrams
      .map((d, i) => {
        const nodeCount = (d.nodes || []).filter((n) => !n.isAnchor).length;
        const rawType = String(d.type || 'class').toLowerCase();
        const cuKey = extractCuKey(d.name);
        const placeholder =
          nodeCount === 0
            ? `<div class="empty-diagram">Este diagrama todavía no contiene elementos gráficos.</div>`
            : `<div class="diagram-viewport"><div class="empty-diagram">Renderizando imagen del diagrama...</div></div>`;
        return `
      <div class="diagram-card" id="diagram-${i + 1}" data-diagram-id="${this.esc(d.id || String(i + 1))}" data-diagram-type="${this.esc(rawType)}" data-diagram-cu="${this.esc(cuKey)}">
        <div class="diagram-card-header">
          <div>
            <span class="badge-type">${this.esc(String(d.type))}</span>
            <strong>${i + 1}. ${this.esc(d.name)}</strong>
          </div>
          <span class="meta-inline">${nodeCount} nodos · ${(d.connections || []).length} relaciones · v${this.esc(d.version || '1.0.0')}</span>
        </div>
        <!-- DIAGRAM_SLOT:${this.esc(d.id || String(i + 1))} -->${placeholder}<!-- /DIAGRAM_SLOT:${this.esc(d.id || String(i + 1))} -->
      </div>`;
      })
      .join('');

    const classBlocks = classes
      .map(
        (c) => `
      <div class="card" id="entity-${this.slug(c.name)}">
        <h3>${this.esc(c.name)} ${c.stereotypes.length ? `<span class="stereo">«${this.esc(c.stereotypes.join(', '))}»</span>` : ''}</h3>
        ${c.description ? `<p>${this.esc(c.description)}</p>` : ''}
        <p class="meta"><strong>Referencias cruzadas:</strong> ${this.esc(c.references.map((r) => r.diagramName).join(', ') || 'Sin vistas')}</p>
        ${
          c.attributes.length
            ? `<table><thead><tr><th>Atributo</th><th>Tipo</th><th class="center">PK</th><th class="center">Único</th><th class="center">Nulable</th></tr></thead><tbody>${c.attributes
                .map(
                  (a) =>
                    `<tr><td><code>${this.esc(a.name)}</code></td><td><code>${this.esc(a.type)}</code></td><td class="center">${a.isPrimaryKey ? 'Sí' : 'No'}</td><td class="center">${a.unique ? 'Sí' : 'No'}</td><td class="center">${a.nullable !== false ? 'Sí' : 'No'}</td></tr>`,
                )
                .join('')}</tbody></table>`
            : ''
        }
        ${
          c.methods.length
            ? `<p class="meta"><strong>Operaciones:</strong> ${c.methods.map((m) => `<code>${this.esc(m.name)}(${this.esc(m.parameters)}): ${this.esc(m.returnType)}</code>`).join(' · ')}</p>`
            : ''
        }
      </div>`,
      )
      .join('');

    const typeLabels: Record<string, string> = {
      class: 'Clases',
      use_case: 'Casos de Uso',
      sequence: 'Secuencia',
      communication: 'Comunicación',
      class_analysis: 'Análisis BCE',
      component: 'Componentes',
      package: 'Paquetes',
      deployment: 'Despliegue',
      layered: 'Capas',
      activity: 'Actividades',
      state_machine: 'Máquina de Estados',
      object: 'Objetos',
      composite_structure: 'Estructura Compuesta',
      profile: 'Perfiles',
      timing: 'Tiempos',
      interaction_overview: 'Vista de Interacción',
    };

    const byTypeMap = new Map<string, { label: string; items: { idx: number; name: string }[] }>();
    const byCuMap = new Map<string, { order: number; label: string; items: { idx: number; name: string; typeLabel: string }[] }>();

    diagrams.forEach((d, i) => {
      const idx = i + 1;
      const rawType = String(d.type || 'class').toLowerCase();
      const tLabel = typeLabels[rawType] || rawType;
      if (!byTypeMap.has(rawType)) {
        byTypeMap.set(rawType, { label: tLabel, items: [] });
      }
      byTypeMap.get(rawType)!.items.push({ idx, name: d.name });

      const cuKey = extractCuKey(d.name);
      if (cuKey) {
        const numMatch = /(\d+)$/.exec(cuKey);
        const num = numMatch ? parseInt(numMatch[1], 10) : 0;
        if (!byCuMap.has(cuKey)) {
          byCuMap.set(cuKey, { order: num, label: cuKey, items: [] });
        }
        byCuMap.get(cuKey)!.items.push({ idx, name: d.name, typeLabel: tLabel });
      }
    });

    const sidebarDiagramsByType = Array.from(byTypeMap.entries())
      .map(
        ([rawType, group]) => `
        <details class="tree-folder">
          <summary class="tree-summary" data-view="type" data-filter="${this.esc(rawType)}" data-label="Tipo: ${this.esc(group.label)} (${group.items.length})">
            <span class="tree-summary-label">${this.esc(group.label)}</span>
            <span class="tree-count">${group.items.length}</span>
          </summary>
          <ul class="tree-sublist">
            ${group.items
              .map(
                (item) =>
                  `<li><a href="#diagram-${item.idx}" data-view="diagram" data-target="diagram-${item.idx}" data-label="${this.esc(item.name)}" class="tree-link tree-diagram" title="${this.esc(item.name)}">${this.esc(item.name)}</a></li>`,
              )
              .join('')}
          </ul>
        </details>`,
      )
      .join('');

    const sidebarDiagramsByCu = Array.from(byCuMap.values())
      .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label))
      .map(
        (group) => `
        <details class="tree-folder">
          <summary class="tree-summary" data-view="cu" data-filter="${this.esc(group.label)}" data-label="${this.esc(group.label)} (${group.items.length} diagramas)">
            <span class="tree-summary-label">${this.esc(group.label)}</span>
            <span class="tree-count">${group.items.length}</span>
          </summary>
          <ul class="tree-sublist">
            ${group.items
              .map(
                (item) =>
                  `<li><a href="#diagram-${item.idx}" data-view="diagram" data-target="diagram-${item.idx}" data-label="${this.esc(item.name)}" class="tree-link tree-diagram" title="${this.esc(item.name)} (${this.esc(item.typeLabel)})">${this.esc(item.name)}</a></li>`,
              )
              .join('')}
          </ul>
        </details>`,
      )
      .join('');

    const sidebarClasses = classes
      .map(
        (c) =>
          `<li><a href="#entity-${this.slug(c.name)}" data-view="entity" data-target="entity-${this.slug(c.name)}" data-label="Clase: ${this.esc(c.name)}" class="tree-link tree-class" title="${this.esc(c.name)}">${this.esc(c.name)}</a></li>`,
      )
      .join('');

    return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8" />
<title>SRS / SDD — ${this.esc(project.name)}</title>
<style>
  * { box-sizing: border-box; }
  html { scroll-behavior: smooth; }
  body { margin: 0; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #0f172a; background: #f1f5f9; line-height: 1.5; }
  .topbar { background: linear-gradient(90deg, #ffffff 0%, #f8fafc 70%, #eef2ff 100%); border-bottom: 1px solid #cbd5e1; padding: 14px 24px; display: flex; align-items: center; justify-content: space-between; }
  .topbar h1 { margin: 0; font-size: 20px; color: #1e293b; font-weight: 700; }
  .topbar .subtitle { font-size: 12px; color: #64748b; }
  .breadcrumb { background: #ffffff; border-bottom: 1px solid #e2e8f0; padding: 8px 24px; font-size: 12px; color: #64748b; }
  .breadcrumb a { color: #4f46e5; text-decoration: none; font-weight: 500; }
  .breadcrumb a:hover { text-decoration: underline; }
  .layout { display: grid; grid-template-columns: 245px minmax(0, 1fr); gap: 16px; padding: 16px; max-width: 1440px; margin: 0 auto; align-items: start; }
  .sidebar { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px; position: sticky; top: 14px; max-height: calc(100vh - 28px); overflow-y: auto; font-size: 12px; }
  .sidebar-title { font-weight: 700; color: #1e293b; margin: 0 0 8px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; }
  .sidebar-group { margin-top: 12px; padding-top: 10px; border-top: 1px solid #f1f5f9; }
  .sidebar ul { list-style: none; padding: 0; margin: 4px 0 0; }
  .sidebar li { margin: 2px 0; }
  .tree-link { display: block; padding: 4px 8px; border-radius: 6px; color: #334155; text-decoration: none; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tree-link:hover { background: #eef2ff; color: #4338ca; }
  .tree-link.is-active, .tree-summary.is-active { background: #e0e7ff; color: #312e81; font-weight: 700; border-color: #818cf8; }
  .doc-hidden { display: none !important; }
  .view-banner { display: flex; align-items: center; justify-content: space-between; gap: 10px; background: #eef2ff; border: 1px solid #c7d2fe; border-radius: 8px; padding: 8px 14px; margin-bottom: 16px; font-size: 12px; color: #312e81; }
  .view-reset-btn { background: #4f46e5; color: #ffffff; border: none; border-radius: 6px; padding: 4px 10px; font-size: 11px; font-weight: 600; cursor: pointer; }
  .view-reset-btn:hover { background: #4338ca; }
  .tree-diagram::before { content: "◫ "; color: #4f46e5; font-weight: 700; }
  .tree-class::before { content: "▤ "; color: #9a8b8b; font-weight: 700; }
  .tree-folder { margin: 4px 0; }
  .tree-summary { list-style: none; cursor: pointer; display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 5px 8px; border-radius: 6px; font-weight: 600; color: #1e293b; background: #f8fafc; border: 1px solid #e2e8f0; user-select: none; }
  .tree-summary::-webkit-details-marker { display: none; }
  .tree-summary::before { content: "▸"; font-size: 10px; color: #64748b; transition: transform 0.15s ease; }
  .tree-folder[open] > .tree-summary::before { content: "▾"; color: #4f46e5; }
  .tree-summary:hover { background: #eef2ff; border-color: #c7d2fe; color: #312e81; }
  .tree-summary-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tree-count { font-size: 10px; font-weight: 700; color: #4f46e5; background: #eef2ff; padding: 1px 6px; border-radius: 999px; flex-shrink: 0; }
  .tree-sublist { margin: 4px 0 6px 8px !important; padding-left: 6px !important; border-left: 1px solid #e2e8f0; }
  .main { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 24px 28px; min-width: 0; }
  h2 { font-size: 17px; color: #1e293b; border-bottom: 2px solid #e2e8f0; padding-bottom: 6px; margin: 26px 0 12px; }
  h2:first-of-type { margin-top: 0; }
  h3 { font-size: 14px; margin: 0 0 6px; color: #0f172a; }
  .meta { font-size: 12px; color: #475569; margin: 4px 0 8px; }
  .meta-inline { font-size: 11px; color: #64748b; }
  .project-meta { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 8px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 14px; font-size: 12px; margin-bottom: 18px; }
  .stereo { font-weight: normal; color: #4f46e5; font-size: 12px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; margin: 10px 0 16px; }
  th, td { border: 1px solid #cbd5e1; padding: 7px 9px; text-align: left; }
  th { background: #f8fafc; color: #334155; font-weight: 600; }
  td.num, th.num { text-align: right; }
  td.center, th.center { text-align: center; }
  .actor-cu-list { margin: 8px 0 0; padding-left: 18px; display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 4px 18px; font-size: 12px; }
  .actor-cu-list li { color: #334155; }
  .actor-cu-list a { color: #334155; text-decoration: none; }
  .actor-cu-list a:hover { color: #4f46e5; text-decoration: underline; }
  .actor-card-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; border-bottom: 1px solid #f1f5f9; padding-bottom: 6px; margin-bottom: 6px; }
  .card { border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 14px; margin-bottom: 12px; page-break-inside: avoid; background: #ffffff; }
  .diagram-card { border: 1px solid #cbd5e1; border-radius: 10px; margin-bottom: 18px; overflow: hidden; page-break-inside: avoid; background: #ffffff; }
  .diagram-card-header { background: #f8fafc; border-bottom: 1px solid #e2e8f0; padding: 10px 14px; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; font-size: 13px; }
  .badge-type { display: inline-block; background: #eef2ff; color: #4338ca; border: 1px solid #c7d2fe; border-radius: 999px; padding: 1px 8px; font-size: 10px; font-weight: 700; text-transform: uppercase; margin-right: 6px; }
  .diagram-viewport { background: #ffffff; padding: 12px; overflow: auto; max-height: 540px; text-align: center; }
  .uml-svg, .uml-img { max-width: 100%; height: auto; display: inline-block; }
  .empty-diagram { padding: 24px; text-align: center; font-size: 12px; color: #64748b; }
  code { background: #f1f5f9; padding: 1px 5px; border-radius: 4px; font-size: 11px; color: #1e293b; }
  .sev { display: inline-block; padding: 2px 7px; border-radius: 999px; font-size: 10px; font-weight: 700; text-transform: uppercase; }
  .sev-error { background: #ffe4e6; color: #be123c; }
  .sev-warning { background: #fef3c7; color: #b45309; }
  .sev-info { background: #e0f2fe; color: #0369a1; }
  @media (max-width: 860px) {
    .layout { grid-template-columns: 1fr; }
    .sidebar { position: static; max-height: none; }
  }
  @media print {
    body { background: #ffffff; }
    .sidebar, .breadcrumb, .view-banner { display: none !important; }
    .doc-hidden { display: block !important; }
    .layout { display: block; padding: 0; }
    .main { border: none; padding: 0; }
    .diagram-viewport { max-height: none; overflow: visible; }
  }
</style>
</head>
<body>
  <header class="topbar">
    <div>
      <h1>${this.esc(project.name)} — Especificación SRS / SDD</h1>
      <div class="subtitle">UML Collaborative Studio · Documentación Formal Generada Automáticamente</div>
    </div>
    <div class="meta-inline">${this.esc(generatedAt)}</div>
  </header>

  <nav class="breadcrumb">
    <a href="#top" data-view="all" data-label="Documento Completo">Modelo</a> /
    <a href="#sec-diagramas" data-view="section" data-target="sec-diagramas" data-label="Diagramas UML (${diagrams.length})">Diagramas (${diagrams.length})</a> /
    <a href="#sec-diccionario" data-view="section" data-target="sec-diccionario" data-label="Diccionario de Datos (${classes.length})">Diccionario de Datos (${classes.length})</a>
    <span id="bc-active" style="color:#1e293b;font-weight:600;"></span>
  </nav>

  <div class="layout">
    <aside class="sidebar">
      <div class="sidebar-title">Proyecto: ${this.esc(project.name)}</div>
      <ul>
        <li><a href="#top" data-view="all" data-label="Documento Completo" class="tree-link is-active">Vista Completa (Todo)</a></li>
        <li><a href="#sec-resumen" data-view="section" data-target="sec-resumen" data-label="1. Resumen Ejecutivo" class="tree-link">1. Resumen Ejecutivo</a></li>
        <li><a href="#sec-diagramas" data-view="section" data-target="sec-diagramas" data-label="2. Diagramas UML (${diagrams.length})" class="tree-link">2. Diagramas UML (${diagrams.length})</a></li>
        ${useCases.length || actors.length ? `<li><a href="#sec-funcional" data-view="section" data-target="sec-funcional" data-label="3. Actores y Casos de Uso" class="tree-link">3. Actores y Casos de Uso</a></li>` : ''}
        <li><a href="#sec-diccionario" data-view="section" data-target="sec-diccionario" data-label="4. Diccionario de Datos (${classes.length})" class="tree-link">4. Diccionario de Datos (${classes.length})</a></li>
        ${issues.length ? `<li><a href="#sec-consistencia" data-view="section" data-target="sec-consistencia" data-label="5. Consistencia (${issues.length})" class="tree-link">5. Consistencia (${issues.length})</a></li>` : ''}
      </ul>

      <div class="sidebar-group">
        <div class="sidebar-title">Diagramas por Tipo</div>
        ${sidebarDiagramsByType || '<div class="meta-inline">Sin diagramas</div>'}
      </div>

      ${
        sidebarDiagramsByCu
          ? `<div class="sidebar-group">
              <div class="sidebar-title">Diagramas por Caso de Uso (CU)</div>
              ${sidebarDiagramsByCu}
            </div>`
          : ''
      }

      <div class="sidebar-group">
        <details class="tree-folder">
          <summary class="tree-summary" data-view="section" data-target="sec-diccionario" data-label="Entidades / Clases (${classes.length})">
            <span class="tree-summary-label">Entidades / Clases</span>
            <span class="tree-count">${classes.length}</span>
          </summary>
          <ul class="tree-sublist">${sidebarClasses || '<li class="meta-inline">Sin clases</li>'}</ul>
        </details>
      </div>
    </aside>

    <main class="main">
      <div id="view-banner" class="view-banner doc-hidden">
        <span id="view-banner-label"></span>
        <button type="button" class="view-reset-btn" data-view="all" data-label="Documento Completo">Ver documento completo</button>
      </div>
      <section id="sec-resumen">
        <h2>1. Resumen Ejecutivo y Calidad del Modelo</h2>
        <div class="project-meta">
          <div><strong>Proyecto:</strong> ${this.esc(project.name)}</div>
          <div><strong>Paquete base:</strong> <code>${this.esc(project.basePackage)}</code></div>
          <div><strong>Stack:</strong> Java ${project.javaVersion} · Spring Boot ${this.esc(project.springBootVersion)}</div>
          <div><strong>Descripción:</strong> ${this.esc(project.description || 'Sin descripción registrada.')}</div>
        </div>
        <table>
          <thead><tr><th>Métrica</th><th class="num">Cantidad</th></tr></thead>
          <tbody>
            <tr><td>Diagramas UML</td><td class="num">${diagrams.length}</td></tr>
            <tr><td>Entidades en Repositorio Central</td><td class="num">${totalEntities}</td></tr>
            <tr><td>Clases de Dominio</td><td class="num">${classes.length}</td></tr>
            <tr><td>Actores</td><td class="num">${actors.length}</td></tr>
            <tr><td>Casos de Uso</td><td class="num">${useCases.length}</td></tr>
            <tr><td>Relaciones totales</td><td class="num">${totalRelationships}</td></tr>
            <tr><td>Errores de consistencia</td><td class="num">${consistencySummary.errors}</td></tr>
            <tr><td>Alertas de consistencia</td><td class="num">${consistencySummary.warnings}</td></tr>
          </tbody>
        </table>
      </section>

      <section id="sec-diagramas">
        <h2 id="view-group-heading" class="doc-hidden"></h2>
        <div id="sec-diagramas-catalog">
          <h2>2. Catálogo y Diagramas UML del Proyecto (${diagrams.length})</h2>
          <table>
            <thead><tr><th>#</th><th>Diagrama</th><th>Tipo UML</th><th class="num">Nodos</th><th class="num">Relaciones</th><th>Versión</th></tr></thead>
            <tbody>${diagramRows}</tbody>
          </table>
        </div>
        ${visualDiagramsHtml}
      </section>

      ${
        useCases.length || actors.length
          ? `<section id="sec-funcional">
              <h2>3. Especificación Funcional (Actores y Casos de Uso)</h2>
              ${
                actors.length
                  ? `<h3>3.1 Actores (${actors.length})</h3>${actors
                      .map((a) => {
                        const uniqueNames = Array.from(new Set(a.references.map((r) => r.diagramName)));
                        const listItems = uniqueNames
                          .map((diagName) => {
                            const diagIdx = diagrams.findIndex((d) => d.name === diagName);
                            if (diagIdx >= 0) {
                              return `<li><a href="#diagram-${diagIdx + 1}" data-view="diagram" data-target="diagram-${diagIdx + 1}" data-label="${this.esc(diagName)}">${this.esc(diagName)}</a></li>`;
                            }
                            return `<li>${this.esc(diagName)}</li>`;
                          })
                          .join('');
                        return `<div class="card"><div class="actor-card-head"><h3>${this.esc(a.name)}</h3><span class="tree-count">${uniqueNames.length}</span></div><ul class="actor-cu-list">${listItems}</ul></div>`;
                      })
                      .join('')}`
                  : ''
              }
              ${
                useCases.length
                  ? `<h3>3.2 Casos de Uso (${useCases.length})</h3>
                    <table><thead><tr><th>Código</th><th>Caso de Uso</th><th>Diagramas</th></tr></thead><tbody>${useCases
                      .map(
                        (u, i) =>
                          `<tr><td><strong>${this.esc(u.references[0]?.nodeId || '')}</strong></td><td>${this.esc(u.name)}</td><td>${this.esc(u.references.map((r) => r.diagramName).join(', '))}</td></tr>`,
                      )
                      .join('')}</tbody></table>`
                  : ''
              }
            </section>`
          : ''
      }

      <section id="sec-diccionario">
        <h2>4. Diccionario de Datos y Modelo de Dominio (${classes.length} Clases)</h2>
        ${classBlocks || '<p class="meta">No se han definido clases en el repositorio todavía.</p>'}
      </section>

      ${
        issues.length
          ? `<section id="sec-consistencia">
              <h2>5. Hallazgos de Consistencia y Completitud (${issues.length})</h2>
              <table>
                <thead><tr><th>Severidad</th><th>Regla</th><th>Diagrama</th><th>Detalle</th></tr></thead>
                <tbody>${issues
                  .slice(0, 50)
                  .map(
                    (i) =>
                      `<tr><td><span class="sev sev-${this.esc(i.severity.toLowerCase())}">${this.esc(i.severity.toUpperCase())}</span></td><td>${this.esc(i.ruleName)}</td><td>${this.esc(i.diagramName)}</td><td>${this.esc(i.message)}</td></tr>`,
                  )
                  .join('')}</tbody>
              </table>
            </section>`
          : ''
      }
    </main>
  </div>
  <script>
    (function () {
      var sections = Array.prototype.slice.call(document.querySelectorAll('main > section'));
      var diagramCards = Array.prototype.slice.call(document.querySelectorAll('.diagram-card'));
      var entityCards = Array.prototype.slice.call(document.querySelectorAll('#sec-diccionario > .card'));
      var catalogBox = document.getElementById('sec-diagramas-catalog');
      var groupHeading = document.getElementById('view-group-heading');
      var banner = document.getElementById('view-banner');
      var bannerLabel = document.getElementById('view-banner-label');
      var bcActive = document.getElementById('bc-active');

      function setHidden(el, hidden) {
        if (!el) return;
        if (hidden) el.classList.add('doc-hidden');
        else el.classList.remove('doc-hidden');
      }

      function markActive(trigger) {
        document.querySelectorAll('.is-active').forEach(function (n) { n.classList.remove('is-active'); });
        if (trigger && (trigger.classList.contains('tree-link') || trigger.classList.contains('tree-summary'))) {
          trigger.classList.add('is-active');
        }
      }

      function applyView(mode, targetOrFilter, label, trigger) {
        markActive(trigger);
        setHidden(groupHeading, true);

        if (mode === 'all') {
          sections.forEach(function (s) { setHidden(s, false); });
          diagramCards.forEach(function (c) { setHidden(c, false); });
          entityCards.forEach(function (c) { setHidden(c, false); });
          setHidden(catalogBox, false);
          setHidden(banner, true);
          if (bcActive) bcActive.textContent = '';
          window.scrollTo({ top: 0, behavior: 'smooth' });
          return;
        }

        sections.forEach(function (s) { setHidden(s, true); });
        diagramCards.forEach(function (c) { setHidden(c, true); });
        entityCards.forEach(function (c) { setHidden(c, true); });
        setHidden(catalogBox, true);

        if (mode === 'section') {
          var sec = document.getElementById(targetOrFilter);
          setHidden(sec, false);
          if (targetOrFilter === 'sec-diagramas') {
            setHidden(catalogBox, false);
            diagramCards.forEach(function (c) { setHidden(c, false); });
          } else if (targetOrFilter === 'sec-diccionario') {
            entityCards.forEach(function (c) { setHidden(c, false); });
          }
        } else if (mode === 'diagram') {
          setHidden(document.getElementById('sec-diagramas'), false);
          setHidden(document.getElementById(targetOrFilter), false);
        } else if (mode === 'type') {
          setHidden(document.getElementById('sec-diagramas'), false);
          if (groupHeading) {
            groupHeading.textContent = 'Diagramas — ' + (label || targetOrFilter);
            setHidden(groupHeading, false);
          }
          diagramCards.forEach(function (c) {
            if (c.getAttribute('data-diagram-type') === targetOrFilter) setHidden(c, false);
          });
        } else if (mode === 'cu') {
          setHidden(document.getElementById('sec-diagramas'), false);
          if (groupHeading) {
            groupHeading.textContent = 'Caso de Uso — ' + (label || targetOrFilter);
            setHidden(groupHeading, false);
          }
          diagramCards.forEach(function (c) {
            if (c.getAttribute('data-diagram-cu') === targetOrFilter) setHidden(c, false);
          });
        } else if (mode === 'entity') {
          setHidden(document.getElementById('sec-diccionario'), false);
          setHidden(document.getElementById(targetOrFilter), false);
        }

        if (bannerLabel) bannerLabel.textContent = label || '';
        setHidden(banner, false);
        if (bcActive) bcActive.textContent = label ? ' / ' + label : '';
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }

      document.addEventListener('click', function (e) {
        var trigger = e.target && e.target.closest ? e.target.closest('[data-view]') : null;
        if (!trigger) return;
        var mode = trigger.getAttribute('data-view');
        if (trigger.tagName === 'A') {
          e.preventDefault();
        }
        var target = trigger.getAttribute('data-target') || trigger.getAttribute('data-filter') || '';
        var label = trigger.getAttribute('data-label') || trigger.textContent.trim();
        applyView(mode, target, label, trigger);
      });
    })();
  </script>
</body>
</html>`;
  }
}
