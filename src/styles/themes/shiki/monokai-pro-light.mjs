const monokaiProLight = {
  name: 'monokai-pro-light',
  type: 'light',
  colors: {
    'editor.background': '#fff8e6',
    'editor.foreground': '#24211d',
  },
  tokenColors: [
    {
      scope: ['comment', 'punctuation.definition.comment'],
      settings: { foreground: '#6f5f4e', fontStyle: 'normal' },
    },
    {
      scope: ['string', 'constant.other.symbol'],
      settings: { foreground: '#8a5a00' },
    },
    {
      scope: ['constant.numeric', 'constant.language', 'constant.character.escape'],
      settings: { foreground: '#5f42c8' },
    },
    {
      scope: ['keyword', 'storage', 'storage.modifier'],
      settings: { foreground: '#7a0037' },
    },
    {
      scope: ['entity.name.function', 'support.function', 'variable.function'],
      settings: { foreground: '#005f89' },
    },
    {
      scope: ['entity.name.type', 'entity.name.class', 'support.class', 'support.type'],
      settings: { foreground: '#596f00' },
    },
    {
      scope: ['variable.parameter'],
      settings: { foreground: '#8a4200', fontStyle: 'normal' },
    },
    {
      scope: ['variable', 'meta.object-literal.key', 'support.variable'],
      settings: { foreground: '#4f463d' },
    },
    {
      scope: ['punctuation', 'meta.brace', 'meta.delimiter'],
      settings: { foreground: '#4f463d' },
    },
    {
      scope: ['invalid', 'invalid.illegal'],
      settings: { foreground: '#080807', background: '#ff5f87' },
    },
  ],
};

export default monokaiProLight;
