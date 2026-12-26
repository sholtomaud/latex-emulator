import { BaseComponent } from '../../core/base-component.ts';
import type { PreviewFrame } from '../../render/preview-frame.ts';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  ZOOM_LEVELS,
  parseZoom,
  percent,
} from '../../render/zoom.ts';
import template from './preview-zoom.html?raw';
import style from './preview-zoom.css?raw';

const MODES = {
  auto: 'Automatic',
  width: 'Page width',
  text: 'Text width',
} as const;

/**
 * The zoom bar above the document (#127), the same in the app and in
 * <latex-document>. The PreviewFrame it is given holds the zoom; the bar
 * only shows and changes it.
 */
export class PreviewZoomComponent extends BaseComponent {
  static tagName = 'preview-zoom';

  constructor() {
    super(template, style);
  }

  connect(preview: PreviewFrame) {
    const out = this.querySelector<HTMLButtonElement>('.zoom-out')!;
    const into = this.querySelector<HTMLButtonElement>('.zoom-in')!;
    const select = this.querySelector<HTMLSelectElement>('.zoom-level')!;

    const modes = Object.entries(MODES).map(
      ([value, label]) => new Option(label, value)
    );
    // A pinch stops between the levels: its percentage, never on offer.
    const between = new Option('', 'between');
    between.hidden = true;
    select.replaceChildren(
      ...modes,
      ...ZOOM_LEVELS.map((level) => new Option(percent(level), String(level))),
      between
    );

    const show = () => {
      const { zoom, scale } = preview;
      for (const option of modes) {
        const label = MODES[option.value as keyof typeof MODES];
        option.textContent =
          option.value === zoom ? `${label} (${percent(scale)})` : label;
      }
      between.textContent = percent(scale);
      select.value = String(zoom);
      if (select.selectedIndex < 0) select.value = between.value;
      out.disabled = scale <= MIN_ZOOM;
      into.disabled = scale >= MAX_ZOOM;
    };
    out.addEventListener('click', () => preview.stepZoom(-1));
    into.addEventListener('click', () => preview.stepZoom(1));
    select.addEventListener('change', () =>
      preview.setZoom(parseZoom(select.value))
    );
    preview.addEventListener('zoom', show);
    show();
  }
}

if (!customElements.get(PreviewZoomComponent.tagName)) {
  customElements.define(PreviewZoomComponent.tagName, PreviewZoomComponent);
}
