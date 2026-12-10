import { describe, expect, it, vi } from 'vitest';
import {
  dequeueConfirmRequest,
  enqueueConfirmRequest,
  normalizeConfirmOptions,
  type QueuedConfirmRequest,
} from './confirm-state';

describe('Common Confirmation Module State & Queue', () => {
  it('normalizes defaults based on confirmation tone', () => {
    const primary = normalizeConfirmOptions({
      title: 'Confirm Action',
      message: 'Proceed?',
    });
    expect(primary.confirmText).toBe('Confirm');
    expect(primary.cancelText).toBe('Cancel');
    expect(primary.tone).toBe('primary');
    expect(primary.icon).toBe('check');

    const danger = normalizeConfirmOptions({
      title: 'Revoke Sticker',
      message: 'Permanent action',
      tone: 'danger',
    });
    expect(danger.confirmText).toBe('Yes, Continue');
    expect(danger.icon).toBe('warning');
  });

  it('queues concurrent confirmation requests FIFO and resolves sequentially', () => {
    let queue: QueuedConfirmRequest[] = [];
    const r1 = vi.fn();
    const r2 = vi.fn();

    queue = enqueueConfirmRequest(queue, { title: 'First', message: 'First msg', tone: 'danger', icon: 'trash' }, r1);
    queue = enqueueConfirmRequest(queue, { title: 'Second', message: 'Second msg', tone: 'warning', icon: 'shield' }, r2);
    expect(queue).toHaveLength(2);

    const step1 = dequeueConfirmRequest(queue);
    expect(step1.current?.options.title).toBe('First');
    expect(step1.current?.options.icon).toBe('trash');
    step1.current?.resolve(true);
    expect(r1).toHaveBeenCalledWith(true);

    const step2 = dequeueConfirmRequest(step1.rest);
    expect(step2.current?.options.title).toBe('Second');
    step2.current?.resolve(false);
    expect(r2).toHaveBeenCalledWith(false);
    expect(step2.rest).toHaveLength(0);
  });
});
