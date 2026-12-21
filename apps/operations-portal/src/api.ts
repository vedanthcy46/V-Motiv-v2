import type { User } from 'firebase/auth';
import type { MasterItem } from './vehicleCatalog';
import type {
  AcquisitionCase,
  AcquisitionOfferItem,
  Branch,
  DashboardMetrics,
  InspectionRequest,
  InspectorEmployee,
  RentalBookingItem,
  RentalFleetItem,
  RentalOperationsSummary,
  RentalPaymentDashboard,
  RentalPaymentSummary,
  RentalPaymentSchedule,
  RentalPaymentTransaction,
  SellerLeadValuation,
  ServiceJobItem,
  ServiceQueueResponse,
  TestDrive,
  OpeningStockBulkResult,
  VehicleStockUnit,
} from './types';
import type { OpeningStockRow } from './openingStockCsv';

import { ApiError, createApiClient, resolveApiBase, type ApiClient } from '@vmotiv/ui';

export { ApiError };

const base = resolveApiBase(import.meta.env.VITE_API_BASE);
const clients = new WeakMap<User, ApiClient>();

/** One shared client per signed-in user: request de-duplication, token refresh, retry, extension-safe fetch and the global progress bar. */
function call<T>(user: User, path: string, init: RequestInit = {}): Promise<T> {
  let client = clients.get(user);
  if (!client) {
    client = createApiClient({ base, preferMessage: true, getToken: force => user.getIdToken(force) });
    clients.set(user, client);
  }
  return client.request<T>(path, init as never);
}

/** The shared in-app inbox (the same one every other portal and the mobile app read). */
export const operationsNotifications = (user: User) => ({
  list: () => call<{ items: any[]; unreadCount: number }>(user, '/notifications?limit=20'),
  markRead: (id: string) => call<unknown>(user, `/notifications/${id}/read`, { method: 'PATCH' }),
  markAllRead: () => call<unknown>(user, '/notifications/read-all', { method: 'POST' }),
});

