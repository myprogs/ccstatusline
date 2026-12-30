import type { RenderContext } from '../types/RenderContext';
import type { Settings } from '../types/Settings';
import type {
    Widget,
    WidgetEditorDisplay,
    WidgetItem
} from '../types/Widget';
import { isOpenRouterApiProvider } from '../utils/usage-provider';

export class OpenRouterBalanceWidget implements Widget {
    getDefaultColor(): string { return 'brightGreen'; }
    getDescription(): string { return 'Shows the remaining OpenRouter credit balance'; }
    getDisplayName(): string { return 'OpenRouter Balance'; }
    getCategory(): string { return 'Usage'; }

    getEditorDisplay(item: WidgetItem): WidgetEditorDisplay {
        return { displayText: this.getDisplayName() };
    }

    render(item: WidgetItem, context: RenderContext, settings: Settings): string | null {
        if (context.isPreview) {
            return item.rawValue ? '$19.34' : 'OR $19.34';
        }

        if (!isOpenRouterApiProvider()) {
            return null;
        }

        const balance = context.openRouterBalanceData?.balance;
        if (balance === undefined) {
            return null;
        }

        const formattedBalance = `$${balance.toFixed(2)}`;
        return item.rawValue ? formattedBalance : `OR ${formattedBalance}`;
    }

    supportsRawValue(): boolean { return true; }
    supportsColors(item: WidgetItem): boolean { return true; }
}
