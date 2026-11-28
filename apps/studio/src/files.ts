/** Downloads (the Studio never writes over the user's files; SPEC CLAUDE.md) and file reading. */
export function download(
  name: string,
  data: string | Blob,
  mime = 'text/plain;charset=utf-8',
): void {
  const blob = typeof data === 'string' ? new Blob([data], { type: mime }) : data;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const readText = (file: Blob) => file.text();
