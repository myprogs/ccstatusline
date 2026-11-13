import {
    afterEach,
    describe,
    expect,
    it,
    vi
} from 'vitest';

import * as kimiUsageFetch from '../kimi-usage-fetch';
import { prefetchKimiUsageDataIfNeeded } from '../kimi-usage-prefetch';

const originalBaseUrl = process.env.ANTHROPIC_BASE_URL;

function stubBaseUrl(key: string, value: string): void {
    process.env[key] = value;
}

function restoreBaseUrl(): void {
    if (originalBaseUrl === undefined) {
        delete process.env.ANTHROPIC_BASE_URL;
    } else {
        process.env.ANTHROPIC_BASE_URL = originalBaseUrl;
    }
}

describe('Kimi usage prefetch', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        restoreBaseUrl();
    });

    it('fetches once for Kimi widgets on the Kimi API', async () => {
        stubBaseUrl('ANTHROPIC_BASE_URL', 'https://api.kimi.ai/coding/');
        const fetch = vi.spyOn(kimiUsageFetch, 'fetchKimiUsageData').mockResolvedValue({ sessionUsage: 51.05 });
        const lines = [[
            { id: 'session', type: 'kimi-session-usage' },
            { id: 'month', type: 'kimi-monthly-usage' }
        ]];

        expect(await prefetchKimiUsageDataIfNeeded(lines)).toEqual({ sessionUsage: 51.05 });
        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('does not fetch for another provider or without Kimi widgets', async () => {
        const fetch = vi.spyOn(kimiUsageFetch, 'fetchKimiUsageData');
        stubBaseUrl('ANTHROPIC_BASE_URL', 'https://api.anthropic.com');
        expect(await prefetchKimiUsageDataIfNeeded([[{ id: 'session', type: 'kimi-session-usage' }]])).toBeNull();

        stubBaseUrl('ANTHROPIC_BASE_URL', 'https://api.kimi.ai/coding/');
        expect(await prefetchKimiUsageDataIfNeeded([[{ id: 'model', type: 'model' }]])).toBeNull();
        expect(fetch).not.toHaveBeenCalled();
    });
});
