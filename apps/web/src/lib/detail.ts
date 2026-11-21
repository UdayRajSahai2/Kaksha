/**
 * Which Industry detail panel is open (spec MAP-05), as the `detail` search parameter, so a
 * panel can be linked to and the back button closes it: `launch:<uuid>`, `site:<LL2 location>`,
 * `vehicle:<LL2 configuration>`, `satellite:<NORAD id>`, `owner:<SATCAT owner code>`.
 */
export type Detail =
  | { readonly kind: 'launch'; readonly id: string }
  | { readonly kind: 'site'; readonly id: number }
  | { readonly kind: 'vehicle'; readonly id: number }
  | { readonly kind: 'satellite'; readonly noradId: number }
  | { readonly kind: 'owner'; readonly code: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const POSITIVE_INT = /^[1-9]\d{0,8}$/;
const OWNER = /^[A-Z0-9]{1,6}$/;

/** The panel a parameter names, or null for anything malformed (a stale or edited link). */
export function parseDetail(param: string | null): Detail | null {
  if (param === null) return null;
  const colon = param.indexOf(':');
  if (colon < 0) return null;
  const kind = param.slice(0, colon);
  const value = param.slice(colon + 1);
  switch (kind) {
    case 'launch':
      return UUID.test(value) ? { kind, id: value } : null;
    case 'site':
    case 'vehicle':
      return POSITIVE_INT.test(value) ? { kind, id: Number(value) } : null;
    case 'satellite':
      return POSITIVE_INT.test(value) ? { kind, noradId: Number(value) } : null;
    case 'owner':
      return OWNER.test(value) ? { kind, code: value } : null;
    default:
      return null;
  }
}

export function detailParam(detail: Detail): string {
  switch (detail.kind) {
    case 'launch':
    case 'site':
    case 'vehicle':
      return `${detail.kind}:${detail.id}`;
    case 'satellite':
      return `satellite:${detail.noradId}`;
    case 'owner':
      return `owner:${detail.code}`;
  }
}
