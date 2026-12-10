export type Branch = { id: string; code: string; name: string; city: string; address?: string | null; active?: boolean; supportsService?: boolean; supportsRentals?: boolean };
export type ManagedBranch = Branch & { active: boolean; supportsService: boolean; supportsRentals: boolean; createdAt: string; _count: { employees: number; invitations: number } };
export type ServiceArea = { id: string; name: string; active: boolean; createdAt: string };
export type Permission = { key: string; description: string };
export type Role = { id: string; key: string; name: string; description: string; privileged: boolean; permissions: Array<{ permission: Permission }> };
export type AdminActor = {
  userId: string; firebaseUid: string; email: string; displayName: string | null; employeeCode: string | null;
  designation: string | null; status: string; mfaStatus: string; roles: string[]; permissions: string[]; branches: Branch[];
  portalUrl?: string; portalLabel?: string;
};
export type Dashboard = {
  employees: { active: number; suspended: number; deactivated: number; invited: number };
  pendingAdministrativeTasks: number;
  approvals?: number; supportCases?: number;
  recentOwnActions: Array<{ id: string; action: string; entityType: string; entityId: string; outcome: string; createdAt: string }>;
  generatedAt: string;
};
export type EmployeePage = { page: number; limit: number; total: number; items: AdminActor[] };
export type AuditPage = { page: number; limit: number; total: number; items: Array<{ id: string; actorId: string | null; action: string; entityType: string; entityId: string; outcome: string; details: unknown; createdAt: string }> };
export type Approval = {
  id: string; requestType: string; status: string; version: number; expiresAt: string; createdAt: string; executedAt?: string | null;
  payload: {
    email?: string;
    fullName?: string;
    designation?: string;
    reason?: string;
    roleId?: string;
    branchIds?: string[];
    discountRequestId?: string;
    quotationId?: string;
    vehicleTitle?: string;
    referenceCode?: string;
    city?: string;
    sellerName?: string;
    sellerPhone?: string;
    recommendedPurchasePaise?: string;
    expectedResalePaise?: string;
    leadId?: string;
    inspectionReportId?: string;
    customerName?: string;
    customerEmail?: string;
    customerPhone?: string | null;
    requestedDiscountPaise?: string;
    proposedPrice?: string;
    [key: string]: unknown;
  };
  requester: { user: { displayName: string | null; email: string } };
  decision?: { decision: string; reason: string; createdAt: string; actor: { user: { displayName: string | null; email: string } } } | null;
};
export type ApprovalPage = { page: number; limit: number; total: number; items: Approval[] };
export type SupportCase = { id: string; referenceCode: string; subject: string; category: string; description: string; status: string; createdAt: string; updatedAt: string; user: { email: string; displayName: string | null; preferredCity: string | null }; replies: Array<{ id: string; authorType: string; body: string; createdAt: string }> };
export type SupportCasePage = { page: number; limit: number; total: number; items: SupportCase[] };
export type SystemHealth = { checkedAt: string; services: Array<{ key: string; status: string; detail: string }>; emailOutbox: Record<string, number> };
export type PolicyVersion = {
  id: string;
  key: string;
  version: number;
  title: string;
  content?: Record<string, unknown>;
  status: string;
  effectiveAt: string | null;
  createdAt: string;
  updatedAt?: string;
  createdBy: { email: string; displayName: string | null };
  reason?: string;
  approvalRequestId?: string;
};

export type BusinessSellingItem = {
  id: string;
  referenceCode: string;
  sellerName: string;
  sellerPhone: string;
  city: string;
  make: string;
  model: string;
  year: number;
  status: string;
  createdAt: string;
  user?: { email: string; displayName: string | null; phone: string | null } | null;
  offers?: Array<{ id: string; offerAmountPaise: string | number; status: string; createdAt: string }>;
};
export type BusinessSellingPage = {
  page: number;
  limit: number;
  total: number;
  counts: Record<string, number>;
  items: BusinessSellingItem[];
};

export type BusinessBuyingPage = {
  testDrives: {
    total: number;
    items: Array<{
      id: string;
      status: string;
      requestedDate: string;
      timeSlot: string;
      locationPreference: string;
      serviceCity: string;
      address?: string | null;
      createdAt: string;
      user: { email: string; displayName: string | null };
      listing: { title: string; vehicle: { make: string; model: string; manufacturingYear: number } };
    }>;
  };
  purchaseEnquiries: {
    total: number;
    items: Array<{
      id: string;
      status: string;
      message?: string | null;
      createdAt: string;
      user: { email: string; displayName: string | null };
      listing: { title: string; vehicle: { make: string; model: string } };
    }>;
  };
};

