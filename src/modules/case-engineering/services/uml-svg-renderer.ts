export interface SvgDiagramNode {
  id: string;
  name: string;
  nodeType?: string;
  stereotype?: string | null;
  positionX?: number;
  positionY?: number;
  width?: number;
  height?: number | null;
  color?: string | null;
  isAnchor?: boolean;
  activations?: { id?: string; startY?: number; height?: number; y?: number; h?: number }[];
  properties?: Record<string, any> | null;
  attributes?: { name: string; type?: string; visibility?: string; isPrimaryKey?: boolean }[];
  methods?: { name: string; parameters?: string; returnType?: string; visibility?: string }[];
}

export interface SvgDiagramMessage {
  id?: string;
  sequenceNumber?: string;
  functionName?: string;
  parameters?: string;
  returnType?: string;
  isReturn?: boolean;
  type?: string;
  direction?: string;
  orderIndex?: number;
  positionY?: number;
}

export interface SvgDiagramConnection {
  id: string;
  sourceNodeId: string;
  targetNodeId: string;
  type: string;
  name?: string | null;
  sourceMultiplicity?: string | null;
  targetMultiplicity?: string | null;
  messages?: SvgDiagramMessage[];
}

export interface SvgDiagramInput {
  id?: string;
  name: string;
  type: string;
  version?: string;
  nodes?: SvgDiagramNode[];
  connections?: SvgDiagramConnection[];
}

interface NodeBox {
  x: number;
  y: number;
  w: number;
  h: number;
  node: SvgDiagramNode;
  isContainer: boolean;
}

const CONTAINER_NODE_TYPES = new Set([
  'package',
  'profile_package',
  'boundary_box',
  'activity_partition',
  'state_machine_frame',
  'timing_frame',
  'structured_classifier',
  'combined_fragment',
  'interaction_use',
]);

