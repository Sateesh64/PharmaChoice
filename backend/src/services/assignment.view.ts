import type { Assignment } from '../repositories/assignment.repository.js';
import { carryingStatuses, statusLabels, type RequestStatus } from '../types/request.js';

/** What the rider presses next. */
const nextSteps: Partial<Record<RequestStatus, string>> = {
  rider_assigned: 'start',
  rider_to_pharmacy: 'arrive',
  rider_at_pharmacy: 'scan',
  collected: 'depart',
  rider_to_customer: 'deliver',
  out_for_delivery: 'deliver',
  delivery_failed: 'return',
};
const nextStepOf = ({ status, orderStatus, handedOverAt }: Assignment) => {
  if (status !== 'accepted') return undefined;
  if (orderStatus === 'qr_verified') return handedOverAt ? 'collect' : 'wait_for_handover';
  return nextSteps[orderStatus];
};

/** The riders' words, where the customer's would read wrongly. */
const riderLabels: Partial<Record<RequestStatus, string>> = {
  rider_assigned: 'Assigned to you',
  rider_to_pharmacy: 'On the way to the pharmacy',
  rider_at_pharmacy: 'At the pharmacy',
  qr_verified: 'Code checked',
  collected: 'Collected',
  rider_to_customer: 'On the way to the customer',
  out_for_delivery: 'Close to the customer',
  delivery_failed: 'Take it back to the pharmacy',
};

/**
 * What a rider may see. Never the medicines or a prescription. Before collection only the area of the customer, and the
 * address, name and phone number only while the package is with the rider.
 */
export function assignmentView(assignment: Assignment) {
  const isMine = assignment.status === 'accepted';
  const isCarrying = isMine && carryingStatuses.includes(assignment.orderStatus);
  const nextStep = nextStepOf(assignment);
  return {
    id: assignment.publicId,
    requestNumber: assignment.requestNumber,
    // Needed to complain about an order. Riders who only got an offer cannot do that.
    ...(['accepted', 'completed', 'released'].includes(assignment.status) ? { requestId: assignment.requestPublicId } : {}),
    status: assignment.status,
    ...(isMine
      ? { orderStatus: assignment.orderStatus, orderStatusLabel: riderLabels[assignment.orderStatus] ?? statusLabels[assignment.orderStatus] }
      : {}),
    ...(nextStep ? { nextStep } : {}),
    pharmacy: {
      name: assignment.pharmacyName,
      address: assignment.pharmacyAddress,
      latitude: assignment.pharmacyLatitude,
      longitude: assignment.pharmacyLongitude,
      ...(isMine ? { phone: assignment.pharmacyPhone } : {}),
    },
    ...(assignment.distanceMeters === null ? {} : { distanceMeters: assignment.distanceMeters }),
    dropArea: `${assignment.dropDistrict} ${assignment.dropAddress.slice(-6)}`,
    tripMeters: assignment.tripMeters,
    ...(isCarrying
      ? {
          dropoff: {
            address: assignment.dropAddress,
            latitude: assignment.dropLatitude,
            longitude: assignment.dropLongitude,
            contactName: assignment.contactName,
            contactPhone: assignment.contactPhone,
          },
        }
      : {}),
    earning: assignment.earning,
    isPacked: assignment.preparationStatus === 'ready',
    ...(assignment.status === 'offered' ? { expiresAt: assignment.expiresAt.toISOString() } : {}),
    ...(assignment.collectedAt ? { collectedAt: assignment.collectedAt.toISOString() } : {}),
    ...(assignment.endedAt ? { endedAt: assignment.endedAt.toISOString() } : {}),
    // Why it ended. The note of an administrator who chose this rider is for administrators only.
    ...(assignment.reason && !isMine && assignment.status !== 'completed' ? { reason: assignment.reason } : {}),
    createdAt: assignment.createdAt.toISOString(),
  };
}

/** For administrators, who may see both sides. */
export const adminAssignmentView = (assignment: Assignment) => ({
  id: assignment.publicId,
  requestId: assignment.requestPublicId,
  requestNumber: assignment.requestNumber,
  status: assignment.status,
  orderStatus: assignment.orderStatus,
  orderStatusLabel: statusLabels[assignment.orderStatus],
  strategy: assignment.strategy,
  riderId: assignment.riderPublicId,
  riderName: assignment.riderName,
  ...(assignment.riderPhone ? { riderPhone: assignment.riderPhone } : {}),
  pharmacyName: assignment.pharmacyName,
  pharmacyPhone: assignment.pharmacyPhone,
  dropArea: `${assignment.dropDistrict} ${assignment.dropAddress.slice(-6)}`,
  tripMeters: assignment.tripMeters,
  earning: assignment.earning,
  isHandedOver: assignment.handedOverAt !== null,
  createdAt: assignment.createdAt.toISOString(),
  ...(assignment.endedAt ? { endedAt: assignment.endedAt.toISOString() } : {}),
  ...(assignment.reason ? { reason: assignment.reason } : {}),
});
