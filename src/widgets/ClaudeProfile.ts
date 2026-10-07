import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    Widget,
    WidgetEditorDisplay,
    WidgetItem
} from '../types/Widget';
import { getClaudeConfigProfileLabel } from '../utils/claude-settings';

export class ClaudeProfileWidget implements Widget {
    getDefaultColor(): string { return 'magenta'; }
    getDescription(): string { return 'Shows which Claude profile is active (derived from CLAUDE_CONFIG_DIR); hidden for the default ~/.claude profile'; }
    getDisplayName(): string { return 'Claude Profile'; }
    getCategory(): string { return 'Session'; }
    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return { displayText: this.getDisplayName() };
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        if (context.isPreview) {
            return this.format('work', item);
        }

        const label = getClaudeConfigProfileLabel();
        return label ? this.format(label, item) : null;
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(item: WidgetItem): boolean { return true; }

    private format(label: string, item: WidgetItem): string {
        return item.rawValue ? label : `[${label}]`;
    }
}
