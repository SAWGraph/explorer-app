// A town region (county subdivision, GLOSSARY.md). Towns exist only as Data
// Commons IRIs, a town-linked type checks the entity's own town link, and a
// town side is fenced in a sub-SELECT for speed (engine/templates/fusedQueries.ts).
// A type with no town links, or samples in a state where most have none, keeps
// its counties (engine/towns.ts).
import { describe, expect, it } from 'vitest';
import { buildFusedHydrologyQuery, buildFusedNearQuery, buildFusedGroundwaterQuery, regionIri } from '../templates/fusedQueries';
import { buildDiscoverSubstancesQuery, buildDiscoverTownsQuery } from '../templates/regions';
import { planPipeline } from '../planner';
import { normalise } from '../question';
import { generateQuestion } from '../questionGenerator';
import { linksToTowns, townPickBlocker } from '../towns';
import { ENTITY_TYPES } from '../entities';
import type { AnalysisQuestion, EntityBlock, EntityType } from '../types/query';

const BAR_HARBOR = '2300902865';
const BAR_HARBOR_IRI = `<https://datacommons.org/browser/geoId/${BAR_HARBOR}>`;
const flat = (q: string) => q.replace(/\s+/g, ' ');
const TOWN_TYPES: EntityType[] = ['samples', 'facilities', 'wells', 'aquifers'];

const facilities: EntityBlock = { type: 'facilities' };
const iriVar: Record<string, string> = { samples: '?spC', facilities: '?facilityC', wells: '?wellC', aquifers: '?aquiferC' };

describe('region IRIs', () => {
  it('states and counties stay kwgr, towns are Data Commons', () => {
    expect(regionIri('23')).toBe('kwgr:administrativeRegion.USA.23');
    expect(regionIri('23009')).toBe('kwgr:administrativeRegion.USA.23009');
    expect(regionIri(BAR_HARBOR)).toBe(BAR_HARBOR_IRI);
  });

  it('refuses anything but digits, so nothing reaches a query raw', () => {
    expect(() => regionIri('23009> . ?s ?p ?o')).toThrow();
  });
});

describe('a town region on a town-linked type checks the entity, inside a fence', () => {
  const queries = (type: EntityType) => {
    const target: EntityBlock = { type };
    const town = [BAR_HARBOR];
    return {
      near: buildFusedNearQuery({ anchor: facilities, target, targetRegion: town, hops: 1, project: 'target' }),
      trace: buildFusedHydrologyQuery({ anchor: facilities, target, anchorRegion: ['23009'], targetRegion: town, project: 'target' }),
      ...(type === 'aquifers'
        ? {}
        : { groundwater: buildFusedGroundwaterQuery({ anchor: facilities, target, targetRegion: town, project: 'target' }) }),
    };
  };

  let checked = 0;
  for (const type of TOWN_TYPES) {
    for (const [shape, q] of Object.entries(queries(type))) {
      checked++;
      it(`${type}, ${shape}`, () => {
        const f = flat(q);
        expect(f).toContain(`?s2target spatial:connectedTo ${BAR_HARBOR_IRI} .`);
        // The direct link. The county check's administrativePartOf+ needs a hop
        // above the linked town, so a well linked to Bar Harbor would fail it.
        expect(f).toContain(`${iriVar[type]} spatial:connectedTo ${BAR_HARBOR_IRI} .`);
        expect(f).not.toMatch(new RegExp(`administrativePartOf\\+ ${BAR_HARBOR_IRI.replace(/[/.]/g, '\\$&')}`));
        // Fenced: the town side is its own sub-SELECT, link inside.
        const fence = f.indexOf(`{ SELECT DISTINCT ${iriVar[type]} ?s2target WHERE {`);
        expect(fence).toBeGreaterThan(-1);
        expect(f.indexOf(`${iriVar[type]} spatial:connectedTo ${BAR_HARBOR_IRI}`)).toBeGreaterThan(fence);
      });
    }
  }
  it('ran every type and shape', () => expect(checked).toBe(11));

  it('several towns go in a VALUES list, for the cell and for the link', () => {
    const q = flat(buildFusedNearQuery({ anchor: facilities, target: { type: 'wells' }, targetRegion: [BAR_HARBOR, '2300947315'], hops: 0, project: 'target' }));
    expect(q).toContain(`VALUES ?_regionC { ${BAR_HARBOR_IRI} <https://datacommons.org/browser/geoId/2300947315> }`);
    expect(q).toContain('VALUES ?_townC {');
    expect(q).toContain('?wellC spatial:connectedTo ?_townC .');
  });

  it('a county side keeps its text: no fence, no town link', () => {
    const q = flat(buildFusedNearQuery({ anchor: facilities, target: { type: 'wells' }, targetRegion: ['23009'], hops: 1, project: 'target' }));
    expect(q).not.toContain('{ SELECT DISTINCT ?wellC ?s2target WHERE {');
    expect(q).not.toContain('datacommons');
  });
});

