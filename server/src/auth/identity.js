export function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

export function isEmail(value) {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(value);
}

export function publicUser(user) {
  const role = roleOf(user);
  return { id: user.id, fullName: user.fullName, email: user.email, ...(role !== 'client' && { role }) };
}

export function roleOf(user) {
  return user.role ?? (user.managedCenter ? 'manager' : 'client');
}

export function canSignIn(user) {
  return Boolean(user && user.active !== false && !user.activationRequired);
}

export const managerAccounts = {
  $or: [{ role: 'manager' }, { role: null, managedCenter: { $type: 'objectId' } }],
};

export function credentialsScope(user) {
  return { _id: user._id, credentialVersion: user.credentialVersion === 0 ? { $in: [0, null] } : user.credentialVersion };
}
