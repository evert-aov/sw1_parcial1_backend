import { UmlNodeData } from './xmi-shared.types';

/** Geometría de comunicación basada en los rectángulos realmente exportados a EA. */
export class XmiCommunicationLayout {
  /** Devuelve el centro del símbolo de comunicación, independientemente de su estereotipo. */
  private static center(node: UmlNodeData): { x: number; y: number } {
    const actor = node.nodeType === 'actor' || (!node.nodeType && node.id.startsWith('actor_'));
    return {
      x: Math.max(20, Math.round(node.position?.x || 50)) + (actor ? 20 : 25),
      y: Math.max(20, Math.round(node.position?.y || 50)) + (actor ? 40 : 31),
    };
  }

  /** Escribe el codo explícito con Y negativa, como el Path del XMI generado por EA. */
  static route(source: UmlNodeData, target: UmlNodeData, tree: string): { ends: string; path: string } {
    const start = this.center(source);
    const end = this.center(target);
    if (tree === 'LH') {
      const down = end.y >= start.y;
      return { ends: `SX=0;SY=${down ? 1 : 0};EX=0;EY=${down ? 0 : 1};EDGE=${down ? 3 : 1};`, path: `${start.x}:${-end.y}$` };
    }
    const right = end.x >= start.x;
    return { ends: `SX=${right ? 1 : 0};SY=0;EX=${right ? 0 : 1};EY=0;EDGE=${right ? 2 : 4};`, path: `${end.x}:${-start.y}$` };
  }

  /** Distribuye flechas cortas en filas separadas; conserva la dirección de ida y retorno. */
  static message(source: UmlNodeData, target: UmlNodeData, reverse: boolean, index: number, forwardCount: number): string {
    const right = this.center(target).x >= this.center(source).x;
    const direction = (right ? 1 : -1) * (reverse ? -1 : 1);
    // El ejemplo de XMI/QEA utiliza flechas horizontales de 30 unidades en las rutas laterales.
    // El bloque de ida queda centrado; los retornos se separan del bloque completo.
    const halfSpan = (Math.max(1, forwardCount) - 1) * 12;
    const y = Math.round(reverse ? -halfSpan - 40 - index * 24 : -halfSpan + index * 24);
    return `SX=0;SY=${y};EX=${direction * 30};EY=${y};EDGE=${direction > 0 ? 2 : 4};`;
  }
}
