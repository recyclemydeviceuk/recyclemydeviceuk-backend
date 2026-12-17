// Turning what is typed in the article editor into safe HTML for the website
const sanitizeHtml = require('sanitize-html');

const WORDS_PER_MINUTE = 200;
const OWN_SITE = /^https?:\/\/(www\.)?recyclemydevice\.co\.uk/i;

/** Keeps the formatting the editor offers and removes everything else, such as scripts and styles. */
const cleanArticle = (html) =>
  sanitizeHtml(String(html || ''), {
    allowedTags: ['h2', 'h3', 'h4', 'p', 'br', 'hr', 'strong', 'em', 'u', 's', 'a', 'ul', 'ol', 'li', 'blockquote', 'img', 'code', 'pre', 'table', 'thead', 'tbody', 'tr', 'th', 'td'],
    allowedAttributes: {
      a: ['href', 'target', 'rel'],
      img: ['src', 'alt', 'width', 'height', 'loading'],
      ol: ['start'],
      th: ['colspan', 'rowspan'],
      td: ['colspan', 'rowspan'],
    },
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    transformTags: {
      h1: 'h2', // the page already has its one h1, the title
      b: 'strong',
      i: 'em',
      a: (tagName, { href = '' }) => {
        const away = /^https?:/i.test(href) && !OWN_SITE.test(href);
        return { tagName, attribs: away ? { href, target: '_blank', rel: 'noopener' } : { href } };
      },
      img: (tagName, attribs) => ({ tagName, attribs: { ...attribs, loading: 'lazy' } }),
    },
    exclusiveFilter: ({ tag, attribs }) => tag === 'img' && !attribs.src,
  }).trim();

const plainText = (html) =>
  sanitizeHtml(String(html || '').replace(/<\/(p|h\d|li|td|th|blockquote)>|<br\s*\/?>/gi, ' '), { allowedTags: [], allowedAttributes: {} })
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();

const minutesToRead = (html) =>
  Math.max(1, Math.round(plainText(html).split(' ').filter(Boolean).length / WORDS_PER_MINUTE));

/** The start of the article, cut at a whole word. */
const excerptFrom = (html, length = 155) => {
  const text = plainText(html);
  return text.length <= length ? text : `${text.slice(0, length).replace(/\s+\S*$/, '')}…`;
};

module.exports = { cleanArticle, excerptFrom, minutesToRead, plainText };