function esc(text: string): string {
  return (text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function visSymbol(vis?: string): string {
  const v = (vis || '').toLowerCase();
  if (v === 'public' || v === '+') return '+';
  if (v === 'protected' || v === '#') return '#';
  if (v === 'package' || v === '~') return '~';
  return '-';
}

function wrapText(text: string, maxChars: number, maxLines = 3): string[] {
  const clean = (text || '').trim();
  if (!clean) return [''];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      current = word;
    } else if ((current + ' ' + word).length <= maxChars) {
      current += ' ' + word;
    } else {
      lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current) lines.push(current);

  return lines.slice(0, maxLines).map((l, idx) => {
    if (l.length > maxChars) {
      return l.slice(0, Math.max(4, maxChars - 1)) + '…';
    }
    if (idx === maxLines - 1 && words.join(' ').length > lines.join(' ').length + 2) {
      return l.length >= maxChars ? l.slice(0, maxChars - 1) + '…' : l + '…';
    }
    return l;
  });
}

function estimateNodeBox(node: SvgDiagramNode): { x: number; y: number; w: number; h: number } {
  const x = Number(node.positionX ?? 0);
  const y = Number(node.positionY ?? 0);
  const type = String(node.nodeType || 'class').toLowerCase();

  if (type === 'actor') {
    return { x, y, w: Math.max(72, Number(node.width || 80)), h: Math.max(96, Number(node.height || 104)) };
  }
  if (type === 'boundary' || type === 'control' || type === 'entity') {
    return { x, y, w: Math.max(96, Number(node.width || 110)), h: Math.max(82, Number(node.height || 90)) };
  }
  if (type === 'use_case') {
    return { x, y, w: Math.max(148, Number(node.width || 170)), h: Math.max(64, Number(node.height || 72)) };
  }
  if (
    type === 'activity_initial' ||
    type === 'activity_final' ||
    type === 'activity_flow_final' ||
    type === 'state_initial' ||
    type === 'state_final' ||
    type === 'state_entry_point' ||
    type === 'state_exit_point' ||
    type === 'port'
  ) {
    return { x, y, w: Math.max(26, Number(node.width || 28)), h: Math.max(26, Number(node.height || 28)) };
  }
  if (type === 'activity_decision' || type === 'activity_merge' || type === 'state_choice') {
    return { x, y, w: Math.max(46, Number(node.width || 56)), h: Math.max(46, Number(node.height || 56)) };
  }
  if (type === 'activity_fork' || type === 'activity_join') {
    return { x, y, w: Math.max(100, Number(node.width || 140)), h: Math.max(10, Number(node.height || 12)) };
  }
  if (type === 'lifeline') {
    return { x, y, w: Math.max(130, Number(node.width || 156)), h: Math.max(260, Number(node.height || 380)) };
  }
  if (CONTAINER_NODE_TYPES.has(type) || type === 'node' || type === 'device' || type === 'executionenvironment') {
    return { x, y, w: Math.max(180, Number(node.width || 260)), h: Math.max(110, Number(node.height || 160)) };
  }

  const attrs = node.attributes || [];
  const methods = node.methods || [];
  const headerH = node.stereotype ? 44 : 32;
  const attrsH = attrs.length > 0 ? attrs.length * 18 + 14 : 16;
  const methodsH = methods.length > 0 ? methods.length * 18 + 14 : 0;
  const computedH = Math.max(58, headerH + attrsH + methodsH);
  const w = Math.max(150, Number(node.width || 210));
  const h = Math.max(computedH, Number(node.height || 0));
  return { x, y, w, h };
}

function intersectRectEdge(
  box: { x: number; y: number; w: number; h: number },
  targetCenter: { x: number; y: number },
): { x: number; y: number } {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const dx = targetCenter.x - cx;
  const dy = targetCenter.y - cy;
  if (dx === 0 && dy === 0) return { x: cx, y: cy };

  const halfW = box.w / 2;
  const halfH = box.h / 2;
  const scaleX = dx !== 0 ? halfW / Math.abs(dx) : Number.POSITIVE_INFINITY;
  const scaleY = dy !== 0 ? halfH / Math.abs(dy) : Number.POSITIVE_INFINITY;
  const scale = Math.min(scaleX, scaleY);

  return {
    x: cx + dx * scale,
    y: cy + dy * scale,
  };
}

function formatMessageLabel(msg: SvgDiagramMessage): string {
  const num = msg.sequenceNumber ? `${msg.sequenceNumber}: ` : '';
  const fn = msg.functionName || '';
  const params = msg.parameters !== undefined && msg.parameters !== null ? `(${msg.parameters})` : fn.includes('(') ? '' : '()';
  const ret = msg.returnType ? `: ${msg.returnType}` : '';
  return `${num}${fn}${fn ? params : ''}${ret}`.trim();
}

/**
 * Renderiza cualquier diagrama UML 2.5 (los 16 tipos y 44 tipos de nodo soportados)
 * en un SVG vectorial autocontenido para la documentación SRS / SDD.
 */
export function renderUmlDiagramSvg(diagram: SvgDiagramInput, diagramIdx: number): string {
  const nodes = (diagram.nodes || []).filter((n) => !n.isAnchor);
  if (nodes.length === 0) {
    return `<div class="empty-diagram">Este diagrama todavía no contiene elementos gráficos.</div>`;
  }

  const diagramType = String(diagram.type || 'class').toLowerCase();
  const isSequence = diagramType === 'sequence';
  const isCommunication = diagramType === 'communication';

  // 1. Compute bounding boxes for all nodes
  const rawBoxes: NodeBox[] = nodes.map((n, idx) => {
    const hasPos = n.positionX !== undefined && n.positionY !== undefined;
    const fallbackNode: SvgDiagramNode = hasPos
      ? n
      : {
          ...n,
          positionX: isSequence ? idx * 220 + 40 : (idx % 3) * 280 + 40,
          positionY: isSequence ? 40 : Math.floor(idx / 3) * 220 + 40,
        };
    const b = estimateNodeBox(fallbackNode);
    const nType = String(n.nodeType || 'class').toLowerCase();
    return {
      ...b,
      node: n,
      isContainer: CONTAINER_NODE_TYPES.has(nType),
    };
  });

  // 2. Auto-detect any node that geometrically encloses other nodes (e.g. layers/subsystems/deployment nodes)
  for (const outer of rawBoxes) {
    if (outer.isContainer) continue;
    const outerArea = outer.w * outer.h;
    const enclosesAnother = rawBoxes.some((inner) => {
      if (inner === outer) return false;
      const innerArea = inner.w * inner.h;
      if (innerArea >= outerArea * 0.85) return false;
      const icx = inner.x + inner.w / 2;
      const icy = inner.y + inner.h / 2;
      return icx > outer.x && icx < outer.x + outer.w && icy > outer.y && icy < outer.y + outer.h;
    });
    if (enclosesAnother) {
      outer.isContainer = true;
    }
  }

  const boxMap = new Map<string, NodeBox>();
  for (const b of rawBoxes) {
    boxMap.set(b.node.id, b);
  }

  // For sequence diagrams, compute vertical extent needed by all messages
  let seqBottomY = 0;
  if (isSequence) {
    const maxHeaderBottom = Math.max(...rawBoxes.map((b) => b.y + 52), 100);
    let msgCount = 0;
    let maxMsgY = maxHeaderBottom + 60;
    for (const conn of diagram.connections || []) {
      const msgs = conn.messages && conn.messages.length > 0 ? conn.messages : [{}];
      for (const m of msgs) {
        msgCount += 1;
        const my = Number((m as SvgDiagramMessage).positionY || 0);
        if (my > maxMsgY) maxMsgY = my;
      }
    }
    seqBottomY = Math.max(
      maxMsgY + 60,
      maxHeaderBottom + Math.max(msgCount, 3) * 40 + 50,
      ...rawBoxes.map((b) => b.y + b.h),
    );
    for (const b of rawBoxes) {
      const nt = String(b.node.nodeType || '').toLowerCase();
      if (nt === 'lifeline' || nt === 'actor') {
        b.h = Math.max(b.h, seqBottomY - b.y);
      }
    }
  }

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const b of rawBoxes) {
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.w > maxX) maxX = b.x + b.w;
    if (b.y + b.h > maxY) maxY = b.y + b.h;
  }

  const pad = 56;
  const vx = Math.floor(minX - pad);
  const vy = Math.floor(minY - pad);
  const vw = Math.max(460, Math.ceil(maxX - minX + pad * 2));
  const vh = Math.max(260, Math.ceil(maxY - minY + pad * 2));
  const uid = `d${diagramIdx}`;

  // Split into containers (sorted largest area first) and foreground nodes
  const containerBoxes = rawBoxes
    .filter((b) => b.isContainer)
    .sort((a, b) => b.w * b.h - a.w * a.h);
  const foregroundBoxes = rawBoxes.filter((b) => !b.isContainer);

  const containerParts: string[] = containerBoxes.map((b) => renderNodeSvg(b, uid, isSequence));
  const foregroundParts: string[] = foregroundBoxes.map((b) => renderNodeSvg(b, uid, isSequence));
  const edgeParts: string[] = [];

  if (isSequence) {
    // Render horizontal sequence messages in order
    const flattenedMsgs: {
      src: NodeBox;
      tgt: NodeBox;
      label: string;
      y: number;
      isDashed: boolean;
      isAsync: boolean;
      order: number;
    }[] = [];

    const baseHeaderY = Math.max(...rawBoxes.map((b) => b.y + 64), 110);
    let seqIdx = 0;

    for (const conn of diagram.connections || []) {
      const srcBox = boxMap.get(conn.sourceNodeId);
      const tgtBox = boxMap.get(conn.targetNodeId);
      if (!srcBox || !tgtBox) continue;

      if (conn.messages && conn.messages.length > 0) {
        for (const m of conn.messages) {
          const reverse = String(m.direction || '').toLowerCase() === 'reverse';
          const fromBox = reverse ? tgtBox : srcBox;
          const toBox = reverse ? srcBox : tgtBox;
          const msgType = String(m.type || '').toLowerCase();
          const isDashed = Boolean(m.isReturn) || msgType === 'reply';
          const isAsync = msgType === 'async';
          const y = m.positionY && m.positionY > baseHeaderY - 10 ? m.positionY : baseHeaderY + 28 + seqIdx * 38;
          flattenedMsgs.push({
            src: fromBox,
            tgt: toBox,
            label: formatMessageLabel(m) || conn.name || '',
            y,
            isDashed,
            isAsync,
            order: m.orderIndex ?? seqIdx,
          });
          seqIdx += 1;
        }
      } else {
        const cType = String(conn.type || '').toLowerCase();
        const isDashed = cType.includes('reply') || cType.includes('return');
        const isAsync = cType.includes('async');
        const y = baseHeaderY + 28 + seqIdx * 38;
        flattenedMsgs.push({
          src: srcBox,
          tgt: tgtBox,
          label: conn.name || '',
          y,
          isDashed,
          isAsync,
          order: seqIdx,
        });
        seqIdx += 1;
      }
    }

    flattenedMsgs.sort((a, b) => a.y - b.y || a.order - b.order);

    for (const msg of flattenedMsgs) {
      const x1 = msg.src.x + msg.src.w / 2;
      const x2 = msg.tgt.x + msg.tgt.w / 2;
      const dash = msg.isDashed ? ' stroke-dasharray="6,4"' : '';
      const marker = msg.isDashed || msg.isAsync ? `url(#${uid}-arrow)` : `url(#${uid}-solid-arrow)`;

      if (Math.abs(x1 - x2) < 4) {
        // Self-call loop
        const loopW = 46;
        const loopH = 22;
        edgeParts.push(
          `<path d="M ${x1} ${msg.y} L ${x1 + loopW} ${msg.y} L ${x1 + loopW} ${msg.y + loopH} L ${x1} ${msg.y + loopH}" fill="none" stroke="#52607A" stroke-width="1.35"${dash} marker-end="${marker}" />`,
        );
        if (msg.label) {
          edgeParts.push(
            `<text x="${x1 + loopW + 6}" y="${msg.y + 14}" font-size="11" fill="#1E293B" font-family="system-ui, -apple-system, sans-serif">${esc(msg.label)}</text>`,
          );
        }
      } else {
        edgeParts.push(
          `<line x1="${x1.toFixed(1)}" y1="${msg.y.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${msg.y.toFixed(1)}" stroke="#52607A" stroke-width="1.35"${dash} marker-end="${marker}" />`,
        );
        if (msg.label) {
          const midX = (x1 + x2) / 2;
          const labelEsc = esc(msg.label);
          const pillW = Math.max(48, labelEsc.length * 6.3 + 12);
          edgeParts.push(
            `<rect x="${(midX - pillW / 2).toFixed(1)}" y="${(msg.y - 17).toFixed(1)}" width="${pillW.toFixed(1)}" height="15" rx="3" fill="#FFFFFF" fill-opacity="0.92" />`,
            `<text x="${midX.toFixed(1)}" y="${(msg.y - 6).toFixed(1)}" text-anchor="middle" font-size="11" fill="#1E293B" font-family="system-ui, -apple-system, sans-serif">${labelEsc}</text>`,
          );
        }
      }
    }
  } else {
    // Non-sequence connections (Class, Use Case, Component, Deployment, Communication, Activity, State, etc.)
    for (const conn of diagram.connections || []) {
      const src = boxMap.get(conn.sourceNodeId);
      const tgt = boxMap.get(conn.targetNodeId);
      if (!src || !tgt) continue;

      const srcCenter = { x: src.x + src.w / 2, y: src.y + src.h / 2 };
      const tgtCenter = { x: tgt.x + tgt.w / 2, y: tgt.y + tgt.h / 2 };
      const p1 = intersectRectEdge(src, tgtCenter);
      const p2 = intersectRectEdge(tgt, srcCenter);

      const cType = String(conn.type || 'association').toLowerCase();
      const dashed = ['dependency', 'realization', 'include', 'extend', 'uses', 'abstraction'].includes(cType)
        ? ' stroke-dasharray="6,4"'
        : '';

      let markerStart = '';
      let markerEnd = '';
      if (cType === 'composition') {
        markerStart = ` marker-start="url(#${uid}-diamond-filled)"`;
      } else if (cType === 'aggregation') {
        markerStart = ` marker-start="url(#${uid}-diamond-hollow)"`;
      } else if (cType === 'inheritance' || cType === 'generalization' || cType === 'realization') {
        markerEnd = ` marker-end="url(#${uid}-triangle)"`;
      } else if (
        [
          'dependency',
          'include',
          'extend',
          'transition',
          'control_flow',
          'object_flow',
          'directed_association',
          'sync_message',
          'async_message',
        ].includes(cType)
      ) {
        markerEnd = ` marker-end="url(#${uid}-arrow)"`;
      }

      edgeParts.push(
        `<line x1="${p1.x.toFixed(1)}" y1="${p1.y.toFixed(1)}" x2="${p2.x.toFixed(1)}" y2="${p2.y.toFixed(1)}" stroke="#737D94" stroke-width="1.35"${dashed}${markerStart}${markerEnd} />`,
      );

      const midX = (p1.x + p2.x) / 2;
      const midY = (p1.y + p2.y) / 2;

      if (isCommunication && conn.messages && conn.messages.length > 0) {
        conn.messages.forEach((m, mIdx) => {
          const dirArrow = String(m.direction || '').toLowerCase() === 'reverse' ? '← ' : '→ ';
          const txt = esc(dirArrow + formatMessageLabel(m));
          const pillW = Math.max(54, txt.length * 6.2 + 12);
          const my = midY - ((conn.messages!.length - 1) * 9) + mIdx * 18;
          edgeParts.push(
            `<rect x="${(midX - pillW / 2).toFixed(1)}" y="${(my - 10).toFixed(1)}" width="${pillW.toFixed(1)}" height="16" rx="3" fill="#FFFFFF" fill-opacity="0.94" stroke="#E2E8F0" stroke-width="0.7" />`,
            `<text x="${midX.toFixed(1)}" y="${(my + 2).toFixed(1)}" text-anchor="middle" font-size="10.5" fill="#1E293B" font-family="system-ui, -apple-system, sans-serif">${txt}</text>`,
          );
        });
      } else {
        const autoLabel =
          conn.name ||
          (cType === 'include' ? '«include»' : cType === 'extend' ? '«extend»' : '');
        if (autoLabel) {
          const label = esc(autoLabel);
          const pillW = Math.max(44, label.length * 6.4 + 12);
          edgeParts.push(
            `<rect x="${(midX - pillW / 2).toFixed(1)}" y="${(midY - 10).toFixed(1)}" width="${pillW.toFixed(1)}" height="16" rx="3" fill="#FFFFFF" fill-opacity="0.92" />`,
            `<text x="${midX.toFixed(1)}" y="${(midY + 2).toFixed(1)}" text-anchor="middle" font-size="11" fill="#334155" font-family="system-ui, -apple-system, sans-serif">${label}</text>`,
          );
        }
      }

      const len = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
      const ux = (p2.x - p1.x) / len;
      const uy = (p2.y - p1.y) / len;
      const nx = -uy;
      const ny = ux;

      if (conn.sourceMultiplicity) {
        const mx = p1.x + ux * 18 + nx * 12;
        const my = p1.y + uy * 18 + ny * 12;
        edgeParts.push(
          `<text x="${mx.toFixed(1)}" y="${my.toFixed(1)}" text-anchor="middle" font-size="10.5" fill="#475569" font-family="system-ui, -apple-system, sans-serif">${esc(conn.sourceMultiplicity)}</text>`,
        );
      }
      if (conn.targetMultiplicity) {
        const mx = p2.x - ux * 18 + nx * 12;
        const my = p2.y - uy * 18 + ny * 12;
        edgeParts.push(
          `<text x="${mx.toFixed(1)}" y="${my.toFixed(1)}" text-anchor="middle" font-size="10.5" fill="#475569" font-family="system-ui, -apple-system, sans-serif">${esc(conn.targetMultiplicity)}</text>`,
        );
      }
    }
  }

  return `
      <div class="diagram-viewport">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${vw} ${vh}" width="${vw}" height="${vh}" class="uml-svg">
          <defs>
            <linearGradient id="${uid}-card" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#FDFAF3" />
              <stop offset="100%" stop-color="#F8EFDA" />
            </linearGradient>
            <linearGradient id="${uid}-container" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#FAF7F0" />
              <stop offset="100%" stop-color="#F3ECE0" />
            </linearGradient>
            <filter id="${uid}-shadow" x="-5%" y="-5%" width="115%" height="115%">
              <feDropShadow dx="1" dy="2" stdDeviation="2" flood-color="#64748B" flood-opacity="0.16" />
            </filter>
            <marker id="${uid}-arrow" markerWidth="10" markerHeight="10" refX="9" refY="5" orient="auto">
              <path d="M 1 1 L 9 5 L 1 9" fill="none" stroke="#52607A" stroke-width="1.4" />
            </marker>
            <marker id="${uid}-solid-arrow" markerWidth="10" markerHeight="10" refX="9" refY="5" orient="auto">
              <polygon points="1,1 9,5 1,9" fill="#52607A" />
            </marker>
            <marker id="${uid}-triangle" markerWidth="12" markerHeight="12" refX="11" refY="6" orient="auto">
              <polygon points="1,1 11,6 1,11" fill="#FFFFFF" stroke="#737D94" stroke-width="1.3" />
            </marker>
            <marker id="${uid}-diamond-filled" markerWidth="14" markerHeight="10" refX="1" refY="5" orient="auto">
              <polygon points="1,5 7,1 13,5 7,9" fill="#52607A" stroke="#52607A" stroke-width="1" />
            </marker>
            <marker id="${uid}-diamond-hollow" markerWidth="14" markerHeight="10" refX="1" refY="5" orient="auto">
              <polygon points="1,5 7,1 13,5 7,9" fill="#FFFFFF" stroke="#52607A" stroke-width="1.2" />
            </marker>
          </defs>
          <rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="#FFFFFF" />
          <!-- Layer 1: Containers & Frames -->
          ${containerParts.join('\n          ')}
          <!-- Layer 2 & 3: Foreground Nodes (lifelines behind messages if sequence) -->
          ${isSequence ? foregroundParts.join('\n          ') : ''}
          <!-- Edges / Messages -->
          ${edgeParts.join('\n          ')}
          <!-- Foreground Nodes (on top of edges for non-sequence diagrams) -->
          ${!isSequence ? foregroundParts.join('\n          ') : ''}
        </svg>
      </div>`;
}

