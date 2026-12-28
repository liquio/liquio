import type React from 'react';
import type { Translate } from 'react-translate';

// The pop-up of the link is built by Quill and labelled by CSS generated content, so the
// texts reach `assets/css/main.css` as custom properties holding quoted CSS strings.
const LABEL_KEYS = {
  '--ql-link-enter': 'LinkTooltipEnterLink',
  '--ql-link-save': 'LinkTooltipSave',
  '--ql-link-visit': 'LinkTooltipVisitUrl',
  '--ql-link-edit': 'LinkTooltipEdit',
  '--ql-link-remove': 'LinkTooltipRemove',
};

// Texts can be changed in the admin panel, so anything that would end the string is escaped.
const toCssString = (text: string): string =>
  `"${text
    .replace(/["\\]/g, '\\$&')
    .replace(/[\n\r\f]/g, (char) => `\\${char.charCodeAt(0).toString(16)} `)}"`;

export default (t: Translate): React.CSSProperties =>
  Object.fromEntries(
    Object.entries(LABEL_KEYS).map(([property, key]) => [property, toCssString(String(t(key)))]),
  );
