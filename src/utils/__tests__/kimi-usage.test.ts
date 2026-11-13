import {
    describe,
    expect,
    it
} from 'vitest';

import {
    __testing,
    type KimiUsageData
} from '../kimi-usage-fetch';
import {
    resolveKimiMonthlyUsageWindow,
    resolveKimiSessionUsageWindow
} from '../kimi-usage-windows';

const REAL_RESPONSE = JSON.stringify({
    limits: [{
        window: { duration: 300, timeUnit: 'TIME_UNIT_MINUTE' },
        detail: {
            limit: '100',
            used: '51',
            remaining: '49',
            resetTime: '2026-11-13T17:26:38.711957Z'
        }
    }],
    usages: {
        limit_5h: { used_ratio: 0.5105, reset_time: '2026-11-13T17:26:38Z' },
        limit_month_total: { used_ratio: 0.0278, reset_time: '2026-12-14T00:00:00Z' },
        limit_month_code: { used_ratio: 0.0278, reset_time: '2026-12-14T00:00:00Z' }
    }
});

describe('Kimi usage API', () => {
    it('parses five-hour and monthly limits from the real response shape', () => {
        const parsed = __testing.parseKimiUsageApiResponse(REAL_RESPONSE);
        expect(parsed).toMatchObject({
            sessionResetAt: '2026-11-13T17:26:38Z',
            monthlyResetAt: '2026-12-14T00:00:00Z',
            monthlyCodeResetAt: '2026-12-14T00:00:00Z'
        });
        expect(parsed?.sessionUsage).toBeCloseTo(51.05, 10);
        expect(parsed?.monthlyUsage).toBeCloseTo(2.78, 10);
        expect(parsed?.monthlyCodeUsage).toBeCloseTo(2.78, 10);
    });

    it.each([
        '{}',
        '{"usages":{}}',
        'not JSON'
    ])('rejects a response without usage data: %s', (body) => {
        expect(__testing.parseKimiUsageApiResponse(body)).toBeNull();
    });

    it('uses the verified official endpoint and bearer authentication', () => {
        const options = __testing.getKimiUsageRequestOptions('secret-token', {});
        expect(options).toMatchObject({
            hostname: 'api.kimi.com',
            path: '/coding/v1/usages',
            method: 'GET',
            headers: { Authorization: 'Bearer secret-token' }
        });
    });

    it('prefers an explicit Kimi key and supports the inherited kc token', () => {
        expect(__testing.resolveKimiToken({
            KIMI_API_KEY: ' explicit ',
            ANTHROPIC_AUTH_TOKEN: ' inherited '
        })).toBe('explicit');
        expect(__testing.resolveKimiToken({ ANTHROPIC_AUTH_TOKEN: ' inherited ' })).toBe('inherited');
    });
});

describe('Kimi usage windows', () => {
    it('uses a five-hour session window', () => {
        const data: KimiUsageData = { sessionResetAt: '2026-11-13T17:26:38Z' };
        const window = resolveKimiSessionUsageWindow(data, Date.parse('2026-11-13T15:56:38Z'));
        expect(window).toMatchObject({
            sessionDurationMs: 5 * 60 * 60 * 1000,
            elapsedMs: 3 * 60 * 60 * 1000 + 30 * 60 * 1000,
            remainingMs: 90 * 60 * 1000
        });
    });

    it('derives the monthly window from the previous monthly reset', () => {
        const data: KimiUsageData = { monthlyResetAt: '2026-12-14T00:00:00Z' };
        const window = resolveKimiMonthlyUsageWindow(data, Date.parse('2026-11-29T00:00:00Z'));
        expect(window).toMatchObject({
            sessionDurationMs: 30 * 24 * 60 * 60 * 1000,
            elapsedPercent: 50,
            remainingPercent: 50
        });
    });
});
