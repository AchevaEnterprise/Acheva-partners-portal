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
  { label: 'Billing', short: 'Billing', route: '/billing', ...icon('billing') },
  { label: 'Payments', short: 'Payments', route: '/payments', ...icon('payments') },
  { label: 'Invoices', short: 'Invoices', route: '/invoices', ...icon('invoices') },
  { label: 'Team', short: 'Team', route: '/team', ...icon('students') },
  { label: 'Activity', short: 'Activity', route: '/activity', ...icon('history') },
];

const TAB_ROUTES = ['/dashboard', '/branding', '/universities', '/team'];

/** On a phone, four tabs and More. */
export const PHONE_TABS = NAV.filter((item) => TAB_ROUTES.includes(item.route));

/** Everything else, in menu order: the More sheet. */
export const MORE_ITEMS = NAV.filter((item) => !TAB_ROUTES.includes(item.route));
