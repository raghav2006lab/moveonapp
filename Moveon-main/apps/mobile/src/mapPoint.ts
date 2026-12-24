// Mapbox static styles use a 512-pixel world at zoom zero.
export function offsetPin(lat: number, lng: number, zoom: number, x: number, y: number) {
  const scale = (2 * Math.PI) / 2 ** zoom;
  return {
    lat: Math.max(
      -85,
      Math.min(
        85,
        (Math.atan(Math.sinh(Math.asinh(Math.tan((lat * Math.PI) / 180)) - y * scale)) * 180) / Math.PI,
      ),
    ),
    lng: ((lng + (x * 360) / 2 ** zoom + 540) % 360) - 180,
  };
}

/** Touch events supply locationX/Y. Browser pointer events use offsetX/Y. */
export function pinForTap(
  point: { lat: number; lng: number },
  zoom: number,
  width: number,
  event: { locationX?: number; locationY?: number; offsetX?: number; offsetY?: number },
) {
  const x = event.locationX ?? event.offsetX,
    y = event.locationY ?? event.offsetY;
  if (
    x === undefined ||
    y === undefined ||
    ![x, y, width, zoom, point.lat, point.lng].every(Number.isFinite) ||
    width <= 1 ||
    x < 0 ||
    x > width ||
    y < 0 ||
    y > width ||
    zoom < 3 ||
    zoom > 18
  )
    return null;
  return offsetPin(point.lat, point.lng, zoom, x / width - 0.5, y / width - 0.5);
}
