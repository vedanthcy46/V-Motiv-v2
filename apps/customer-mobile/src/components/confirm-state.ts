export type ConfirmTone = 'primary' | 'danger' | 'warning';

export type ConfirmIconName = 'trash' | 'shield' | 'logout' | 'warning' | 'check' | 'qr';

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  tone?: ConfirmTone;
  icon?: ConfirmIconName;
  /** Optional async work executed inside the modal with a busy spinner before resolving true. */
  onConfirm?: () => void | Promise<void>;
}

export interface QueuedConfirmRequest {
  id: number;
  options: Required<Pick<ConfirmOptions, 'title' | 'message' | 'confirmText' | 'cancelText' | 'tone' | 'icon'>> &
    Pick<ConfirmOptions, 'onConfirm'>;
  resolve: (confirmed: boolean) => void;
}

let nextRequestId = 1;

export function normalizeConfirmOptions(options: ConfirmOptions): QueuedConfirmRequest['options'] {
  const tone: ConfirmTone = options.tone ?? 'primary';
  const defaultIcon: ConfirmIconName =
    tone === 'danger' ? 'warning' : tone === 'warning' ? 'shield' : 'check';

  return {
    title: options.title,
    message: options.message,
    confirmText: options.confirmText ?? (tone === 'danger' ? 'Yes, Continue' : 'Confirm'),
    cancelText: options.cancelText ?? 'Cancel',
    tone,
    icon: options.icon ?? defaultIcon,
    onConfirm: options.onConfirm,
  };
}

export function enqueueConfirmRequest(
  queue: QueuedConfirmRequest[],
  options: ConfirmOptions,
  resolve: (confirmed: boolean) => void,
): QueuedConfirmRequest[] {
  return [
    ...queue,
    {
      id: nextRequestId++,
      options: normalizeConfirmOptions(options),
      resolve,
    },
  ];
}

export function dequeueConfirmRequest(
  queue: QueuedConfirmRequest[],
): { current: QueuedConfirmRequest | null; rest: QueuedConfirmRequest[] } {
  if (!queue.length) return { current: null, rest: [] };
  const [current, ...rest] = queue;
  return { current: current ?? null, rest };
}

export function resolveHeadConfirmRequest(
  queue: QueuedConfirmRequest[],
  expectedId: number,
): { target: QueuedConfirmRequest | null; rest: QueuedConfirmRequest[] } {
  const head = queue[0];
  if (!head || head.id !== expectedId) {
    return { target: null, rest: queue };
  }
  return { target: head, rest: queue.slice(1) };
}

export function addPortalId(portals: number[], id: number): number[] {
  return portals.includes(id) ? portals : [...portals, id];
}

export function removePortalId(portals: number[], id: number): number[] {
  if (!portals.includes(id)) return portals;
  return portals.filter((p) => p !== id);
}
