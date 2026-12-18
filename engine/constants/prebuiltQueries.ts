import type { AnalysisQuestion } from '../types/query';

export interface PrebuiltQuery {
  id: string;
  title: string;
  description: string;
  tags: string[];
  question: AnalysisQuestion;
}

// Order matters: Dashboard.tsx renders the first four on the landing page and
// the rest behind "Explore More", and the map tour opens the first one. The
// first two are Question 1 and Question 2 of the ESWC 2027 paper, word for
// word, so a reader of the paper finds them on the landing page. The four are
// deliberately four different question shapes (upstream, groundwater-connected,
// near and downstream, asking about facilities, wells and samples) rather than
// four variations on "samples near facilities", which is what a reader took to
// be the whole tool.
export const PREBUILT_QUERIES: PrebuiltQuery[] = [
  {
    // Paper, Question 1. "Detected" in the paper, so non-detects are left out
    // (measured: the same 908 facilities and 3 samples either way).
    id: 'facilities-upstream-pfos-gw-androscoggin',
    title: 'Facilities Upstream from PFOS Groundwater Contamination in Androscoggin County',
    description:
      'Given groundwater where PFOS was detected at 10 to 1000 ng/L in Androscoggin County, Maine, trace the river network back the other way: which facilities in the county sit upstream of those samples, and are therefore candidate sources.',
    tags: ['Facilities', 'Samples', 'Upstream', 'PFOS', 'Groundwater', 'Androscoggin'],
    question: {
      blockA: {
        type: 'facilities',
        region: { stateCode: '23', countyCodes: ['23001'], countyLabels: { '23001': 'Androscoggin County, Maine' } },
      },
      relationship: { type: 'upstream' },
      blockC: {
        type: 'samples',
        region: { stateCode: '23', countyCodes: ['23001'], countyLabels: { '23001': 'Androscoggin County, Maine' } },
        sampleFilters: {
          substances: ['http://w3id.org/DSSTox/v1/DTXSID3031864'],
          substanceLabels: { 'http://w3id.org/DSSTox/v1/DTXSID3031864': 'PFOS' },
          materialTypes: ['http://w3id.org/sawgraph/v1/me-egad#sampleMaterialType.GW'],
          materialTypeLabels: { 'http://w3id.org/sawgraph/v1/me-egad#sampleMaterialType.GW': 'Groundwater (GW)' },
          minConcentration: 10,
          maxConcentration: 1000,
          includeNondetects: false,
        },
      },
    },
  },
  {
    // Paper, Question 2. The wells carry the county because the paper asks for
    // wells in Cumberland County (measured: 725 wells, 48 samples either way).
    id: 'wells-groundwater-connected-pfhpa-cumberland',
    title: 'Wells Groundwater-Connected to PFHpA Groundwater Contamination in Cumberland County',
    description:
      'Find the wells in Cumberland County, Maine, that sit on the same aquifer as groundwater samples with PFHpA at 10 to 1000 ng/L, so they may draw on the same groundwater.',
    tags: ['Wells', 'Samples', 'Groundwater-connected', 'PFHpA', 'Groundwater', 'Cumberland'],
    question: {
      blockA: {
        type: 'wells',
        region: { stateCode: '23', countyCodes: ['23005'], countyLabels: { '23005': 'Cumberland County, Maine' } },
      },
      relationship: { type: 'groundwaterConnected' },
      blockC: {
        type: 'samples',
        region: { stateCode: '23', countyCodes: ['23005'], countyLabels: { '23005': 'Cumberland County, Maine' } },
        sampleFilters: {
          substances: ['http://w3id.org/DSSTox/v1/DTXSID1037303'],
          substanceLabels: { 'http://w3id.org/DSSTox/v1/DTXSID1037303': 'PFHpA' },
          materialTypes: ['http://w3id.org/sawgraph/v1/me-egad#sampleMaterialType.GW'],
          materialTypeLabels: { 'http://w3id.org/sawgraph/v1/me-egad#sampleMaterialType.GW': 'Groundwater (GW)' },
          minConcentration: 10,
          maxConcentration: 1000,
          includeNondetects: false,
        },
      },
    },
  },
  {
    id: 'samples-near-landfill-dod-penobscot-knox',
    title: 'Samples Near Landfills & DOD Sites in Penobscot and Knox County',
    description:
      'Identify PFAS sample points near Solid Waste Landfills (NAICS 562212) and National Security / DOD facilities (NAICS 928110) in Penobscot and Knox counties, Maine.',
    tags: ['Samples', 'Facilities', 'Near', 'Penobscot', 'Knox', 'Landfill', 'DOD'],
    question: {
      blockA: {
        type: 'samples',
        region: { stateCode: '23', countyCodes: ['23019', '23013'], countyLabels: { '23019': 'Penobscot County, Maine', '23013': 'Knox County, Maine' } },
      },
      relationship: { type: 'near', hops: 1 },
      blockC: {
        type: 'facilities',
        facilityFilters: {
          industryCodes: ['562212', '928110'],
          industryLabels: {
            '562212': 'Solid Waste Landfill',
            '928110': 'National Security',
          },
        },
      },
    },
  },
  {
    id: 'samples-downstream-waste-indiana',
    title: 'Samples Downstream of Waste Treatment Facilities in Indiana',
    description:
      'Trace downstream flow paths from Waste Treatment and Disposal facilities (NAICS 5622) in Indiana to find PFAS sample points in potentially affected areas.',
    tags: ['Samples', 'Facilities', 'Downstream', 'Indiana', 'Waste Treatment'],
    question: {
      blockA: {
        type: 'samples',
        region: { stateCode: '18' },
      },
      relationship: { type: 'downstream' },
      blockC: {
        type: 'facilities',
        facilityFilters: {
          industryCodes: ['5622'],
          industryLabels: { '5622': 'Waste Treatment and Disposal' },
        },
      },
    },
  },
  {
    id: 'facilities-upstream-streams-cook',
    title: 'Chemical & Plastics Manufacturers Upstream from Streams in Cook County, IL',
    description:
      'Which Chemical Manufacturing (NAICS 325) and Plastics and Rubber Products Manufacturing (NAICS 326) facilities in Cook County, Illinois sit upstream of a stream, within 50 km of flow, and which reaches they drain into.',
    tags: ['Facilities', 'Streams', 'Upstream', 'Illinois', 'Cook', 'NAICS 325', 'NAICS 326', '50 km'],
    question: {
      blockA: {
        type: 'facilities',
        region: { stateCode: '17', countyCodes: ['17031'], countyLabels: { '17031': 'Cook County, Illinois' } },
        facilityFilters: {
          industryCodes: ['325', '326'],
          industryLabels: {
            '325': 'Chemical Manufacturing',
            '326': 'Plastics and Rubber Products Manufacturing',
          },
        },
      },
      relationship: { type: 'upstream', maxDistanceKm: 50 },
      blockC: {
        type: 'streams',
      },
    },
  },
  {
    id: 'facilities-upstream-pfhpa-gw-cumberland',
    title: 'Facilities Upstream from PFHpA Groundwater Contamination in Cumberland County',
    description:
      'Given groundwater that tested positive for PFHpA (10-1000 ng/L) in Cumberland County, Maine, trace the river network back the other way: which facilities in the county sit upstream of that contamination, and are therefore candidate sources.',
    tags: ['Facilities', 'Samples', 'Upstream', 'PFHpA', 'Groundwater', 'Cumberland'],
    question: {
      blockA: {
        type: 'facilities',
        region: { stateCode: '23', countyCodes: ['23005'], countyLabels: { '23005': 'Cumberland County, Maine' } },
      },
      relationship: { type: 'upstream' },
      blockC: {
        type: 'samples',
        // Both blocks carry the county. The question this replaced scoped the
        // samples and left the facilities open; mirroring it moved the scope to
        // the facilities and left *samples* open, which asks the trace to reach
        // every PFHpA groundwater sample in the graph.
        region: { stateCode: '23', countyCodes: ['23005'], countyLabels: { '23005': 'Cumberland County, Maine' } },
        sampleFilters: {
          substances: ['http://w3id.org/DSSTox/v1/DTXSID1037303'],
          substanceLabels: { 'http://w3id.org/DSSTox/v1/DTXSID1037303': 'PFHpA' },
          materialTypes: ['http://w3id.org/sawgraph/v1/me-egad#sampleMaterialType.GW'],
          materialTypeLabels: { 'http://w3id.org/sawgraph/v1/me-egad#sampleMaterialType.GW': 'Groundwater (GW)' },
          minConcentration: 10,
          maxConcentration: 1000,
        },
      },
    },
  },
  {
    // The notebook question of #121 (UC1_CQ3b,5), with Groundwater material in
    // place of the notebook's PWSW point type (plan decision 6). The wells have
    // no region: Maine aquifers lie only in Maine, so the link cannot reach
    // other wells, and a state region would add a region join for nothing.
    id: 'wells-groundwater-connected-pfoa-kennebec',
    title: 'Wells Groundwater-Connected to PFOA Groundwater Contamination in Kennebec County',
    description:
      'Find the wells that sit on the same aquifer as groundwater samples with PFOA over 100 ng/L in Kennebec County, Maine.',
    tags: ['Wells', 'Samples', 'Groundwater-connected', 'PFOA', 'Groundwater', 'Kennebec'],
    question: {
      blockA: { type: 'wells' },
      relationship: { type: 'groundwaterConnected' },
      blockC: {
        type: 'samples',
        region: { stateCode: '23', countyCodes: ['23011'], countyLabels: { '23011': 'Kennebec County, Maine' } },
        sampleFilters: {
          substances: ['http://w3id.org/DSSTox/v1/DTXSID8031865'],
          substanceLabels: { 'http://w3id.org/DSSTox/v1/DTXSID8031865': 'PFOA' },
          materialTypes: ['http://w3id.org/sawgraph/v1/me-egad#sampleMaterialType.GW'],
          materialTypeLabels: { 'http://w3id.org/sawgraph/v1/me-egad#sampleMaterialType.GW': 'Groundwater (GW)' },
          minConcentration: 100,
          // Non-detects pass any concentration filter unless left out.
          includeNondetects: false,
        },
      },
    },
  },
  {
    id: 'samples-near-agchem-maine',
    title: 'Samples Near Agricultural Chemical Facilities in Maine',
    description:
      'Find PFAS sample points located near pesticide, fertilizer, and agricultural chemical manufacturing facilities (NAICS 3253) across the state of Maine.',
    tags: ['Samples', 'Facilities', 'Near', 'Maine', 'NAICS 3253'],
    question: {
      blockA: {
        type: 'samples',
        region: { stateCode: '23' },
      },
      relationship: { type: 'near', hops: 1 },
      blockC: {
        type: 'facilities',
        facilityFilters: {
          industryCodes: ['3253'],
          industryLabels: { '3253': 'Pesticide, Fertilizer, and Other Agricultural Chemical Manufacturing' },
        },
      },
    },
  },
  {
    id: 'waterbodies-near-landfill-dod-penobscot-knox',
    title: 'Surface Water Bodies Near Landfills & DOD Sites in Penobscot and Knox County',
    description:
      'Locate surface water bodies (lakes, ponds, reservoirs) near Solid Waste Landfills (NAICS 562212) and National Security / DOD facilities (NAICS 928110) in Penobscot and Knox counties, Maine.',
    tags: ['Surface Water Bodies', 'Facilities', 'Near', 'Penobscot', 'Knox', 'Landfill'],
    question: {
      blockA: {
        type: 'waterBodies',
        region: { stateCode: '23', countyCodes: ['23019', '23013'], countyLabels: { '23019': 'Penobscot County, Maine', '23013': 'Knox County, Maine' } },
      },
      relationship: { type: 'near', hops: 1 },
      blockC: {
        type: 'facilities',
        facilityFilters: {
          industryCodes: ['562212', '928110'],
          industryLabels: {
            '562212': 'Solid Waste Landfill',
            '928110': 'National Security',
          },
        },
      },
    },
  },
  {
    id: 'wells-near-landfill-dod-maine',
    title: 'Maine Private Wells Near Landfills & DoD Sites',
    description:
      'Locate Maine private wells (MGS) within proximity of Solid Waste Landfills (NAICS 562212) and National Security / DoD facilities (NAICS 928110) statewide. These are the two facility classes most often implicated in Maine PFAS investigations.',
    tags: ['Wells', 'Facilities', 'Near', 'Maine', 'Landfill', 'DoD'],
    question: {
      blockA: {
        type: 'wells',
        region: { stateCode: '23' },
      },
      relationship: { type: 'near', hops: 1 },
      blockC: {
        type: 'facilities',
        facilityFilters: {
          industryCodes: ['562212', '928110'],
          industryLabels: {
            '562212': 'Solid Waste Landfill',
            '928110': 'National Security',
          },
        },
      },
    },
  },
  {
    id: 'wells-near-wwtp-maine',
    title: 'Maine Private Wells Near Wastewater Treatment Facilities',
    description:
      'Identify Maine private wells (MGS) near sewage treatment facilities (NAICS 221320). Biosolid land-application from these POTWs is the dominant PFAS exposure pathway driving Maine well-sampling priorities.',
    tags: ['Wells', 'Facilities', 'Near', 'Maine', 'Wastewater', 'Biosolids'],
    question: {
      blockA: {
        type: 'wells',
        region: { stateCode: '23' },
      },
      relationship: { type: 'near', hops: 1 },
      blockC: {
        type: 'facilities',
        facilityFilters: {
          industryCodes: ['221320'],
          industryLabels: { '221320': 'Sewage Treatment Facilities' },
        },
      },
    },
  },
];
