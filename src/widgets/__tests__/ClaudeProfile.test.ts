import * as os from 'os';
import * as path from 'path';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi
} from 'vitest';

import type {
    RenderContext,
    WidgetItem
} from '../../types';
import { DEFAULT_SETTINGS } from '../../types/Settings';
import { ClaudeProfileWidget } from '../ClaudeProfile';

const ORIGINAL_CLAUDE_CONFIG_DIR = process.env.CLAUDE_CONFIG_DIR;

function render(options: {
    rawValue?: boolean;
    isPreview?: boolean;
} = {}): string | null {
    const {
        rawValue = false,
        isPreview = false
    } = options;

    const widget = new ClaudeProfileWidget();
    const context: RenderContext = { isPreview };
    const item: WidgetItem = {
        id: 'claude-profile',
        type: 'claude-profile',
        rawValue
    };

    return widget.render(item, context, DEFAULT_SETTINGS);
}

describe('ClaudeProfileWidget', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        delete process.env.CLAUDE_CONFIG_DIR;
    });

    afterEach(() => {
        if (ORIGINAL_CLAUDE_CONFIG_DIR === undefined) {
            delete process.env.CLAUDE_CONFIG_DIR;
        } else {
            process.env.CLAUDE_CONFIG_DIR = ORIGINAL_CLAUDE_CONFIG_DIR;
        }

        vi.restoreAllMocks();
    });

    it('returns bracketed preview text in preview mode', () => {
        expect(render({ isPreview: true })).toBe('[work]');
    });

    it('returns raw preview text in preview mode when rawValue is enabled', () => {
        expect(render({ isPreview: true, rawValue: true })).toBe('work');
    });

    it('renders nothing for the default profile when CLAUDE_CONFIG_DIR is unset', () => {
        expect(render()).toBeNull();
    });

    it('renders nothing when CLAUDE_CONFIG_DIR points to the default ~/.claude', () => {
        process.env.CLAUDE_CONFIG_DIR = path.join(os.homedir(), '.claude');

        expect(render()).toBeNull();
    });

    it('shows the profile name derived from a non-default CLAUDE_CONFIG_DIR', () => {
        process.env.CLAUDE_CONFIG_DIR = path.join(os.tmpdir(), '.claude-vchain');

        expect(render()).toBe('[vchain]');
        expect(render({ rawValue: true })).toBe('vchain');
    });
});
