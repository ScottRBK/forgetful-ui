# Graph URL parameters

The graph is one route (`#/graph`) whose query string is the whole surface
state. Parameters not listed here (types, hide, hideEdges, budget, cross,
page, sort, filters) are view/filter state carried by the route object in
`src/router.ts`; this page covers only the surface grammar.

| Parameter | Values | Meaning |
|---|---|---|
| `browser` | collection name | Opens that collection's browser in the left surface. Absent = no browser. |
| `browserId` | numeric id (or typed `type_id`) | Opens that record's detail in front of the browser. Closing a detail removes it. Typed ids name their type; a mismatch is reported, never reinterpreted. |
| `board` | plan id | The task board for that plan is open on the canvas. Absent = closed. |
| `inview` | `1` / `0` | In-this-view panel open/closed. Absent = the persisted default (open). |
| `stream` | `1` / `0` | Activity stream panel open/closed. Absent = the persisted default (closed). |
| `node` + `depth` | typed node id + 1..3 | Focussed neighbourhood (explicit via Focus neighbourhood; Return to graph clears it). |
| `planView` | `board` / `deps` | Which surface the open task board shows. |

Every surface change pushes a history entry, so Back steps detail →
browser → overview and Forward retraces, restoring board, in-view and
stream state along the way. A deep link with only `browserId` resolves by
inference only when exactly one record in the current view carries that id;
otherwise the detail surface says so and names the collections it could
belong to. Sessions resolve only under `browser=sessions`.
