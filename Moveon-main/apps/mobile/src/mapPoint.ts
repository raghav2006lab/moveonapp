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