export type BusinessInventoryItem = {
  id: string;
  title: string;
  pricePaise: string | number;
  status: string;
  publishedAt?: string | null;
  createdAt: string;
  vehicle: {
    make: string;
    model: string;
    variant?: string | null;
    manufacturingYear: number;
    fuelType: string;
    transmission: string;
    odometerKm?: number | null;
    city?: string | null;
    registrationYear?: number | null;
    bodyType?: string | null;
    color?: string | null;
  };
  media: Array<{ url: string; displayOrder: number }>;
  _count: { testDriveRequests: number; purchaseEnquiries: number; wishlist: number };
};
export type BusinessInventoryPage = {
  page: number;
  limit: number;
  total: number;
  counts: Record<string, number>;
  items: BusinessInventoryItem[];
};

export type BusinessFinance = {
  activeInventoryCount: number;
  activeInventoryValueRupees: number;
  totalAcquisitionLeads: number;
  totalOffersIssued: number;
  totalOffersValueRupees: number;
  pendingSettlements: number;
  reconciliationStatus: string;
};

export type MasterDataItem = {
  id: string;
  category: string;
  code: string;
  name: string;
  parentCode?: string | null;
  active: boolean;
  metadata?: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
};

export type CommunicationsOutboxItem = {
  id: string;
  eventKey: string;
  recipient: string;
  subject: string;
  text?: string;
  templateVersion?: string;
  providerMessageId?: string | null;
  state: string;
  attempts: number;
  maxAttempts: number;
  lastErrorCode?: string | null;
  availableAt: string;
  createdAt: string;
  sentAt?: string | null;
};
export type CommunicationsOutboxPage = {
  page: number;
  limit: number;
  total: number;
  summary: Record<string, number>;
  items: CommunicationsOutboxItem[];
};

export type PendingInvitation = {
  id: string;
  email: string;
  fullName: string;
  designation?: string | null;
  createdAt: string;
  expiresAt: string;
  expired: boolean;
  role: { key: string; name: string; privileged: boolean };
  branches: Array<{ code: string; name: string }>;
  delivery: { state: string; attempts: number; errorCode: string | null; updatedAt: string } | null;
};

export type ManualAcceptance = { id: string; status: 'ACCEPTED'; employeeId: string; email: string; signedInBefore: boolean; portalUrl: string; portalLabel: string };

export type CommunicationsTemplate = {
  key: string;
  name: string;
  type: string;
  description: string;
};

export type PrivacyDeletionScopeItem = {
  key: string;
  label: string;
  description: string;
};

export type PrivacyDeletionImpact = {
  requestId: string;
  requestType: string;
  status: string;
  userId: string;
  accountStatus: string;
  scopeVersion: string;
  countsToDelete: {
    addresses: number;
    wishlistItems: number;
    savedSearches: number;
    pushDevices: number;
    notifications: number;
    connectQrLinks: number;
    garageVehicles: number;
  };
  countsRetained: {
    invoices: number;
    serviceRequests: number;
    rentalBookings: number;
    supportCases: number;
    legalHoldCases: number;
  };
  blockers: Array<{ code: string; message: string }>;
  canApproveDeletion: boolean;
  policy: {
    version: string;
    willDelete: PrivacyDeletionScopeItem[];
    willRetain: PrivacyDeletionScopeItem[];
  };
};

export type PrivacyRequest = {
  id: string;
  requestType: string;
  status: string;
  details?: string | Record<string, unknown> | null;
  resolution?: string | null;
  createdAt: string;
  resolvedAt?: string | null;
  user: { email: string; displayName: string | null; phone?: string | null };
};
export type PrivacyRequestPage = {
  page: number;
  limit: number;
  total: number;
  items: PrivacyRequest[];
};

export type ExportJob = {
  id: string;
  resourceType: string;
  scope: string;
  format: string;
  sensitive: boolean;
  status: string;
  rowCount?: number | null;
  expiresAt?: string | null;
  downloadCount: number;
  createdAt: string;
  requester?: { user: { displayName: string | null; email: string } } | null;
};
export type ExportJobPage = {
  page: number;
  limit: number;
  total: number;
  items: ExportJob[];
};

/** The version information the mobile apps check (one per platform). Empty values until something is published. */
export type AppConfigEntry = {
  app: string;
  platform: 'ANDROID' | 'IOS';
  latestVersion: string | null;
  latestVersionCode: number | null;
  minSupportedVersion: string | null;
  updateUrl: string | null;
  releaseNotes: string | null;
  updatedAt: string | null;
};

export type RentalKmPolicy = {
  id: string;
  code: string;
  name: string;
  city: string;
  isActive: boolean;
  /** Free km included per rental day; null = hub has no policy (vehicles use their own value). */
  includedKmPerDay: number | null;
  /** Excess-km charge in paise per km; null = hub has no policy. */
  extraKmRatePaise: string | null;
  vehicleCount: number;
};

