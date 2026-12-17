/** "like new" becomes "Like New". Orders store conditions in lower case. */
const titleCase = (text) => String(text || '').replace(/(^|\s)\S/g, (letter) => letter.toUpperCase());

module.exports = { titleCase };
