import type { WebUiPanelContext, WebUi, WebUiFormat } from 'cortico/web/shared/client-panel.ts';

// The standalone page implements only the primitives used by Compass.
export type CompassContext = Pick<WebUiPanelContext, 'root' | 'language' | 'invoke' | 'signal' | 'memo' | 'timeout' | 'own'> & {
  ui: Pick<WebUi, 'h' | 'button' | 'select' | 'input' | 'checkbox' | 'segmented' | 'section' | 'toast' | 'confirm'
    | 'placeholder' | 'copyButton' | 'drawer' | 'lightbox' | 'kv' | 'chip' | 'pill' | 'msgline' | 'disable' | 'busy'>
    & { fmt: Pick<WebUiFormat, 'count' | 'bytes'> };
  standalone?: 'web' | 'overlay' | 'file';
};
