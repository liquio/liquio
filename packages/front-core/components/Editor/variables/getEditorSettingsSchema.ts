type Translate = (key: string) => string;

// Property names, enum values and option ids are what saved user settings refer to
const getEditorSettingsSchema = (t: Translate) => {
  const toggle = (key: string) => ({ type: 'boolean', description: t(key) });

  const amount = (key: string, type = 'integer') => ({ type, minimum: 1, description: t(key) });

  const choice = (key: string, names: Record<string, string>) => ({
    type: 'string',
    enum: Object.keys(names),
    options: Object.entries(names).map(([id, name]) => ({ id, name: t(name) })),
    description: t(key)
  });

  const themes = ['vs', 'vs-dark', 'dracula', 'nord', 'hc-light', 'hc-black'];

  const autoClosing = {
    always: 'EditorOptionAlways',
    languageDefined: 'EditorOptionLanguageDefined',
    beforeWhitespace: 'EditorOptionBeforeWhitespace',
    never: 'EditorOptionNever'
  };

  return {
    $schema: 'http://json-schema.org/draft-07/schema#',
    title: 'Editor Settings Schema',
    type: 'object',
    properties: {
      controlHintsEnabled: toggle('EditorSettingControlHints'),
      options: {
        type: 'object',
        description: t('EditorSettingOptions'),
        properties: {
          theme: {
            type: 'string',
            enum: themes,
            options: themes,
            description: t('EditorSettingTheme')
          },
          selectOnLineNumbers: toggle('EditorSettingSelectOnLineNumbers'),
          minimap: {
            type: 'object',
            description: t('EditorSettingMinimap'),
            properties: {
              enabled: toggle('EditorSettingMinimapEnabled'),
              scale: {
                type: 'number',
                minimum: 0,
                maximum: 3,
                description: t('EditorSettingMinimapScale')
              },
              showSlider: choice('EditorSettingMinimapSlider', {
                always: 'EditorOptionAlways',
                mouseover: 'EditorOptionOnMouseOver',
                mouseDown: 'EditorOptionOnMouseDown'
              })
            },
            additionalProperties: false
          },
          scrollBeyondLastLine: toggle('EditorSettingScrollBeyondLastLine'),
          automaticLayout: toggle('EditorSettingAutomaticLayout'),
          lineNumbers: choice('EditorSettingLineNumbers', {
            on: 'EditorOptionOn',
            off: 'EditorOptionOff',
            relative: 'EditorOptionRelative',
            interval: 'EditorOptionInterval'
          }),
          renderWhitespace: choice('EditorSettingWhitespace', {
            none: 'EditorOptionOff',
            boundary: 'EditorOptionBoundary',
            all: 'EditorOptionAll'
          }),
          renderControlCharacters: toggle('EditorSettingControlCharacters'),
          renderIndentGuides: toggle('EditorSettingIndentGuides'),
          renderLineHighlight: choice('EditorSettingLineHighlight', {
            none: 'EditorOptionOff',
            gutter: 'EditorOptionGutter',
            line: 'EditorOptionLine',
            all: 'EditorOptionAll'
          }),
          renderLineHighlightOnlyWhenFocus: toggle('EditorSettingLineHighlightOnlyWhenFocus'),
          renderFinalNewline: toggle('EditorSettingFinalNewline'),
          renderValidationDecorations: choice('EditorSettingValidationDecorations', {
            on: 'EditorOptionOn',
            off: 'EditorOptionOff',
            editable: 'EditorOptionEditable'
          }),
          selectionHighlight: toggle('EditorSettingSelectionHighlight'),
          highlightActiveIndentGuide: toggle('EditorSettingActiveIndentGuide'),
          highlightActiveLine: toggle('EditorSettingActiveLine'),
          cursorBlinking: choice('EditorSettingCursorBlinking', {
            blink: 'EditorOptionBlink',
            smooth: 'EditorOptionSmooth',
            phase: 'EditorOptionPhase',
            expand: 'EditorOptionExpand',
            solid: 'EditorOptionSolid'
          }),
          cursorStyle: choice('EditorSettingCursorStyle', {
            block: 'EditorOptionBlock',
            line: 'EditorOptionLineCursor',
            underline: 'EditorOptionUnderline'
          }),
          cursorWidth: amount('EditorSettingCursorWidth'),
          roundedSelection: toggle('EditorSettingRoundedSelection'),
          tabSize: amount('EditorSettingTabSize'),
          wordWrap: choice('EditorSettingWordWrap', {
            off: 'EditorOptionOff',
            on: 'EditorOptionOn',
            wordWrapColumn: 'EditorOptionColumn',
            bounded: 'EditorOptionBounded'
          }),
          autoClosingBrackets: choice('EditorSettingAutoClosingBrackets', autoClosing),
          autoClosingQuotes: choice('EditorSettingAutoClosingQuotes', autoClosing),
          formatOnType: toggle('EditorSettingFormatOnType'),
          formatOnPaste: toggle('EditorSettingFormatOnPaste'),
          trimAutoWhitespace: toggle('EditorSettingTrimAutoWhitespace'),
          quickSuggestions: toggle('EditorSettingQuickSuggestions'),
          suggestOnTriggerCharacters: toggle('EditorSettingSuggestOnTriggerCharacters'),
          'hover.enabled': toggle('EditorSettingHover'),
          'parameterHints.enabled': toggle('EditorSettingParameterHints'),
          'inlineSuggest.enabled': toggle('EditorSettingInlineSuggest'),
          folding: toggle('EditorSettingFolding'),
          'stickyScroll.enabled': toggle('EditorSettingStickyScroll'),
          fontSize: amount('EditorSettingFontSize'),
          lineHeight: amount('EditorSettingLineHeight', 'number')
        },
        additionalProperties: false
      }
    },
    required: ['controlHintsEnabled'],
    additionalProperties: false
  };
};

export default getEditorSettingsSchema;
