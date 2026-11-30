import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { getApiBase } from './api.js';

describe('getApiBase', () => {
  const originalEnv = import.meta.env.VITE_API_URL;
  const originalLocation = window.location;

  beforeEach(() => {
    delete window.location;
    window.location = new URL('https://loan.dinacreator.space');
  });

  afterEach(() => {
    import.meta.env.VITE_API_URL = originalEnv;
    window.location = originalLocation;
  });

  it('returns empty string when VITE_API_URL is unset', () => {
    delete import.meta.env.VITE_API_URL;
    expect(getApiBase()).toBe('');
  });

  it('returns empty string when VITE_API_URL matches window.location.host without protocol', () => {
    import.meta.env.VITE_API_URL = 'loan.dinacreator.space';
    expect(getApiBase()).toBe('');
  });

  it('returns empty string when VITE_API_URL matches window.location.host with protocol and trailing slash', () => {
    import.meta.env.VITE_API_URL = 'https://loan.dinacreator.space/';
    expect(getApiBase()).toBe('');
  });

  it('returns the external origin when VITE_API_URL points to a different host', () => {
    import.meta.env.VITE_API_URL = 'https://api.dinacreator.space';
    expect(getApiBase()).toBe('https://api.dinacreator.space');
  });

  it('auto-prepends https:// when external domain lacks protocol', () => {
    import.meta.env.VITE_API_URL = 'api.dinacreator.space';
    expect(getApiBase()).toBe('https://api.dinacreator.space');
  });
});
