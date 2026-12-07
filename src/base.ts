/** Directory URL of the current page, with a trailing slash. Works on project Pages. */
export function siteBase(): string {
  const url = new URL(window.location.href);
  url.search = "";
  url.hash = "";
  const path = url.pathname;
  if (/\/(index|play)\.html$/i.test(path)) url.pathname = path.replace(/[^/]+$/, "");
  else if (!path.endsWith("/")) url.pathname = path + "/";
  return url.toString();
}

export function assetUrl(path: string): string {
  return new URL(path, siteBase()).href;
}

export function joinLink(room: string): string {
  const url = new URL("play.html", siteBase());
  url.searchParams.set("room", room);
  return url.href;
}

export function isLocalHost(): boolean {
  const host = window.location.hostname;
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
}

export function relayOnly(): boolean {
  return new URLSearchParams(window.location.search).get("via") === "relay";
}
