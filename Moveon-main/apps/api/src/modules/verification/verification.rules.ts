/**
 * What each role needs before staff can review it.
 * These are DOCUMENT requirements for a review, not a legal determination: a verified badge means MoveOn staff
 * checked the uploaded documents. It does not replace the permits/licences the authorities issue.
 */
export const DOC_TYPES = ['ID', 'LICENCE', 'RC', 'INSURANCE', 'PERMIT'] as const;
export type DocType = (typeof DOC_TYPES)[number];

export type SubmittableRole = 'CARPOOL_PUBLISHER' | 'TAXI_DRIVER' | 'BIKE_PUBLISHER' | 'BUS_OPERATOR';
export type VehicleKind = 'PRIVATE' | 'COMMERCIAL' | 'NONE';

export const REQUIREMENTS: Record<SubmittableRole, { docs: DocType[]; vehicle: VehicleKind }> = {
  CARPOOL_PUBLISHER: { docs: ['ID', 'LICENCE', 'RC', 'INSURANCE'], vehicle: 'PRIVATE' },
  BIKE_PUBLISHER: { docs: ['ID', 'LICENCE', 'RC', 'INSURANCE'], vehicle: 'PRIVATE' },
  TAXI_DRIVER: { docs: ['ID', 'LICENCE', 'RC', 'INSURANCE', 'PERMIT'], vehicle: 'COMMERCIAL' },
  BUS_OPERATOR: { docs: ['ID', 'PERMIT'], vehicle: 'NONE' },
};

export const SUBMITTABLE_ROLES = Object.keys(REQUIREMENTS) as SubmittableRole[];

/** Documents that carry an expiry date the applicant must declare (staff confirm it on review). */
export const EXPIRING_DOCS: DocType[] = ['LICENCE', 'INSURANCE', 'PERMIT'];

/** Documents that belong to a vehicle (only for roles that publish with a vehicle). */
export const VEHICLE_TIED_DOCS: DocType[] = ['RC', 'INSURANCE', 'PERMIT'];

export const isVehicleTied = (role: SubmittableRole, d: DocType) =>
  REQUIREMENTS[role].vehicle !== 'NONE' && VEHICLE_TIED_DOCS.includes(d);

export const ALLOWED_CONTENT_TYPES = ['image/jpeg', 'image/png', 'application/pdf'];
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export const VERIFICATION_NOTICE =
  'Uploading documents does not make you verified. A role becomes active only after MoveOn staff review your documents. ' +
  'Verification is a document check and is not a legal approval of any permit or licence.';