export type ActivityMonitorItem = { id: string; createdAt: string; action: string; domain: string; entityType: string; entityId: string; outcome: string; actor: string | null; details: Record<string, string | number | boolean | null> };
export type ActivityMonitorPage = {
  page: number; limit: number; total: number; items: ActivityMonitorItem[];
  summary: { last24hByDomain: Record<string, number>; last24hTotal: number; exceptions: Array<{ id: string; action: string; entityType: string; entityId: string; outcome: string; createdAt: string; domain: string }> };
};


export type ConnectSafetyOverview = {
  kpis: {
    totalSessions: number;
    guestSessions: number;
    registeredSessions: number;
    callsToday: number;
    messagesToday: number;
    activeCalls: number;
    flaggedCommunications: number;
    highRiskSessions: number;
    criticalAlerts: number;
    pendingInvestigations: number;
    resolvedCases: number;
    falsePositiveCases: number;
    falsePositiveRate: number;
    activeBlocks: number;
  };
  trends: Array<{ date: string; sessions: number; flagged: number; critical: number }>;
};

export type ConnectActiveCallItem = {
  id: string;
  sessionId: string;
  sessionReference: string;
  callerReference: string;
  recipientReference: string;
  qrReference: string;
  vehicleId: string;
  provider: string;
  providerReference: string | null;
  status: string;
  startedAt: string;
  answeredAt: string | null;
  recordingConsentStatus: string;
  riskScore: number;
  riskLevel: string;
};

export type ConnectMessageMetadataItem = {
  id: string;
  sessionId: string;
  sessionReference: string;
  qrReference: string;
  senderReference: string;
  senderRole: string;
  recipientReference: string;
  timestamp: string;
  riskScore: number;
  riskLevel: string;
  riskCategory: string;
  detectionReason: string | null;
  deliveryStatus: string;
  moderationDecision: string;
  redactedPreview: string | null;
};

export type ConnectModerationCaseItem = {
  id: string;
  caseNumber: string;
  status: string;
  priority: string;
  riskScore: number;
  riskCategory: string;
  qrReference: string | null;
  vehicleLabel: string;
  sessionId: string;
  sessionReference: string;
  communicationType: string;
  sessionType: string;
  sessionStatus: string;
  initiatorReference: string;
  recipientReference: string;
  assignedEmployee: { id: string; name: string; code: string | null } | null;
  reportsCount: number;
  actionsCount: number;
  alertsCount: number;
  summary: string | null;
  legalHold: boolean;
  createdAt: string;
  updatedAt: string;
};

export type ConnectModerationCaseDetail = {
  case: {
    id: string;
    caseNumber: string;
    status: string;
    priority: string;
    riskScore: number;
    riskCategory: string;
    summary: string | null;
    resolution: string | null;
    legalHold: boolean;
    evidenceHash: string | null;
    evidenceScope: string;
    assignedEmployee: { id: string; name: string; code: string | null } | null;
    createdAt: string;
    updatedAt: string;
  };
  session: {
    id: string;
    sessionReference: string;
    communicationType: string;
    sessionType: string;
    status: string;
    qrReference: string;
    qrStatus: string;
    vehicleLabel: string;
    riskScore: number;
    riskLevel: string;
    verificationRequired: boolean;
    restrictedUntil: string | null;
    createdAt: string;
    expiresAt: string;
  };
  permissions: { canReadMessages: boolean; messagesUnlocked: boolean; canReadRecordings: boolean };
  riskAssessments: Array<{
    id: string;
    riskScore: number;
    riskLevel: string;
    riskCategory: string;
    detectionReasons: Array<{ code: string; label: string; rawPoints: number; confidence: number }>;
    detectionMethod: string;
    modelOrRuleVersion: string;
    confidence: number;
    recommendedAction: string;
    isFalsePositive: boolean;
    createdAt: string;
  }>;
  messages: Array<{
    id: string;
    senderReference: string;
    senderRole: string;
    deliveryStatus: string;
    riskScore: number;
    riskLevel: string;
    contentHash: string;
    redactedPreview: string | null;
    decryptedContent: string | null;
    createdAt: string;
  }>;
  callRecords: Array<{
    id: string;
    provider: string;
    providerReference: string | null;
    callerReference: string;
    receiverReference: string;
    status: string;
    startedAt: string;
    answeredAt: string | null;
    endedAt: string | null;
    durationSeconds: number | null;
    visitorRecordingConsent: string;
    ownerRecordingConsent: string;
    recordingConsentStatus: string;
    recordings: Array<{ id: string; accessClassification: string; durationSeconds: number | null; createdAt: string }>;
  }>;
  events: Array<{ id: string; eventType: string; actorReference: string | null; timestamp: string }>;
  reports: Array<{ id: string; reporterReference: string; reportedParticipantReference: string; category: string; description: string | null; status: string; createdAt: string }>;
  actions: Array<{ id: string; actionType: string; reason: string; durationMinutes: number | null; previousStatus: string | null; newStatus: string | null; employeeName: string; createdAt: string }>;
};
