import { haversineDistanceMeters } from "./cityIssueAnalytics";

export const SITE_VISIT_CONFIG = {
  CHECK_IN_RADIUS_METRES: 100,
  CHECK_OUT_RADIUS_METRES: 100,
  MAX_GPS_ACCURACY_METRES: 50,
  LOCATION_TIMEOUT_MS: 15000,
  MAX_LOCATION_AGE_MS: 30000,
};

/**
 * Centralized enforcement and anti-abuse flags for gradual rollout (V1.1).
 * Keep ENFORCE_CHECKIN_FOR_WORK and ENFORCE_CHECKOUT_FOR_SUBMISSION disabled until
 * mandatory enforcement is explicitly enabled in a future version.
 */
export const SITE_VISIT_POLICY = {
  ENFORCE_CHECKIN_FOR_WORK: false,
  ENFORCE_CHECKOUT_FOR_SUBMISSION: false,
  VISIT_ACTION_COOLDOWN_MS: 4000,
  MIN_EXCEPTION_REASON_LENGTH: 3,
  MAX_EXCEPTION_TEXT_LENGTH: 500,
  MIN_CANCELLATION_REASON_LENGTH: 5,
  MAX_FUTURE_TIMESTAMP_DRIFT_MS: 5000,
};

export const SITE_VISIT_ELIGIBLE_STATUSES = [
  "assigned",
  "in_progress",
  "rework_required",
  "rework_requested",
  "reopened",
];

export const SITE_VISIT_EXCEPTION_REASONS = [
  "GPS signal unavailable",
  "Incorrect reported issue location",
  "Restricted site access",
  "Issue spans a large geographical area",
  "Working at nearby authorized location",
];

/**
 * Parses a numeric or numeric-string coordinate value safely while treating
 * explicit 0 / "0" as valid and rejecting empty strings, booleans, nullish, and non-finite inputs.
 */
export function parseCoordinateValue(value) {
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

export function parseCoordinates(latitude, longitude) {
  const lat = parseCoordinateValue(latitude);
  const lng = parseCoordinateValue(longitude);

  if (lat === null || lng === null) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;

  return { latitude: lat, longitude: lng };
}

export function isValidCoordinates(coords) {
  if (!coords) return false;
  return parseCoordinates(coords.latitude, coords.longitude) !== null;
}

export function calculateStraightLineDistanceMeters(origin, destination) {
  if (!origin || !destination) return null;

  const validOrigin = parseCoordinates(origin.latitude, origin.longitude);
  const validDestination = parseCoordinates(
    destination.latitude,
    destination.longitude,
  );

  if (!validOrigin || !validDestination) return null;

  if (
    validOrigin.latitude === validDestination.latitude &&
    validOrigin.longitude === validDestination.longitude
  ) {
    return 0;
  }

  const rawMeters = Number(
    haversineDistanceMeters(
      validOrigin.latitude,
      validOrigin.longitude,
      validDestination.latitude,
      validDestination.longitude,
    ),
  );

  if (!Number.isFinite(rawMeters) || rawMeters < 0) return null;
  return rawMeters;
}

export function formatDistance(distanceMeters) {
  if (
    typeof distanceMeters !== "number" ||
    !Number.isFinite(distanceMeters) ||
    distanceMeters < 0
  ) {
    return null;
  }

  if (distanceMeters < 1000) {
    const roundedMeters = Math.round(distanceMeters);
    if (roundedMeters < 1000) {
      return `${roundedMeters} m`;
    }
  }

  const kilometers = distanceMeters / 1000;
  return `${kilometers.toFixed(1)} km`;
}

export function isIssueEligibleForSiteVisit(status) {
  if (!status || typeof status !== "string") return false;
  const normalized = status.trim().toLowerCase();
  return SITE_VISIT_ELIGIBLE_STATUSES.includes(normalized);
}

export function roundDistanceMeters(distanceMeters) {
  if (
    typeof distanceMeters !== "number" ||
    !Number.isFinite(distanceMeters) ||
    distanceMeters < 0
  ) {
    return -1;
  }
  return Math.round(distanceMeters * 100) / 100;
}

export function validateGpsReading(
  input,
  serverNow = Date.now(),
  maxAccuracyMetres = SITE_VISIT_CONFIG.MAX_GPS_ACCURACY_METRES,
  maxAgeMs = SITE_VISIT_CONFIG.MAX_LOCATION_AGE_MS,
) {
  const coords = {
    latitude: input?.latitude,
    longitude: input?.longitude,
  };

  if (!isValidCoordinates(coords)) {
    return {
      valid: false,
      code: "INVALID_COORDINATES",
      message: "GPS coordinates are invalid or outside geographical limits.",
    };
  }

  if (
    typeof input.accuracy !== "number" ||
    !Number.isFinite(input.accuracy) ||
    input.accuracy < 0
  ) {
    return {
      valid: false,
      code: "INVALID_ACCURACY",
      message:
        "GPS accuracy reading is invalid. Please refresh your location and try again.",
    };
  }

  if (input.accuracy > maxAccuracyMetres) {
    return {
      valid: false,
      code: "WEAK_GPS_ACCURACY",
      message: `GPS accuracy (±${Math.round(input.accuracy)} m) exceeds the ${maxAccuracyMetres} m limit. Move to a clearer area and retry.`,
    };
  }

  if (input.sampledAt !== undefined) {
    if (
      typeof input.sampledAt !== "number" ||
      !Number.isFinite(input.sampledAt)
    ) {
      return {
        valid: false,
        code: "INVALID_TIMESTAMP",
        message:
          "Location reading timestamp is invalid. Please refresh your GPS location.",
      };
    }

    if (
      input.sampledAt >
      serverNow + SITE_VISIT_POLICY.MAX_FUTURE_TIMESTAMP_DRIFT_MS
    ) {
      return {
        valid: false,
        code: "INVALID_TIMESTAMP",
        message:
          "Device clock is ahead of server time. Refresh your GPS location and try again.",
      };
    }

    if (serverNow - input.sampledAt > maxAgeMs) {
      return {
        valid: false,
        code: "STALE_LOCATION",
        message:
          "Location reading is too old. Please refresh your GPS location before continuing.",
      };
    }
  }

  return {
    valid: true,
    coordinates: parseCoordinates(coords.latitude, coords.longitude),
    accuracy: Math.round(input.accuracy * 100) / 100,
  };
}

export function formatVisitDuration(durationMs) {
  if (
    typeof durationMs !== "number" ||
    !Number.isFinite(durationMs) ||
    durationMs < 0
  ) {
    return "—";
  }
  if (durationMs === 0) return "0m";
  if (durationMs < 60000) return "< 1m";

  const totalMinutes = Math.floor(durationMs / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}
