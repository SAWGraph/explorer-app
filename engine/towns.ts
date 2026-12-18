import type { EntityType } from './types/query';
import { entityFor } from './entities';

// Towns (county subdivisions, GLOSSARY.md) can be picked only for a block
// whose entities link to the town they sit in, so a town result is exact
// (EntityModule.townLinks). Water bodies and stream flowlines have no link at
// all, and a cell-only check at town scale lets in a lot from the next town:
// 81 of the 196 cells touching Bar Harbor cross its line (live, 2026-12-16).

// Whether entities of `type` link to their town in `stateCode`.
export function linksToTowns(type: EntityType, stateCode: string | undefined): boolean {
  const links = entityFor(type).townLinks;
  if (!links) return false;
  return links === 'all' || Boolean(stateCode && links.has(stateCode));
}

// Why a block cannot take a town pick, in words for the disabled dropdown, or
// null when it can.
export function townPickBlocker(type: EntityType, stateCode: string | undefined): string | null {
  const entity = entityFor(type);
  if (!entity.townLinks) {
    const name = entity.label.charAt(0).toUpperCase() + entity.label.slice(1);
    return `${name} have no town links, so county is the finest region.`;
  }
  if (!linksToTowns(type, stateCode)) {
    return `Most ${entity.label} in this state have no town link, so county is the finest region.`;
  }
  return null;
}
