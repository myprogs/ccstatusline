import {
    afterEach,
    describe,
    expect,
    it,
    vi
} from 'vitest';

import * as openRouterBalanceFetch from '../openrouter-balance-fetch';
import { prefetchOpenRouterBalanceDataIfNeeded } from '../openrouter-balance-prefetch';

const originalBaseUrl = process.env.ANTHROPIC_BASE_URL;

function restoreBaseUrl(): void {
    if (originalBaseUrl === undefined) {
        delete process.env.ANTHROPIC_BASE_URL;
    } else {
        process.env.ANTHROPIC_BASE_URL = originalBaseUrl;
    }
}

afterEach(() => {
    vi.restoreAllMocks();
    restoreBaseUrl();
});

describe('OpenRouter credits API', () => {
    it('calculates the remaining balance from the real response shape', () => {
        const body = JSON.stringify({ data: { total_credits: 20, total_usage: 0.6578528 } });
        expect(openRouterBalanceFetch.__testing.parseOpenRouterCreditsApiResponse(body)).toEqual({ balance: 19.3421472 });
    });

    it.each([
        '{}',
        '{"data":{}}',
        'not JSON'
    ])('rejects a response without credits data: %s', (body) => {
        expect(openRouterBalanceFetch.__testing.parseOpenRouterCreditsApiResponse(body)).toBeNull();
    });

    it('uses the official endpoint and bearer authentication', () => {
        const options = openRouterBalanceFetch.__testing.getOpenRouterCreditsRequestOptions('secret-token', {});
        expect(options).toMatchObject({
            hostname: 'openrouter.ai',
            path: '/api/v1/credits',
            method: 'GET',
            headers: { Authorization: 'Bearer secret-token' },
            timeout: 2000
        });
    });

    it('prefers an explicit OpenRouter key and supports the inherited orc token', () => {
        expect(openRouterBalanceFetch.__testing.resolveOpenRouterToken({
            OPENROUTER_API_KEY: ' explicit ',
            ANTHROPIC_AUTH_TOKEN: ' inherited '
        })).toBe('explicit');
        expect(openRouterBalanceFetch.__testing.resolveOpenRouterToken({ ANTHROPIC_AUTH_TOKEN: ' inherited ' })).toBe('inherited');
    });
});

describe('OpenRouter balance prefetch', () => {
    it('fetches once for balance widgets on the OpenRouter API', async () => {
        process.env.ANTHROPIC_BASE_URL = 'https://openrouter.ai/api';
        const fetch = vi.spyOn(openRouterBalanceFetch, 'fetchOpenRouterBalanceData').mockResolvedValue({ balance: 19.34 });
        const lines = [[{ id: 'balance', type: 'openrouter-balance' }]];

        expect(await prefetchOpenRouterBalanceDataIfNeeded(lines)).toEqual({ balance: 19.34 });
        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('does not fetch for another provider or without balance widgets', async () => {
        const fetch = vi.spyOn(openRouterBalanceFetch, 'fetchOpenRouterBalanceData');
        process.env.ANTHROPIC_BASE_URL = 'https://api.anthropic.com';
        expect(await prefetchOpenRouterBalanceDataIfNeeded([[{ id: 'balance', type: 'openrouter-balance' }]])).toBeNull();

        process.env.ANTHROPIC_BASE_URL = 'https://openrouter.ai/api';
        expect(await prefetchOpenRouterBalanceDataIfNeeded([[{ id: 'model', type: 'model' }]])).toBeNull();
        expect(fetch).not.toHaveBeenCalled();
    });
});
