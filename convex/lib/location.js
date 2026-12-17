import { haversineDistanceMeters } from "./cityIssueAnalytics";
const EARTH_RADIUS_KM = 6371;
const CLOSE_PROXIMITY_METERS = 35;
function parseCoordinateValue(value) {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    return Object.is(value, -0) ? 0 : value;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) return null;
    return Object.is(parsed, -0) ? 0 : parsed;
  }
  return null;
}
function parseCoordinates(latitude, longitude) {
  const lat = parseCoordinateValue(latitude);
  const lng = parseCoordinateValue(longitude);
  if (lat === null || lng === null) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { latitude: lat, longitude: lng };
}
function isValidCoordinates(coords) {
  if (!coords) return false;
  return parseCoordinates(coords.latitude, coords.longitude) !== null;
}
function areCoordinatesEqual(a, b, epsilon = 1e-6) {
  if (!a || !b) return false;
  return Math.abs(a.latitude - b.latitude) <= epsilon && Math.abs(a.longitude - b.longitude) <= epsilon;
}
function calculateStraightLineDistanceMeters(origin, destination) {
  if (!origin || !destination) return null;
  const validOrigin = parseCoordinates(origin.latitude, origin.longitude);
  const validDestination = parseCoordinates(destination.latitude, destination.longitude);
  if (!validOrigin || !validDestination) return null;
  if (validOrigin.latitude === validDestination.latitude && validOrigin.longitude === validDestination.longitude) {
    return 0;
  }
  const rawMeters = Number(
    haversineDistanceMeters(
      validOrigin.latitude,
      validOrigin.longitude,
      validDestination.latitude,
      validDestination.longitude
    )
  );
  if (!Number.isFinite(rawMeters) || rawMeters < 0) return null;
  return rawMeters;
}
function formatDistance(distanceMeters) {
  if (typeof distanceMeters !== "number" || !Number.isFinite(distanceMeters) || distanceMeters < 0) {
    return null;
  }
  if (distanceMeters < 1e3) {
    const roundedMeters = Math.round(distanceMeters);
    if (roundedMeters < 1e3) {
      return `${roundedMeters} m`;
    }
  }
  const kilometers = distanceMeters / 1e3;
  return `${kilometers.toFixed(1)} km`;
}
function getInitialMapRegion(destination, origin) {
  if (!destination) return null;
  if (!origin) {
    return {
      latitude: destination.latitude,
      longitude: destination.longitude,
      latitudeDelta: 8e-3,
      longitudeDelta: 8e-3
    };
  }
  const midLat = (destination.latitude + origin.latitude) / 2;
  const midLng = (destination.longitude + origin.longitude) / 2;
  const latSpan = Math.abs(destination.latitude - origin.latitude);
  const lngSpan = Math.abs(destination.longitude - origin.longitude);
  return {
    latitude: midLat,
    longitude: midLng,
    latitudeDelta: Math.max(4e-3, latSpan * 1.6),
    longitudeDelta: Math.max(4e-3, lngSpan * 1.6)
  };
}
function formatIssueAddress({
  address,
  city,
  state,
  postal,
  fallbackLocation
}) {
  const cleanSegments = [address, city, state, postal].map((part) => typeof part === "string" ? part.trim() : "").filter(
    (part) => part.length > 0 && part.toLowerCase() !== "undefined" && part.toLowerCase() !== "null"
  );
  if (cleanSegments.length > 0) {
    return cleanSegments.join(", ");
  }
  if (typeof fallbackLocation === "string") {
    const cleanedFallback = fallbackLocation.split(",").map((segment) => segment.trim()).filter(
      (segment) => segment.length > 0 && segment.toLowerCase() !== "undefined" && segment.toLowerCase() !== "null"
    ).join(", ");
    if (cleanedFallback.length > 0) {
      return cleanedFallback;
    }
  }
  return "Address not specified";
}
export {
  CLOSE_PROXIMITY_METERS,
  EARTH_RADIUS_KM,
  areCoordinatesEqual,
  calculateStraightLineDistanceMeters,
  formatDistance,
  formatIssueAddress,
  getInitialMapRegion,
  isValidCoordinates,
  parseCoordinateValue,
  parseCoordinates
};
