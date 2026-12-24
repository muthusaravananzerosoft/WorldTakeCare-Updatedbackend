import {
  LOOKING_TO_MEET_OPTIONS,
  MARITAL_STATUS_OPTIONS,
  RELIGION_OPTIONS,
  SEX_OPTIONS,
  TRAIT_OPTIONS,
} from '../common/constants/profile.constants.js';
import type { ReferenceOptions } from '../entities/profile.types.js';
import type { ReferenceRepository } from '../repositories/reference.repository.js';
import { referenceRepository } from '../repositories/reference.repository.js';
import { AppError } from '../common/errors/app-error.js';

export interface ReferenceServiceDeps {
  reference: ReferenceRepository;
}

/** "Pet Lover" → "pet_lover" — stable key generated when the admin omits one. */
function slugifyTrait(label: string): string {
  const slug = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return slug || `trait_${Date.now()}`;
}

export function createReferenceService(deps: ReferenceServiceDeps) {
  const { reference } = deps;

  return {
    /** All dropdown options needed by the profile/account forms. */
    async options(): Promise<{ options: ReferenceOptions }> {
      const [countries, races, heights, educations, traits] = await Promise.all([
        reference.listCountries(),
        reference.listRaces(),
        reference.listHeights(),
        reference.listEducations(),
        reference.listTraits(true).catch(() => []),
      ]);
      return {
        options: {
          countries,
          races,
          heights,
          educations,
          religions: RELIGION_OPTIONS.map((o) => ({ id: o.id, name: o.name })),
          maritalStatuses: MARITAL_STATUS_OPTIONS.map((o) => ({
            id: o.id,
            value: o.value,
            label: o.label,
          })),
          sexOptions: SEX_OPTIONS.map((o) => ({ id: o.id, value: o.value, label: o.label })),
          // DB-managed traits; the constant is the fallback until the migration runs.
          traits: traits.length
            ? traits.map((t) => ({ id: t.id, value: t.value, label: t.label }))
            : TRAIT_OPTIONS.map((o) => ({ id: o.id, value: o.value, label: o.label })),
          lookingToMeetOptions: LOOKING_TO_MEET_OPTIONS.map((o) => ({
            value: o.value,
            label: o.label,
          })),
        },
      };
    },

    // ----- Admin trait management (legacy traits were hardcoded) -----

    /** Every trait incl. inactive — the admin manager list. */
    async listTraitsAdmin() {
      return { traits: await reference.listTraits(false) };
    },

    async createTrait(input: {
      label: string;
      value?: string | undefined;
      sortOrder?: number | undefined;
      active?: boolean | undefined;
    }) {
      const value = input.value ?? slugifyTrait(input.label);
      if (await reference.traitValueExists(value)) {
        throw AppError.conflict(`A trait with value '${value}' already exists`);
      }
      const id = await reference.insertTrait({
        value,
        label: input.label,
        sortOrder: input.sortOrder ?? 0,
        active: input.active ?? true,
      });
      return { trait: { id, value, label: input.label, sortOrder: input.sortOrder ?? 0, active: input.active ?? true } };
    },

    async updateTrait(
      id: number,
      input: {
        label?: string | undefined;
        value?: string | undefined;
        sortOrder?: number | undefined;
        active?: boolean | undefined;
      },
    ) {
      const all = await reference.listTraits(false);
      const existing = all.find((t) => t.id === id);
      if (!existing) throw AppError.notFound('Trait not found');
      if (input.value && input.value !== existing.value && (await reference.traitValueExists(input.value, id))) {
        throw AppError.conflict(`A trait with value '${input.value}' already exists`);
      }
      await reference.updateTrait(id, input);
      return { trait: (await reference.listTraits(false)).find((t) => t.id === id) };
    },

    async deleteTrait(id: number) {
      if (!(await reference.deleteTrait(id))) throw AppError.notFound('Trait not found');
      return { deleted: true };
    },

    /** States/provinces of one country (by ISO code) for cascading selects. */
    async statesByCountry(code: string) {
      const [country] = await reference.findCountriesByCodes([code]);
      if (!country) throw AppError.badRequest('Unknown country code', { code });
      return { country, states: await reference.listStatesByCountryId(country.id) };
    },
  };
}

export type ReferenceService = ReturnType<typeof createReferenceService>;

export const referenceService = createReferenceService({ reference: referenceRepository });