function renderNodeSvg(box: NodeBox, uid: string, isSequence: boolean): string {
  const { x, y, w, h, node, isContainer } = box;
  const nType = String(node.nodeType || 'class').toLowerCase();
  const maxChars = Math.max(14, Math.floor((w - 20) / 6.6));

  // 1. Actor (stick figure; with dashed lifeline if in Sequence diagram)
  if (nType === 'actor') {
    const cx = x + w / 2;
    const parts = [
      `<g>`,
      `<circle cx="${cx}" cy="${y + 16}" r="10" fill="#FDFAF3" stroke="#52607A" stroke-width="1.6" />`,
      `<line x1="${cx}" y1="${y + 26}" x2="${cx}" y2="${y + 54}" stroke="#52607A" stroke-width="1.6" />`,
      `<line x1="${cx - 16}" y1="${y + 36}" x2="${cx + 16}" y2="${y + 36}" stroke="#52607A" stroke-width="1.6" />`,
      `<line x1="${cx}" y1="${y + 54}" x2="${cx - 13}" y2="${y + 74}" stroke="#52607A" stroke-width="1.6" />`,
      `<line x1="${cx}" y1="${y + 54}" x2="${cx + 13}" y2="${y + 74}" stroke="#52607A" stroke-width="1.6" />`,
      `<text x="${cx}" y="${y + 90}" text-anchor="middle" font-size="11.5" font-weight="600" fill="#1E293B" font-family="system-ui, -apple-system, sans-serif">${esc(node.name)}</text>`,
    ];
    if (isSequence && h > 110) {
      parts.push(
        `<line x1="${cx}" y1="${y + 96}" x2="${cx}" y2="${y + h}" stroke="#737D94" stroke-width="1.3" stroke-dasharray="6,5" />`,
      );
    }
    parts.push(`</g>`);
    return parts.join('');
  }

  // 2. Robustness BCE icons (Boundary, Control, Entity)
  if (nType === 'boundary') {
    const cx = x + w / 2 + 8;
    const cy = y + 28;
    const lines = wrapText(node.name, maxChars, 2);
    return [
      `<g>`,
      `<line x1="${cx - 34}" y1="${cy - 18}" x2="${cx - 34}" y2="${cy + 18}" stroke="#52607A" stroke-width="2" />`,
      `<line x1="${cx - 34}" y1="${cy}" x2="${cx - 20}" y2="${cy}" stroke="#52607A" stroke-width="1.8" />`,
      `<circle cx="${cx}" cy="${cy}" r="20" fill="url(#${uid}-card)" stroke="#9A8B8B" stroke-width="1.4" />`,
      ...lines.map(
        (l, idx) =>
          `<text x="${x + w / 2}" y="${cy + 36 + idx * 14}" text-anchor="middle" font-size="11" font-weight="600" fill="#1E293B" font-family="system-ui, -apple-system, sans-serif">${esc(l)}</text>`,
      ),
      `</g>`,
    ].join('');
  }

  if (nType === 'control') {
    const cx = x + w / 2;
    const cy = y + 28;
    const lines = wrapText(node.name, maxChars, 2);
    return [
      `<g>`,
      `<circle cx="${cx}" cy="${cy}" r="20" fill="url(#${uid}-card)" stroke="#9A8B8B" stroke-width="1.4" />`,
      `<polyline points="${cx + 4},${cy - 25} ${cx - 3},${cy - 20} ${cx + 4},${cy - 15}" fill="none" stroke="#52607A" stroke-width="1.6" />`,
      ...lines.map(
        (l, idx) =>
          `<text x="${cx}" y="${cy + 36 + idx * 14}" text-anchor="middle" font-size="11" font-weight="600" fill="#1E293B" font-family="system-ui, -apple-system, sans-serif">${esc(l)}</text>`,
      ),
      `</g>`,
    ].join('');
  }

  if (nType === 'entity') {
    const cx = x + w / 2;
    const cy = y + 28;
    const lines = wrapText(node.name, maxChars, 2);
    return [
      `<g>`,
      `<circle cx="${cx}" cy="${cy}" r="20" fill="url(#${uid}-card)" stroke="#9A8B8B" stroke-width="1.4" />`,
      `<line x1="${cx - 22}" y1="${cy + 20}" x2="${cx + 22}" y2="${cy + 20}" stroke="#52607A" stroke-width="2" />`,
      ...lines.map(
        (l, idx) =>
          `<text x="${cx}" y="${cy + 36 + idx * 14}" text-anchor="middle" font-size="11" font-weight="600" fill="#1E293B" font-family="system-ui, -apple-system, sans-serif">${esc(l)}</text>`,
      ),
      `</g>`,
    ].join('');
  }

  // 3. Sequence Lifeline
  if (nType === 'lifeline') {
    const cx = x + w / 2;
    const headH = node.stereotype ? 48 : 38;
    const acts = (node.activations || []).map((a) => {
      const ay = y + headH + Number(a.startY ?? a.y ?? 24);
      const ah = Math.max(24, Number(a.height ?? a.h ?? 44));
      return `<rect x="${cx - 6}" y="${ay}" width="12" height="${ah}" fill="#EEF2FF" stroke="#52607A" stroke-width="1.1" />`;
    });
    return [
      `<g>`,
      `<line x1="${cx}" y1="${y + headH}" x2="${cx}" y2="${y + h}" stroke="#737D94" stroke-width="1.35" stroke-dasharray="6,5" />`,
      ...acts,
      `<rect x="${x}" y="${y}" width="${w}" height="${headH}" rx="3" fill="url(#${uid}-card)" stroke="#9A8B8B" stroke-width="1.25" filter="url(#${uid}-shadow)" />`,
      node.stereotype
        ? `<text x="${cx}" y="${y + 15}" text-anchor="middle" font-size="10" fill="#4F46E5" font-family="system-ui, -apple-system, sans-serif">«${esc(String(node.stereotype))}»</text>
           <text x="${cx}" y="${y + 33}" text-anchor="middle" font-size="11.5" font-weight="700" text-decoration="underline" fill="#0F172A" font-family="system-ui, -apple-system, sans-serif">${esc(wrapText(node.name, maxChars, 1)[0])}</text>`
        : `<text x="${cx}" y="${y + 24}" text-anchor="middle" font-size="11.5" font-weight="700" text-decoration="underline" fill="#0F172A" font-family="system-ui, -apple-system, sans-serif">${esc(wrapText(node.name, maxChars, 1)[0])}</text>`,
      `</g>`,
    ].join('');
  }

  // 4. Use Case ellipse
  if (nType === 'use_case') {
    const cx = x + w / 2;
    const cy = y + h / 2;
    const lines = wrapText(node.name, Math.max(14, Math.floor(w / 7.2)), 3);
    const startY = cy - ((lines.length - 1) * 14) / 2 + 4;
    return [
      `<g filter="url(#${uid}-shadow)">`,
      `<ellipse cx="${cx}" cy="${cy}" rx="${w / 2}" ry="${h / 2}" fill="url(#${uid}-card)" stroke="#9A8B8B" stroke-width="1.25" />`,
      ...lines.map(
        (l, idx) =>
          `<text x="${cx}" y="${startY + idx * 14}" text-anchor="middle" font-size="11" font-weight="600" fill="#1E293B" font-family="system-ui, -apple-system, sans-serif">${esc(l)}</text>`,
      ),
      `</g>`,
    ].join('');
  }

  // 5. Activity & State Pseudostates
  if (nType === 'activity_initial' || nType === 'state_initial') {
    const cx = x + w / 2;
    const cy = y + h / 2;
    return `<circle cx="${cx}" cy="${cy}" r="10" fill="#1E293B" />`;
  }
  if (nType === 'activity_final' || nType === 'state_final') {
    const cx = x + w / 2;
    const cy = y + h / 2;
    return `<g><circle cx="${cx}" cy="${cy}" r="12" fill="#FFFFFF" stroke="#1E293B" stroke-width="1.8" /><circle cx="${cx}" cy="${cy}" r="7" fill="#1E293B" /></g>`;
  }
  if (nType === 'activity_flow_final' || nType === 'state_exit_point') {
    const cx = x + w / 2;
    const cy = y + h / 2;
    return `<g><circle cx="${cx}" cy="${cy}" r="11" fill="#FFFFFF" stroke="#1E293B" stroke-width="1.5" /><line x1="${cx - 7}" y1="${cy - 7}" x2="${cx + 7}" y2="${cy + 7}" stroke="#1E293B" stroke-width="1.5" /><line x1="${cx + 7}" y1="${cy - 7}" x2="${cx - 7}" y2="${cy + 7}" stroke="#1E293B" stroke-width="1.5" /></g>`;
  }
  if (nType === 'state_entry_point') {
    return `<circle cx="${x + w / 2}" cy="${y + h / 2}" r="9" fill="#FFFFFF" stroke="#1E293B" stroke-width="1.6" />`;
  }
  if (nType === 'activity_decision' || nType === 'activity_merge' || nType === 'state_choice') {
    const cx = x + w / 2;
    const cy = y + h / 2;
    const pts = `${cx},${y} ${x + w},${cy} ${cx},${y + h} ${x},${cy}`;
    return [
      `<g>`,
      `<polygon points="${pts}" fill="url(#${uid}-card)" stroke="#9A8B8B" stroke-width="1.4" />`,
      node.name && node.name.length <= 24
        ? `<text x="${cx}" y="${y + h + 13}" text-anchor="middle" font-size="10" fill="#475569" font-family="system-ui, -apple-system, sans-serif">${esc(node.name)}</text>`
        : '',
      `</g>`,
    ].join('');
  }
  if (nType === 'activity_fork' || nType === 'activity_join') {
    return `<rect x="${x}" y="${y}" width="${w}" height="${Math.min(12, h)}" rx="3" fill="#1E293B" />`;
  }
  if (nType === 'activity_action') {
    const lines = wrapText(node.name, maxChars, 3);
    const startY = y + h / 2 - ((lines.length - 1) * 14) / 2 + 4;
    return [
      `<g filter="url(#${uid}-shadow)">`,
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="16" fill="url(#${uid}-card)" stroke="#9A8B8B" stroke-width="1.25" />`,
      ...lines.map(
        (l, idx) =>
          `<text x="${x + w / 2}" y="${startY + idx * 14}" text-anchor="middle" font-size="11.5" font-weight="600" fill="#0F172A" font-family="system-ui, -apple-system, sans-serif">${esc(l)}</text>`,
      ),
      `</g>`,
    ].join('');
  }
  if (nType === 'port') {
    return `<g><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#FDFAF3" stroke="#52607A" stroke-width="1.4" />${node.name ? `<text x="${x + w / 2}" y="${y - 5}" text-anchor="middle" font-size="10" fill="#334155" font-family="system-ui, -apple-system, sans-serif">${esc(node.name)}</text>` : ''}</g>`;
  }

  // 6. Note
  if (nType === 'note') {
    const fold = 14;
    const pts = `${x},${y} ${x + w - fold},${y} ${x + w},${y + fold} ${x + w},${y + h} ${x},${y + h}`;
    const lines = wrapText(node.name, maxChars, 4);
    return [
      `<g filter="url(#${uid}-shadow)">`,
      `<polygon points="${pts}" fill="#FEF9C3" stroke="#CA8A04" stroke-width="1.15" />`,
      `<polyline points="${x + w - fold},${y} ${x + w - fold},${y + fold} ${x + w},${y + fold}" fill="none" stroke="#CA8A04" stroke-width="1.15" />`,
      ...lines.map(
        (l, idx) =>
          `<text x="${x + 10}" y="${y + 20 + idx * 14}" font-size="11" fill="#422006" font-family="system-ui, -apple-system, sans-serif">${esc(l)}</text>`,
      ),
      `</g>`,
    ].join('');
  }

  // 7. Package / Profile Package
  if (nType === 'package' || nType === 'profile_package') {
    const tabW = Math.min(130, Math.max(70, w * 0.32));
    const tabH = 22;
    const stereo = nType === 'profile_package' ? '«profile» ' : node.stereotype ? `«${node.stereotype}» ` : '';
    return [
      `<g>`,
      `<rect x="${x}" y="${y}" width="${tabW}" height="${tabH}" fill="#F8EFDA" stroke="#9A8B8B" stroke-width="1.25" />`,
      `<rect x="${x}" y="${y + tabH}" width="${w}" height="${Math.max(40, h - tabH)}" fill="url(#${uid}-container)" fill-opacity="${isContainer ? '0.55' : '0.92'}" stroke="#9A8B8B" stroke-width="1.25" />`,
      `<text x="${x + 10}" y="${y + 15}" font-size="11" font-weight="700" fill="#1E293B" font-family="system-ui, -apple-system, sans-serif">${esc(wrapText(stereo + node.name, Math.max(12, Math.floor(tabW / 6.5)), 1)[0])}</text>`,
      `</g>`,
    ].join('');
  }

  // 8. System Boundary / Swimlane / Layered Container
  if (nType === 'boundary_box' || nType === 'activity_partition') {
    return [
      `<g>`,
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="#F8FAFC" fill-opacity="0.55" stroke="#94A3B8" stroke-width="1.3" />`,
      `<line x1="${x}" y1="${y + 28}" x2="${x + w}" y2="${y + 28}" stroke="#CBD5E1" stroke-width="1" />`,
      `<text x="${x + w / 2}" y="${y + 18}" text-anchor="middle" font-size="12" font-weight="700" fill="#1E293B" font-family="system-ui, -apple-system, sans-serif">${esc(node.name)}</text>`,
      `</g>`,
    ].join('');
  }

  // 9. UML Frames (Combined Fragment, State Machine Frame, Timing Frame, Interaction Use)
  if (
    nType === 'combined_fragment' ||
    nType === 'state_machine_frame' ||
    nType === 'timing_frame' ||
    nType === 'interaction_use'
  ) {
    const tag =
      nType === 'interaction_use'
        ? 'ref'
        : nType === 'state_machine_frame'
          ? 'stm'
          : nType === 'timing_frame'
            ? 'timing'
            : String(node.properties?.['operator'] || 'alt');
    const label = `${tag} ${node.name || ''}`.trim();
    const tabW = Math.min(w - 16, Math.max(64, label.length * 7 + 22));
    const pentagon = `${x},${y} ${x + tabW},${y} ${x + tabW},${y + 16} ${x + tabW - 10},${y + 24} ${x},${y + 24}`;
    return [
      `<g>`,
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#FFFFFF" fill-opacity="0.25" stroke="#64748B" stroke-width="1.25" />`,
      `<polygon points="${pentagon}" fill="#F1F5F9" stroke="#64748B" stroke-width="1.1" />`,
      `<text x="${x + 8}" y="${y + 16}" font-size="11" font-weight="700" fill="#1E293B" font-family="system-ui, -apple-system, sans-serif">${esc(label)}</text>`,
      `</g>`,
    ].join('');
  }

  // 10. 3D Deployment Node / Device / Execution Environment
  if (nType === 'node' || nType === 'device' || nType === 'executionenvironment') {
    const d = 12;
    const topFace = `${x},${y} ${x + d},${y - d} ${x + w + d},${y - d} ${x + w},${y}`;
    const rightFace = `${x + w},${y} ${x + w + d},${y - d} ${x + w + d},${y + h - d} ${x + w},${y + h}`;
    const stereo =
      node.stereotype ||
      (nType === 'device' ? 'device' : nType === 'executionenvironment' ? 'executionEnvironment' : 'node');
    return [
      `<g>`,
      `<polygon points="${topFace}" fill="#EFE8D8" stroke="#9A8B8B" stroke-width="1.15" />`,
      `<polygon points="${rightFace}" fill="#E6DEC9" stroke="#9A8B8B" stroke-width="1.15" />`,
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#${uid}-container)" fill-opacity="${isContainer ? '0.55' : '0.95'}" stroke="#9A8B8B" stroke-width="1.25" />`,
      `<text x="${x + w / 2}" y="${y + 16}" text-anchor="middle" font-size="10" fill="#4F46E5" font-family="system-ui, -apple-system, sans-serif">«${esc(String(stereo))}»</text>`,
      `<text x="${x + w / 2}" y="${y + 32}" text-anchor="middle" font-size="12" font-weight="700" fill="#0F172A" font-family="system-ui, -apple-system, sans-serif">${esc(wrapText(node.name, maxChars, 1)[0])}</text>`,
      `</g>`,
    ].join('');
  }

  // 11. Timing Lifeline
  if (nType === 'timing_lifeline') {
    const midY = y + h * 0.55;
    const wave = `M ${x + 110} ${midY + 14} L ${x + 160} ${midY + 14} L ${x + 160} ${midY - 12} L ${x + 240} ${midY - 12} L ${x + 240} ${midY + 14} L ${x + w - 16} ${midY + 14}`;
    return [
      `<g>`,
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#FDFAF3" stroke="#9A8B8B" stroke-width="1.2" />`,
      `<line x1="${x + 100}" y1="${y}" x2="${x + 100}" y2="${y + h}" stroke="#CBD5E1" stroke-width="1" />`,
      `<text x="${x + 50}" y="${y + h / 2 + 4}" text-anchor="middle" font-size="11" font-weight="700" fill="#1E293B" font-family="system-ui, -apple-system, sans-serif">${esc(wrapText(node.name, 14, 1)[0])}</text>`,
      `<path d="${wave}" fill="none" stroke="#4F46E5" stroke-width="2" />`,
      `</g>`,
    ].join('');
  }

  // 12. Generic Container (e.g. Layered App Architecture layers or Component containers)
  if (isContainer) {
    const stereo = node.stereotype ? `«${node.stereotype}» ` : '';
    return [
      `<g>`,
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="url(#${uid}-container)" fill-opacity="0.52" stroke="#9A8B8B" stroke-width="1.25" />`,
      `<line x1="${x}" y1="${y + 28}" x2="${x + w}" y2="${y + 28}" stroke="#9A8B8B" stroke-width="0.9" stroke-opacity="0.65" />`,
      `<text x="${x + w / 2}" y="${y + 18}" text-anchor="middle" font-size="12" font-weight="700" fill="#0F172A" font-family="system-ui, -apple-system, sans-serif">${esc(stereo + node.name)}</text>`,
      `</g>`,
    ].join('');
  }

  // 13. Component / Artifact / State / Instance / Class / Stereotype / Metaclass / Part
  const attrs = node.attributes || [];
  const methods = node.methods || [];
  const defaultStereo =
    node.stereotype ||
    (nType === 'component'
      ? 'component'
      : nType === 'artifact'
        ? 'artifact'
        : nType === 'stereotype_definition'
          ? 'stereotype'
          : nType === 'metaclass'
            ? 'metaclass'
            : null);

  const headerH = defaultStereo ? 44 : 32;
  const rx = nType === 'state' ? 12 : 2;
  const isUnderlined = nType === 'instance' || nType === 'object_node';

  const cardLines: string[] = [
    `<g filter="url(#${uid}-shadow)">`,
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="url(#${uid}-card)" stroke="#9A8B8B" stroke-width="1.25" />`,
  ];

  // Classic UML Component icon in top-right corner
  if (nType === 'component') {
    const ix = x + w - 22;
    const iy = y + 6;
    cardLines.push(
      `<rect x="${ix}" y="${iy}" width="14" height="16" fill="#FFFFFF" stroke="#737D94" stroke-width="1" />`,
      `<rect x="${ix - 4}" y="${iy + 3}" width="7" height="4" fill="#FFFFFF" stroke="#737D94" stroke-width="1" />`,
      `<rect x="${ix - 4}" y="${iy + 10}" width="7" height="4" fill="#FFFFFF" stroke="#737D94" stroke-width="1" />`,
    );
  }

  // Classic UML Artifact folded-page icon in top-right corner
  if (nType === 'artifact') {
    const ix = x + w - 20;
    const iy = y + 6;
    cardLines.push(
      `<polygon points="${ix},${iy} ${ix + 9},${iy} ${ix + 13},${iy + 4} ${ix + 13},${iy + 16} ${ix},${iy + 16}" fill="#FFFFFF" stroke="#737D94" stroke-width="1" />`,
      `<polyline points="${ix + 9},${iy} ${ix + 9},${iy + 4} ${ix + 13},${iy + 4}" fill="none" stroke="#737D94" stroke-width="1" />`,
    );
  }

  const titleText = esc(wrapText(node.name, maxChars, 1)[0]);
  const underlineAttr = isUnderlined ? ' text-decoration="underline"' : '';

  if (defaultStereo) {
    cardLines.push(
      `<text x="${x + w / 2}" y="${y + 15}" text-anchor="middle" font-size="10" fill="#4F46E5" font-family="system-ui, -apple-system, sans-serif">«${esc(String(defaultStereo))}»</text>`,
      `<text x="${x + w / 2}" y="${y + 32}" text-anchor="middle" font-size="12" font-weight="700"${underlineAttr} fill="#0F172A" font-family="system-ui, -apple-system, sans-serif">${titleText}</text>`,
    );
  } else {
    cardLines.push(
      `<text x="${x + w / 2}" y="${y + 21}" text-anchor="middle" font-size="12" font-weight="700"${underlineAttr} fill="#0F172A" font-family="system-ui, -apple-system, sans-serif">${titleText}</text>`,
    );
  }

  let cursorY = y + headerH;
  if (attrs.length > 0 || methods.length > 0 || nType === 'class' || nType === 'state') {
    cardLines.push(
      `<line x1="${x}" y1="${cursorY}" x2="${x + w}" y2="${cursorY}" stroke="#9A8B8B" stroke-width="0.95" />`,
    );
  }

  cursorY += 16;
  for (const a of attrs) {
    const line = `${visSymbol(a.visibility)} ${a.name}: ${a.type || 'String'}`;
    cardLines.push(
      `<text x="${x + 10}" y="${cursorY}" font-size="11" fill="#334155" font-family="system-ui, -apple-system, sans-serif">${esc(wrapText(line, maxChars + 4, 1)[0])}</text>`,
    );
    cursorY += 18;
  }

  if (methods.length > 0) {
    const sepY = attrs.length > 0 ? cursorY - 6 : y + headerH + 14;
    cardLines.push(
      `<line x1="${x}" y1="${sepY}" x2="${x + w}" y2="${sepY}" stroke="#9A8B8B" stroke-width="0.9" />`,
    );
    cursorY = sepY + 15;
    for (const m of methods) {
      const line = `${visSymbol(m.visibility || '+')} ${m.name}(${m.parameters || ''}): ${m.returnType || 'void'}`;
      cardLines.push(
        `<text x="${x + 10}" y="${cursorY}" font-size="11" fill="#334155" font-family="system-ui, -apple-system, sans-serif">${esc(wrapText(line, maxChars + 4, 1)[0])}</text>`,
      );
      cursorY += 18;
    }
  }

  cardLines.push(`</g>`);
  return cardLines.join('');
}
