const monokaiDeepDark = {
  name: 'monokai-deep-dark',
  type: 'dark',
  colors: {
    'editor.background': '#080808',
    'editor.foreground': '#eee7d8',
  },
  tokenColors: [
    {
      scope: ['comment', 'punctuation.definition.comment'],
      settings: { foreground: '#908b7c', fontStyle: 'normal' },
    },
    {
      scope: ['string', 'constant.other.symbol'],
      settings: { foreground: '#e6db74' },
    },
    {
      scope: ['constant.numeric', 'constant.language', 'constant.character.escape'],
      settings: { foreground: '#ae81ff' },
    },
    {
      scope: ['keyword', 'storage', 'storage.modifier'],
      settings: { foreground: '#f92672' },
    },
    {
      scope: ['entity.name.function', 'support.function', 'variable.function'],
      settings: { foreground: '#66d9ef' },
    },
    {
      scope: ['entity.name.type', 'entity.name.class', 'support.class', 'support.type'],
      settings: { foreground: '#a6e22e' },
    },
    {
      scope: ['variable.parameter'],
      settings: { foreground: '#fd971f', fontStyle: 'normal' },
    },
    {
      scope: ['variable', 'meta.object-literal.key', 'support.variable'],
      settings: { foreground: '#eee7d8' },
    },
    {
      scope: ['punctuation', 'meta.brace', 'meta.delimiter'],
      settings: { foreground: '#eee7d8' },
    },
    {
      scope: ['invalid', 'invalid.illegal'],
      settings: { foreground: '#000000', background: '#f92672' },
    },
  ],
};

export default monokaiDeepDark;
