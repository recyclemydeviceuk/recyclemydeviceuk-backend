/** Typed text as a safe, case-insensitive "contains" match. Without escaping, "+44" or "(" breaks the search. */
const contains = (text) => ({
  $regex: String(text).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
  $options: 'i',
});

module.exports = { contains };
