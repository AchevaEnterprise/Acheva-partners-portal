/**
 * The API's rule for a partner password (`partnerPasswordProblem` and the
 * DTO's `IsStrongPassword` in acheva-nestjs `src/partners/`): at least 12
 * characters with a capital, a small letter, a number and a symbol; not
 * the email's name; no character four times in a row. The page shows each
 * as it is met; the API checks again.
 */
export interface IPasswordCheck {
  readonly label: string;
  readonly met: boolean;
}

export function passwordChecks(password: string, email: string): IPasswordCheck[] {
  const local = (email.split('@')[0] ?? '').toLowerCase();
  return [
    { label: 'At least 12 characters', met: password.length >= 12 },
    { label: 'A capital and a small letter', met: /[A-Z]/.test(password) && /[a-z]/.test(password) },
    { label: 'A number and a symbol', met: /\d/.test(password) && /[^A-Za-z0-9]/.test(password) },
    {
      label: 'Not your email address, and no character four times in a row',
      met: password.length > 0 && !(local.length >= 4 && password.toLowerCase().includes(local)) && !/(.)\1{3,}/.test(password),
    },
  ];
}

export const passwordAccepted = (password: string, email: string): boolean =>
  passwordChecks(password, email).every((check) => check.met);
