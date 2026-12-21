import type { User } from 'firebase/auth';
import type { FestivalCampaignDto, FestivalStatus } from '@vmotiv/ui';
import type {
  ActivityMonitorPage,
  RentalKmPolicy,
  AppConfigEntry,
  AdminActor,
  ApprovalPage,
  AuditPage,
  Branch,
  BusinessBuyingPage,
  BusinessFinance,
  BusinessInventoryPage,
  BusinessSellingPage,
  CommunicationsOutboxPage,
  CommunicationsTemplate,
  ManualAcceptance,
  PendingInvitation,
  Dashboard,
  EmployeePage,
  ExportJob,
  ExportJobPage,
  ConnectSafetyOverview,
  ConnectActiveCallItem,
  ConnectMessageMetadataItem,
  ConnectModerationCaseItem,
  ConnectModerationCaseDetail,
  ManagedBranch,
  MasterDataItem,
  PolicyVersion,
  PrivacyRequest,
  PrivacyRequestPage,
  PrivacyDeletionImpact,
  Role,
  ServiceArea,
  SupportCasePage,
  SystemHealth,
} from './types.js';

import { ApiError, createApiClient, resolveApiBase, type ApiClient } from '@vmotiv/ui';

export { ApiError };

const base = resolveApiBase(import.meta.env.VITE_API_BASE);
const clients = new WeakMap<User, ApiClient>();

/** Admin API calls share one client per signed-in user (request de-duplication, token refresh, retry, progress bar). */
function call<T>(user: User, path: string, init: RequestInit = {}): Promise<T> {
  let client = clients.get(user);
  if (!client) {
    client = createApiClient({ base, getToken: force => user.getIdToken(force) });
    clients.set(user, client);
  }
  return client.request<T>(path, init as never);
}

