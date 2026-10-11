import { Injectable } from '@nestjs/common';
import {
  UmlAttributeData,
  UmlMethodData,
  UmlNodeData,
  UmlConnectionData,
  DiagramAstData,
} from './xmi/xmi-shared.types';
import { XmiUtils } from './xmi/xmi-utils';
import { XmiExportContext } from './xmi/xmi-export-context';
import { XmiUmlModelBuilder } from './xmi/xmi-uml-model-builder';
import { XmiEaExtensionBuilder } from './xmi/xmi-ea-extension-builder';
import { XmiDiagramBuilder } from './xmi/xmi-diagram-builder';

export {
  UmlAttributeData,
  UmlMethodData,
  UmlNodeData,
  UmlConnectionData,
  DiagramAstData,
};

@Injectable()
export class XmiExporterService {
  /**
   * Genera un XMI 2.1 completo estándar compatible con Enterprise Architect v17,
   * incluyendo empaquetado UML, extensiones completas de Enterprise Architect y
   * la sección gráfica de diagrama con coordenadas geométricas precisas.
   */
  exportToXmi(diagram: DiagramAstData): string {
    const ctx = new XmiExportContext(diagram);
    const umlModelBuilder = new XmiUmlModelBuilder(ctx);
    const eaExtensionBuilder = new XmiEaExtensionBuilder(ctx, umlModelBuilder);
    const diagramBuilder = new XmiDiagramBuilder(ctx);

    const umlPackagedElements = umlModelBuilder.buildPackagedElementsXml();
    const eaElementsXml = eaExtensionBuilder.buildElementsXml();
    const eaConnectorsXml = eaExtensionBuilder.buildConnectorsXml();
    const eaPrimitiveTypesXml = eaExtensionBuilder.buildPrimitiveTypesXml();
    const eaProfilesXml = eaExtensionBuilder.buildProfilesXml();
    const eaDiagramsXml = diagramBuilder.buildDiagramsXml();

    const hasEaUml = ctx.profileApplications.some((a) => a.prefix === 'EAUML');
    const hasTheCustomProfile = ctx.profileApplications.some((a) => !a.prefix || a.prefix === 'thecustomprofile');

    const eaUmlNs = hasEaUml ? ' xmlns:EAUML="http://www.sparxsystems.com/profiles/EAUML/1.0"' : '';
    const customNs = hasTheCustomProfile
      ? ' xmlns:thecustomprofile="http://www.sparxsystems.com/profiles/thecustomprofile/1.0"'
      : '';

    let xml = `<?xml version="1.0" encoding="windows-1252"?>\n`;
    xml += `<xmi:XMI xmlns:xmi="http://schema.omg.org/spec/XMI/2.1" xmi:version="2.1" xmlns:uml="http://schema.omg.org/spec/UML/2.1"${eaUmlNs}${customNs}>\n`;
    xml += `\t<xmi:Documentation exporter="Enterprise Architect" exporterVersion="6.5" exporterID="1716"/>\n`;
    xml += `\t<uml:Model xmi:type="uml:Model" name="EA_Model" visibility="public">\n`;
    xml += `\t\t<packagedElement xmi:type="uml:Package" xmi:id="EAPK_${ctx.pkgGuid}" name="${XmiUtils.escapeXml(ctx.packageName)}" visibility="public">\n`;
    xml += umlPackagedElements;
    xml += `\t\t</packagedElement>\n`;

    if (ctx.profileApplications.length > 0) {
      for (const app of ctx.profileApplications) {
        const prefix = app.prefix || 'thecustomprofile';
        const baseAttr = app.baseType || 'base_Class';
        xml += `\t\t<${prefix}:${app.stereotype} ${baseAttr}="${app.eaId}"/>\n`;
      }
    }

    xml += `\t</uml:Model>\n`;

    xml += `\t<xmi:Extension extender="Enterprise Architect" extenderID="6.5">\n`;
    xml += `\t\t<elements>\n`;
    xml += eaElementsXml;
    xml += `\t\t</elements>\n`;

    xml += `\t\t<connectors>\n`;
    xml += eaConnectorsXml;
    xml += `\t\t</connectors>\n`;

    xml += eaPrimitiveTypesXml;
    xml += eaProfilesXml;
    xml += eaDiagramsXml;
    xml += `\t</xmi:Extension>\n`;
    xml += `</xmi:XMI>\n`;

    return xml;
  }

  public mapLineStyleToEaMode(lineStyle?: string): { linemode: string; eaStyleName: string } {
    return XmiUtils.mapLineStyleToEaMode(lineStyle);
  }
}
