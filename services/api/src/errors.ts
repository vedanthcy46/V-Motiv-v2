export class HttpError extends Error {
  constructor(public status: number, public code: string, message?: string) {
    super(message || code);
  }
}

export const ACCOUNT_DELETED_MESSAGE =
  'Account is deleted and unable to recover. Kindly login through another account.';

export function assertAccountActive(user: { status: string }) {
  if (user.status === 'DEACTIVATED') {
    throw new HttpError(403, 'ACCOUNT_DELETED', ACCOUNT_DELETED_MESSAGE);
  }
  if (user.status !== 'ACTIVE') {
    throw new HttpError(403, 'ACCOUNT_INACTIVE');
  }
}

