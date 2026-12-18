# Findings and design responses

Each issue observed in the two iterations, the sessions it came from, and how
the design responded. The paper's Cross-Iteration Findings section refers to
this list. Findings from Iteration 1 shaped the functional application tested
in Iteration 2. Findings from
Iteration 2 were addressed after those sessions, and no evaluation has tested
those responses yet.

## Iteration 1: prototype

| # | Finding | Sessions | Task | Design response |
| --- | --- | --- | --- | --- |
| 1 | Did not at first see where the relationship was set | P002, P003, P004, P005 | T4.3 | The editor mirrors the question model: the relationship is its own part between the two blocks, chosen from a menu |
| 2 | Two region selectors; unclear which applied to which block | P001, P002, P004 | T4.1 | The question sentence names each block's region |
| 3 | *Feature* and *observation* unclear; asked for tooltips or a dictionary | P001, P005 | T4.2 | Glossary definitions on hover |
| 4 | Unsure what dot sizes and symbols meant | P001, P002, P005 | T3 | Layer panel with a legend per layer |
| 5 | Wanted other base maps (topographic, satellite, hillshade) | P004, P005 | T3 | Base map selector |
| 6 | Wanted an overview before starting | P003, P005 | T1 | Guided walkthrough |
| 7 | Wanted a preview of each prebuilt question | P004, P005 | T1 | Map thumbnail on each card |
| 8 | Wanted export as CSV and image | P001 | T3 | Image and CSV export |

## Iteration 2: functional application

| # | Finding | Sessions | Task | Design response |
| --- | --- | --- | --- | --- |
| 9 | Unsure prebuilt questions could be changed, and which block a change applied to | P008 | T1, T4.2 | **Start a new analysis** on the dashboard; an introduction band |
| 10 | A long run could not be stopped; the page had to be reloaded | P009, P011 | T4 | A running **Apply** can be cancelled |
| 11 | Statewide traces froze | P006, P011 | T4.3 | Refused queries are split and merged; both blocks are counted before the main query; a run that fails says so and suggests narrowing the question |
| 12 | A trace drew streams far outside the region | P010 | T4.3 | Stream layer bounded to the trace |
| 13 | Deeper industry levels not noticed | P006, P007, P009 | T4 | Industry tree opens with its top levels expanded |
| 14 | Legend hard to find | P011 | T3 | Layer and base map panels start open |
| 15 | County outlines drawn twice | P008 | T4.1 | One render path for outlines |
| 16 | Unsure what "about one mile" meant | P010 | T3 | Distances read *within at most k miles* |
| 17 | Industry tree allowed only one selection among related categories | P007 | T4 | Several categories can be selected; ticking a category selects every category under it |

Sessions are described in `participants.csv`. Task codes (T1 to T4.3) follow
the task script in the paper.
