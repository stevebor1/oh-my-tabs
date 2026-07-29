export function looksLikeUrl(value) {
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(value)) return true;
  return !/\s/.test(value) && /^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(value);
}

export function toUrl(value) {
  return /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(value) ? value : `https://${value}`;
}
