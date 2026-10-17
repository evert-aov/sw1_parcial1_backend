import { Injectable } from '@nestjs/common';
import { UmlClassNode } from './ai-assistant.service';

@Injectable()
export class AiLayoutCalculatorService {
  /**
   * Determina los lados óptimos de conexión ('top', 'right', 'bottom', 'left')
   * entre dos nodos minimizando cruces y solapamientos geométricos.
   */
  getOptimalConnectorSides(
    sourceNode?: UmlClassNode,
    targetNode?: UmlClassNode,
  ): { sourceSide: 'top' | 'right' | 'bottom' | 'left'; targetSide: 'top' | 'right' | 'bottom' | 'left' } {
    if (!sourceNode || !targetNode || sourceNode.id === targetNode.id) {
      return { sourceSide: 'top', targetSide: 'right' };
    }
    const sWidth = sourceNode.width || 200;
    const sHeight = sourceNode.height || 80;
    const tWidth = targetNode.width || 200;
    const tHeight = targetNode.height || 80;

    const sCenterX = (sourceNode.position?.x ?? 0) + sWidth / 2;
    const sCenterY = (sourceNode.position?.y ?? 0) + sHeight / 2;
    const tCenterX = (targetNode.position?.x ?? 0) + tWidth / 2;
    const tCenterY = (targetNode.position?.y ?? 0) + tHeight / 2;

    const dx = tCenterX - sCenterX;
    const dy = tCenterY - sCenterY;

    if (Math.abs(dx) >= Math.abs(dy)) {
      if (dx >= 0) {
        return { sourceSide: 'right', targetSide: 'left' };
      } else {
        return { sourceSide: 'left', targetSide: 'right' };
      }
    } else {
      if (dy >= 0) {
        return { sourceSide: 'bottom', targetSide: 'top' };
      } else {
        return { sourceSide: 'top', targetSide: 'bottom' };
      }
    }
  }

  /**
   * Auto-ajuste de recuadros contenedores (boundary_box) para que envuelvan holgadamente a sus hijos.
   */
  adjustBoundaryBoxes(nodes: UmlClassNode[]): void {
    for (const box of nodes) {
      if (box.nodeType === 'boundary_box') {
        const boxX = box.position.x;
        const boxY = box.position.y;
        const initialW = box.width || 380;
        const initialH = box.height || 250;

        // Encontrar nodos hijos que caen espacialmente en el ámbito de este contenedor
        const contained = nodes.filter((child) => {
          if (child.id === box.id || child.nodeType === 'boundary_box') return false;
          const cx = child.position.x;
          const cy = child.position.y;
          return (
            cx >= boxX - 30 &&
            cy >= boxY - 30 &&
            cx <= boxX + initialW + 350 &&
            cy <= boxY + initialH + 450
          );
        });

        if (contained.length > 0) {
          let minX = boxX;
          let minY = boxY;
          let maxX = boxX + initialW;
          let maxY = boxY + initialH;

          for (const c of contained) {
            minX = Math.min(minX, c.position.x);
            minY = Math.min(minY, c.position.y);
            maxX = Math.max(maxX, c.position.x + (c.width || 190));
            maxY = Math.max(maxY, c.position.y + (c.height || 70));
          }

          box.position.x = Math.min(box.position.x, minX - 35);
          box.position.y = Math.min(box.position.y, minY - 45); // Espacio para el título
          box.width = Math.max(initialW, maxX - box.position.x + 35);
          box.height = Math.max(initialH, maxY - box.position.y + 35);
        }
      }
    }
  }

  /**
   * Calcula la posición punto medio geométrico para el ancla de una clase de asociación.
   */
  calculateAnchorPosition(sourceNode?: UmlClassNode, targetNode?: UmlClassNode): { x: number; y: number } {
    const sX = sourceNode?.position?.x || 100;
    const sY = sourceNode?.position?.y || 100;
    const tX = targetNode?.position?.x || 400;
    const tY = targetNode?.position?.y || 100;

    return {
      x: Math.round((sX + tX + 220) / 2),
      y: Math.round((sY + tY + 120) / 2),
    };
  }
}