export const adminApi = {
  me: (user: User) => call<AdminActor>(user, '/admin/me'),
  dashboard: (user: User) => call<Dashboard>(user, '/admin/dashboard'),
  roles: (user: User) => call<Role[]>(user, '/admin/roles'),
  branches: (user: User) => call<Branch[]>(user, '/admin/branches'),
  managedBranches: (user: User) => call<ManagedBranch[]>(user, '/admin/branches/manage'),
  createBranch: (user: User, input: { code: string; name: string; city: string; address?: string; supportsService?: boolean; supportsRentals?: boolean }) => call<ManagedBranch>(user, '/admin/branches', { method: 'POST', body: JSON.stringify(input) }),
  updateBranch: (user: User, id: string, input: { name?: string; city?: string; address?: string | null; active?: boolean; supportsService?: boolean; supportsRentals?: boolean }) => call<ManagedBranch>(user, `/admin/branches/${id}`, { method: 'PATCH', body: JSON.stringify(input) }),
  appConfigs: (user: User) => call<AppConfigEntry[]>(user, '/admin/app-config'),
  saveAppConfig: (user: User, input: { platform: 'ANDROID' | 'IOS'; latestVersion: string; latestVersionCode?: number | null; minSupportedVersion?: string | null; updateUrl?: string | null; releaseNotes?: string | null }) =>
    call<AppConfigEntry>(user, '/admin/app-config', { method: 'PUT', body: JSON.stringify(input) }),
  rentalKmPolicies: (user: User) => call<RentalKmPolicy[]>(user, '/admin/rental-km-policies'),
  updateRentalKmPolicy: (user: User, hubId: string, input: { includedKmPerDay?: number | null; extraKmRatePaise?: number | null }) =>
    call<RentalKmPolicy & { note: string }>(user, `/admin/rental-km-policies/${hubId}`, { method: 'PATCH', body: JSON.stringify(input) }),
  serviceAreas: (user: User) => call<ServiceArea[]>(user, '/admin/service-areas'),
  createServiceArea: (user: User, name: string) => call<ServiceArea>(user, '/admin/service-areas', { method: 'POST', body: JSON.stringify({ name }) }),
  updateServiceArea: (user: User, id: string, active: boolean) => call<ServiceArea>(user, `/admin/service-areas/${id}`, { method: 'PATCH', body: JSON.stringify({ active }) }),
  deleteServiceArea: (user: User, id: string) => call<{ success: boolean }>(user, `/admin/service-areas/${id}`, { method: 'DELETE' }),
  supportCases: (user: User, page = 1, status?: string, search?: string) => call<SupportCasePage>(user, `/admin/support/cases?${new URLSearchParams({ page: String(page), limit: '25', ...(status ? { status } : {}), ...(search ? { search } : {}) })}`),
  updateSupportCase: (user: User, id: string, status: string, note?: string) => call(user, `/admin/support/cases/${id}`, { method: 'PATCH', body: JSON.stringify({ status, ...(note ? { note } : {}) }) }),
  replySupportCase: (user: User, id: string, body: string) => call(user, `/admin/support/cases/${id}/replies`, { method: 'POST', body: JSON.stringify({ body }) }),
  systemHealth: (user: User) => call<SystemHealth>(user, '/admin/system-health'),
  policies: (user: User) => call<PolicyVersion[]>(user, '/admin/policies'),
  getPolicy: (user: User, id: string) => call<PolicyVersion>(user, `/admin/policies/${id}`),
  updatePolicy: (user: User, id: string, input: { title?: string; content?: Record<string, unknown>; status?: string; effectiveAt?: string }) =>
    call<PolicyVersion>(user, `/admin/policies/${id}`, { method: 'PATCH', body: JSON.stringify(input) }),
  deletePolicy: (user: User, id: string) =>
    call<{ id: string; status: string }>(user, `/admin/policies/${id}`, { method: 'DELETE' }),
  proposePolicy: (user: User, input: { key: string; title: string; content: Record<string, unknown>; effectiveAt?: string; reason: string }) => call<{ id: string; status: string }>(user, '/admin/policies/proposals', { method: 'POST', body: JSON.stringify(input) }),
  employees: (user: User, params: URLSearchParams) => call<EmployeePage>(user, `/admin/employees?${params}`),
  invite: (user: User, input: { email: string; fullName: string; designation?: string; roleId: string; branchIds: string[]; expiresInHours: number }) => call(user, '/admin/invitations', { method: 'POST', body: JSON.stringify(input) }),
  proposePrivilegedInvitation: (user: User, input: { email: string; fullName: string; designation?: string; roleId: string; branchIds: string[]; expiresInHours: number; reason: string }) => call(user, '/admin/approvals/privileged-invitations', { method: 'POST', body: JSON.stringify(input) }),
  invitations: (user: User) => call<PendingInvitation[]>(user, '/admin/invitations'),
  resendInvitation: (user: User, id: string) => call<{ id: string; expiresAt: string }>(user, `/admin/invitations/${id}/resend`, { method: 'POST' }),
  acceptInvitationManually: (user: User, id: string, reason: string) => call<ManualAcceptance>(user, `/admin/invitations/${id}/accept-manually`, { method: 'POST', body: JSON.stringify({ reason }) }),
  approvals: (user: User, page = 1, status?: string) => call<ApprovalPage>(user, `/admin/approvals?${new URLSearchParams({ page: String(page), limit: '25', ...(status ? { status } : {}) })}`),
  decideApproval: (user: User, id: string, input: { version: number; decision: 'APPROVE' | 'REJECT'; reason: string }) => call(user, `/admin/approvals/${id}/decision`, { method: 'POST', body: JSON.stringify(input) }),
  updateEmployeeAccess: (user: User, id: string, input: { roleIds?: string[]; branchIds?: string[]; designation?: string | null; reason: string }) =>
    call<{ userId: string; roles: string[]; branchIds: string[]; designation: string | null }>(user, `/admin/employees/${id}/access`, { method: 'PATCH', body: JSON.stringify(input) }),
  status: (user: User, id: string, status: string, reason: string) => call<void>(user, `/admin/employees/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status, reason }) }),
  activityMonitor: (user: User, params: URLSearchParams) => call<ActivityMonitorPage>(user, `/admin/activity-monitor?${params}`),
  audit: (user: User, page = 1) => call<AuditPage>(user, `/admin/audit?page=${page}&limit=25`),
  acceptInvitation: (user: User, token: string) => call<AdminActor>(user, '/staff/invitations/accept', { method: 'POST', body: JSON.stringify({ token }) }),

  // Business oversight
  businessSelling: (user: User, page = 1, search?: string, status?: string) =>
    call<BusinessSellingPage>(user, `/admin/business/selling?${new URLSearchParams({ page: String(page), limit: '25', ...(search ? { search } : {}), ...(status ? { status } : {}) })}`),
  businessBuying: (user: User, page = 1, search?: string) =>
    call<BusinessBuyingPage>(user, `/admin/business/buying?${new URLSearchParams({ page: String(page), limit: '25', ...(search ? { search } : {}) })}`),
  businessInventory: (user: User, page = 1, search?: string, status?: string) =>
    call<BusinessInventoryPage>(user, `/admin/business/inventory?${new URLSearchParams({ page: String(page), limit: '25', ...(search ? { search } : {}), ...(status ? { status } : {}) })}`),
  businessFinance: (user: User) => call<BusinessFinance>(user, '/admin/business/finance'),

  // Master data
  masterData: (user: User, category?: string) =>
    call<MasterDataItem[]>(user, `/admin/master-data${category ? `?category=${encodeURIComponent(category)}` : ''}`),
  createMasterDataItem: (user: User, input: { category: string; code: string; name: string; parentCode?: string; metadata?: Record<string, unknown> }) =>
    call<MasterDataItem>(user, '/admin/master-data', { method: 'POST', body: JSON.stringify(input) }),
  updateMasterDataItem: (user: User, id: string, input: { name?: string; active?: boolean; metadata?: Record<string, unknown> }) =>
    call<MasterDataItem>(user, `/admin/master-data/${id}`, { method: 'PATCH', body: JSON.stringify(input) }),

  // Communications & Email Delivery
  communicationsOutbox: (user: User, page = 1, state?: string) =>
    call<CommunicationsOutboxPage>(user, `/admin/communications/outbox?${new URLSearchParams({ page: String(page), limit: '25', ...(state ? { state } : {}) })}`),
  communicationsTemplates: (user: User) =>
    call<CommunicationsTemplate[]>(user, '/admin/communications/templates'),
  retryEmailOutbox: (user: User, id: string) =>
    call<{ id: string; state: string }>(user, `/admin/communications/outbox/${id}/retry`, { method: 'POST' }),

  // Notifications
  notifications: (user: User, page = 1) =>
    call<{ items: any[]; total: number; unreadCount: number }>(user, `/notifications?page=${page}&limit=20`),
  unreadNotificationsCount: (user: User) =>
    call<{ count: number }>(user, '/notifications/unread-count'),
  markNotificationRead: (user: User, id: string) =>
    call<{ success: boolean }>(user, `/notifications/${id}/read`, { method: 'PATCH' }),
  markAllNotificationsRead: (user: User) =>
    call<{ success: boolean }>(user, '/notifications/read-all', { method: 'POST' }),

  // Privacy Requests
  privacyRequests: (user: User, page = 1, status?: string) =>
    call<PrivacyRequestPage>(user, `/admin/support/privacy-requests?${new URLSearchParams({ page: String(page), limit: '25', ...(status ? { status } : {}) })}`),
  privacyRequestImpact: (user: User, id: string) =>
    call<PrivacyDeletionImpact>(user, `/admin/support/privacy-requests/${id}/impact`),
  updatePrivacyRequest: (user: User, id: string, status: string, resolution?: string) =>
    call<PrivacyRequest>(user, `/admin/support/privacy-requests/${id}`, { method: 'PATCH', body: JSON.stringify({ status, ...(resolution ? { resolution } : {}) }) }),

  // Reports & Exports
  exportJobs: (user: User, page = 1) =>
    call<ExportJobPage>(user, `/admin/exports?page=${page}&limit=25`),
  createExportJob: (user: User, input: { resourceType: string; scope?: string; sensitive?: boolean; reason?: string }) =>
    call<ExportJob>(user, '/admin/exports', { method: 'POST', body: JSON.stringify(input) }),
  downloadExport: (user: User, id: string) =>
    call<{ fileContent: string; resourceType: string; format: string }>(user, `/admin/exports/${id}/download`),

  // Connect Safety & Moderation
  connectSafetyOverview: (user: User) =>
    call<ConnectSafetyOverview>(user, '/admin/connect-safety/overview'),
  connectSafetyActiveCalls: (user: User, page = 1) =>
    call<{ page: number; limit: number; total: number; items: ConnectActiveCallItem[] }>(user, `/admin/connect-safety/active-calls?page=${page}&limit=25`),
  connectSafetyMessages: (user: User, params: URLSearchParams) =>
    call<{ page: number; limit: number; total: number; canDecryptContent: boolean; items: ConnectMessageMetadataItem[] }>(user, `/admin/connect-safety/messages?${params}`),
  connectSafetyDecryptMessage: (user: User, messageId: string, reason: string) =>
    call<{ id: string; content: string; contentHash: string }>(user, `/admin/connect-safety/messages/${messageId}/view`, { method: 'POST', body: JSON.stringify({ reason }) }),
  connectSafetyCases: (user: User, params: URLSearchParams) =>
    call<{ page: number; limit: number; total: number; items: ConnectModerationCaseItem[] }>(user, `/admin/connect-safety/cases?${params}`),
  connectSafetyCaseDetail: (user: User, id: string, viewReason?: string) =>
    call<ConnectModerationCaseDetail>(user, `/admin/connect-safety/cases/${id}${viewReason ? `?viewReason=${encodeURIComponent(viewReason)}` : ''}`),
  connectSafetyApplyAction: (user: User, id: string, input: { actionType: string; reason: string; assigneeEmployeeId?: string; nextStatus?: string; durationMinutes?: number }) =>
    call<{ case: any; action: any }>(user, `/admin/connect-safety/cases/${id}/actions`, { method: 'POST', body: JSON.stringify(input) }),
  connectSafetyRequestRecording: (user: User, recordingId: string, reason: string) =>
    call<{ recordingId: string; signedToken: string; expiresInSeconds: number }>(user, `/admin/connect-safety/recordings/${recordingId}/access`, { method: 'POST', body: JSON.stringify({ reason }) }),
  connectSafetyResolveRecording: (user: User, recordingId: string, token: string) =>
    call<{ storageReference: string; storageProvider: string; sha256Checksum: string | null }>(user, `/admin/connect-safety/recordings/${recordingId}/resolve?token=${encodeURIComponent(token)}`),
  connectSafetyManagement: (user: User, page = 1) =>
    call<{ page: number; limit: number; reports: any[]; blocks: any[]; restrictedSessions: any[] }>(user, `/admin/connect-safety/management?page=${page}&limit=25`),
  connectSafetyLiftBlock: (user: User, blockId: string, reason: string) =>
    call(user, `/admin/connect-safety/blocks/${blockId}/lift`, { method: 'POST', body: JSON.stringify({ reason }) }),
  connectSafetyAuditLogs: (user: User, params: URLSearchParams) =>
    call<{ page: number; limit: number; total: number; items: Array<{ id: string; actorReference: string; employeeName: string; action: string; resourceType: string; resourceId: string; reason: string; integrityHash: string; timestamp: string }> }>(user, `/admin/connect-safety/audit-logs?${params}`),
  connectSafetyPolicy: (user: User) =>
    call<Record<string, any>>(user, '/admin/connect-safety/policy'),
  connectSafetyUpdatePolicy: (user: User, content: Record<string, unknown>, reason: string) =>
    call<Record<string, any>>(user, '/admin/connect-safety/policy', { method: 'PUT', body: JSON.stringify({ content, reason }) }),
  connectSafetyRunRetention: (user: User, reason: string) =>
    call<{ expiredMessagesRedacted: number; expiredIpSignalsScrubbed: number; expiredRecordingsDeleted: number; expiredSessionsClosed: number }>(user, '/admin/connect-safety/retention/sweep', { method: 'POST', body: JSON.stringify({ reason }) }),

  // Festival Experience Approval & Publishing
  festivals: (user: User, status?: FestivalStatus) =>
    call<{ items: FestivalCampaignDto[] }>(user, `/admin/festivals${status ? `?status=${encodeURIComponent(status)}` : ''}`),
  festivalDetail: (user: User, id: string) =>
    call<FestivalCampaignDto>(user, `/admin/festivals/${id}`),
  approveFestival: (user: User, id: string, reason?: string) =>
    call<FestivalCampaignDto>(user, `/admin/festivals/${id}/approve`, { method: 'POST', body: JSON.stringify(reason ? { reason } : {}) }),
  rejectFestival: (user: User, id: string, reason: string) =>
    call<FestivalCampaignDto>(user, `/admin/festivals/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }),
  publishFestival: (user: User, id: string) =>
    call<FestivalCampaignDto>(user, `/admin/festivals/${id}/publish`, { method: 'POST' }),
  pauseFestival: (user: User, id: string, reason?: string) =>
    call<FestivalCampaignDto>(user, `/admin/festivals/${id}/pause`, { method: 'POST', body: JSON.stringify(reason ? { reason } : {}) }),
  resumeFestival: (user: User, id: string) =>
    call<FestivalCampaignDto>(user, `/admin/festivals/${id}/resume`, { method: 'POST' }),
  cancelFestival: (user: User, id: string, reason?: string) =>
    call<FestivalCampaignDto>(user, `/admin/festivals/${id}/cancel`, { method: 'POST', body: JSON.stringify(reason ? { reason } : {}) }),
  updateFestivalPriority: (user: User, id: string, priority: number, reason: string) =>
    call<FestivalCampaignDto>(user, `/admin/festivals/${id}/priority`, { method: 'PATCH', body: JSON.stringify({ priority, reason }) }),

  // Brand Social Links & Official YouTube Channel
  youtubeConfig: (user: User) =>
    call<{
      channelKey: 'youtube';
      configured: boolean;
      channelName: string;
      displayName: string;
      channelHandle: string | null;
      channelUrl: string | null;
      profileVisible: boolean;
      onboardingVisible: boolean;
      invitationHeading: string;
      invitationDescription: string;
      ctaLabel: string;
      frequencyPolicy: 'ONCE_AFTER_SIGNUP' | 'ALLOW_ONE_REMINDER' | 'DISABLED';
      publishedAt: string | null;
      updatedAt: string | null;
      stats: { shown: number; openedChannel: number; dismissed: number; remindLater: number };
    }>(user, '/admin/social-links/youtube'),
  saveYoutubeConfig: (user: User, input: Record<string, unknown>) =>
    call(user, '/admin/social-links/youtube', { method: 'PUT', body: JSON.stringify(input) }),
};
