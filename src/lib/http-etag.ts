/** RFC 9110 weak comparison for the selected representation of a GET. */
export function matchesIfNoneMatch(header: string | null, etag: string): boolean {
  if (header === null) return false
  const value = header.replace(/^[ \t]+|[ \t]+$/g, "")
  if (value === "*") return true

  const opaqueTag = etag.replace(/^W\//, "")
  // A quoted opaque tag may itself contain a comma. Empty list members are legal.
  const member = /[ \t]*(?:(?:W\/)?("[\x21\x23-\x7e\x80-\xff]*")[ \t]*)?(?:,|$)/gy
  let matches = false
  while (member.lastIndex < value.length) {
    const offset = member.lastIndex
    const parsed = member.exec(value)
    if (!parsed || member.lastIndex <= offset) return false
    if (parsed[1] === opaqueTag) matches = true
  }
  return matches
}