export const api = {
  // --- Dashboard ---
  dashboard: (u: User) => call<DashboardMetrics>(u, '/operations/dashboard'),

  // --- Inspection Dispatch ---
  inspectionRequests: (u: User) => call<InspectionRequest[]>(u, '/operations/inspection-requests'),
  inspectors: (u: User, branchId?: string) =>
    call<InspectorEmployee[]>(u, `/operations/inspectors${branchId ? `?branchId=${encodeURIComponent(branchId)}` : ''}`),
  assignInspection: (
    u: User,
    requestId: string,
    body: { inspectorId: string; scheduledAt?: string; locationType: 'HUB' | 'HOME'; address?: string; instructions?: string }
  ) => call<unknown>(u, `/operations/inspection-requests/${requestId}/assign`, { method: 'POST', body: JSON.stringify(body) }),
  rescheduleInspection: (
    u: User,
    requestId: string,
    body: { scheduledAt: string; locationType: 'HUB' | 'HOME'; address?: string; instructions?: string; reason: string }
  ) => call<unknown>(u, `/operations/inspection-requests/${requestId}/reschedule`, { method: 'POST', body: JSON.stringify(body) }),
  cancelInspection: (u: User, requestId: string, reason: string) =>
    call<unknown>(u, `/operations/inspection-requests/${requestId}/cancel`, { method: 'POST', body: JSON.stringify({ reason }) }),

  // --- Valuations & Offers (Separation of duties: PRICING_APPROVER verifies) ---
  valuations: (u: User, leadId: string) => call<SellerLeadValuation[]>(u, `/sales/seller-leads/${leadId}/valuations`),
  createValuation: (
    u: User,
    leadId: string,
    body: {
      inspectionReportId: string;
      expectedResalePaise: string | number;
      refurbishmentPaise?: string | number;
      otherCostsPaise?: string | number;
      requiredMarginPaise?: string | number;
      recommendedPurchasePaise: string | number;
      notes?: string;
    }
  ) => call<SellerLeadValuation>(u, `/sales/seller-leads/${leadId}/valuations`, { method: 'POST', body: JSON.stringify(body) }),
  decideValuation: (
    u: User,
    leadId: string,
    valuationId: string,
    body: { version: number; decision: 'APPROVE' | 'REJECT'; reason?: string }
  ) => call<SellerLeadValuation>(u, `/sales/seller-leads/${leadId}/valuations/${valuationId}/decision`, { method: 'POST', body: JSON.stringify(body) }),
  acquisitionOffers: (u: User, leadId: string) => call<AcquisitionOfferItem[]>(u, `/sales/seller-leads/${leadId}/offers`),
  proposeOffer: (
    u: User,
    leadId: string,
    body: { valuationId: string; offerAmountPaise: string | number; validUntil: string; terms?: string }
  ) => call<AcquisitionOfferItem>(u, `/sales/seller-leads/${leadId}/offers`, { method: 'POST', body: JSON.stringify(body) }),

  // --- Acquisitions & Documents ---
  acquisitions: (u: User) => call<AcquisitionCase[]>(u, '/operations/acquisitions'),
  updateDocument: (
    u: User,
    caseId: string,
    body: {
      documentType: string;
      status: string;
      notes?: string;
      expectedVersion?: number;
    }
  ) => call<unknown>(u, `/operations/acquisitions/${caseId}/documents`, { method: 'POST', body: JSON.stringify(body) }),

  // --- Settlement (Finance Role) ---
  updateSettlement: (
    u: User,
    caseId: string,
    body: {
      status: string;
      transactionReference?: string;
      notes?: string;
      expectedVersion?: number;
    }
  ) => call<unknown>(u, `/finance/acquisitions/${caseId}/settlement`, { method: 'POST', body: JSON.stringify(body) }),

  // --- Vehicle Handover & Custody ---
  recordHandover: (
    u: User,
    caseId: string,
    body: {
      branchId?: string;
      status: 'SCHEDULED' | 'RECEIVED' | 'DISPUTED' | 'REJECTED';
      location: string;
      observedAt: string;
      registrationNumber?: string;
      odometerKm?: number;
      mainKeysReceived?: number;
      spareKeysReceived?: number;
      documentsReceived?: boolean;
      accessoriesNotes?: string;
      conditionNotes?: string;
      exceptionNotes?: string;
      expectedVersion?: number;
    }
  ) => call<unknown>(u, `/operations/acquisitions/${caseId}/handover`, { method: 'POST', body: JSON.stringify(body) }),

  // --- Complete Acquisition Gate ---
  completeAcquisition: (
    u: User,
    caseId: string,
    body: { expectedVersion: number; completionNotes?: string }
  ) => call<unknown>(u, `/operations/acquisitions/${caseId}/complete`, { method: 'POST', body: JSON.stringify(body) }),

  // --- Stock Inward ---
  stockInward: (
    u: User,
    caseId: string,
    body: { branchId: string; physicalLocation: string; notes?: string }
  ) => call<VehicleStockUnit>(u, `/operations/acquisitions/${caseId}/stock-inward`, { method: 'POST', body: JSON.stringify(body) }),

  // --- Inventory & Stock Units ---
  inventory: (u: User) => call<VehicleStockUnit[]>(u, '/operations/inventory'),
  /** A car the hub already owned before the app existed. It arrives as received stock and must pass inspection before it is listed. */
  addOpeningStock: (u: User, body: OpeningStockRow & { branchId: string }) =>
    call<VehicleStockUnit>(u, '/operations/inventory/opening-stock', { method: 'POST', body: JSON.stringify(body) }),
  addOpeningStockBulk: (u: User, body: { branchId: string; dryRun: boolean; items: OpeningStockRow[] }) =>
    call<OpeningStockBulkResult>(u, '/operations/inventory/opening-stock/bulk', { method: 'POST', body: JSON.stringify(body) }),
  updateStockVehicleSpecs: (
    u: User,
    stockId: string,
    body: { registrationNumber?: string; variant?: string; bodyType?: string; color?: string; odometerKm?: number }
  ) => call<unknown>(u, `/operations/inventory/${stockId}/vehicle-specs`, { method: 'PATCH', body: JSON.stringify(body) }),

  // --- Refurbishment Work Orders & Cost Approvals ---
  createWorkOrder: (
    u: User,
    stockId: string,
    body: {
      category: string;
      requiredAction: string;
      assignedProvider?: string;
      estimatedCostPaise?: number;
      notes?: string;
    }
  ) => call<unknown>(u, `/operations/inventory/${stockId}/work-orders`, { method: 'POST', body: JSON.stringify(body) }),

  submitWorkOrderCost: (
    u: User,
    workOrderId: string,
    body: { expectedVersion: number; estimatedCostPaise: number; reason: string }
  ) => call<unknown>(u, `/operations/work-orders/${workOrderId}/cost-approval`, { method: 'POST', body: JSON.stringify(body) }),

  decideWorkOrderCost: (
    u: User,
    workOrderId: string,
    body: { expectedVersion: number; decision: 'APPROVE' | 'REJECT'; reason: string }
  ) => call<unknown>(u, `/operations/work-orders/${workOrderId}/cost-decision`, { method: 'POST', body: JSON.stringify(body) }),

  startWorkOrder: (u: User, workOrderId: string, expectedVersion: number) =>
    call<unknown>(u, `/operations/work-orders/${workOrderId}/start`, { method: 'POST', body: JSON.stringify({ expectedVersion }) }),

  completeWorkOrder: (
    u: User,
    workOrderId: string,
    body: { expectedVersion: number; actualCostPaise?: number; notes?: string }
  ) => call<unknown>(u, `/operations/work-orders/${workOrderId}/complete`, { method: 'POST', body: JSON.stringify(body) }),

  // --- Quality Control ---
  startQualityControl: (
    u: User,
    stockId: string,
    body: { workOrderId?: string; findings?: string; evidenceNotes?: string }
  ) => call<unknown>(u, `/operations/inventory/${stockId}/qc`, { method: 'POST', body: JSON.stringify(body) }),

  decideQualityControl: (
    u: User,
    reportId: string,
    body: { expectedVersion: number; decision: 'PASS' | 'REWORK_REQUIRED' | 'FAIL'; findings?: string; evidenceNotes?: string }
  ) => call<unknown>(u, `/operations/quality-control/${reportId}/decision`, { method: 'POST', body: JSON.stringify(body) }),

  // --- Branches & Showrooms ---
  branches: (u: User) => call<Branch[]>(u, '/operations/branches'),

  uploadListingPhoto: (u: User, body: { base64Data: string; mimeType: string; filename: string; folder: string }) =>
    call<{ secureUrl?: string; url?: string }>(u, '/media/upload', { method: 'POST', body: JSON.stringify(body) }),

  // --- Listing Studio & Publication Readiness ---
  prepareListing: (
    u: User,
    stockId: string,
    body: {
      title: string;
      color?: string;
      features?: string[];
      conditionSummary?: string;
      inspectionSummary?: string;
      verifiedTags?: string[];
      mediaUrls?: string[];
      branchId?: string;
      registrationNumber?: string;
      expectedVersion: number;
    }
  ) => call<unknown>(u, `/operations/inventory/${stockId}/prepare-listing`, { method: 'POST', body: JSON.stringify(body) }),

  /** Edit a listing in any editable state, including a live one. Photos: send the full ordered list; omitted ones are removed. */
  updateListing: (
    u: User,
    stockId: string,
    body: {
      title?: string;
      retailPricePaise?: string;
      color?: string;
      conditionSummary?: string;
      inspectionSummary?: string;
      registrationNumber?: string;
      features?: string[];
      verifiedTags?: string[];
      mediaUrls?: string[];
    }
  ) => call<unknown>(u, `/operations/inventory/${stockId}/listing`, { method: 'PATCH', body: JSON.stringify(body) }),

  publishListing: (
    u: User,
    stockId: string,
    body: { retailPricePaise: string | number; branchId?: string; expectedVersion: number; title?: string }
  ) => call<unknown>(u, `/operations/inventory/${stockId}/publish-listing`, { method: 'POST', body: JSON.stringify(body) }),

  // --- Buyer Delivery ---
  deliverVehicle: (
    u: User,
    stockId: string,
    body: { buyerName: string; buyerPhone: string; odometerKm?: number; deliveryNotes?: string; expectedVersion: number }
  ) => call<unknown>(u, `/operations/inventory/${stockId}/deliver`, { method: 'POST', body: JSON.stringify(body) }),

  // --- Test Drives ---
  testDrives: (u: User) => call<{ items: TestDrive[] } | TestDrive[]>(u, '/sales/test-drives?limit=50'),
  updateTestDriveStatus: (u: User, id: string, status: 'CONFIRMED' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW') =>
    call<unknown>(u, `/sales/test-drives/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),

  // --- Valuation & Acquisition Pricing Engine ---
  recommendValuation: (u: User, reportId: string) =>
    call<unknown>(u, `/valuations/inspection/${reportId}/recommend`, { method: 'POST' }),
  internalValuation: (u: User, valuationId: string) =>
    call<unknown>(u, `/valuations/${valuationId}/internal`),
  marketDataQuality: (u: User) =>
    call<unknown>(u, '/valuations/data/quality'),
  importMarketData: (u: User, body: unknown) =>
    call<unknown>(u, '/valuations/data/imports', { method: 'POST', body: JSON.stringify(body) }),
  pricingPolicy: (u: User) =>
    call<unknown>(u, '/valuations/policies'),
  updatePricingPolicy: (u: User, body: unknown) =>
    call<unknown>(u, '/valuations/policies/changes', { method: 'POST', body: JSON.stringify(body) }),

  // --- Car Service Operations ---
  serviceQueue: (u: User, query?: { hubId?: string; status?: string; search?: string; page?: number; limit?: number }) => {
    const params = new URLSearchParams();
    if (query?.hubId) params.set('hubId', query.hubId);
    if (query?.status && query.status !== 'ALL') params.set('status', query.status);
    if (query?.search) params.set('search', query.search);
    if (query?.page) params.set('page', String(query.page));
    if (query?.limit) params.set('limit', String(query.limit));
    const qs = params.toString() ? `?${params.toString()}` : '';
    return call<ServiceQueueResponse>(u, `/operations/service/queue${qs}`);
  },
  serviceJobDetails: (u: User, id: string) =>
    call<ServiceJobItem>(u, `/operations/service/jobs/${id}`),
  scheduleServiceJob: (u: User, id: string, body: { advisorId?: string; scheduledDate: string; scheduledTimeSlot: string }) =>
    call<unknown>(u, `/operations/service/jobs/${id}/schedule`, { method: 'POST', body: JSON.stringify(body) }),
  dispatchServiceJob: (u: User, id: string, body: { driverId?: string; type: 'PICKUP' | 'RETURN'; scheduledTime?: string }) =>
    call<unknown>(u, `/operations/service/jobs/${id}/dispatch`, { method: 'POST', body: JSON.stringify(body) }),
  recordServiceCustody: (u: User, id: string, body: Record<string, any>) =>
    call<unknown>(u, `/operations/service/jobs/${id}/custody`, { method: 'POST', body: JSON.stringify(body) }),
  recordServiceDiagnosis: (u: User, id: string, body: Record<string, any>) =>
    call<unknown>(u, `/operations/service/jobs/${id}/diagnosis`, { method: 'POST', body: JSON.stringify(body) }),
  createServiceEstimate: (u: User, id: string, body: Record<string, any>) =>
    call<unknown>(u, `/operations/service/jobs/${id}/estimates`, { method: 'POST', body: JSON.stringify(body) }),
  recordServiceQc: (u: User, id: string, body: Record<string, any>) =>
    call<unknown>(u, `/operations/service/jobs/${id}/qc`, { method: 'POST', body: JSON.stringify(body) }),
  recordServiceReturn: (u: User, id: string, body: Record<string, any>) =>
    call<unknown>(u, `/operations/service/jobs/${id}/return`, { method: 'POST', body: JSON.stringify(body) }),
  recordServicePayment: (u: User, id: string, body: Record<string, any>) =>
    call<unknown>(u, `/operations/service/jobs/${id}/payments`, { method: 'POST', body: JSON.stringify(body) }),
  serviceCancelJob: (u: User, id: string, body: { reason: string }) =>
    call<unknown>(u, `/operations/service/jobs/${id}/cancel`, { method: 'POST', body: JSON.stringify(body) }),
  createWalkInServiceJob: (u: User, body: Record<string, any>) =>
    call<ServiceJobItem>(u, '/operations/service/walk-in', { method: 'POST', body: JSON.stringify(body) }),
  approveServiceEstimateByStaff: (u: User, id: string, estimateId: string, body?: { decision?: 'APPROVE' | 'DECLINE'; notes?: string; channel?: string; customerContacted?: boolean }) =>
    call<unknown>(u, `/operations/service/jobs/${id}/estimates/${estimateId}/approve`, { method: 'POST', body: JSON.stringify(body || {}) }),
  serviceCategories: (u: User, hubId?: string) =>
    call<Array<{ categoryKey: string; title: string; description: string; icon: string; fixedPackageAvailable?: boolean; packagePricePaise?: string | null; pricingType?: string; diagnosticFeePaise?: string; packageFeatures?: string[]; hubPricing?: Record<string, any> }>>(
      u,
      `/service/categories${hubId && hubId !== 'all' ? `?hubId=${encodeURIComponent(hubId)}` : ''}`
    ),
  serviceHubs: (u: User) =>
    call<Array<{ id: string; name: string; city: string; address?: string | null; code: string; isActive: boolean }>>(u, '/service/hubs'),
  updateServiceCategoryPricing: (u: User, categoryKey: string, body: Record<string, any>) =>
    call<unknown>(u, `/operations/service/categories/${categoryKey}/pricing`, { method: 'PUT', body: JSON.stringify(body) }),
  fetchServicePaymentSummary: (u: User, id: string) =>
    call<any>(u, `/operations/service/jobs/${id}/payment-summary`),
  fetchServicePaymentHistory: (u: User, id: string) =>
    call<any[]>(u, `/operations/service/jobs/${id}/payment-history`),
  generateServiceInvoice: (u: User, id: string, body?: { customDiscountPaise?: number; notes?: string }) =>
    call<any>(u, `/operations/service/jobs/${id}/invoices/generate`, { method: 'POST', body: JSON.stringify(body || {}) }),
  fetchServiceReleaseReadiness: (u: User, id: string) =>
    call<{ canRelease: boolean; reasons: string[]; gateChecks: { qcPassed: boolean; estimateApproved: boolean; invoiceIssued: boolean; paymentSettled: boolean }; billAmountPaise: string; totalVerifiedPaidPaise: string; outstandingBalancePaise: string }>(u, `/operations/service/jobs/${id}/release-readiness`),
  fetchServicePaymentPolicy: (u: User) =>
    call<any>(u, '/operations/service/payment-policy'),
  updateServicePaymentPolicy: (u: User, body: Record<string, any>) =>
    call<any>(u, '/operations/service/payment-policy', { method: 'PUT', body: JSON.stringify(body) }),

  /** Administrator-managed master data (public). Used for make/model pickers; forms fall back to typing if it fails. */
  masterData: async (): Promise<MasterItem[]> => {
    const response = await fetch(`${base}/master-data`, { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error('MASTER_DATA_UNAVAILABLE');
    return (await response.json()) as MasterItem[];
  },
  /** Counter price preview computed by the API (same maths as the booking itself). */
  walkInQuote: (u: User, body: { vehicleId: string; startTime: string; endTime: string }) =>
    call<{ vehicleId: string; days: number; gstPercent: number; baseFarePaise: string; taxPaise: string; securityDepositPaise: string; totalPayablePaise: string; includedKm: number; includedKmPerDay: number; extraKmRatePaise: string }>(u, '/operations/rentals/walkin-quote', { method: 'POST', body: JSON.stringify(body) }),
  /** Cheap change tokens per data domain (see services/api/src/pulse.ts). */
  pulse: async (u: User, domains: string[], fresh = false) =>
    (await call<{ tokens: Record<string, string> }>(u, `/pulse?domains=${domains.join(',')}${fresh ? '&fresh=1' : ''}`)).tokens,
  // --- Car Rental Operations ---
  rentalHubs: (u: User) =>
    call<Array<{ id: string; name: string; city: string; address: string; code: string; isActive: boolean; /** The administrator's km policy for this hub; null when none is set. */ kmPolicy?: { includedKmPerDay: number | null; extraKmRatePaise: string | null } | null }>>(u, '/rentals/hubs'),
  rentalSummary: (u: User) =>
    call<RentalOperationsSummary>(u, '/operations/rentals/summary'),
  rentalFleet: (u: User, query?: { hubId?: string; status?: string; startTime?: string; endTime?: string }) => {
    const params = new URLSearchParams();
    if (query?.hubId) params.set('hubId', query.hubId);
    if (query?.status) params.set('status', query.status);
    // With an interval the API also returns per-vehicle availability (on hold / booked / in trip ...).
    if (query?.startTime && query?.endTime) {
      params.set('startTime', query.startTime);
      params.set('endTime', query.endTime);
    }
    const qs = params.toString() ? `?${params.toString()}` : '';
    return call<RentalFleetItem[]>(u, `/operations/rentals/fleet${qs}`);
  },
  createRentalFleetVehicle: (u: User, body: {
    fleetNumber?: string;
    registrationNumber: string;
    vin?: string;
    make: string;
    model: string;
    variant?: string;
    year: number;
    hubId: string;
    transmission: string;
    fuelType: string;
    seats: number;
    color: string;
    images?: string[];
    /** Readings of the car as it joins the fleet; left out = not recorded yet. */
    odometerKm?: number;
    fuelLevelPercent?: number;
    commercialPermitNumber?: string;
    commercialPermitExpiry?: string;
    insurancePolicyNumber?: string;
    insuranceExpiry?: string;
    fitnessCertExpiry?: string;
    baseDailyRatePaise: string | number;
    baseHourlyRatePaise?: string | number;
    securityDepositPaise?: string | number;
    includedKmPerDay?: number;
    includedDailyKm?: number;
    extraKmRatePaise?: string | number;
    features?: string[];
  }) => call<RentalFleetItem>(u, '/operations/rentals/fleet', { method: 'POST', body: JSON.stringify(body) }),
  /** Edit a delisted car's details. Money is in paise; blank / missing fields stay unchanged. The API refuses a car that is still listed. */
  updateRentalFleetDetails: (u: User, id: string, body: Record<string, string | number | string[] | undefined>) =>
    call<RentalFleetItem>(u, `/operations/rentals/fleet/${id}/details`, { method: 'PATCH', body: JSON.stringify(body) }),
  /** Correct the odometer / fuel level recorded for a car. A reason is required; the change is audited and refused while the car is on a trip. */
  correctRentalReadings: (u: User, id: string, body: { odometerKm?: number; fuelLevelPercent?: number; reason: string }) =>
    call<RentalFleetItem>(u, `/operations/rentals/fleet/${id}/readings`, { method: 'POST', body: JSON.stringify(body) }),
  updateRentalFleetVehicle: (u: User, id: string, body: {
    isEligibleForRental?: boolean;
    status?: string;
    baseDailyRatePaise?: string | number;
    securityDepositPaise?: string | number;
    includedKmPerDay?: number;
    hubId?: string;
  }) => call<RentalFleetItem>(u, `/operations/rentals/fleet/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  createRentalBlock: (u: User, vehicleId: string, body: { startTime: string; endTime: string; reason: string; notes?: string }) =>
    call<unknown>(u, `/operations/rentals/fleet/${vehicleId}/blocks`, { method: 'POST', body: JSON.stringify(body) }),
  releaseRentalMaintenance: (u: User, vehicleId: string, notes?: string) =>
    call<RentalFleetItem>(u, `/operations/rentals/fleet/${vehicleId}/release-maintenance`, { method: 'POST', body: JSON.stringify({ notes }) }),
  releaseRentalBlock: (u: User, vehicleId: string, blockId: string) =>
    call<{ released: boolean; blockId: string }>(u, `/operations/rentals/fleet/${vehicleId}/blocks/${blockId}/release`, { method: 'POST' }),
  deleteRentalBlock: (u: User, vehicleId: string, blockId: string) =>
    call<{ deleted: boolean; blockId: string }>(u, `/operations/rentals/fleet/${vehicleId}/blocks/${blockId}`, { method: 'DELETE' }),
  rentalBookings: (u: User, query?: { hubId?: string; status?: string; paymentStatus?: string }) => {
    const params = new URLSearchParams();
    if (query?.hubId) params.set('hubId', query.hubId);
    if (query?.status) params.set('status', query.status);
    if (query?.paymentStatus) params.set('paymentStatus', query.paymentStatus);
    const qs = params.toString() ? `?${params.toString()}` : '';
    return call<RentalBookingItem[]>(u, `/operations/rentals/bookings${qs}`);
  },
  rentalPaymentDashboard: (u: User) =>
    call<RentalPaymentDashboard>(u, '/operations/rentals/dashboard/payments'),
  rentalPaymentSummary: (u: User, bookingId: string) =>
    call<RentalPaymentSummary>(u, `/operations/rentals/bookings/${bookingId}/payment-summary`),
  rentalPaymentSchedule: (u: User, bookingId: string) =>
    call<RentalPaymentSchedule>(u, `/operations/rentals/bookings/${bookingId}/payment-schedule`),
  rentalPickupReadiness: (u: User, bookingId: string) =>
    call<{
      isReady: boolean;
      reasons: string[];
      checklist: {
        bookingConfirmed: boolean;
        rentalPaymentComplete: boolean;
        driverEligible: boolean;
        vehicleReady: boolean;
      };
    }>(u, `/operations/rentals/bookings/${bookingId}/pickup-readiness`),
  rentalPaymentHistory: (u: User, bookingId: string) =>
    call<RentalPaymentTransaction[]>(u, `/operations/rentals/bookings/${bookingId}/payment-history`),
  recordRentalPayment: (u: User, bookingId: string, body: {
    installmentType?: 'ADVANCE' | 'BALANCE' | 'FULL' | 'DEPOSIT' | 'ADDITIONAL';
    type?: 'RENTAL_PREPAYMENT' | 'REFUNDABLE_DEPOSIT' | 'EXTENSION_FEE' | 'ADDITIONAL_CHARGES';
    amountRupees?: number;
    amountPaise?: string | number;
    paymentMethod?: string;
    reference?: string;
    notes?: string;
  }) =>
    call<{ success: boolean; booking: RentalBookingItem; payment: any }>(
      u,
      `/operations/rentals/bookings/${bookingId}/record-payment`,
      { method: 'POST', body: JSON.stringify(body) }
    ),
  rentalBookingDetails: (u: User, id: string) =>
    call<RentalBookingItem>(u, `/operations/rentals/bookings/${id}`),
  cancelRentalBooking: (u: User, bookingId: string, body: {
    reason: string;
    cancellationCategory?: 'KYC_CORRECTION_TIMEOUT' | 'CUSTOMER_REQUESTED' | 'NO_SHOW' | 'OPERATIONS_DISCRETION' | 'VEHICLE_UNAVAILABLE' | 'PAYMENT_FAILED_OR_OVERDUE' | 'OTHER';
    waiveCancellationFee?: boolean;
    internalNotes?: string;
  }) =>
    call<{ success: boolean; message: string; booking: RentalBookingItem }>(
      u,
      `/operations/rentals/bookings/${bookingId}/cancel`,
      { method: 'POST', body: JSON.stringify(body) }
    ),
  reviewRentalKyc: (u: User, bookingId: string, body: { decision?: 'APPROVE' | 'REJECT'; status?: 'VERIFIED' | 'REJECTED'; rejectionReason?: string }) =>
    call<unknown>(u, `/operations/rentals/bookings/${bookingId}/kyc/review`, { method: 'POST', body: JSON.stringify(body) }),
  updateRentalKycDocuments: (u: User, bookingId: string, body: Record<string, any>) =>
    call<unknown>(u, `/operations/rentals/bookings/${bookingId}/kyc/documents`, { method: 'POST', body: JSON.stringify(body) }),
  deleteRentalVehicle: (u: User, vehicleId: string) =>
    call<{ deleted: boolean; archived: boolean; vehicleId: string }>(u, `/operations/rentals/fleet/${vehicleId}`, { method: 'DELETE' }),
  createWalkInRentalBooking: (u: User, body: Record<string, any>) =>
    call<RentalBookingItem>(u, '/operations/rentals/walkin-booking', { method: 'POST', body: JSON.stringify(body) }),
  recordRentalHandover: (u: User, bookingId: string, body: {
    odometerKm: number;
    fuelPercent: number;
    keyReleased?: boolean;
    customerSigned?: boolean;
    conditionNotes?: string;
    notes?: string;
    photos?: string[];
  }) =>
    call<unknown>(u, `/operations/rentals/bookings/${bookingId}/handover`, { method: 'POST', body: JSON.stringify(body) }),
  recordRentalReturn: (u: User, bookingId: string, body: {
    odometerKm?: number;
    returnOdometerKm?: number;
    fuelPercent?: number;
    returnFuelPercent?: number;
    keyReceived?: boolean;
    customerSigned?: boolean;
    conditionNotes?: string;
    notes?: string;
    photos?: string[];
    excessKm?: number;
    excessKmChargePaise?: string | number;
    damageChargePaise?: string | number;
    fuelRefillChargePaise?: string | number;
    lateReturnChargePaise?: string | number;
    damages?: Array<{
      description: string;
      estimatedRepairCostPaise: number;
      photos?: string[];
      isDisputed?: boolean;
      disputeNotes?: string;
    }>;
  }) => call<unknown>(u, `/operations/rentals/bookings/${bookingId}/return`, { method: 'POST', body: JSON.stringify(body) }),
  approveRentalExtension: (u: User, extensionId: string, body: { approved: boolean; reason?: string }) =>
    call<unknown>(u, `/operations/rentals/extensions/${extensionId}/approve`, { method: 'POST', body: JSON.stringify(body) }),
};

// ------------------------------------------------------------------------------------------------------------------------------------
// Home content: the banners and hub photos and videos shown on the customer app's Home screen.
// ------------------------------------------------------------------------------------------------------------------------------------

export type HomeContentItem = {
  id: string;
  kind: 'BANNER' | 'HUB_PHOTO' | 'HUB_VIDEO';
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  state: 'DRAFT' | 'ARCHIVED' | 'SCHEDULED' | 'EXPIRED' | 'LIVE';
  title: string | null;
  subtitle: string | null;
  mediaUrl: string;
  thumbnailUrl: string | null;
  posterUrl: string | null;
  durationSeconds: number | null;
  actionType: 'NONE' | 'SCREEN' | 'LISTING' | 'URL';
  actionTarget: string | null;
  ctaLabel: string | null;
  city: string | null;
  hubName: string | null;
  startsAt: string | null;
  endsAt: string | null;
  sortOrder: number;
  updatedAt: string;
};

export type UploadSignature = { cloudName: string; apiKey: string; timestamp: number; folder: string; signature: string };

import type {
  FestivalAssetItem,
  FestivalCampaignDto,
  FestivalStatus,
  FestivalTemplatePreset,
} from '@vmotiv/ui';

export const homeContentApi = {
  list: (u: User) => call<{ items: HomeContentItem[] }>(u, '/operations/home-content'),
  create: (u: User, body: unknown) => call<HomeContentItem>(u, '/operations/home-content', { method: 'POST', body: JSON.stringify(body) }),
  update: (u: User, id: string, body: unknown) => call<HomeContentItem>(u, `/operations/home-content/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  publish: (u: User, id: string) => call<HomeContentItem>(u, `/operations/home-content/${id}/publish`, { method: 'POST' }),
  unpublish: (u: User, id: string) => call<HomeContentItem>(u, `/operations/home-content/${id}/unpublish`, { method: 'POST' }),
  archive: (u: User, id: string) => call<HomeContentItem>(u, `/operations/home-content/${id}/archive`, { method: 'POST' }),
  move: (u: User, id: string, direction: 'UP' | 'DOWN') => call<{ moved: boolean }>(u, `/operations/home-content/${id}/move`, { method: 'POST', body: JSON.stringify({ direction }) }),
  remove: (u: User, id: string) => call<{ deleted: boolean }>(u, `/operations/home-content/${id}`, { method: 'DELETE' }),
  uploadSignature: (u: User) => call<UploadSignature>(u, '/operations/home-content/upload-signature', { method: 'POST' }),
};

export const festivalsApi = {
  templates: (u: User) => call<{ templates: FestivalTemplatePreset[] }>(u, '/operations/festivals/templates'),
  list: (u: User, status?: FestivalStatus) =>
    call<{ items: FestivalCampaignDto[] }>(u, `/operations/festivals${status ? `?status=${encodeURIComponent(status)}` : ''}`),
  detail: (u: User, id: string) => call<FestivalCampaignDto>(u, `/operations/festivals/${id}`),
  create: (u: User, body: unknown) => call<FestivalCampaignDto>(u, '/operations/festivals', { method: 'POST', body: JSON.stringify(body) }),
  update: (u: User, id: string, body: unknown) => call<FestivalCampaignDto>(u, `/operations/festivals/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  uploadSignature: (u: User) => call<UploadSignature>(u, '/operations/festivals/upload-signature', { method: 'POST' }),
  addAsset: (u: User, id: string, body: unknown) => call<FestivalAssetItem>(u, `/operations/festivals/${id}/assets`, { method: 'POST', body: JSON.stringify(body) }),
  removeAsset: (u: User, id: string, assetId: string) => call<{ deleted: boolean }>(u, `/operations/festivals/${id}/assets/${assetId}`, { method: 'DELETE' }),
  submit: (u: User, id: string) => call<FestivalCampaignDto>(u, `/operations/festivals/${id}/submit`, { method: 'POST' }),
  remove: (u: User, id: string) => call<{ deleted: boolean }>(u, `/operations/festivals/${id}`, { method: 'DELETE' }),
};