describe('which blocks take towns', () => {
  it('wells, facilities and aquifers everywhere; water bodies and streams nowhere', () => {
    for (const type of ['wells', 'facilities', 'aquifers'] as const) expect(linksToTowns(type, '39')).toBe(true);
    for (const type of ['waterBodies', 'streams'] as const) expect(linksToTowns(type, '23')).toBe(false);
  });

  it('samples in the six linked states only', () => {
    const linked = ['17', '18', '20', '23', '25', '50'];
    for (const st of linked) expect(linksToTowns('samples', st)).toBe(true);
    for (const st of ['01', '04', '05', '27', '33', '39', '45']) expect(linksToTowns('samples', st)).toBe(false);
  });

  it('says why in words when it cannot', () => {
    expect(townPickBlocker('waterBodies', '23')).toBe('Surface water bodies have no town links, so county is the finest region.');
    expect(townPickBlocker('samples', '39')).toBe('Most sample results in this state have no town link, so county is the finest region.');
    expect(townPickBlocker('wells', '23')).toBeNull();
  });

  // Every type answers one way or the other, and the loop ran over all of them.
  it('covers every type', () => {
    let n = 0;
    for (const type of ENTITY_TYPES) {
      n++;
      expect(townPickBlocker(type, '23') === null).toBe(linksToTowns(type, '23'));
    }
    expect(n).toBe(6);
  });
});

describe('towns a block cannot take are dropped before it runs', () => {
  const question = (type: EntityType, stateCode: string, county: string, town: string): AnalysisQuestion => ({
    blockA: { type, region: { stateCode, countyCodes: [county], townCodes: [town], townLabels: { [town]: 'A town' } } },
    relationship: { type: 'near', hops: 1 },
    blockC: { type: 'facilities', region: { stateCode, countyCodes: [county] } },
  });

  it('water bodies answer for their county', () => {
    expect(normalise(question('waterBodies', '23', '23009', BAR_HARBOR)).targetRegion).toEqual(['23009']);
  });

  it('samples in Ohio answer for their county, samples in Maine for their town', () => {
    expect(normalise(question('samples', '39', '39049', '3904900000')).targetRegion).toEqual(['39049']);
    expect(normalise(question('samples', '23', '23009', BAR_HARBOR)).targetRegion).toEqual([BAR_HARBOR]);
  });

  it('no town borders and no town words for dropped towns', () => {
    const q = question('streams', '23', '23009', BAR_HARBOR);
    expect(planPipeline(q).some((s) => s.type === 'GET_TOWN_BOUNDARIES')).toBe(false);
    expect(generateQuestion(q)).not.toContain('A town');
  });
});

describe('town borders', () => {
  const q: AnalysisQuestion = {
    blockA: { type: 'wells', region: { stateCode: '23', countyCodes: ['23009'], townCodes: [BAR_HARBOR] } },
    relationship: { type: 'near', hops: 1 },
    blockC: { type: 'facilities', region: { stateCode: '23', countyCodes: ['23009'] } },
  };

  it('a run with towns loads their borders alongside, uncached and optional', () => {
    const step = planPipeline(q).find((s) => s.type === 'GET_TOWN_BOUNDARIES');
    expect(step).toBeDefined();
    expect(step!.after).toEqual([]);
    expect(step!.cache).toBeUndefined();
    expect(step!.optional).toBe(true);
    expect(flat(step!.buildQuery({} as never))).toContain(`VALUES ?region { ${BAR_HARBOR_IRI} }`);
  });

  it('a run without towns does not', () => {
    const county = { ...q, blockA: { type: 'wells' as const, region: { stateCode: '23', countyCodes: ['23009'] } } };
    expect(planPipeline(county).some((s) => s.type === 'GET_TOWN_BOUNDARIES')).toBe(false);
  });
});

describe('dropdowns', () => {
  it('lists the towns of every picked county', () => {
    const q = flat(buildDiscoverTownsQuery(['23009', '17031']));
    expect(q).toContain('VALUES ?county { kwgr:administrativeRegion.USA.23009 kwgr:administrativeRegion.USA.17031 }');
    expect(q).toContain('rdf:type kwg-ont:AdministrativeRegion_3');
  });

  it('narrows the substance list by the sample point own town link', () => {
    const q = flat(buildDiscoverSubstancesQuery({ stateCode: '23', countyCodes: ['23009'], townCodes: [BAR_HARBOR] }));
    expect(q).toContain(`VALUES ?_region { ${BAR_HARBOR_IRI} }`);
    expect(q).toContain('?sp spatial:connectedTo ?_region .');
  });
});

describe('the question sentence names the towns', () => {
  const block = (townCodes: string[], townLabels: Record<string, string>): EntityBlock => ({
    type: 'wells',
    region: { stateCode: '23', countyCodes: ['23009'], countyLabels: { '23009': 'Hancock County, Maine' }, townCodes, townLabels },
  });
  const ask = (b: EntityBlock) => generateQuestion({ blockA: b, relationship: { type: 'near', hops: 1 }, blockC: { type: 'facilities' } });

  it('one town, with its county', () => {
    expect(ask(block([BAR_HARBOR], { [BAR_HARBOR]: 'Bar Harbor town' }))).toContain('wells in Bar Harbor town, Hancock County, Maine are');
  });

  it('two towns of one county', () => {
    expect(ask(block([BAR_HARBOR, '2300947315'], { [BAR_HARBOR]: 'Bar Harbor town', '2300947315': 'Mount Desert town' }))).toContain(
      'in Bar Harbor town & Mount Desert town, Hancock County, Maine',
    );
  });
});
