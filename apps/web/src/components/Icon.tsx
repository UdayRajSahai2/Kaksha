/**
 * The app's one icon set: Tabler Icons (MIT), imported one by one so only the icons used are
 * bundled. Icons are decorative here; every control and heading carries its own text or label.
 */
import {
  IconActivity,
  IconAlertTriangle,
  IconAntenna,
  IconBell,
  IconBuildingFactory2,
  IconChartLine,
  IconChartPie,
  IconChevronDown,
  IconChevronsLeft,
  IconChevronsRight,
  IconClock,
  IconCrosshair,
  IconDatabase,
  IconDownload,
  IconFlame,
  IconFlask,
  IconHistory,
  IconInfoCircle,
  IconKeyboard,
  IconMap,
  IconMoon,
  IconPlanet,
  IconPlayerPauseFilled,
  IconPlayerPlayFilled,
  IconRocket,
  IconRoute,
  IconSatellite,
  IconSearch,
  IconShieldCheck,
  IconSun,
  IconSunset2,
  IconTable,
  IconTarget,
  IconTimeline,
  IconWorld,
  IconX,
  IconZoomIn,
  IconZoomOut,
  IconZoomReset,
} from '@tabler/icons-react';

const ICONS = {
  info: IconInfoCircle,
  sun: IconSun,
  moon: IconMoon,
  play: IconPlayerPlayFilled,
  pause: IconPlayerPauseFilled,
  back: IconChevronsLeft,
  forward: IconChevronsRight,
  now: IconClock,
  search: IconSearch,
  close: IconX,
  download: IconDownload,
  globe: IconWorld,
  sky: IconSunset2,
  down: IconChevronDown,
  keyboard: IconKeyboard,
  satellite: IconSatellite,
  conjunction: IconCrosshair,
  telemetry: IconActivity,
  planet: IconPlanet,
  workbench: IconFlask,
  limits: IconAlertTriangle,
  sources: IconDatabase,
  station: IconAntenna,
  map: IconMap,
  route: IconRoute,
  rocket: IconRocket,
  target: IconTarget,
  table: IconTable,
  trend: IconChartLine,
  history: IconHistory,
  decay: IconFlame,
  alarm: IconBell,
  timeline: IconTimeline,
  check: IconShieldCheck,
  industry: IconBuildingFactory2,
  pie: IconChartPie,
  zoomIn: IconZoomIn,
  zoomOut: IconZoomOut,
  zoomReset: IconZoomReset,
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 16 }: { readonly name: IconName; readonly size?: number }) {
  const Glyph = ICONS[name];
  return <Glyph size={size} stroke={1.75} aria-hidden="true" focusable="false" />;
}

/** An icon in a small tinted tile, set inline before a panel heading's text. */
export function HeadIcon({ name }: { readonly name: IconName }) {
  return (
    <span className="head-icon" aria-hidden="true">
      <Icon name={name} size={16} />
    </span>
  );
}
