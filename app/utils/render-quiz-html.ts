import { DOCUMENT_NODE, ELEMENT_NODE, TEXT_NODE, parse, type Node } from 'ultrahtml'

const allowedElements = new Set([
  'b',
  'blockquote',
  'br',
  'code',
  'del',
  'div',
  'em',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'hr',
  'i',
  'ins',
  'kbd',
  'li',
  'mark',
  'ol',
  'p',
  'pre',
  'q',
  's',
  'samp',
  'small',
  'span',
  'strong',
  'sub',
  'sup',
  'u',
  'ul',
  'var',
])

const discardedElements = new Set([
  'embed',
  'iframe',
  'math',
  'noembed',
  'noframes',
  'noscript',
  'object',
  'plaintext',
  'script',
  'style',
  'svg',
  'template',
  'textarea',
  'xmp',
])

const voidElements = new Set(['br', 'hr'])

function escapeText(value: string): string {
  return value.replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function serialize(node: Node): string {
  if (node.type === TEXT_NODE) return escapeText(node.value)
  if (node.type === DOCUMENT_NODE) return node.children.map(serialize).join('')
  if (node.type !== ELEMENT_NODE) return ''

  const tag = node.name.toLowerCase()
  if (discardedElements.has(tag)) return ''

  const children = node.children.map(serialize).join('')
  if (voidElements.has(tag)) return allowedElements.has(tag) ? `<${tag}>` : ''
  if (!allowedElements.has(tag)) return children
  return `<${tag}>${children}</${tag}>`
}

export function renderQuizHtml(value: string): string {
  return serialize(parse(value))
}
