export const bookingStages = [
  { status: 'confirmed', label: 'Réservation confirmée' },
  { status: 'vehicle_received', label: 'Véhicule réceptionné' },
  { status: 'in_progress', label: 'Prestation en cours' },
  { status: 'quality_check', label: 'Contrôle qualité' },
  { status: 'completed', label: 'Prestation terminée' },
  { status: 'ready_for_pickup', label: 'Véhicule prêt à récupérer' },
  { status: 'vehicle_returned', label: 'Véhicule restitué' },
];

export function nextBookingStage(status) {
  const index = bookingStages.findIndex((stage) => stage.status === status);
  return index < 0 ? undefined : bookingStages[index + 1];
}
