import { buildSourceStructure } from './source-structure';

describe('Reconstrucción de módulos', () => {
  it('resuelve una llamada importada con alias y conserva su línea', () => {
    const result = buildSourceStructure([
      { path: 'src/entry.ts', content: "import { print as emit } from './output';\nexport function report() { emit(); }" },
      { path: 'src/output.ts', content: 'export function print() {}' },
    ]);
    expect(result.locations).toContainEqual({ path: 'src/entry.ts', name: 'report', line: 2, calls: ['emit'] });
    expect(result.connections.map(edge => edge.name)).toEqual(['report → emit']);
  });

  it('conserva los nombres de métodos Java y funciones Python', () => {
    const result = buildSourceStructure([
      { path: 'Billing.java', content: 'class Billing { int charge() { return 1; } }' },
      { path: 'billing.py', content: 'def charge():\n    return 1\n' },
    ]);
    expect(result.locations.map(item => [item.path, item.name])).toEqual([
      ['Billing.java', 'charge'], ['billing.py', 'charge'],
    ]);
  });
});
