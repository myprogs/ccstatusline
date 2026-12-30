import {
    afterEach,
    describe,
    expect,
    it
} from 'vitest';

import type { RenderContext } from '../../types/RenderContext';
import { DEFAULT_SETTINGS } from '../../types/Settings';
import type { WidgetItem } from '../../types/Widget';
import { OpenRouterBalanceWidget } from '../OpenRouterBalance';

const originalBaseUrl = process.env.ANTHROPIC_BASE_URL;

function restoreBaseUrl(): void {
    if (originalBaseUrl === undefined) {
        delete process.env.ANTHROPIC_BASE_URL;
    } else {
        process.env.ANTHROPIC_BASE_URL = originalBaseUrl;
    }
}

function render(item: WidgetItem, context: RenderContext): string | null {
    return new OpenRouterBalanceWidget().render(item, context, DEFAULT_SETTINGS);
}

describe('OpenRouter balance widget', () => {
    afterEach(() => {
        restoreBaseUrl();
    });

    it('renders the remaining balance for OpenRouter', () => {
        process.env.ANTHROPIC_BASE_URL = 'https://openrouter.ai/api';
        expect(render(
            { id: 'balance', type: 'openrouter-balance' },
            { openRouterBalanceData: { balance: 19.3421472 } }
        )).toBe('OR $19.34');
        expect(render(
            { id: 'balance', type: 'openrouter-balance', rawValue: true },
            { openRouterBalanceData: { balance: 0 } }
        )).toBe('$0.00');
    });

    it('renders nothing without balance data', () => {
        process.env.ANTHROPIC_BASE_URL = 'https://openrouter.ai/api';
        expect(render({ id: 'balance', type: 'openrouter-balance' }, {})).toBeNull();
    });

    it('renders nothing outside the OpenRouter API', () => {
        process.env.ANTHROPIC_BASE_URL = 'https://api.anthropic.com';
        expect(render(
            { id: 'balance', type: 'openrouter-balance' },
            { openRouterBalanceData: { balance: 19.34 } }
        )).toBeNull();
    });
});
