type Point = [number, number];

// OSRM samples bends much more densely than straight roads. Progress must be
// based on distance rather than the index of a point in the route geometry.
export function measureRoute(coords: Point[], distanceKm: number) {
  const cumulative = [0];
  const scale = Math.cos((coords[0]?.[1] ?? 0) * Math.PI / 180);
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1]!, b = coords[i]!;
    cumulative.push(cumulative[i - 1]! + Math.hypot((b[0] - a[0]) * scale, b[1] - a[1]));
  }
  const total = cumulative.at(-1) || 1;
  const km = cumulative.map((d) => d * distanceKm / total);
  function locate(point: Point) {
    let offset = Infinity, along = 0;
    for (let i = 1; i < coords.length; i++) {
      const a = coords[i - 1]!, b = coords[i]!;
      const x = (point[0] - a[0]) * scale, y = point[1] - a[1];
      const dx = (b[0] - a[0]) * scale, dy = b[1] - a[1];
      const t = Math.max(0, Math.min(1, (x * dx + y * dy) / (dx * dx + dy * dy || 1)));
      const lateral = Math.hypot(x - t * dx, y - t * dy) * 111.32;
      if (lateral < offset) {
        offset = lateral;
        along = km[i - 1]! + t * (km[i]! - km[i - 1]!);
      }
    }
    return { offset, along };
  }
  function at(distance: number): Point | null {
    const i = km.findIndex((d) => d >= distance);
    if (i <= 0) return (i === 0 ? coords[0] : coords.at(-1)) ?? null;
    const a = coords[i - 1]!, b = coords[i]!;
    const t = (distance - km[i - 1]!) / (km[i]! - km[i - 1]! || 1);
    return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  }
  return { locate, at };
}
