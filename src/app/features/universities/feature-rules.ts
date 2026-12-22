import { IFeature } from '../../core/models/partner.model';

/**
 * The feature rules as the page applies them while switches are flipped
 * (the API's `feature-catalogue.ts` decides on save):
 * - a feature Acheva does not allow is never on;
 * - one Acheva requires is always on;
 * - a feature is on only while what it needs is on (each group is "any of").
 */

/** Its needs, met by what is on. */
export function needsMet(feature: IFeature, on: ReadonlySet<string>): boolean {
  return feature.needs.every((group) => group.some((need) => on.has(need.key)));
}

/** What must go with `key`, because it needs it: transitively, in catalogue order. */
export function goesWith(key: string, on: ReadonlySet<string>, catalogue: readonly IFeature[]): IFeature[] {
  const remaining = new Set(on);
  remaining.delete(key);
  const gone: IFeature[] = [];
  let changed = true;
  while (changed) {
    changed = false;
    for (const feature of catalogue) {
      if (remaining.has(feature.key) && !feature.required && !needsMet(feature, remaining)) {
        remaining.delete(feature.key);
        gone.push(feature);
        changed = true;
      }
    }
  }
  return gone;
}

/** What a feature waits on, as the page says it: "Switch on Dues or School fees first." */
export function waitingOn(feature: IFeature, on: ReadonlySet<string>): string | null {
  const unmet = feature.needs.filter((group) => !group.some((need) => on.has(need.key)));
  if (!unmet.length) return null;
  return `Switch on ${unmet.map((group) => group.map((need) => need.label).join(' or ')).join(', and ')} first.`;
}
