import {
    describe,
    expect,
    it
} from 'vitest';

import type { WidgetItem } from '../../types/Widget';
import {
    filterUsageProviderWidgets,
    getUsageApiProvider
} from '../usage-provider';

describe('usage provider', () => {
    it.each([
        { baseUrl: undefined, expected: 'anthropic' },
        { baseUrl: 'https://api.anthropic.com', expected: 'anthropic' },
        { baseUrl: 'https://api.kimi.ai/coding/', expected: 'kimi' },
        { baseUrl: 'https://api.kimi.com/coding/', expected: 'kimi' },
        { baseUrl: 'https://api.kimi.ai.evil.example/coding/', expected: 'other' },
        { baseUrl: 'not a URL', expected: 'other' },
        { baseUrl: 'https://example.com', expected: 'other' }
    ])('detects $expected for $baseUrl', ({ baseUrl, expected }) => {
        expect(getUsageApiProvider({ ANTHROPIC_BASE_URL: baseUrl })).toBe(expected);
    });

    const lines: WidgetItem[][] = [[
        { id: 'model', type: 'model' },
        { id: 'context', type: 'context-percentage' },
        { id: 'claude-separator', type: 'separator', metadata: { provider: 'anthropic' } },
        { id: 'fable-label', type: 'custom-text', customText: 'F ', metadata: { provider: 'anthropic' } },
        { id: 'session', type: 'session-usage' },
        { id: 'weekly', type: 'weekly-usage' },
        { id: 'kimi-separator', type: 'separator', metadata: { provider: 'kimi' } },
        { id: 'kimi-label', type: 'custom-text', customText: 'K ', metadata: { provider: 'kimi' } },
        { id: 'kimi-session', type: 'kimi-session-usage' },
        { id: 'kimi-month', type: 'kimi-monthly-usage' }
    ]];

    it('keeps only Anthropic limits and provider-neutral widgets for Claude', () => {
        expect(filterUsageProviderWidgets(lines, {}).flat().map(item => item.id)).toEqual([
            'model',
            'context',
            'claude-separator',
            'fable-label',
            'session',
            'weekly'
        ]);
    });

    it('keeps only Kimi limits and provider-neutral widgets for kc', () => {
        expect(filterUsageProviderWidgets(lines, { ANTHROPIC_BASE_URL: 'https://api.kimi.ai/coding/' }).flat().map(item => item.id)).toEqual([
            'model',
            'context',
            'kimi-separator',
            'kimi-label',
            'kimi-session',
            'kimi-month'
        ]);
    });

    it('hides provider-specific limits for an unknown API without touching other widgets', () => {
        expect(filterUsageProviderWidgets(lines, { ANTHROPIC_BASE_URL: 'https://example.com' }).flat().map(item => item.id)).toEqual([
            'model',
            'context'
        ]);
    });
});
