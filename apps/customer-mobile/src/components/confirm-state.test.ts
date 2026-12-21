import { describe, expect, it, vi } from 'vitest';
import {
  addPortalId,
  dequeueConfirmRequest,
  enqueueConfirmRequest,
  normalizeConfirmOptions,
  removePortalId,
  resolveHeadConfirmRequest,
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

  it('resolves head request synchronously by expected ID and ignores duplicate dismissal', () => {
    let queue: QueuedConfirmRequest[] = [];
    const r1 = vi.fn();
    const r2 = vi.fn();

    queue = enqueueConfirmRequest(queue, { title: 'Add Car', message: 'Add?' }, r1);
    queue = enqueueConfirmRequest(queue, { title: 'Next Action', message: 'Next?' }, r2);

    const firstId = queue[0]!.id;
    const hit = resolveHeadConfirmRequest(queue, firstId);
    expect(hit.target?.id).toBe(firstId);
    hit.target?.resolve(true);
    expect(r1).toHaveBeenCalledTimes(1);
    expect(r1).toHaveBeenCalledWith(true);
    expect(hit.rest).toHaveLength(1);

    // Duplicate tap referencing the already-dismissed firstId must NOT resolve the queued second item
    const dup = resolveHeadConfirmRequest(hit.rest, firstId);
    expect(dup.target).toBeNull();
    expect(dup.rest).toBe(hit.rest);
    expect(r2).not.toHaveBeenCalled();
  });

  it('keeps portal ID lists referentially stable when adding duplicates or removing missing IDs', () => {
    const empty: number[] = [];
    expect(removePortalId(empty, 1)).toBe(empty);

    const one = addPortalId(empty, 1);
    expect(one).toEqual([1]);
    expect(addPortalId(one, 1)).toBe(one);

    const two = addPortalId(one, 2);
    expect(two).toEqual([1, 2]);
    expect(removePortalId(two, 99)).toBe(two);
    expect(removePortalId(two, 2)).toEqual([1]);
  });
});
