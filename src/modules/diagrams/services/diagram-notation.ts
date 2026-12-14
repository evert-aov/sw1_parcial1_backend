import { BadRequestException } from '@nestjs/common';
import type { SaveDiagramAstDto } from '../dtos/save-diagram-ast.dto';

const controls = ['activity_initial', 'activity_final', 'activity_flow_final', 'activity_decision', 'activity_merge', 'activity_fork', 'activity_join'];
const notations: Record<string, { nodes: string[]; edges: string[] }> = {
  conceptual: { nodes: ['class'], edges: ['association', 'generalization', 'aggregation', 'composition', 'association_class'] },
  entity_relationship: { nodes: ['class'], edges: ['association', 'generalization', 'association_class'] },
  object: { nodes: ['instance'], edges: ['object_link'] },
  composite_structure: { nodes: ['structured_classifier', 'part', 'port'], edges: ['connector', 'delegation'] },
  profile: { nodes: ['profile_package', 'stereotype_definition', 'metaclass'], edges: ['extension', 'generalization'] },
  activity: { nodes: [...controls, 'activity_action', 'activity_partition', 'object_node'], edges: ['control_flow', 'object_flow'] },
  state_machine: { nodes: ['state_machine_frame', 'state', 'state_initial', 'state_final', 'state_choice', 'state_entry_point', 'state_exit_point'], edges: ['transition'] },
  interaction_overview: { nodes: [...controls, 'interaction_use'], edges: ['control_flow'] },
  timing: { nodes: ['timing_frame', 'timing_lifeline'], edges: ['timing_message', 'general_ordering'] },
};

/** Comprueba el AST completo antes de sustituir un diagrama, incluso desde colaboración. */
export function validateDiagramNotation(type: string, ast: SaveDiagramAstDto): void {
  const notation = notations[type];
  if (!notation) return;
  const nodes = new Map(ast.nodes.map(node => [node.id, node]));
  for (const node of nodes.values()) {
    if (node.nodeType !== 'note' && !notation.nodes.includes(node.nodeType ?? '')) {
      throw new BadRequestException(`Elemento incompatible con ${type}: ${node.id}`);
    }
    const props = node.properties;
    if (props && Object.values(props).some(value => value != null && (typeof value !== 'string' || value.length > 8000))) {
      throw new BadRequestException('Propiedad UML no válida');
    }
    if (props?.orientation && !['horizontal', 'vertical'].includes(props.orientation)) throw new BadRequestException('Orientación UML no válida');
    if (node.nodeType === 'port' && ((props?.interfaceKind && !['none', 'provided', 'required'].includes(props.interfaceKind)) ||
        (props?.side && !['north', 'east', 'south', 'west'].includes(props.side)))) throw new BadRequestException('Interfaz o lado de puerto no válido');
    if (props?.multiplicity) {
      const bounds = /^(\d+|\*)(?:\.\.(\d+|\*))?$/.exec(props.multiplicity.trim());
      if (!bounds || (bounds[2] && (bounds[1] === '*' || Number(bounds[1]) > Number(bounds[2])))) {
        throw new BadRequestException('Multiplicidad no válida');
      }
    }
    if (node.nodeType === 'timing_lifeline') {
      const rows = props?.changes?.split(/\r?\n/).filter(row => row.trim()) ?? [];
      if (!rows.length) throw new BadRequestException('Faltan los cambios temporales');
      let previous = -Infinity;
      for (const row of rows) {
        const match = /^\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*=\s*(.+?)\s*$/.exec(row);
        const time = Number(match?.[1]);
        if (!match?.[2].trim() || !Number.isFinite(time) || time <= previous) throw new BadRequestException('Cambios temporales fuera de orden');
        if (props?.valueKind === 'continuous' && !Number.isFinite(Number(match[2]))) throw new BadRequestException('Los valores continuos deben ser numéricos');
        previous = time;
      }
      if (props?.valueKind && !['discrete', 'continuous'].includes(props.valueKind)) throw new BadRequestException('Tipo de valor temporal no válido');
      if (props?.destructionTime?.trim()) {
        const destructionTime = Number(props.destructionTime);
        const firstTime = Number(rows[0].split('=')[0]);
        if (!Number.isFinite(destructionTime) || destructionTime < firstTime) throw new BadRequestException('Instante de destrucción no válido');
      }
    }
  }
  for (const edge of ast.connections ?? []) {
    const from = nodes.get(edge.sourceNodeId);
    const to = nodes.get(edge.targetNodeId);
    const source = from?.nodeType;
    const target = to?.nodeType;
    if (edge.type === 'note_anchor' && from && to && (source === 'note' || target === 'note')) continue;
    if (!source || !target || source === 'note' || target === 'note' || !notation.edges.includes(edge.type) ||
        source === 'state_final' || source === 'activity_final' || source === 'activity_flow_final' || target === 'state_initial' || target === 'activity_initial' ||
        (edge.type === 'transition' && !['state', 'state_initial', 'state_final', 'state_choice', 'state_entry_point', 'state_exit_point'].includes(source ?? '')) ||
        (edge.type === 'transition' && !['state', 'state_initial', 'state_final', 'state_choice', 'state_entry_point', 'state_exit_point'].includes(target ?? '')) ||
        (edge.type === 'extension' && (source !== 'stereotype_definition' || target !== 'metaclass')) ||
        (edge.type === 'generalization' && (source !== target || source === 'profile_package')) ||
        ((edge.type === 'control_flow' || edge.type === 'object_flow') && (source === 'activity_partition' || target === 'activity_partition')) ||
        (edge.type === 'control_flow' && (source === 'object_node' || target === 'object_node')) ||
        (type === 'composite_structure' && (source === 'structured_classifier' || target === 'structured_classifier')) ||
        (edge.type === 'delegation' && source !== 'port' && target !== 'port')) {
      throw new BadRequestException(`Extremos incompatibles con ${edge.type}: ${edge.id}`);
    }
    if (edge.type === 'timing_message' || edge.type === 'general_ordering') {
      const timing = edge.timing;
      if (from?.properties?.unit !== to?.properties?.unit || (timing &&
          (!Number.isFinite(timing.send) || !Number.isFinite(timing.receive) || timing.receive < timing.send))) {
        throw new BadRequestException('Instantes o unidades incompatibles en el mensaje');
      }
    }
  }
}
