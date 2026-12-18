// An option is unavailable when its counts have loaded and it has none in the
// block's region (nationwide with no region): it stays listed but disabled, so
// the menu shows what the graphs do not cover. Unknown counts (loading, or the
// query failed) leave it enabled, and so does a pick already made, so it can be
// unticked after the region changes.
export function isUnavailable(countsLoaded: boolean, count: number | undefined, selected: boolean): boolean {
  return countsLoaded && !count && !selected;
}
