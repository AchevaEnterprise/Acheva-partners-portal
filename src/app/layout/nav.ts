export interface INavItem {
  readonly label: string;
  /** The phone tab's word. */
  readonly short: string;
  readonly route: string;
  readonly activeIcon: string;
  readonly inactiveIcon: string;
}

const icon = (name: string) => ({
  activeIcon: `icons/menu/${name}-active.svg`,
  inactiveIcon: `icons/menu/${name}-inactive.svg`,
});

/** Every page of the console, in menu order. */
export const NAV: readonly INavItem[] = [
  { label: 'Dashboard', short: 'Home', route: '/dashboard', ...icon('dashboard') },
  { label: 'Branding', short: 'Brand', route: '/branding', ...icon('settings') },
  { label: 'Universities', short: 'Universities', route: '/universities', ...icon('courses') },
  { label: 'Team', short: 'Team', route: '/team', ...icon('students') },
  { label: 'Activity', short: 'Activity', route: '/activity', ...icon('history') },
];

/** On a phone, four tabs and More; the rest is in the More sheet. */
export const PHONE_TABS = NAV.slice(0, 4);
