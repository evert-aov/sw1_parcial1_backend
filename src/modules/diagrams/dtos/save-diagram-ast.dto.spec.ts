import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { UmlNodeDto, SaveDiagramAstDto } from './save-diagram-ast.dto';
import { UmlStereotype } from '../entities/uml-stereotype.enum';
import { UmlNodeType } from '../entities/uml-node-type.enum';

describe('UmlNodeDto Stereotype Validation', () => {
  it('should accept valid UmlStereotype enum values like UI, boundary, control, entity', async () => {
    const dto = plainToInstance(UmlNodeDto, {
      id: 'node-1',
      name: 'BoundaryClass',
      positionX: 100,
      positionY: 100,
      stereotype: UmlStereotype.BOUNDARY,
    });

    const errors = await validate(dto);
    expect(errors.length).toBe(0);
    expect(dto.stereotype).toBe(UmlStereotype.BOUNDARY);
  });

  it('should normalize uppercase/lowercase aliases: "ui" -> "UI", "controller." -> "Controller.", "entity." -> "Entity."', async () => {
    const dtoUi = plainToInstance(UmlNodeDto, {
      id: 'node-1',
      name: 'BoundaryClass',
      positionX: 100,
      positionY: 100,
      stereotype: 'ui',
    });
    const errorsUi = await validate(dtoUi);
    expect(errorsUi.length).toBe(0);
    expect(dtoUi.stereotype).toBe(UmlStereotype.BOUNDARY);

    const dtoCtrl = plainToInstance(UmlNodeDto, {
      id: 'node-2',
      name: 'CtrlClass',
      positionX: 100,
      positionY: 100,
      stereotype: 'controller.',
    });
    const errorsCtrl = await validate(dtoCtrl);
    expect(errorsCtrl.length).toBe(0);
    expect(dtoCtrl.stereotype).toBe(UmlStereotype.CONTROL);

    const dtoEntity = plainToInstance(UmlNodeDto, {
      id: 'node-3',
      name: 'EntityClass',
      positionX: 100,
      positionY: 100,
      stereotype: 'entity.',
    });
    const errorsEntity = await validate(dtoEntity);
    expect(errorsEntity.length).toBe(0);
    expect(dtoEntity.stereotype).toBe(UmlStereotype.ENTITY);
  });

  it('should accept null, undefined or empty string as null stereotype', async () => {
    const dtoNull = plainToInstance(UmlNodeDto, {
      id: 'node-1',
      name: 'RegularClass',
      positionX: 100,
      positionY: 100,
      stereotype: null,
    });
    const errorsNull = await validate(dtoNull);
    expect(errorsNull.length).toBe(0);
    expect(dtoNull.stereotype).toBeNull();

    const dtoEmpty = plainToInstance(UmlNodeDto, {
      id: 'node-2',
      name: 'RegularClass',
      positionX: 100,
      positionY: 100,
      stereotype: '',
    });
    const errorsEmpty = await validate(dtoEmpty);
    expect(errorsEmpty.length).toBe(0);
    expect(dtoEmpty.stereotype).toBeNull();
  });

  it('should reject invalid stereotypes that are not part of UmlStereotype enum', async () => {
    const dtoInvalid = plainToInstance(UmlNodeDto, {
      id: 'node-invalid',
      name: 'HackedClass',
      positionX: 100,
      positionY: 100,
      stereotype: 'arbitrary_injection_or_unsupported',
    });

    const errors = await validate(dtoInvalid);
    expect(errors.length).toBeGreaterThan(0);
    const stereoError = errors.find((e) => e.property === 'stereotype');
    expect(stereoError).toBeDefined();
    expect(stereoError?.constraints?.isEnum).toBeDefined();
  });

  it('should accept and normalize floating note nodeType aliases (note, sticky_note, nota)', async () => {
    for (const alias of ['note', 'sticky_note', 'nota', 'NOTE']) {
      const dto = plainToInstance(UmlNodeDto, {
        id: `note-${alias}`,
        name: 'Recordatorio para el equipo sobre pasarela de pagos',
        positionX: 80,
        positionY: 120,
        nodeType: alias,
      });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
      expect(dto.nodeType).toBe(UmlNodeType.NOTE);
    }
  });

  it('should accept and normalize combined_fragment nodeType aliases (combined_fragment, alt, opt, loop, fragment)', async () => {
    for (const alias of ['combined_fragment', 'combinedFragment', 'fragment', 'alt', 'opt', 'loop']) {
      const dto = plainToInstance(UmlNodeDto, {
        id: `frag-${alias}`,
        name: 'alt\n[usuario existe]\n---\n[else]',
        positionX: 140,
        positionY: 180,
        nodeType: alias,
      });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
      expect(dto.nodeType).toBe(UmlNodeType.COMBINED_FRAGMENT);
    }
  });
});
