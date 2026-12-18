// One question per distinct code path in query generation, not one per
// combination the editor can build.
//
// The planner and templates branch on each block's type on its own, plus three
// special cases: streams on either side, the wells hydration path, and the
// anchor/target flip for `upstream`. Nothing branches on a particular pair. So
// each entity type has to appear once as block A and once as block C for each
// relationship, which this rotation does in 6 questions:
//
//   samples -> facilities -> waterBodies -> wells -> aquifers -> streams -> samples
//
// Two questions that differ only in which region they name (York vs Cumberland,
// Maine vs Illinois) produce the same SPARQL with a different code in it, so
// only one region is used throughout.
//
// The ceiling: if a change adds a branch on a particular pair (say wells near
// aquifers), the rotation will not cover it. Add that pair here when it does.
import type { AnalysisQuestion } from '../../types/query';

export interface NamedQuestion {
  name: string;
  question: AnalysisQuestion;
}

const ME = { stateCode: '23' };

export const REPRESENTATIVE: NamedQuestion[] = [
  // Rotation, near, region on block A.
  {
    name: 'samples near facilities',
    question: {
      blockA: { type: 'samples', region: ME },
      relationship: { type: 'near', hops: 1 },
      blockC: { type: 'facilities' },
    },
  },
  {
    name: 'facilities near waterBodies',
    question: {
      blockA: { type: 'facilities', region: ME },
      relationship: { type: 'near', hops: 1 },
      blockC: { type: 'waterBodies' },
    },
  },
  {
    name: 'waterBodies near wells',
    question: {
      blockA: { type: 'waterBodies', region: ME },
      relationship: { type: 'near', hops: 1 },
      blockC: { type: 'wells' },
    },
  },
  {
    name: 'wells near aquifers',
    question: {
      blockA: { type: 'wells', region: ME },
      relationship: { type: 'near', hops: 1 },
      blockC: { type: 'aquifers' },
    },
  },
  {
    name: 'aquifers near streams',
    question: {
      blockA: { type: 'aquifers', region: ME },
      relationship: { type: 'near', hops: 1 },
      blockC: { type: 'streams' },
    },
  },
  {
    name: 'streams near samples',
    question: {
      blockA: { type: 'streams', region: ME },
      relationship: { type: 'near', hops: 1 },
      blockC: { type: 'samples' },
    },
  },

  // Rotation, downstream, region on block A.
  {
    name: 'samples downstream facilities',
    question: {
      blockA: { type: 'samples', region: ME },
      relationship: { type: 'downstream' },
      blockC: { type: 'facilities' },
    },
  },
  {
    name: 'facilities downstream waterBodies',
    question: {
      blockA: { type: 'facilities', region: ME },
      relationship: { type: 'downstream' },
      blockC: { type: 'waterBodies' },
    },
  },
  {
    name: 'waterBodies downstream wells',
    question: {
      blockA: { type: 'waterBodies', region: ME },
      relationship: { type: 'downstream' },
      blockC: { type: 'wells' },
    },
  },
  {
    name: 'wells downstream aquifers',
    question: {
      blockA: { type: 'wells', region: ME },
      relationship: { type: 'downstream' },
      blockC: { type: 'aquifers' },
    },
  },
  {
    name: 'aquifers downstream streams',
    question: {
      blockA: { type: 'aquifers', region: ME },
      relationship: { type: 'downstream' },
      blockC: { type: 'streams' },
    },
  },
  {
    name: 'streams downstream samples',
    question: {
      blockA: { type: 'streams', region: ME },
      relationship: { type: 'downstream' },
      blockC: { type: 'samples' },
    },
  },

  // Rotation, upstream, region on block A.
  {
    name: 'samples upstream facilities',
    question: {
      blockA: { type: 'samples', region: ME },
      relationship: { type: 'upstream' },
      blockC: { type: 'facilities' },
    },
  },
  {
    name: 'facilities upstream waterBodies',
    question: {
      blockA: { type: 'facilities', region: ME },
      relationship: { type: 'upstream' },
      blockC: { type: 'waterBodies' },
    },
  },
  {
    name: 'waterBodies upstream wells',
    question: {
      blockA: { type: 'waterBodies', region: ME },
      relationship: { type: 'upstream' },
      blockC: { type: 'wells' },
    },
  },
  {
    name: 'wells upstream aquifers',
    question: {
      blockA: { type: 'wells', region: ME },
      relationship: { type: 'upstream' },
      blockC: { type: 'aquifers' },
    },
  },
  {
    name: 'aquifers upstream streams',
    question: {
      blockA: { type: 'aquifers', region: ME },
      relationship: { type: 'upstream' },
      blockC: { type: 'streams' },
    },
  },
  {
    name: 'streams upstream samples',
    question: {
      blockA: { type: 'streams', region: ME },
      relationship: { type: 'upstream' },
      blockC: { type: 'samples' },
    },
  },

  // Region on block C. Which side carries the region decides which side is
  // constrained, which decides the join order.
  {
    name: 'samples near facilities [region on C]',
    question: {
      blockA: { type: 'samples' },
      relationship: { type: 'near', hops: 1 },
      blockC: { type: 'facilities', region: ME },
    },
  },
  {
    name: 'samples downstream facilities [region on C]',
    question: {
      blockA: { type: 'samples' },
      relationship: { type: 'downstream' },
      blockC: { type: 'facilities', region: ME },
    },
  },
  {
    name: 'samples upstream facilities [region on C]',
    question: {
      blockA: { type: 'samples' },
      relationship: { type: 'upstream' },
      blockC: { type: 'facilities', region: ME },
    },
  },

  // Flow-distance bound. A bounded trace seeds an aggregate, so it is a
  // different query, not a filtered one.
  {
    name: 'samples downstream(30km) facilities',
    question: {
      blockA: { type: 'samples', region: ME },
      relationship: { type: 'downstream', maxDistanceKm: 30 },
      blockC: { type: 'facilities' },
    },
  },
  {
    name: 'samples downstream(30km) facilities [region on C]',
    question: {
      blockA: { type: 'samples' },
      relationship: { type: 'downstream', maxDistanceKm: 30 },
      blockC: { type: 'facilities', region: ME },
    },
  },
  {
    name: 'samples upstream(30km) facilities',
    question: {
      blockA: { type: 'samples', region: ME },
      relationship: { type: 'upstream', maxDistanceKm: 30 },
      blockC: { type: 'facilities' },
    },
  },
  {
    name: 'samples upstream(30km) facilities [region on C]',
    question: {
      blockA: { type: 'samples' },
      relationship: { type: 'upstream', maxDistanceKm: 30 },
      blockC: { type: 'facilities', region: ME },
    },
  },

  // One filter per entity type.
  {
    name: 'filter: samples (substance, material, concentration, no non-detects)',
    question: {
      blockA: {
        type: 'samples',
        region: ME,
        sampleFilters: {
          substances: ['http://sawgraph.spatialai.org/v1/pfas#PFHpA'],
          materialTypes: [
            'http://sawgraph.spatialai.org/v1/me-egad-data#Groundwater',
          ],
          minConcentration: 4,
          maxConcentration: 100,
          unit: 'ng/L',
          includeNondetects: false,
        },
      },
      relationship: { type: 'downstream' },
      blockC: { type: 'facilities' },
    },
  },
  {
    name: 'filter: facilities (industry)',
    question: {
      blockA: { type: 'samples', region: ME },
      relationship: { type: 'near', hops: 1 },
      blockC: {
        type: 'facilities',
        facilityFilters: { industryCodes: ['562212'] },
      },
    },
  },
  {
    // A suspected PFAS-use list read from the graph (fio:hasMember), alone.
    name: 'filter: facilities (suspected PFAS-use list)',
    question: {
      blockA: { type: 'samples', region: ME },
      relationship: { type: 'near', hops: 1 },
      blockC: {
        type: 'facilities',
        facilityFilters: { pfasLists: ['http://w3id.org/fio/v1/pfas#ECOS-PFAS-IndustryCollection'] },
      },
    },
  },
  {
    // A list and an industry code together: UNION, the two widen each other.
    // On the start side of a trace, so discovery and the trace both carry it.
    name: 'filter: facilities (list and industry, upstream)',
    question: {
      blockA: {
        type: 'facilities',
        region: ME,
        facilityFilters: {
          industryCodes: ['562212'],
          pfasLists: [
            'http://w3id.org/fio/v1/pfas#OLEM-PFAS-IndustryCollection',
            'http://w3id.org/fio/v1/pfas#MN-PFAS-IndustryCollection',
          ],
        },
      },
      relationship: { type: 'upstream' },
      blockC: { type: 'streams' },
    },
  },
  {
    name: 'filter: waterBodies (ftype)',
    question: {
      blockA: {
        type: 'waterBodies',
        region: ME,
        waterBodyFilters: { ftypes: ['390'] },
      },
      relationship: { type: 'near', hops: 1 },
      blockC: { type: 'facilities' },
    },
  },
  {
    name: 'filter: wells (category)',
    question: {
      blockA: {
        type: 'wells',
        region: ME,
        wellFilters: {
          wellCategories: ['meUse||http://example.org/use/Domestic'],
        },
      },
      relationship: { type: 'near', hops: 1 },
      blockC: { type: 'facilities' },
    },
  },
  {
    name: 'filter: aquifers (type)',
    question: {
      blockA: { type: 'wells', region: ME },
      relationship: { type: 'near', hops: 1 },
      blockC: {
        type: 'aquifers',
        aquiferFilters: { aquiferTypes: ['bedrock'] },
      },
    },
  },
  {
    name: 'filter: streams (ftype)',
    question: {
      blockA: { type: 'samples', region: ME },
      relationship: { type: 'downstream' },
      blockC: { type: 'streams', streamFilters: { ftypes: ['460'] } },
    },
  },

  // Region scope.
  {
    name: 'no region either side',
    question: {
      blockA: { type: 'samples' },
      relationship: { type: 'downstream' },
      blockC: { type: 'facilities' },
    },
  },
  {
    name: 'county scope both sides',
    question: {
      blockA: {
        type: 'samples',
        region: { stateCode: '23', countyCodes: ['23019'] },
      },
      relationship: { type: 'near', hops: 1 },
      blockC: {
        type: 'facilities',
        region: { stateCode: '23', countyCodes: ['23005', '23019'] },
      },
    },
  },

  // Hop count changes the near clause.
  {
    name: 'near hops=0',
    question: {
      blockA: { type: 'samples', region: ME },
      relationship: { type: 'near', hops: 0 },
      blockC: { type: 'facilities' },
    },
  },
  {
    name: 'near hops=2',
    question: {
      blockA: { type: 'samples', region: ME },
      relationship: { type: 'near', hops: 2 },
      blockC: { type: 'facilities' },
    },
  },

  // Groundwater-connected, point types only. Each point type once on each
  // side, a filtered samples side (it fans out, so it is collapsed), and a
  // same-type pair (the only shape with the self filter).
  {
    name: 'wells groundwaterConnected samples [region on C]',
    question: {
      blockA: { type: 'wells' },
      relationship: { type: 'groundwaterConnected' },
      blockC: {
        type: 'samples',
        region: { stateCode: '23', countyCodes: ['23011'] },
        sampleFilters: {
          substances: ['http://w3id.org/DSSTox/v1/DTXSID8031865'],
          minConcentration: 100,
          includeNondetects: false,
        },
      },
    },
  },
  {
    name: 'facilities groundwaterConnected wells',
    question: {
      blockA: { type: 'facilities', region: ME },
      relationship: { type: 'groundwaterConnected' },
      blockC: { type: 'wells' },
    },
  },
  {
    name: 'samples groundwaterConnected facilities',
    question: {
      blockA: { type: 'samples', region: ME },
      relationship: { type: 'groundwaterConnected' },
      blockC: { type: 'facilities' },
    },
  },
  {
    name: 'wells groundwaterConnected wells',
    question: {
      blockA: { type: 'wells', region: ME },
      relationship: { type: 'groundwaterConnected' },
      blockC: { type: 'wells', region: { stateCode: '23', countyCodes: ['23011'] } },
    },
  },
  // A town region: Data Commons IRIs, the entity's own town link, and the town
  // side fenced in a sub-SELECT (engine/templates/fusedQueries.ts). Samples
  // take towns in Maine, so this covers the state rule too.
  {
    name: 'samples in a town downstream of facilities',
    question: {
      blockA: { type: 'samples', region: { stateCode: '23', countyCodes: ['23009'], townCodes: ['2300902865'] } },
      relationship: { type: 'downstream' },
      blockC: { type: 'facilities', region: { stateCode: '23', countyCodes: ['23009'] } },
    },
  },
  {
    name: 'wells in two towns near facilities',
    question: {
      blockA: { type: 'wells', region: { stateCode: '17', countyCodes: ['17031'], townCodes: ['1703124582', '1703153013'] } },
      relationship: { type: 'near', hops: 0 },
      blockC: { type: 'facilities', region: { stateCode: '17', countyCodes: ['17031'] } },
    },
  },
];
