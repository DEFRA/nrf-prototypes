/**
 * The difference between two pieces of writing, word by word
 *
 * Returns [{ type: 'same' | 'removed' | 'added', text }], in reading order,
 * for showing what changed from `before` to `after`.
 */
function wordDiff(before, after) {
  const a = before.match(/\s+|[^\s]+/g) || []
  const b = after.match(/\s+|[^\s]+/g) || []
  // Longest common run of words, from the end back
  const table = Array.from(
    { length: a.length + 1 },
    () => new Uint32Array(b.length + 1)
  )
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i][j] =
        a[i] === b[j]
          ? table[i + 1][j + 1] + 1
          : Math.max(table[i + 1][j], table[i][j + 1])
    }
  }
  const parts = []
  const push = (type, text) => {
    const last = parts[parts.length - 1]
    if (last && last.type === type) {
      last.text += text
    } else {
      parts.push({ type, text })
    }
  }
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      push('same', a[i])
      i++
      j++
    } else if (
      j >= b.length ||
      (i < a.length && table[i + 1][j] >= table[i][j + 1])
    ) {
      push('removed', a[i++])
    } else {
      push('added', b[j++])
    }
  }
  return parts
}

module.exports = { wordDiff }
