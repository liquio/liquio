/**
 * Validator error.
 */
export class ValidatorError {
  dataPath: any;
  message: any;
  validationParam: any;

  /**
   * Validation error constructor.
   * @param {object} ajvError AJV error.
   */
  constructor(ajvError) {
    // Define params.
    this.dataPath = ValidatorError.toDataPath(ajvError.instancePath ?? '');
    this.validationParam = Object.values(ajvError.params)[0];
    this.message = ValidatorError.toLegacyMessage(ajvError);
  }

  /**
   * Convert AJV 8 message to the AJV 6 wording.
   * @param {object} ajvError AJV error.
   * @returns {any} Legacy message.
   */
  private static toLegacyMessage(ajvError): any {
    const message = ajvError.message;
    if (typeof message !== 'string') return message;
    switch (ajvError.keyword) {
      case 'minLength':
        return `should NOT be shorter than ${ajvError.params?.limit} characters`;
      case 'maxLength':
        return `should NOT be longer than ${ajvError.params?.limit} characters`;
      case 'contains':
        return 'should contain a valid item';
      case 'propertyNames':
        return `property name '${ajvError.params?.propertyName}' is invalid`;
      default:
        return message.replace(/^must\b/, 'should');
    }
  }

  /**
   * Convert AJV JSON pointer (`/a/0/b`) to the legacy path format (`a[0].b`).
   * @param {string} instancePath JSON pointer.
   * @returns {string} Legacy data path.
   */
  private static toDataPath(instancePath: string): string {
    const segments = instancePath
      .split('/')
      .slice(1)
      .map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'));
    return segments
      .map((s, i) => {
        if (/^\d+$/.test(s)) return `[${s}]`;
        if (/^[a-z$_][a-z$_0-9]*$/i.test(s)) return i ? `.${s}` : s;
        return `['${s.replace(/'/g, "\\'")}']`;
      })
      .join('');
  }
}
