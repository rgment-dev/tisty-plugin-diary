/** How many come at once: more would leave the ones the person goes to behind the rest. */
const AT_ONCE = 4;

/** How far a photo is from what is on the screen, or 0 when it is there. */
const farOf = (photo: HTMLElement): number => {
  const { top, right, bottom, left } = photo.getBoundingClientRect();
  // A wide table scrolls on its own, and the browser brings no photo from the part of it that is out of sight.
  const table = photo.closest(".table")?.getBoundingClientRect();
  const aside = table ? Math.max(left - table.right, table.left - right) : 0;
  return Math.max(top - innerHeight, -bottom, aside, 0);
};

/**
 * Brings the photos that are not in sight yet, the nearest first and a few at a time, so going down the page finds them
 * there. In the frame of a plugin the browser brings one only once it is seen. What is on the screen always goes before.
 */
export function photosAhead(line: HTMLElement): () => void {
  let coming: HTMLImageElement[] = [];
  let asked = 0;
  const bring = () => {
    asked = 0;
    coming = coming.filter((one) => one.isConnected && !one.complete);
    const missing = [...line.querySelectorAll("img")]
      // One in a day being corrected has no place on the page, and would never be in.
      .filter((one) => !one.complete && !coming.includes(one) && one.getClientRects().length > 0)
      .map((photo) => ({ photo, far: farOf(photo) }))
      .sort((one, other) => one.far - other.far);
    if (missing[0]?.far === 0) return;
    for (const { photo } of missing.slice(0, AT_ONCE - coming.length)) {
      photo.loading = "eager";
      coming.push(photo);
    }
  };
  // A page out of sight draws no frame, so it asks for nothing until it is seen again.
  const soon = () => {
    asked ||= requestAnimationFrame(bring);
  };
  // Neither goes up from the photo, but both are seen on the way down to it.
  for (const kind of ["load", "error"]) line.addEventListener(kind, soon, { capture: true });
  return soon;
}
