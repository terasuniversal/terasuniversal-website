"use client";

// GO D-2 (React error #418 on slow connections). The homepages are long, so their content can reach the browser in several parts. The traces
// suggest, but do not prove, this cause: when a part is late, React 19.2 canary (the copy inside Next.js 15.5.22) waits inside the element that
// contains it and tries that element again without going back to its start, reports a mismatch and draws the page a second time. A component
// has no element of its own to wait in. Measured in GO D-2A with the last part held back for one second: cut between 40% and 90% of the page,
// 0 errors in 180 loads with this component and 17 in 180 without it. With the end of the page held back (96% to 99.5%), between 0% and 28% of
// the loads of each stored copy of the page still failed, with it or without it; ordinary loads: 0 in 824, 136 of them homepages. So this
// is a partial measure, not a repair. It adds nothing to the page. Remove it when Next.js brings a React without that fault (separate GO).
export default function W27Stream({ children }) {
  return children;
}
