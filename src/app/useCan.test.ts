import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { signOut } from '../api/session';
import { signInAs } from '../test/render';
import { canOf, useCan } from './useCan';

afterEach(() => signOut('user'));

describe('useCan', () => {
  it('viewer none, editor all, token {mint:true, mintPublish:false}', async () => {
    await signInAs('viewer');
    expect(renderHook(() => useCan()).result.current).toEqual({ write: false, mint: false, mintPublish: false });
    await signInAs('editor');
    expect(renderHook(() => useCan()).result.current).toEqual({ write: true, mint: true, mintPublish: true });
    await signInAs('token');
    expect(renderHook(() => useCan()).result.current).toEqual({ write: false, mint: true, mintPublish: false });
  });

  it('signed out can do nothing', () => {
    expect(renderHook(() => useCan()).result.current).toEqual({ write: false, mint: false, mintPublish: false });
    expect(canOf(undefined)).toEqual({ write: false, mint: false, mintPublish: false });
  });
});
