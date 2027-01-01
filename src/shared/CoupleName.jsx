import { coupleName, coupleParts } from "../lib/coupleName.js";

// The couple's names as a heading: a line may break between the two names, but
// only inside one when that name alone is wider than the page.
export default function CoupleName({ wedding, fallback = "" }) {
  if (!coupleName(wedding)) return fallback;
  const [first, second] = coupleParts(wedding);
  const whole = { display: "inline-block" };
  return <><span style={whole}>{first}</span>{" "}<span style={whole}>&amp; {second}</span></>;
}
