export function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

export function isEmail(value) {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(value);
}

export function publicUser(user) {
  return { id: user.id, fullName: user.fullName, email: user.email, ...(user.managedCenter && { role: 'manager' }) };
}
