import {afterEach, describe, expect, it, vi} from 'vitest';
import {act, renderHook} from '@testing-library/react';
import {FLASH_DURATION, useFlash} from '@/components/useFlash';

describe('useFlash', () => {
  afterEach(() => vi.useRealTimers());

  it('is on for a moment after a flash, and a second flash starts the moment over', () => {
    vi.useFakeTimers();
    const {result} = renderHook(() => useFlash());
    expect(result.current[0]).toBe(false);

    act(() => result.current[1]());
    expect(result.current[0]).toBe(true);
    act(() => {
      vi.advanceTimersByTime(FLASH_DURATION - 500);
    });
    act(() => result.current[1]());
    act(() => {
      vi.advanceTimersByTime(FLASH_DURATION - 500);
    });
    expect(result.current[0]).toBe(true);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(result.current[0]).toBe(false);
  });

  it('stops its timer when the component goes', () => {
    vi.useFakeTimers();
    const {result, unmount} = renderHook(() => useFlash(1000));
    act(() => result.current[1]());
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
