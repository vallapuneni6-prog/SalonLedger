import 'dotenv/config';
import express, { type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  type AuthRequest,
  clearSessionCookie,
  createResetToken,
  generateSecurePassword,
  hashPassword,
  hashResetToken,
  requireAuth,
  setSessionCookie,
  signSessionToken,
  verifyPassword,
} from './server/auth.ts';
import { computeDashboard, computePnL } from './server/pnl.ts';
import {
  allowedBranchIds,
  calculateOtIncentive,
  canAccessBranch,
  DEFAULT_INCENTIVE_PCT,
  getDb,
  logAudit,
  roundMoney,
  sanitizeUser,
  saveDb,
  syncManagerStaffRecord,
  type StoredUser,
  uuid,
} from './server/store.ts';
import {
  attendanceSchema,
  branchSchema,
  changePasswordSchema,
  createUserSchema,
  dailySaleSchema,
  expenseCategorySchema,
  expenseSchema,
  incentiveSettingSchema,
  loginSchema,
  monthlyOpeningBalanceSchema,
  packageIncentiveSchema,
  pnlManualExpenseSchema,
  resetPasswordWithTokenSchema,
  revenueEntrySchema,
  setupOwnerSchema,
  staffSchema,
  staffTipSchema,
  updateExpenseCategorySchema,
  updateUserSchema,
} from './server/validation.ts';

const PORT = Number(process.env['PORT'] || 3000);
const isProd = process.env['NODE_ENV'] === 'production';

function getCurrentUser(req: AuthRequest): StoredUser | null {
  if (!req.session) return null;
  const db = getDb();
  const user = db.users.find((u) => u.id === req.session!.userId && u.isActive);
  return user ?? null;
}

function sendValidationError(res: Response, error: { flatten: () => { fieldErrors: Record<string, string[] | undefined> } }) {
  const fields = error.flatten().fieldErrors;
  const firstMsg = Object.values(fields).flat().find(Boolean) ?? 'Invalid request data.';
  res.status(400).json({ error: firstMsg, fields });
}

function todayStr(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function monthStartStr(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  const allowDemoLogin = false;

  // Public Auth Status & Bootstrap Check
  app.get('/api/auth/status', (_req, res) => {
    const db = getDb();
    const hasOwner = db.users.some((u) => u.role === 'OWNER');
    res.json({
      needsInitialSetup: !hasOwner,
      hasBootstrapOverride: Boolean(process.env['OWNER_BOOTSTRAP_PASSCODE']),
      allowDemoLogin,
    });
  });

  // Local Demo Accounts List (only active when ALLOW_DEMO_LOGIN !== 'false')
  app.get('/api/auth/demo-accounts', (_req, res) => {
    if (!allowDemoLogin) {
      res.status(403).json({ error: 'Demo mode is disabled.' });
      return;
    }
    const db = getDb();
    const accounts = db.users
      .filter((u) => u.isActive)
      .map((u) => ({
        id: u.id,
        fullName: u.fullName,
        email: u.email,
        role: u.role,
        branchNames:
          u.role === 'OWNER'
            ? ['All Branches']
            : u.branchIds
                .map((id) => db.branches.find((b) => b.id === id)?.name)
                .filter(Boolean),
      }));
    res.json({ accounts });
  });

  // Instant Local Role Sign-In for workflow testing
  app.post('/api/auth/demo-login', (req, res) => {
    if (!allowDemoLogin) {
      res.status(403).json({ error: 'Demo mode is disabled.' });
      return;
    }
    const userId = typeof req.body?.userId === 'string' ? req.body.userId : '';
    const db = getDb();
    const user = db.users.find((u) => u.id === userId && u.isActive);
    if (!user) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    logAudit(db, {
      entityType: 'users',
      entityId: user.id,
      action: 'LOGIN',
      branchId: user.branchIds[0] ?? null,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Switched to ${user.role} account (${user.email})`,
      beforeJson: null,
      afterJson: null,
    });
    saveDb(db);

    const token = signSessionToken(user.id, user.role);
    setSessionCookie(res, token);
    res.json({ user: sanitizeUser(user), token });
  });

  // First-Run Owner Setup (locks itself once any OWNER account exists)
  app.post('/api/auth/setup', (req, res) => {
    const db = getDb();
    if (db.users.some((u) => u.role === 'OWNER')) {
      res.status(409).json({ error: 'Owner account is already configured. Please sign in.' });
      return;
    }
    const parsed = setupOwnerSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const email = parsed.data.email.toLowerCase();
    if (db.users.some((u) => u.email.toLowerCase() === email)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const now = new Date().toISOString();
    const owner: StoredUser = {
      id: uuid(),
      email,
      fullName: parsed.data.fullName,
      role: 'OWNER',
      branchIds: db.branches.map((b) => b.id),
      isActive: true,
      passwordHash: hashPassword(parsed.data.password),
      resetTokenHash: null,
      resetTokenExpiresAt: null,
      createdAt: now,
      updatedAt: now,
    };

    db.users.push(owner);
    logAudit(db, {
      entityType: 'users',
      entityId: owner.id,
      action: 'AUTH_CHANGE',
      branchId: null,
      actorUserId: owner.id,
      actorName: owner.fullName,
      summary: `Initial Owner account claimed for ${owner.email}`,
      beforeJson: null,
      afterJson: { email: owner.email, role: 'OWNER' },
    });
    saveDb(db);

    const token = signSessionToken(owner.id, owner.role);
    setSessionCookie(res, token);
    res.status(201).json({ user: sanitizeUser(owner), token });
  });

  // Sign In
  app.post('/api/auth/login', (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const db = getDb();
    const identifier = parsed.data.email.trim().toLowerCase();
    const user = db.users.find(
      (u) =>
        u.email.toLowerCase() === identifier ||
        (u.username && u.username.toLowerCase() === identifier)
    );
    if (!user || !user.isActive || !verifyPassword(parsed.data.password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid username/email or password.' });
      return;
    }

    logAudit(db, {
      entityType: 'users',
      entityId: user.id,
      action: 'LOGIN',
      branchId: user.branchIds[0] ?? null,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `${user.role} signed in (${user.email})`,
      beforeJson: null,
      afterJson: null,
    });
    saveDb(db);

    const token = signSessionToken(user.id, user.role);
    setSessionCookie(res, token);
    res.json({ user: sanitizeUser(user), token });
  });

  app.post('/api/auth/logout', (_req, res) => {
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user) {
      clearSessionCookie(res);
      res.status(401).json({ error: 'Session expired. Please sign in.' });
      return;
    }
    res.json({ user: sanitizeUser(user) });
  });

  app.post('/api/auth/change-password', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    if (!verifyPassword(parsed.data.currentPassword, user.passwordHash)) {
      res.status(400).json({ error: 'Current password is incorrect.' });
      return;
    }
    const db = getDb();
    const target = db.users.find((u) => u.id === user.id)!;
    target.passwordHash = hashPassword(parsed.data.newPassword);
    target.updatedAt = new Date().toISOString();
    logAudit(db, {
      entityType: 'users',
      entityId: target.id,
      action: 'AUTH_CHANGE',
      branchId: null,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Password updated for ${target.email}`,
      beforeJson: null,
      afterJson: null,
    });
    saveDb(db);
    res.json({ ok: true });
  });

  app.post('/api/auth/reset-password', (req, res) => {
    const parsed = resetPasswordWithTokenSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const db = getDb();
    const identifier = parsed.data.email.trim().toLowerCase();
    const user = db.users.find(
      (u) =>
        u.isActive &&
        (u.email.toLowerCase() === identifier ||
          (u.username && u.username.toLowerCase() === identifier))
    );
    if (
      !user ||
      !user.resetTokenHash ||
      !user.resetTokenExpiresAt ||
      new Date(user.resetTokenExpiresAt).getTime() < Date.now()
    ) {
      res.status(400).json({ error: 'Reset token is invalid or expired.' });
      return;
    }
    if (hashResetToken(parsed.data.token) !== user.resetTokenHash) {
      res.status(400).json({ error: 'Reset token is invalid or expired.' });
      return;
    }
    user.passwordHash = hashPassword(parsed.data.newPassword);
    user.resetTokenHash = null;
    user.resetTokenExpiresAt = null;
    user.updatedAt = new Date().toISOString();
    logAudit(db, {
      entityType: 'users',
      entityId: user.id,
      action: 'AUTH_CHANGE',
      branchId: null,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Password reset completed via one-time token for ${user.email}`,
      beforeJson: null,
      afterJson: null,
    });
    saveDb(db);
    res.json({ ok: true });
  });

  // Bootstrap Workspace Data (role-filtered)
  app.get('/api/workspace', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const db = getDb();
    const branchSet = new Set(allowedBranchIds(user, db));

    res.json({
      user: sanitizeUser(user),
      branches: db.branches.filter((b) => branchSet.has(b.id)),
      staff: db.staff.filter((s) => branchSet.has(s.branchId)),
      expenseCategories: db.expenseCategories,
      incentiveSettings: db.incentiveSettings.filter(
        (s) => user.role === 'OWNER' || s.branchId === null || branchSet.has(s.branchId)
      ),
      users: user.role === 'OWNER' ? db.users.map(sanitizeUser) : [],
    });
  });

  // Users / Manager Management (Owner Only)
  app.get('/api/users', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user || user.role !== 'OWNER') {
      res.status(403).json({ error: 'Owner access required.' });
      return;
    }
    const db = getDb();
    res.json({ users: db.users.map(sanitizeUser) });
  });

  function syncManagerTargetFromBranches(db: ReturnType<typeof getDb>, target: StoredUser): void {
    if (target.role !== 'MANAGER') {
      target.target = 0;
      return;
    }
    target.target = roundMoney(
      target.branchIds.reduce((sum, bid) => {
        const br = db.branches.find((b) => b.id === bid);
        return sum + (br?.target ?? 0);
      }, 0)
    );
  }

  function generateUniqueUsername(
    db: ReturnType<typeof getDb>,
    fullName: string,
    mobile: string
  ): string {
    const slug =
      fullName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '.')
        .replace(/^\.+|\.+$/g, '')
        .slice(0, 20) || 'manager';
    const digits = mobile.replace(/\D/g, '').slice(-4);
    let candidate = `${slug}${digits ? `.${digits}` : ''}`;
    let counter = 2;
    while (db.users.some((u) => u.username?.toLowerCase() === candidate)) {
      candidate = `${slug}${digits ? `.${digits}` : ''}.${counter}`;
      counter++;
    }
    return candidate;
  }

  function generateUniqueManagerEmail(
    db: ReturnType<typeof getDb>,
    fullName: string,
    mobile: string
  ): string {
    const slug = fullName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '.')
      .replace(/^\.+|\.+$/g, '') || 'manager';
    const digits = mobile.replace(/\D/g, '').slice(-4);
    let candidate = `${slug}${digits ? `.${digits}` : ''}@salonledger.local`;
    let counter = 2;
    while (db.users.some((u) => u.email.toLowerCase() === candidate)) {
      candidate = `${slug}${digits ? `.${digits}` : ''}.${counter}@salonledger.local`;
      counter++;
    }
    return candidate;
  }

  function generateUniqueBranchCode(db: ReturnType<typeof getDb>, name: string): string {
    const prefix =
      name
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '')
        .slice(0, 4) || 'BR';
    let candidate = `${prefix}-${Math.floor(100 + Math.random() * 900)}`;
    while (db.branches.some((b) => b.code.toUpperCase() === candidate)) {
      candidate = `${prefix}-${Math.floor(100 + Math.random() * 900)}`;
    }
    return candidate;
  }

  app.post('/api/users', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user || user.role !== 'OWNER') {
      res.status(403).json({ error: 'Owner access required.' });
      return;
    }
    const parsed = createUserSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const db = getDb();
    const rawUsername = (parsed.data.username ?? '').trim().toLowerCase();
    const username = rawUsername || generateUniqueUsername(db, parsed.data.fullName, parsed.data.mobile ?? '');
    if (db.users.some((u) => u.username?.toLowerCase() === username)) {
      res.status(409).json({ error: 'This username is already taken. Please choose another.' });
      return;
    }
    const rawEmail = (parsed.data.email ?? '').trim().toLowerCase();
    const email = rawEmail || generateUniqueManagerEmail(db, parsed.data.fullName, parsed.data.mobile ?? '');
    if (db.users.some((u) => u.email.toLowerCase() === email)) {
      res.status(409).json({ error: 'A user with this email already exists.' });
      return;
    }
    const validBranches = parsed.data.branchIds.filter((id) =>
      db.branches.some((b) => b.id === id)
    );
    if (parsed.data.role === 'MANAGER' && validBranches.length === 0) {
      res.status(400).json({ error: 'Please select a branch for the manager.' });
      return;
    }
    const now = new Date().toISOString();
    let plainPasswordForReturn: string | null = null;
    const rawPassword = parsed.data.password ?? '';
    if (rawPassword.length >= 8) {
      plainPasswordForReturn = rawPassword;
    } else if (parsed.data.generateCredentials) {
      plainPasswordForReturn = generateSecurePassword(12);
    }

    const newUser: StoredUser = {
      id: uuid(),
      username,
      email,
      fullName: parsed.data.fullName,
      mobile: parsed.data.mobile ?? '',
      salary: roundMoney(parsed.data.salary ?? 0),
      target: 0,
      role: parsed.data.role,
      branchIds: parsed.data.role === 'OWNER' ? db.branches.map((b) => b.id) : validBranches,
      isActive: true,
      passwordHash: plainPasswordForReturn ? hashPassword(plainPasswordForReturn) : '',
      resetTokenHash: null,
      resetTokenExpiresAt: null,
      createdAt: now,
      updatedAt: now,
    };
    syncManagerTargetFromBranches(db, newUser);
    db.users.push(newUser);
    // Sync manager assignment on branches and Staff Directory (for attendance & monthly salary)
    if (newUser.role === 'MANAGER') {
      for (const bid of validBranches) {
        const br = db.branches.find((b) => b.id === bid);
        if (br) {
          br.managerUserId = newUser.id;
          br.updatedAt = now;
        }
      }
      syncManagerStaffRecord(db, newUser);
    }
    logAudit(db, {
      entityType: 'users',
      entityId: newUser.id,
      action: 'CREATE',
      branchId: validBranches[0] ?? null,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Created ${newUser.role} account: ${newUser.fullName} (@${newUser.username}, Target: ₹${(newUser.target ?? 0).toLocaleString('en-IN')})`,
      beforeJson: null,
      afterJson: sanitizeUser(newUser) as unknown as Record<string, unknown>,
    });
    saveDb(db);
    res.status(201).json({
      user: sanitizeUser(newUser),
      ...(plainPasswordForReturn && parsed.data.generateCredentials
        ? { generatedCredentials: { username: newUser.username, password: plainPasswordForReturn } }
        : {}),
    });
  });

  app.post('/api/users/:id/regenerate-credentials', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user || user.role !== 'OWNER') {
      res.status(403).json({ error: 'Owner access required.' });
      return;
    }
    const db = getDb();
    const target = db.users.find((u) => u.id === req.params['id']);
    if (!target) {
      res.status(404).json({ error: 'Manager not found.' });
      return;
    }
    if (!target.username) {
      target.username = generateUniqueUsername(db, target.fullName, target.mobile ?? '');
    }
    const newPassword = generateSecurePassword(12);
    target.passwordHash = hashPassword(newPassword);
    target.updatedAt = new Date().toISOString();
    logAudit(db, {
      entityType: 'users',
      entityId: target.id,
      action: 'AUTH_CHANGE',
      branchId: target.branchIds[0] ?? null,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Generated new login password for @${target.username}`,
      beforeJson: null,
      afterJson: null,
    });
    saveDb(db);
    res.json({ username: target.username, password: newPassword });
  });

  app.patch('/api/users/:id', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user || user.role !== 'OWNER') {
      res.status(403).json({ error: 'Owner access required.' });
      return;
    }
    const parsed = updateUserSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const db = getDb();
    const target = db.users.find((u) => u.id === req.params['id']);
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const before = sanitizeUser(target);
    if (parsed.data.fullName !== undefined) target.fullName = parsed.data.fullName;
    if (parsed.data.username) {
      const nextUsername = parsed.data.username.trim().toLowerCase();
      if (db.users.some((u) => u.id !== target.id && u.username?.toLowerCase() === nextUsername)) {
        res.status(409).json({ error: 'This username is already taken.' });
        return;
      }
      target.username = nextUsername;
    }
    if (parsed.data.mobile !== undefined) target.mobile = parsed.data.mobile;
    if (parsed.data.salary !== undefined) target.salary = roundMoney(parsed.data.salary);
    if (parsed.data.role !== undefined) target.role = parsed.data.role;
    if (parsed.data.branchIds !== undefined) {
      target.branchIds = parsed.data.branchIds.filter((id) => db.branches.some((b) => b.id === id));
      if (target.role === 'MANAGER') {
        const assignedSet = new Set(target.branchIds);
        for (const br of db.branches) {
          if (assignedSet.has(br.id)) {
            br.managerUserId = target.id;
            br.updatedAt = new Date().toISOString();
          } else if (!assignedSet.has(br.id) && br.managerUserId === target.id) {
            br.managerUserId = null;
            br.updatedAt = new Date().toISOString();
          }
        }
      }
    }
    syncManagerTargetFromBranches(db, target);
    if (parsed.data.isActive !== undefined && target.id !== user.id) {
      target.isActive = parsed.data.isActive;
    }
    target.updatedAt = new Date().toISOString();
    if (target.role === 'MANAGER') {
      syncManagerStaffRecord(db, target);
    }
    logAudit(db, {
      entityType: 'users',
      entityId: target.id,
      action: 'UPDATE',
      branchId: target.branchIds[0] ?? null,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Updated manager ${target.fullName} (Target: ₹${(target.target ?? 0).toLocaleString('en-IN')})`,
      beforeJson: before as unknown as Record<string, unknown>,
      afterJson: sanitizeUser(target) as unknown as Record<string, unknown>,
    });
    saveDb(db);
    res.json({ user: sanitizeUser(target) });
  });

  app.delete('/api/users/:id', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user || user.role !== 'OWNER') {
      res.status(403).json({ error: 'Owner access required.' });
      return;
    }
    const db = getDb();
    const idx = db.users.findIndex((u) => u.id === req.params['id']);
    if (idx === -1) {
      res.status(404).json({ error: 'Manager not found.' });
      return;
    }
    const target = db.users[idx];
    if (target.id === user.id) {
      res.status(400).json({ error: 'You cannot delete your own Owner account.' });
      return;
    }
    if (target.role !== 'MANAGER') {
      res.status(400).json({ error: 'Only Manager accounts can be deleted here.' });
      return;
    }
    const [removed] = db.users.splice(idx, 1);
    const now = new Date().toISOString();
    for (const br of db.branches) {
      if (br.managerUserId === removed.id) {
        br.managerUserId = null;
        br.updatedAt = now;
      }
    }
    // Remove linked manager staff record if no history references it; otherwise deactivate to preserve past payroll
    const linkedStaffIdx = db.staff.findIndex((s) => s.userId === removed.id);
    if (linkedStaffIdx !== -1) {
      const linkedStaff = db.staff[linkedStaffIdx];
      const hasHistory =
        db.attendance.some((a) => a.staffId === linkedStaff.id) ||
        db.staffTips.some((t) => t.staffId === linkedStaff.id) ||
        db.packageIncentives.some((p) => p.staffId === linkedStaff.id);
      if (hasHistory) {
        linkedStaff.isActive = false;
        linkedStaff.userId = null;
        linkedStaff.updatedAt = now;
      } else {
        db.staff.splice(linkedStaffIdx, 1);
      }
    }
    logAudit(db, {
      entityType: 'users',
      entityId: removed.id,
      action: 'DELETE',
      branchId: removed.branchIds[0] ?? null,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Deleted manager ${removed.fullName} (@${removed.username ?? removed.email})`,
      beforeJson: sanitizeUser(removed) as unknown as Record<string, unknown>,
      afterJson: null,
    });
    saveDb(db);
    res.json({ ok: true });
  });

  app.post('/api/users/:id/reset-token', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user || user.role !== 'OWNER') {
      res.status(403).json({ error: 'Owner access required.' });
      return;
    }
    const db = getDb();
    const target = db.users.find((u) => u.id === req.params['id']);
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const rawToken = createResetToken();
    target.resetTokenHash = hashResetToken(rawToken);
    target.resetTokenExpiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    target.updatedAt = new Date().toISOString();
    logAudit(db, {
      entityType: 'users',
      entityId: target.id,
      action: 'AUTH_CHANGE',
      branchId: target.branchIds[0] ?? null,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Issued 1-hour password reset token for ${target.email}`,
      beforeJson: null,
      afterJson: null,
    });
    saveDb(db);
    res.json({ resetToken: rawToken, expiresAt: target.resetTokenExpiresAt, email: target.email });
  });

  // Branches
  app.get('/api/branches', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const db = getDb();
    const allowed = new Set(allowedBranchIds(user, db));
    res.json({ branches: db.branches.filter((b) => allowed.has(b.id)) });
  });

  app.post('/api/branches', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user || user.role !== 'OWNER') {
      res.status(403).json({ error: 'Owner access required.' });
      return;
    }
    const parsed = branchSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const db = getDb();
    const resolvedLocation = (parsed.data.location || parsed.data.city || '').trim();
    if (resolvedLocation.length < 2) {
      res.status(400).json({ error: 'Location is required.' });
      return;
    }
    const rawCode = (parsed.data.code ?? '').trim().toUpperCase();
    const code = rawCode || generateUniqueBranchCode(db, parsed.data.name);
    if (db.branches.some((b) => b.code.toUpperCase() === code)) {
      res.status(409).json({ error: 'A branch with this code already exists.' });
      return;
    }
    const now = new Date().toISOString();
    const branch = {
      id: uuid(),
      name: parsed.data.name,
      code,
      location: resolvedLocation,
      city: (parsed.data.city || resolvedLocation).trim(),
      address: parsed.data.address ?? '',
      phone: parsed.data.phone ?? '',
      target: roundMoney(parsed.data.target ?? 0),
      managerUserId: parsed.data.managerUserId ?? null,
      isActive: parsed.data.isActive ?? true,
      createdAt: now,
      updatedAt: now,
    };
    db.branches.push(branch);
    // Keep owners synced with all branches
    for (const u of db.users) {
      if (u.role === 'OWNER' && !u.branchIds.includes(branch.id)) {
        u.branchIds.push(branch.id);
      }
    }
    if (branch.managerUserId) {
      const mgr = db.users.find((u) => u.id === branch.managerUserId);
      if (mgr) {
        if (!mgr.branchIds.includes(branch.id)) {
          mgr.branchIds.push(branch.id);
        }
        syncManagerTargetFromBranches(db, mgr);
        syncManagerStaffRecord(db, mgr);
      }
    }
    logAudit(db, {
      entityType: 'branches',
      entityId: branch.id,
      action: 'CREATE',
      branchId: branch.id,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Created branch ${branch.name} — ${branch.location} (Target: ₹${branch.target.toLocaleString('en-IN')})`,
      beforeJson: null,
      afterJson: branch as unknown as Record<string, unknown>,
    });
    saveDb(db);
    res.status(201).json({ branch });
  });

  app.patch('/api/branches/:id', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user || user.role !== 'OWNER') {
      res.status(403).json({ error: 'Owner access required.' });
      return;
    }
    const db = getDb();
    const branch = db.branches.find((b) => b.id === req.params['id']);
    if (!branch) {
      res.status(404).json({ error: 'Branch not found.' });
      return;
    }
    const parsed = branchSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const before = { ...branch };
    if (parsed.data.code) {
      const code = parsed.data.code.toUpperCase();
      if (db.branches.some((b) => b.id !== branch.id && b.code.toUpperCase() === code)) {
        res.status(409).json({ error: 'Branch code already in use.' });
        return;
      }
      branch.code = code;
    }
    if (parsed.data.name !== undefined) branch.name = parsed.data.name;
    if (parsed.data.location !== undefined) {
      branch.location = parsed.data.location;
      if (parsed.data.city === undefined) branch.city = parsed.data.location;
    }
    if (parsed.data.city !== undefined) branch.city = parsed.data.city;
    if (parsed.data.address !== undefined) branch.address = parsed.data.address;
    if (parsed.data.phone !== undefined) branch.phone = parsed.data.phone;
    if (parsed.data.target !== undefined) branch.target = roundMoney(parsed.data.target);
    if (parsed.data.isActive !== undefined) branch.isActive = parsed.data.isActive;
    if (parsed.data.managerUserId !== undefined) {
      branch.managerUserId = parsed.data.managerUserId;
      if (parsed.data.managerUserId) {
        const mgr = db.users.find((u) => u.id === parsed.data.managerUserId);
        if (mgr && !mgr.branchIds.includes(branch.id)) {
          mgr.branchIds.push(branch.id);
        }
      }
    }
    // Keep assigned managers' target synced whenever branch target or assignment changes
    for (const u of db.users) {
      if (u.role === 'MANAGER' && (u.branchIds.includes(branch.id) || branch.managerUserId === u.id)) {
        syncManagerTargetFromBranches(db, u);
        syncManagerStaffRecord(db, u);
      }
    }
    branch.updatedAt = new Date().toISOString();
    logAudit(db, {
      entityType: 'branches',
      entityId: branch.id,
      action: 'UPDATE',
      branchId: branch.id,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Updated branch ${branch.name} (Target: ₹${(branch.target ?? 0).toLocaleString('en-IN')})`,
      beforeJson: before as unknown as Record<string, unknown>,
      afterJson: branch as unknown as Record<string, unknown>,
    });
    saveDb(db);
    res.json({ branch });
  });

  app.delete('/api/branches/:id', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user || user.role !== 'OWNER') {
      res.status(403).json({ error: 'Owner access required.' });
      return;
    }
    const db = getDb();
    const idx = db.branches.findIndex((b) => b.id === req.params['id']);
    if (idx === -1) {
      res.status(404).json({ error: 'Branch not found.' });
      return;
    }
    const [removed] = db.branches.splice(idx, 1);

    // Detach branch from all users and re-sync manager targets
    for (const u of db.users) {
      if (u.branchIds.includes(removed.id)) {
        u.branchIds = u.branchIds.filter((bid) => bid !== removed.id);
        u.updatedAt = new Date().toISOString();
        syncManagerTargetFromBranches(db, u);
      }
    }

    // Cascade remove branch-scoped records so no orphans remain
    db.staff = db.staff.filter((s) => s.branchId !== removed.id);
    db.attendance = db.attendance.filter((a) => a.branchId !== removed.id);
    db.expenses = db.expenses.filter((e) => e.branchId !== removed.id);
    db.staffTips = db.staffTips.filter((t) => t.branchId !== removed.id);
    db.packageIncentives = db.packageIncentives.filter((p) => p.branchId !== removed.id);
    db.revenueEntries = db.revenueEntries.filter((r) => r.branchId !== removed.id);
    db.dailySales = db.dailySales.filter((s) => s.branchId !== removed.id);
    db.monthlyOpeningBalances = db.monthlyOpeningBalances.filter((ob) => ob.branchId !== removed.id);
    db.pnlManualExpenses = (db.pnlManualExpenses ?? []).filter((m) => m.branchId !== removed.id);
    db.savedPnLReports = (db.savedPnLReports ?? []).filter((r) => r.branchId !== removed.id);
    db.incentiveSettings = db.incentiveSettings.filter((s) => s.branchId !== removed.id);

    logAudit(db, {
      entityType: 'branches',
      entityId: removed.id,
      action: 'DELETE',
      branchId: removed.id,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Deleted branch ${removed.name} and its associated records`,
      beforeJson: removed as unknown as Record<string, unknown>,
      afterJson: null,
    });
    saveDb(db);
    res.json({ ok: true });
  });

  // Staff
  app.get('/api/staff', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const db = getDb();
    const branchId = typeof req.query['branchId'] === 'string' ? req.query['branchId'] : '';
    const allowed = new Set(allowedBranchIds(user, db));
    if (branchId && branchId !== 'ALL' && !allowed.has(branchId)) {
      res.status(403).json({ error: 'You do not have access to this branch.' });
      return;
    }
    const rows = db.staff.filter(
      (s) => allowed.has(s.branchId) && (!branchId || branchId === 'ALL' || s.branchId === branchId)
    );
    res.json({ staff: rows });
  });

  app.post('/api/staff', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const parsed = staffSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    if (!canAccessBranch(user, parsed.data.branchId)) {
      res.status(403).json({ error: 'You can only add staff to your assigned branch.' });
      return;
    }
    const db = getDb();
    if (!db.branches.some((b) => b.id === parsed.data.branchId)) {
      res.status(404).json({ error: 'Assigned branch not found.' });
      return;
    }
    const now = new Date().toISOString();
    const member = {
      id: uuid(),
      ...parsed.data,
      monthlySalary: roundMoney(parsed.data.monthlySalary),
      incentivePct: DEFAULT_INCENTIVE_PCT,
      createdAt: now,
      updatedAt: now,
    };
    db.staff.push(member);
    logAudit(db, {
      entityType: 'staff',
      entityId: member.id,
      action: 'CREATE',
      branchId: member.branchId,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Added staff member ${member.fullName} (${member.roleTitle})`,
      beforeJson: null,
      afterJson: member as unknown as Record<string, unknown>,
    });
    saveDb(db);
    res.status(201).json({ staffMember: member });
  });

  app.patch('/api/staff/:id', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const db = getDb();
    const member = db.staff.find((s) => s.id === req.params['id']);
    if (!member) {
      res.status(404).json({ error: 'Staff member not found.' });
      return;
    }
    if (!canAccessBranch(user, member.branchId)) {
      res.status(403).json({ error: 'You can only edit staff in your assigned branch.' });
      return;
    }
    const parsed = staffSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const before = { ...member };
    if (parsed.data.branchId !== undefined) {
      if (!canAccessBranch(user, parsed.data.branchId)) {
        res.status(403).json({ error: 'You cannot move staff to an unassigned branch.' });
        return;
      }
      if (!db.branches.some((b) => b.id === parsed.data.branchId)) {
        res.status(404).json({ error: 'Assigned branch not found.' });
        return;
      }
      member.branchId = parsed.data.branchId;
    }
    if (parsed.data.fullName !== undefined) member.fullName = parsed.data.fullName;
    if (parsed.data.roleTitle !== undefined) member.roleTitle = parsed.data.roleTitle;
    if (parsed.data.phone !== undefined) member.phone = parsed.data.phone;
    if (parsed.data.email !== undefined) member.email = parsed.data.email;
    if (parsed.data.joiningDate !== undefined) member.joiningDate = parsed.data.joiningDate;
    if (parsed.data.monthlySalary !== undefined) member.monthlySalary = roundMoney(parsed.data.monthlySalary);
    member.incentivePct = DEFAULT_INCENTIVE_PCT;
    if (parsed.data.isActive !== undefined) member.isActive = parsed.data.isActive;
    member.updatedAt = new Date().toISOString();

    // Keep linked Manager account synced when edited from Staff Directory
    if (member.userId) {
      const linkedUser = db.users.find((u) => u.id === member.userId);
      if (linkedUser && linkedUser.role === 'MANAGER') {
        linkedUser.fullName = member.fullName;
        linkedUser.mobile = member.phone;
        linkedUser.salary = member.monthlySalary;
        linkedUser.updatedAt = member.updatedAt;
      }
    }

    logAudit(db, {
      entityType: 'staff',
      entityId: member.id,
      action: 'UPDATE',
      branchId: member.branchId,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Updated staff member ${member.fullName}`,
      beforeJson: before as unknown as Record<string, unknown>,
      afterJson: member as unknown as Record<string, unknown>,
    });
    saveDb(db);
    res.json({ staffMember: member });
  });

  // Attendance
  app.get('/api/attendance', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const db = getDb();
    const allowed = new Set(allowedBranchIds(user, db));
    const branchId = typeof req.query['branchId'] === 'string' ? req.query['branchId'] : '';
    const startDate = typeof req.query['startDate'] === 'string' ? req.query['startDate'] : '';
    const endDate = typeof req.query['endDate'] === 'string' ? req.query['endDate'] : '';

    if (branchId && branchId !== 'ALL' && !allowed.has(branchId)) {
      res.status(403).json({ error: 'Unauthorized branch access.' });
      return;
    }
    const rows = db.attendance
      .filter((a) => {
        if (!allowed.has(a.branchId)) return false;
        if (branchId && branchId !== 'ALL' && a.branchId !== branchId) return false;
        if (startDate && a.attendanceDate < startDate) return false;
        if (endDate && a.attendanceDate > endDate) return false;
        return true;
      })
      .sort((a, b) => b.attendanceDate.localeCompare(a.attendanceDate));

    res.json({ attendance: rows });
  });

  app.post('/api/attendance', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const parsed = attendanceSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    if (!canAccessBranch(user, parsed.data.branchId)) {
      res.status(403).json({ error: 'You cannot record attendance for this branch.' });
      return;
    }
    const db = getDb();
    const staffMember = db.staff.find(
      (s) => s.id === parsed.data.staffId && s.branchId === parsed.data.branchId
    );
    if (!staffMember) {
      res.status(404).json({ error: 'Staff member not found in this branch.' });
      return;
    }
    // Enforce UNIQUE(staff_id, attendance_date)
    const existing = db.attendance.find(
      (a) => a.staffId === parsed.data.staffId && a.attendanceDate === parsed.data.attendanceDate
    );
    if (existing) {
      res.status(409).json({
        error: `Attendance already recorded for ${staffMember.fullName} on ${parsed.data.attendanceDate}. Use Edit to make an authorized correction.`,
        existingId: existing.id,
      });
      return;
    }

    const requestedOtHours = roundMoney(parsed.data.otHours ?? 0);
    if (parsed.data.status !== 'Present' && requestedOtHours > 0) {
      res.status(400).json({ error: 'OT hours can only be added when the staff member is marked Present.' });
      return;
    }
    const otHours = parsed.data.status === 'Present' ? requestedOtHours : 0;
    const otIncentive =
      otHours > 0 ? calculateOtIncentive(staffMember.monthlySalary, otHours) : 0;

    const now = new Date().toISOString();
    const record = {
      id: uuid(),
      ...parsed.data,
      otHours,
      otIncentive,
      updatedBy: user.id,
      createdAt: now,
      updatedAt: now,
    };
    db.attendance.push(record);
    logAudit(db, {
      entityType: 'attendance',
      entityId: record.id,
      action: 'CREATE',
      branchId: record.branchId,
      actorUserId: user.id,
      actorName: user.fullName,
      summary:
        record.status === 'Present' && record.otHours > 0
          ? `Marked ${staffMember.fullName} as Present + OT (${record.otHours} hrs, incentive ₹${record.otIncentive.toLocaleString('en-IN')}) on ${record.attendanceDate}`
          : `Marked ${staffMember.fullName} as ${record.status} on ${record.attendanceDate}`,
      beforeJson: null,
      afterJson: record as unknown as Record<string, unknown>,
    });
    saveDb(db);
    res.status(201).json({ record });
  });

  app.patch('/api/attendance/:id', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const db = getDb();
    const record = db.attendance.find((a) => a.id === req.params['id']);
    if (!record) {
      res.status(404).json({ error: 'Attendance record not found.' });
      return;
    }
    if (!canAccessBranch(user, record.branchId)) {
      res.status(403).json({ error: 'Unauthorized branch access.' });
      return;
    }
    const parsed = attendanceSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const before = { ...record };
    const nextStatus = parsed.data.status ?? record.status;
    if (nextStatus !== 'Present' && parsed.data.otHours !== undefined && parsed.data.otHours > 0) {
      res.status(400).json({ error: 'OT hours can only be added when the staff member is marked Present.' });
      return;
    }
    const nextOtHours =
      nextStatus === 'Present'
        ? roundMoney(parsed.data.otHours !== undefined ? parsed.data.otHours : record.otHours ?? 0)
        : 0;
    const staffMember = db.staff.find((s) => s.id === record.staffId);
    record.status = nextStatus;
    record.otHours = nextOtHours;
    record.otIncentive =
      nextOtHours > 0
        ? calculateOtIncentive(staffMember?.monthlySalary ?? 0, nextOtHours)
        : 0;
    if (parsed.data.checkIn !== undefined) record.checkIn = parsed.data.checkIn;
    if (parsed.data.checkOut !== undefined) record.checkOut = parsed.data.checkOut;
    if (parsed.data.remarks !== undefined) record.remarks = parsed.data.remarks;
    record.updatedBy = user.id;
    record.updatedAt = new Date().toISOString();

    const beforeLabel =
      before.status === 'Present' && (before.otHours ?? 0) > 0
        ? `Present + OT (${before.otHours} hrs)`
        : before.status;
    const afterLabel =
      record.status === 'Present' && record.otHours > 0
        ? `Present + OT (${record.otHours} hrs, ₹${record.otIncentive.toLocaleString('en-IN')})`
        : record.status;

    logAudit(db, {
      entityType: 'attendance',
      entityId: record.id,
      action: 'UPDATE',
      branchId: record.branchId,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Corrected attendance for ${staffMember?.fullName ?? 'staff'} on ${record.attendanceDate}: ${beforeLabel} → ${afterLabel}`,
      beforeJson: before as unknown as Record<string, unknown>,
      afterJson: record as unknown as Record<string, unknown>,
    });
    saveDb(db);
    res.json({ record });
  });

  // Expense Categories
  app.get('/api/expense-categories', requireAuth, (_req, res) => {
    const db = getDb();
    res.json({ categories: db.expenseCategories });
  });

  app.post('/api/expense-categories', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user || user.role !== 'OWNER') {
      res.status(403).json({ error: 'Only the Owner can add expense categories.' });
      return;
    }
    const parsed = expenseCategorySchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const db = getDb();
    if (db.expenseCategories.some((c) => c.name.toLowerCase() === parsed.data.name.toLowerCase())) {
      res.status(409).json({ error: 'An expense category with this name already exists.' });
      return;
    }
    const now = new Date().toISOString();
    const category = {
      id: uuid(),
      name: parsed.data.name,
      isDefault: false,
      pnlGroup: parsed.data.pnlGroup,
      isOperatingExpense: parsed.data.isOperatingExpense,
      allowedRole: parsed.data.allowedRole,
      createdAt: now,
      updatedAt: now,
    };
    db.expenseCategories.push(category);
    logAudit(db, {
      entityType: 'expense_categories',
      entityId: category.id,
      action: 'CREATE',
      branchId: null,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Added expense category: ${category.name} (${category.allowedRole === 'OWNER' ? 'Owner Only' : 'Manager Allowed'})`,
      beforeJson: null,
      afterJson: category as unknown as Record<string, unknown>,
    });
    saveDb(db);
    res.status(201).json({ category });
  });

  app.patch('/api/expense-categories/:id', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user || user.role !== 'OWNER') {
      res.status(403).json({ error: 'Only the Owner can update expense category access.' });
      return;
    }
    const db = getDb();
    const category = db.expenseCategories.find((c) => c.id === req.params['id']);
    if (!category) {
      res.status(404).json({ error: 'Expense category not found.' });
      return;
    }
    const parsed = updateExpenseCategorySchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const before = { ...category };
    category.allowedRole = parsed.data.allowedRole;
    category.updatedAt = new Date().toISOString();
    logAudit(db, {
      entityType: 'expense_categories',
      entityId: category.id,
      action: 'UPDATE',
      branchId: null,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Assigned category ${category.name} to ${category.allowedRole === 'OWNER' ? 'Owner Only' : 'Manager Allowed'}`,
      beforeJson: before as unknown as Record<string, unknown>,
      afterJson: category as unknown as Record<string, unknown>,
    });
    saveDb(db);
    res.json({ category });
  });

  // Expenses
  app.get('/api/expenses', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const db = getDb();
    const allowed = new Set(allowedBranchIds(user, db));
    const managerCategoryIds = new Set(
      db.expenseCategories.filter((c) => c.allowedRole === 'MANAGER').map((c) => c.id)
    );
    const branchId = typeof req.query['branchId'] === 'string' ? req.query['branchId'] : '';
    const startDate = typeof req.query['startDate'] === 'string' ? req.query['startDate'] : '';
    const endDate = typeof req.query['endDate'] === 'string' ? req.query['endDate'] : '';
    const categoryId = typeof req.query['categoryId'] === 'string' ? req.query['categoryId'] : '';

    if (branchId && branchId !== 'ALL' && !allowed.has(branchId)) {
      res.status(403).json({ error: 'Unauthorized branch access.' });
      return;
    }
    const rows = db.expenses
      .filter((e) => {
        if (!allowed.has(e.branchId)) return false;
        if (user.role === 'MANAGER' && !managerCategoryIds.has(e.categoryId)) return false;
        if (branchId && branchId !== 'ALL' && e.branchId !== branchId) return false;
        if (categoryId && categoryId !== 'ALL' && e.categoryId !== categoryId) return false;
        if (startDate && e.expenseDate < startDate) return false;
        if (endDate && e.expenseDate > endDate) return false;
        return true;
      })
      .sort((a, b) => b.expenseDate.localeCompare(a.expenseDate));
    res.json({ expenses: rows });
  });

  app.post('/api/expenses', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const parsed = expenseSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    if (!canAccessBranch(user, parsed.data.branchId)) {
      res.status(403).json({ error: 'You cannot record expenses for this branch.' });
      return;
    }
    const db = getDb();
    const cat = db.expenseCategories.find((c) => c.id === parsed.data.categoryId);
    if (!cat) {
      res.status(404).json({ error: 'Expense category not found.' });
      return;
    }
    if (user.role === 'MANAGER' && cat.allowedRole !== 'MANAGER') {
      res.status(403).json({ error: `Only the Owner can add ${cat.name} expenses.` });
      return;
    }
    const now = new Date().toISOString();
    const expense = {
      id: uuid(),
      branchId: parsed.data.branchId,
      categoryId: parsed.data.categoryId,
      expenseDate: parsed.data.expenseDate,
      description: parsed.data.description,
      amount: roundMoney(parsed.data.amount),
      paymentMode: parsed.data.paymentMode,
      billAttachmentName: parsed.data.billAttachmentName ?? null,
      billAttachmentUrl: null,
      createdBy: user.id,
      createdAt: now,
      updatedAt: now,
    };
    db.expenses.push(expense);
    logAudit(db, {
      entityType: 'expenses',
      entityId: expense.id,
      action: 'CREATE',
      branchId: expense.branchId,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Logged ${cat.name} expense: ₹${expense.amount.toLocaleString('en-IN')} (${expense.description})`,
      beforeJson: null,
      afterJson: expense as unknown as Record<string, unknown>,
    });
    saveDb(db);
    res.status(201).json({ expense });
  });

  app.patch('/api/expenses/:id', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const db = getDb();
    const expense = db.expenses.find((e) => e.id === req.params['id']);
    if (!expense) {
      res.status(404).json({ error: 'Expense record not found.' });
      return;
    }
    if (!canAccessBranch(user, expense.branchId)) {
      res.status(403).json({ error: 'You cannot edit expenses for this branch.' });
      return;
    }
    const existingCat = db.expenseCategories.find((c) => c.id === expense.categoryId);
    if (user.role === 'MANAGER' && existingCat?.allowedRole !== 'MANAGER') {
      res.status(403).json({ error: 'Only the Owner can edit Owner-assigned expenses.' });
      return;
    }
    const parsed = expenseSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    if (parsed.data.branchId !== undefined && !canAccessBranch(user, parsed.data.branchId)) {
      res.status(403).json({ error: 'Unauthorized target branch.' });
      return;
    }
    const before = { ...expense };
    if (parsed.data.branchId !== undefined) expense.branchId = parsed.data.branchId;
    if (parsed.data.categoryId !== undefined) {
      const targetCat = db.expenseCategories.find((c) => c.id === parsed.data.categoryId);
      if (!targetCat) {
        res.status(404).json({ error: 'Expense category not found.' });
        return;
      }
      if (user.role === 'MANAGER' && targetCat.allowedRole !== 'MANAGER') {
        res.status(403).json({ error: `Only the Owner can assign expenses to ${targetCat.name}.` });
        return;
      }
      expense.categoryId = parsed.data.categoryId;
    }
    if (parsed.data.expenseDate !== undefined) expense.expenseDate = parsed.data.expenseDate;
    if (parsed.data.description !== undefined) expense.description = parsed.data.description;
    if (parsed.data.amount !== undefined) expense.amount = roundMoney(parsed.data.amount);
    if (parsed.data.paymentMode !== undefined) expense.paymentMode = parsed.data.paymentMode;
    if (parsed.data.billAttachmentName !== undefined) {
      expense.billAttachmentName = parsed.data.billAttachmentName ?? null;
    }
    expense.updatedAt = new Date().toISOString();
    logAudit(db, {
      entityType: 'expenses',
      entityId: expense.id,
      action: 'UPDATE',
      branchId: expense.branchId,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Updated expense: ₹${expense.amount.toLocaleString('en-IN')} (${expense.description})`,
      beforeJson: before as unknown as Record<string, unknown>,
      afterJson: expense as unknown as Record<string, unknown>,
    });
    saveDb(db);
    res.json({ expense });
  });

  app.delete('/api/expenses/:id', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (user.role !== 'OWNER') {
      res.status(403).json({ error: 'Only the Owner can delete expenses.' });
      return;
    }
    const db = getDb();
    const idx = db.expenses.findIndex((e) => e.id === req.params['id']);
    if (idx === -1) {
      res.status(404).json({ error: 'Expense record not found.' });
      return;
    }
    const [removed] = db.expenses.splice(idx, 1);
    logAudit(db, {
      entityType: 'expenses',
      entityId: removed.id,
      action: 'DELETE',
      branchId: removed.branchId,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Deleted expense: ₹${removed.amount.toLocaleString('en-IN')} (${removed.description})`,
      beforeJson: removed as unknown as Record<string, unknown>,
      afterJson: null,
    });
    saveDb(db);
    res.json({ ok: true });
  });

  // Staff Tips (multiple entries per staff per day allowed; separate from revenue/expense)
  app.get('/api/tips', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const db = getDb();
    const allowed = new Set(allowedBranchIds(user, db));
    const branchId = typeof req.query['branchId'] === 'string' ? req.query['branchId'] : '';
    const startDate = typeof req.query['startDate'] === 'string' ? req.query['startDate'] : '';
    const endDate = typeof req.query['endDate'] === 'string' ? req.query['endDate'] : '';
    if (branchId && branchId !== 'ALL' && !allowed.has(branchId)) {
      res.status(403).json({ error: 'Unauthorized branch access.' });
      return;
    }
    const rows = db.staffTips
      .filter((t) => {
        if (!allowed.has(t.branchId)) return false;
        if (branchId && branchId !== 'ALL' && t.branchId !== branchId) return false;
        if (startDate && t.tipDate < startDate) return false;
        if (endDate && t.tipDate > endDate) return false;
        return true;
      })
      .sort((a, b) => b.tipDate.localeCompare(a.tipDate));
    res.json({ tips: rows });
  });

  app.post('/api/tips', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const parsed = staffTipSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    if (!canAccessBranch(user, parsed.data.branchId)) {
      res.status(403).json({ error: 'You cannot record tips for this branch.' });
      return;
    }
    const db = getDb();
    const member = db.staff.find(
      (s) => s.id === parsed.data.staffId && s.branchId === parsed.data.branchId
    );
    if (!member) {
      res.status(404).json({ error: 'Staff member not found in this branch.' });
      return;
    }
    const now = new Date().toISOString();
    const tip = {
      id: uuid(),
      ...parsed.data,
      amount: roundMoney(parsed.data.amount),
      createdBy: user.id,
      createdAt: now,
      updatedAt: now,
    };
    db.staffTips.push(tip);
    logAudit(db, {
      entityType: 'staff_tips',
      entityId: tip.id,
      action: 'CREATE',
      branchId: tip.branchId,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Recorded ₹${tip.amount.toLocaleString('en-IN')} tip for ${member.fullName}`,
      beforeJson: null,
      afterJson: tip as unknown as Record<string, unknown>,
    });
    saveDb(db);
    res.status(201).json({ tip });
  });

  app.patch('/api/tips/:id', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const db = getDb();
    const tip = db.staffTips.find((t) => t.id === req.params['id']);
    if (!tip) {
      res.status(404).json({ error: 'Tip record not found.' });
      return;
    }
    if (!canAccessBranch(user, tip.branchId)) {
      res.status(403).json({ error: 'You cannot edit tips for this branch.' });
      return;
    }
    const parsed = staffTipSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const targetBranch = parsed.data.branchId ?? tip.branchId;
    if (!canAccessBranch(user, targetBranch)) {
      res.status(403).json({ error: 'Unauthorized target branch.' });
      return;
    }
    const targetStaffId = parsed.data.staffId ?? tip.staffId;
    if (!db.staff.some((s) => s.id === targetStaffId && s.branchId === targetBranch)) {
      res.status(404).json({ error: 'Staff member not found in this branch.' });
      return;
    }
    const before = { ...tip };
    tip.branchId = targetBranch;
    tip.staffId = targetStaffId;
    if (parsed.data.tipDate !== undefined) tip.tipDate = parsed.data.tipDate;
    if (parsed.data.amount !== undefined) tip.amount = roundMoney(parsed.data.amount);
    if (parsed.data.paymentMode !== undefined) tip.paymentMode = parsed.data.paymentMode;
    if (parsed.data.remarks !== undefined) tip.remarks = parsed.data.remarks;
    tip.updatedAt = new Date().toISOString();
    logAudit(db, {
      entityType: 'staff_tips',
      entityId: tip.id,
      action: 'UPDATE',
      branchId: tip.branchId,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Updated tip entry to ₹${tip.amount.toLocaleString('en-IN')}`,
      beforeJson: before as unknown as Record<string, unknown>,
      afterJson: tip as unknown as Record<string, unknown>,
    });
    saveDb(db);
    res.json({ tip });
  });

  app.delete('/api/tips/:id', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (user.role !== 'OWNER') {
      res.status(403).json({ error: 'Only the Owner can delete tips.' });
      return;
    }
    const db = getDb();
    const idx = db.staffTips.findIndex((t) => t.id === req.params['id']);
    if (idx === -1) {
      res.status(404).json({ error: 'Tip record not found.' });
      return;
    }
    const [removed] = db.staffTips.splice(idx, 1);
    logAudit(db, {
      entityType: 'staff_tips',
      entityId: removed.id,
      action: 'DELETE',
      branchId: removed.branchId,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Deleted tip entry of ₹${removed.amount.toLocaleString('en-IN')}`,
      beforeJson: removed as unknown as Record<string, unknown>,
      afterJson: null,
    });
    saveDb(db);
    res.json({ ok: true });
  });

  // Incentive Settings (Owner configures; percentage is snapshotted on transactions)
  app.get('/api/incentive-settings', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const db = getDb();
    const allowed = new Set(allowedBranchIds(user, db));
    const rows = db.incentiveSettings.filter(
      (s) => user.role === 'OWNER' || s.branchId === null || allowed.has(s.branchId)
    );
    res.json({ settings: rows });
  });

  app.post('/api/incentive-settings', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user || user.role !== 'OWNER') {
      res.status(403).json({ error: 'Only the Owner can update incentive settings.' });
      return;
    }
    const parsed = incentiveSettingSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const db = getDb();
    const now = new Date().toISOString();
    const setting = {
      id: uuid(),
      branchId: parsed.data.branchId ?? null,
      staffId: parsed.data.staffId ?? null,
      defaultPercentage: roundMoney(parsed.data.defaultPercentage),
      effectiveFrom: parsed.data.effectiveFrom,
      updatedBy: user.id,
      createdAt: now,
      updatedAt: now,
    };
    db.incentiveSettings.unshift(setting);
    logAudit(db, {
      entityType: 'incentive_settings',
      entityId: setting.id,
      action: 'UPDATE',
      branchId: setting.branchId,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Set default package incentive rate to ${setting.defaultPercentage}% (effective ${setting.effectiveFrom})`,
      beforeJson: null,
      afterJson: setting as unknown as Record<string, unknown>,
    });
    saveDb(db);
    res.status(201).json({ setting });
  });

  // Package Incentives (immutable snapshot of percentage + deduplication)
  app.get('/api/package-incentives', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const db = getDb();
    const allowed = new Set(allowedBranchIds(user, db));
    const branchId = typeof req.query['branchId'] === 'string' ? req.query['branchId'] : '';
    const startDate = typeof req.query['startDate'] === 'string' ? req.query['startDate'] : '';
    const endDate = typeof req.query['endDate'] === 'string' ? req.query['endDate'] : '';
    if (branchId && branchId !== 'ALL' && !allowed.has(branchId)) {
      res.status(403).json({ error: 'Unauthorized branch access.' });
      return;
    }
    const rows = db.packageIncentives
      .filter((p) => {
        if (!allowed.has(p.branchId)) return false;
        if (branchId && branchId !== 'ALL' && p.branchId !== branchId) return false;
        if (startDate && p.saleDate < startDate) return false;
        if (endDate && p.saleDate > endDate) return false;
        return true;
      })
      .sort((a, b) => b.saleDate.localeCompare(a.saleDate));
    res.json({ incentives: rows });
  });

  app.post('/api/package-incentives', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const parsed = packageIncentiveSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    if (!canAccessBranch(user, parsed.data.branchId)) {
      res.status(403).json({ error: 'You cannot record package incentives for this branch.' });
      return;
    }
    const db = getDb();
    const member = db.staff.find(
      (s) => s.id === parsed.data.staffId && s.branchId === parsed.data.branchId
    );
    if (!member) {
      res.status(404).json({ error: 'Staff member not found in this branch.' });
      return;
    }

    // Duplicate prevention
    const refId = parsed.data.externalRefId?.trim() || null;
    if (refId && db.packageIncentives.some((p) => p.externalRefId === refId)) {
      res.status(409).json({ error: `Package reference "${refId}" has already been recorded.` });
      return;
    }
    const normCust = parsed.data.customerName.trim().toLowerCase();
    const dupManual = db.packageIncentives.find(
      (p) =>
        p.staffId === parsed.data.staffId &&
        p.saleDate === parsed.data.saleDate &&
        p.customerName.trim().toLowerCase() === normCust &&
        roundMoney(p.packageValue) === roundMoney(parsed.data.packageValue)
    );
    if (dupManual) {
      res.status(409).json({
        error: 'Duplicate incentive entry detected for this staff, date, customer, and package value.',
      });
      return;
    }

    // Default incentive percentage is fixed at 5% for everyone
    const pctSnapshot = DEFAULT_INCENTIVE_PCT;

    const pkgValue = roundMoney(parsed.data.packageValue);
    const incentiveAmount = roundMoney((pkgValue * pctSnapshot) / 100);
    const now = new Date().toISOString();

    const record = {
      id: uuid(),
      branchId: parsed.data.branchId,
      staffId: parsed.data.staffId,
      saleDate: parsed.data.saleDate,
      customerName: parsed.data.customerName.trim(),
      packageName: parsed.data.packageName.trim(),
      externalRefId: refId,
      packageValue: pkgValue,
      incentivePctSnapshot: pctSnapshot,
      incentiveAmount,
      syncSource: parsed.data.syncSource,
      createdBy: user.id,
      createdAt: now,
      updatedAt: now,
    };
    db.packageIncentives.push(record);
    logAudit(db, {
      entityType: 'package_incentives',
      entityId: record.id,
      action: 'CREATE',
      branchId: record.branchId,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Recorded package incentive for ${member.fullName}: ₹${record.incentiveAmount.toLocaleString('en-IN')} (${record.incentivePctSnapshot}% of ₹${record.packageValue.toLocaleString('en-IN')})`,
      beforeJson: null,
      afterJson: record as unknown as Record<string, unknown>,
    });
    saveDb(db);
    res.status(201).json({ incentive: record });
  });

  app.patch('/api/package-incentives/:id', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const db = getDb();
    const record = db.packageIncentives.find((p) => p.id === req.params['id']);
    if (!record) {
      res.status(404).json({ error: 'Incentive record not found.' });
      return;
    }
    if (!canAccessBranch(user, record.branchId)) {
      res.status(403).json({ error: 'You cannot edit package incentives for this branch.' });
      return;
    }
    const parsed = packageIncentiveSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const targetBranch = parsed.data.branchId ?? record.branchId;
    if (!canAccessBranch(user, targetBranch)) {
      res.status(403).json({ error: 'Unauthorized target branch.' });
      return;
    }
    const targetStaffId = parsed.data.staffId ?? record.staffId;
    if (!db.staff.some((s) => s.id === targetStaffId && s.branchId === targetBranch)) {
      res.status(404).json({ error: 'Staff member not found in this branch.' });
      return;
    }
    const before = { ...record };
    record.branchId = targetBranch;
    record.staffId = targetStaffId;
    if (parsed.data.saleDate !== undefined) record.saleDate = parsed.data.saleDate;
    if (parsed.data.customerName !== undefined) record.customerName = parsed.data.customerName.trim();
    if (parsed.data.packageName !== undefined) record.packageName = parsed.data.packageName.trim();
    if (parsed.data.externalRefId !== undefined) {
      const refId = parsed.data.externalRefId?.trim() || null;
      if (refId && db.packageIncentives.some((p) => p.id !== record.id && p.externalRefId === refId)) {
        res.status(409).json({ error: `Package reference "${refId}" is already in use.` });
        return;
      }
      record.externalRefId = refId;
      record.syncSource = refId ? 'package_system' : 'manual';
    }
    if (parsed.data.packageValue !== undefined) {
      record.packageValue = roundMoney(parsed.data.packageValue);
    }
    if (user.role === 'OWNER' && parsed.data.incentivePctOverride !== undefined) {
      record.incentivePctSnapshot = roundMoney(parsed.data.incentivePctOverride);
    }
    // Always preserve snapshotted rate for historical calculation integrity
    record.incentiveAmount = roundMoney((record.packageValue * record.incentivePctSnapshot) / 100);
    record.updatedAt = new Date().toISOString();

    logAudit(db, {
      entityType: 'package_incentives',
      entityId: record.id,
      action: 'UPDATE',
      branchId: record.branchId,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Updated package incentive to ₹${record.incentiveAmount.toLocaleString('en-IN')} (${record.incentivePctSnapshot}% of ₹${record.packageValue.toLocaleString('en-IN')})`,
      beforeJson: before as unknown as Record<string, unknown>,
      afterJson: record as unknown as Record<string, unknown>,
    });
    saveDb(db);
    res.json({ incentive: record });
  });

  app.delete('/api/package-incentives/:id', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (user.role !== 'OWNER') {
      res.status(403).json({ error: 'Only the Owner can delete package incentives.' });
      return;
    }
    const db = getDb();
    const idx = db.packageIncentives.findIndex((p) => p.id === req.params['id']);
    if (idx === -1) {
      res.status(404).json({ error: 'Incentive record not found.' });
      return;
    }
    const [removed] = db.packageIncentives.splice(idx, 1);
    logAudit(db, {
      entityType: 'package_incentives',
      entityId: removed.id,
      action: 'DELETE',
      branchId: removed.branchId,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Deleted package incentive of ₹${removed.incentiveAmount.toLocaleString('en-IN')}`,
      beforeJson: removed as unknown as Record<string, unknown>,
      afterJson: null,
    });
    saveDb(db);
    res.json({ ok: true });
  });

  // Revenue Entries (Owner Only — keeps service/other revenue separate from package collections & redemptions)
  app.get('/api/revenue', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user || user.role !== 'OWNER') {
      res.status(403).json({ error: 'Owner access required for revenue records.' });
      return;
    }
    const db = getDb();
    const branchId = typeof req.query['branchId'] === 'string' ? req.query['branchId'] : '';
    const startDate = typeof req.query['startDate'] === 'string' ? req.query['startDate'] : '';
    const endDate = typeof req.query['endDate'] === 'string' ? req.query['endDate'] : '';
    const rows = db.revenueEntries
      .filter((r) => {
        if (branchId && branchId !== 'ALL' && r.branchId !== branchId) return false;
        if (startDate && r.revenueDate < startDate) return false;
        if (endDate && r.revenueDate > endDate) return false;
        return true;
      })
      .sort((a, b) => b.revenueDate.localeCompare(a.revenueDate));
    res.json({ revenue: rows });
  });

  app.post('/api/revenue', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user || user.role !== 'OWNER') {
      res.status(403).json({ error: 'Owner access required to record revenue.' });
      return;
    }
    const parsed = revenueEntrySchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const db = getDb();
    if (!db.branches.some((b) => b.id === parsed.data.branchId)) {
      res.status(404).json({ error: 'Branch not found.' });
      return;
    }
    const now = new Date().toISOString();
    const entry = {
      id: uuid(),
      ...parsed.data,
      amount: roundMoney(parsed.data.amount),
      sourceRef: parsed.data.sourceRef ?? null,
      createdBy: user.id,
      createdAt: now,
      updatedAt: now,
    };
    db.revenueEntries.push(entry);
    logAudit(db, {
      entityType: 'revenue_entries',
      entityId: entry.id,
      action: 'CREATE',
      branchId: entry.branchId,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Logged ${entry.revenueType} entry: ₹${entry.amount.toLocaleString('en-IN')} (${entry.description})`,
      beforeJson: null,
      afterJson: entry as unknown as Record<string, unknown>,
    });
    saveDb(db);
    res.status(201).json({ entry });
  });

  app.patch('/api/revenue/:id', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user || user.role !== 'OWNER') {
      res.status(403).json({ error: 'Owner access required.' });
      return;
    }
    const db = getDb();
    const entry = db.revenueEntries.find((r) => r.id === req.params['id']);
    if (!entry) {
      res.status(404).json({ error: 'Revenue entry not found.' });
      return;
    }
    const parsed = revenueEntrySchema.partial().safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const before = { ...entry };
    if (parsed.data.isValidated !== undefined) entry.isValidated = parsed.data.isValidated;
    if (parsed.data.amount !== undefined) entry.amount = roundMoney(parsed.data.amount);
    if (parsed.data.description !== undefined) entry.description = parsed.data.description;
    if (parsed.data.revenueType !== undefined) entry.revenueType = parsed.data.revenueType;
    entry.updatedAt = new Date().toISOString();
    logAudit(db, {
      entityType: 'revenue_entries',
      entityId: entry.id,
      action: 'UPDATE',
      branchId: entry.branchId,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Updated revenue entry (${entry.description})`,
      beforeJson: before as unknown as Record<string, unknown>,
      afterJson: entry as unknown as Record<string, unknown>,
    });
    saveDb(db);
    res.json({ entry });
  });

  app.delete('/api/revenue/:id', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user || user.role !== 'OWNER') {
      res.status(403).json({ error: 'Owner access required.' });
      return;
    }
    const db = getDb();
    const idx = db.revenueEntries.findIndex((r) => r.id === req.params['id']);
    if (idx === -1) {
      res.status(404).json({ error: 'Revenue entry not found.' });
      return;
    }
    const [removed] = db.revenueEntries.splice(idx, 1);
    logAudit(db, {
      entityType: 'revenue_entries',
      entityId: removed.id,
      action: 'DELETE',
      branchId: removed.branchId,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Deleted revenue entry: ₹${removed.amount.toLocaleString('en-IN')}`,
      beforeJson: removed as unknown as Record<string, unknown>,
      afterJson: null,
    });
    saveDb(db);
    res.json({ ok: true });
  });

  // Owner Dashboard (Owner Only for full financials)
  app.get('/api/dashboard', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (user.role !== 'OWNER') {
      res.status(403).json({ error: 'Owner access required for consolidated financial dashboard.' });
      return;
    }
    const db = getDb();
    const startDate = typeof req.query['startDate'] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query['startDate'])
      ? req.query['startDate']
      : monthStartStr();
    const endDate = typeof req.query['endDate'] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query['endDate'])
      ? req.query['endDate']
      : todayStr();
    const branchId = typeof req.query['branchId'] === 'string' ? req.query['branchId'] : 'ALL';

    res.json(computeDashboard(db, startDate, endDate, branchId, todayStr()));
  });

  // P&L Reports (Owner Only)
  app.get('/api/pnl', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user || user.role !== 'OWNER') {
      res.status(403).json({ error: 'Owner access required for P&L reports.' });
      return;
    }
    const db = getDb();
    const startDate = typeof req.query['startDate'] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query['startDate'])
      ? req.query['startDate']
      : monthStartStr();
    const endDate = typeof req.query['endDate'] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query['endDate'])
      ? req.query['endDate']
      : todayStr();
    const branchId = typeof req.query['branchId'] === 'string' ? req.query['branchId'] : 'ALL';

    const consolidated = computePnL(db, startDate, endDate, null, 'Consolidated (All Branches)');
    const branches = db.branches.map((b) => computePnL(db, startDate, endDate, b.id, b.name));
    const selected =
      branchId && branchId !== 'ALL'
        ? branches.find((b) => b.scopeLabel === db.branches.find((br) => br.id === branchId)?.name) ?? consolidated
        : consolidated;

    const monthKeySet = new Set(selected.monthKeys);
    const manualExpenses = (db.pnlManualExpenses ?? []).filter(
      (m) =>
        monthKeySet.has(m.monthKey) &&
        (!branchId || branchId === 'ALL' || m.branchId === branchId)
    );

    res.json({ selected, consolidated, branches, manualExpenses });
  });

  // Manual Monthly P&L Operating Expenses (Owner Only)
  app.get('/api/pnl-manual-expenses', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user || user.role !== 'OWNER') {
      res.status(403).json({ error: 'Owner access required for manual P&L expenses.' });
      return;
    }
    const db = getDb();
    const branchId = typeof req.query['branchId'] === 'string' ? req.query['branchId'] : '';
    const monthKey = typeof req.query['monthKey'] === 'string' ? req.query['monthKey'] : '';
    const rows = (db.pnlManualExpenses ?? []).filter((m) => {
      if (branchId && branchId !== 'ALL' && m.branchId !== branchId) return false;
      if (monthKey && m.monthKey !== monthKey) return false;
      return true;
    });
    res.json({ manualExpenses: rows });
  });

  app.put('/api/pnl-manual-expenses', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user || user.role !== 'OWNER') {
      res.status(403).json({ error: 'Only the Owner can update manual P&L operating expenses.' });
      return;
    }
    const parsed = pnlManualExpenseSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const db = getDb();
    if (!Array.isArray(db.pnlManualExpenses)) {
      db.pnlManualExpenses = [];
    }
    const branch = db.branches.find((b) => b.id === parsed.data.branchId);
    if (!branch) {
      res.status(404).json({ error: 'Branch not found.' });
      return;
    }
    const now = new Date().toISOString();
    const existing = db.pnlManualExpenses.find(
      (m) => m.branchId === parsed.data.branchId && m.monthKey === parsed.data.monthKey
    );
    const values = {
      rent: roundMoney(parsed.data.rent),
      maintenance: roundMoney(parsed.data.maintenance),
      royalty: roundMoney(parsed.data.royalty),
      powerBill: roundMoney(parsed.data.powerBill),
      marketing: roundMoney(parsed.data.marketing),
    };

    if (existing) {
      const before = { ...existing };
      existing.rent = values.rent;
      existing.maintenance = values.maintenance;
      existing.royalty = values.royalty;
      existing.powerBill = values.powerBill;
      existing.marketing = values.marketing;
      existing.updatedBy = user.id;
      existing.updatedAt = now;
      logAudit(db, {
        entityType: 'pnl_manual_expenses',
        entityId: existing.id,
        action: 'UPDATE',
        branchId: existing.branchId,
        actorUserId: user.id,
        actorName: user.fullName,
        summary: `Updated manual P&L expenses for ${branch.name} (${existing.monthKey})`,
        beforeJson: before as unknown as Record<string, unknown>,
        afterJson: existing as unknown as Record<string, unknown>,
      });
      saveDb(db);
      res.json({ manualExpense: existing });
      return;
    }

    const record = {
      id: uuid(),
      branchId: parsed.data.branchId,
      monthKey: parsed.data.monthKey,
      ...values,
      updatedBy: user.id,
      createdAt: now,
      updatedAt: now,
    };
    db.pnlManualExpenses.push(record);
    logAudit(db, {
      entityType: 'pnl_manual_expenses',
      entityId: record.id,
      action: 'CREATE',
      branchId: record.branchId,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Set manual P&L expenses for ${branch.name} (${record.monthKey})`,
      beforeJson: null,
      afterJson: record as unknown as Record<string, unknown>,
    });
    saveDb(db);
    res.status(201).json({ manualExpense: record });
  });

  // Saved Monthly P&L Reports (Owner Only)
  app.get('/api/pnl-reports', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user || user.role !== 'OWNER') {
      res.status(403).json({ error: 'Owner access required for P&L reports.' });
      return;
    }
    const db = getDb();
    const branchId = typeof req.query['branchId'] === 'string' ? req.query['branchId'] : '';
    const monthKey = typeof req.query['monthKey'] === 'string' ? req.query['monthKey'] : '';
    const reports = (db.savedPnLReports ?? [])
      .filter((r) => {
        if (branchId && branchId !== 'ALL' && r.branchId !== branchId) return false;
        if (monthKey && r.monthKey !== monthKey) return false;
        return true;
      })
      .sort((a, b) => {
        const cmp = b.monthKey.localeCompare(a.monthKey);
        if (cmp !== 0) return cmp;
        return a.branchName.localeCompare(b.branchName);
      });
    res.json({ reports });
  });

  app.post('/api/pnl-reports/run', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user || user.role !== 'OWNER') {
      res.status(403).json({ error: 'Only the Owner can run and save P&L reports.' });
      return;
    }
    const parsed = pnlManualExpenseSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const db = getDb();
    if (!Array.isArray(db.pnlManualExpenses)) {
      db.pnlManualExpenses = [];
    }
    if (!Array.isArray(db.savedPnLReports)) {
      db.savedPnLReports = [];
    }
    const branch = db.branches.find((b) => b.id === parsed.data.branchId);
    if (!branch) {
      res.status(404).json({ error: 'Branch not found.' });
      return;
    }

    const { monthKey } = parsed.data;
    const [year, month] = monthKey.split('-').map(Number);
    const daysInMonth = year && month ? new Date(year, month, 0).getDate() : 30;
    const startDate = `${monthKey}-01`;
    const endDate = `${monthKey}-${String(daysInMonth).padStart(2, '0')}`;
    const now = new Date().toISOString();

    const manualValues = {
      rent: roundMoney(parsed.data.rent),
      maintenance: roundMoney(parsed.data.maintenance),
      royalty: roundMoney(parsed.data.royalty),
      powerBill: roundMoney(parsed.data.powerBill),
      marketing: roundMoney(parsed.data.marketing),
    };

    // Upsert manual expense inputs so re-opening Run P & L preserves them
    const existingManual = db.pnlManualExpenses.find(
      (m) => m.branchId === branch.id && m.monthKey === monthKey
    );
    if (existingManual) {
      existingManual.rent = manualValues.rent;
      existingManual.maintenance = manualValues.maintenance;
      existingManual.royalty = manualValues.royalty;
      existingManual.powerBill = manualValues.powerBill;
      existingManual.marketing = manualValues.marketing;
      existingManual.updatedBy = user.id;
      existingManual.updatedAt = now;
    } else {
      db.pnlManualExpenses.push({
        id: uuid(),
        branchId: branch.id,
        monthKey,
        ...manualValues,
        updatedBy: user.id,
        createdAt: now,
        updatedAt: now,
      });
    }

    // Authoritative server computation of the full month P&L
    const computed = computePnL(db, startDate, endDate, branch.id, branch.name);
    const meta = computed.expenseBreakdownMeta;

    const existingReport = db.savedPnLReports.find(
      (r) => r.branchId === branch.id && r.monthKey === monthKey
    );
    const snapshot = {
      branchId: branch.id,
      branchName: branch.name,
      monthKey,
      startDate,
      endDate,
      hasValidatedRevenue: computed.hasValidatedRevenue,
      totalRevenue: computed.revenue.totalRevenue,
      rent: computed.expenses.rent,
      maintenance: computed.expenses.maintenance,
      royalty: computed.expenses.royalty,
      salaries: computed.expenses.salaries,
      baseSalaries: meta?.baseSalaries ?? computed.expenses.salaries,
      otIncentives: meta?.otIncentives ?? 0,
      incentives: computed.expenses.incentives,
      packageIncentives: meta?.packageIncentives ?? 0,
      staffTips: meta?.staffTips ?? computed.separateItems.staffTips,
      powerBill: computed.expenses.powerBill,
      products: computed.expenses.products,
      marketing: computed.expenses.marketing,
      salonExpenses: computed.expenses.salonExpenses,
      totalOperatingExpenses: computed.expenses.totalOperatingExpenses,
      operatingProfit: computed.operatingProfit,
      operatingMarginPct: computed.operatingMarginPct,
      staffAdvances: computed.separateItems.staffAdvances,
      ownerWithdrawals: computed.separateItems.ownerWithdrawals,
      packageCollections: computed.separateItems.packageCollections,
      packageRedemptions: computed.separateItems.packageRedemptions,
      outstandingPackageObligations: computed.separateItems.outstandingPackageObligations,
      runByUserId: user.id,
      runByName: user.fullName,
    };

    if (existingReport) {
      const before = { ...existingReport };
      Object.assign(existingReport, snapshot, { updatedAt: now });
      logAudit(db, {
        entityType: 'pnl_reports',
        entityId: existingReport.id,
        action: 'UPDATE',
        branchId: branch.id,
        actorUserId: user.id,
        actorName: user.fullName,
        summary: `Re-ran & updated P&L report for ${branch.name} (${monthKey})`,
        beforeJson: before as unknown as Record<string, unknown>,
        afterJson: existingReport as unknown as Record<string, unknown>,
      });
      saveDb(db);
      res.json({ report: existingReport, isUpdate: true });
      return;
    }

    const record = {
      id: uuid(),
      ...snapshot,
      createdAt: now,
      updatedAt: now,
    };
    db.savedPnLReports.push(record);
    logAudit(db, {
      entityType: 'pnl_reports',
      entityId: record.id,
      action: 'CREATE',
      branchId: branch.id,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Ran & saved P&L report for ${branch.name} (${monthKey})`,
      beforeJson: null,
      afterJson: record as unknown as Record<string, unknown>,
    });
    saveDb(db);
    res.status(201).json({ report: record, isUpdate: false });
  });

  app.delete('/api/pnl-reports/:id', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user || user.role !== 'OWNER') {
      res.status(403).json({ error: 'Only the Owner can delete saved P&L reports.' });
      return;
    }
    const db = getDb();
    const list = db.savedPnLReports ?? [];
    const idx = list.findIndex((r) => r.id === req.params['id']);
    if (idx === -1) {
      res.status(404).json({ error: 'Saved P&L report not found.' });
      return;
    }
    const [removed] = list.splice(idx, 1);
    db.savedPnLReports = list;
    logAudit(db, {
      entityType: 'pnl_reports',
      entityId: removed.id,
      action: 'DELETE',
      branchId: removed.branchId,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Deleted saved P&L report for ${removed.branchName} (${removed.monthKey})`,
      beforeJson: removed as unknown as Record<string, unknown>,
      afterJson: null,
    });
    saveDb(db);
    res.json({ ok: true });
  });

  // Manager Branch Summary (strictly scoped to assigned branch, NO owner P&L or revenue)
  app.get('/api/manager-summary', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const db = getDb();
    const allowed = new Set(allowedBranchIds(user, db));
    const today = todayStr();
    const monthStart = monthStartStr();
    const branchId =
      typeof req.query['branchId'] === 'string' && allowed.has(req.query['branchId'])
        ? req.query['branchId']
        : Array.from(allowed)[0] ?? '';

    const activeStaff = db.staff.filter((s) => s.isActive && s.branchId === branchId);
    const todayAtt = db.attendance.filter((a) => a.branchId === branchId && a.attendanceDate === today);
    const monthAttendance = db.attendance.filter(
      (a) => a.branchId === branchId && a.attendanceDate >= monthStart && a.attendanceDate <= today
    );
    const monthExpenses = db.expenses.filter(
      (e) => e.branchId === branchId && e.expenseDate >= monthStart && e.expenseDate <= today
    );
    const monthDailySales = db.dailySales.filter(
      (s) => s.branchId === branchId && s.saleDate >= monthStart && s.saleDate <= today
    );
    const monthTips = db.staffTips.filter(
      (t) => t.branchId === branchId && t.tipDate >= monthStart && t.tipDate <= today
    );
    const monthIncentives = db.packageIncentives.filter(
      (p) => p.branchId === branchId && p.saleDate >= monthStart && p.saleDate <= today
    );

    const monthKey = today.slice(0, 7);
    const [curYear, curMonth] = monthKey.split('-').map(Number);
    const daysInMonth = curYear && curMonth ? new Date(curYear, curMonth, 0).getDate() : 30;
    const isWeekendISO = (isoDate: string): boolean => {
      const parts = isoDate.split('-');
      if (parts.length !== 3) return false;
      const day = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])).getDay();
      return day === 0 || day === 6;
    };

    let monthSalaryAfterLeave = 0;
    let monthAttendanceOtIncentive = 0;
    for (const member of activeStaff) {
      const mRecs = monthAttendance.filter((a) => a.staffId === member.id);
      const presentDays = mRecs.filter((a) => a.status === 'Present').length;
      const weekOffDays = mRecs.filter((a) => a.status === 'WeekOFF').length;
      const leaveRecs = mRecs.filter((a) => a.status === 'Leave');
      const weekdayLeaves = leaveRecs.filter((a) => !isWeekendISO(a.attendanceDate)).length;
      const weekendLeaves = leaveRecs.filter((a) => isWeekendISO(a.attendanceDate)).length;
      const deductionDays = weekdayLeaves + weekendLeaves * 2;
      const netPayableDays = Math.max(0, presentDays + weekOffDays - deductionDays);
      const otHours = roundMoney(
        mRecs
          .filter((a) => a.status === 'Present' && (a.otHours ?? 0) > 0)
          .reduce((sum, a) => sum + (a.otHours ?? 0), 0)
      );
      monthSalaryAfterLeave += roundMoney(netPayableDays * (member.monthlySalary / daysInMonth));
      monthAttendanceOtIncentive += calculateOtIncentive(member.monthlySalary, otHours);
    }
    monthSalaryAfterLeave = roundMoney(monthSalaryAfterLeave);
    monthAttendanceOtIncentive = roundMoney(monthAttendanceOtIncentive);

    const managerCategoryIds = new Set(
      db.expenseCategories.filter((c) => c.allowedRole === 'MANAGER').map((c) => c.id)
    );
    const visibleExpenses =
      user.role === 'MANAGER'
        ? monthExpenses.filter((e) => managerCategoryIds.has(e.categoryId))
        : monthExpenses;
    const monthExpensesTotal = roundMoney(visibleExpenses.reduce((sum, e) => sum + e.amount, 0));
    const monthTipsTotal = roundMoney(monthTips.reduce((sum, t) => sum + t.amount, 0));
    const monthIncentivesTotal = roundMoney(monthIncentives.reduce((sum, p) => sum + p.incentiveAmount, 0));
    const monthTotalSalariesTillDate = roundMoney(
      monthSalaryAfterLeave + monthAttendanceOtIncentive + monthIncentivesTotal + monthTipsTotal
    );

    const openingBalRecord = db.monthlyOpeningBalances.find(
      (item) => item.branchId === branchId && item.monthKey === monthKey
    );
    const openingBalance = openingBalRecord ? roundMoney(openingBalRecord.amount) : 0;
    const monthTotalSales = roundMoney(monthDailySales.reduce((sum, s) => sum + s.totalSale, 0));
    const monthCashReceivedTotal = roundMoney(monthDailySales.reduce((sum, s) => sum + s.cashReceived, 0));
    const monthCashExpensesTotal = roundMoney(
      monthExpenses.filter((e) => e.paymentMode === 'Cash').reduce((sum, e) => sum + e.amount, 0)
    );
    const availableCashInCounter = roundMoney(openingBalance + monthCashReceivedTotal - monthCashExpensesTotal);

    const todayDailySaleCount = monthDailySales.filter((s) => s.saleDate === today).length;
    const todayExpensesCount = visibleExpenses.filter((e) => e.expenseDate === today).length;
    const todayTipsCount = monthTips.filter((t) => t.tipDate === today).length;
    const todayIncentivesCount = monthIncentives.filter((p) => p.saleDate === today).length;

    res.json({
      branchId,
      today,
      activeStaffCount: activeStaff.length,
      presentToday: todayAtt.filter((a) => a.status === 'Present').length,
      weekOffToday: todayAtt.filter((a) => a.status === 'WeekOFF').length,
      leaveToday: todayAtt.filter((a) => a.status === 'Leave').length,
      otToday: todayAtt.filter((a) => a.status === 'Present' && (a.otHours ?? 0) > 0).length,
      monthOtHoursTotal: roundMoney(
        monthAttendance
          .filter((a) => a.status === 'Present' && (a.otHours ?? 0) > 0)
          .reduce((sum, a) => sum + (a.otHours ?? 0), 0)
      ),
      monthOtIncentiveTotal: monthAttendanceOtIncentive,
      monthSalaryAfterLeave,
      monthTotalSalariesTillDate,
      monthTotalSales,
      monthDailySaleCount: monthDailySales.length,
      monthCashReceivedTotal,
      monthCashExpensesTotal,
      openingBalance,
      openingBalanceSet: Boolean(openingBalRecord),
      availableCashInCounter,
      monthExpensesTotal,
      monthTipsTotal,
      monthIncentivesTotal,
      unmarkedCount: Math.max(0, activeStaff.length - todayAtt.length),
      todayDailySaleCount,
      todayExpensesCount,
      todayTipsCount,
      todayIncentivesCount,
    });
  });

  // Daily Sales (Manager branch-scoped, also readable by Owner)
  app.get('/api/daily-sales', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const db = getDb();
    const allowed = new Set(allowedBranchIds(user, db));
    const branchId = typeof req.query['branchId'] === 'string' ? req.query['branchId'] : '';
    const startDate = typeof req.query['startDate'] === 'string' ? req.query['startDate'] : '';
    const endDate = typeof req.query['endDate'] === 'string' ? req.query['endDate'] : '';

    if (branchId && branchId !== 'ALL' && !allowed.has(branchId)) {
      res.status(403).json({ error: 'Unauthorized branch access.' });
      return;
    }
    const rows = db.dailySales
      .filter((s) => {
        if (!allowed.has(s.branchId)) return false;
        if (branchId && branchId !== 'ALL' && s.branchId !== branchId) return false;
        if (startDate && s.saleDate < startDate) return false;
        if (endDate && s.saleDate > endDate) return false;
        return true;
      })
      .sort((a, b) => b.saleDate.localeCompare(a.saleDate) || b.createdAt.localeCompare(a.createdAt));

    res.json({ dailySales: rows });
  });

  app.post('/api/daily-sales', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const parsed = dailySaleSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    if (!canAccessBranch(user, parsed.data.branchId)) {
      res.status(403).json({ error: 'You cannot record daily sales for this branch.' });
      return;
    }
    const db = getDb();
    if (!db.branches.some((b) => b.id === parsed.data.branchId)) {
      res.status(404).json({ error: 'Branch not found.' });
      return;
    }
    const now = new Date().toISOString();
    const totalSale = roundMoney(parsed.data.totalSale);
    const cashReceived = roundMoney(parsed.data.cashReceived);
    const cardPayment = roundMoney(parsed.data.cardPayment ?? 0);
    const upiPayment = roundMoney(totalSale - cashReceived - cardPayment);
    const record = {
      id: uuid(),
      branchId: parsed.data.branchId,
      saleDate: parsed.data.saleDate,
      totalSale,
      cashReceived,
      cardPayment,
      upiPayment,
      remarks: parsed.data.remarks,
      createdBy: user.id,
      createdAt: now,
      updatedAt: now,
    };
    db.dailySales.push(record);
    logAudit(db, {
      entityType: 'daily_sales',
      entityId: record.id,
      action: 'CREATE',
      branchId: record.branchId,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Logged daily sale ₹${record.totalSale.toLocaleString('en-IN')} (Cash ₹${record.cashReceived.toLocaleString('en-IN')}, Card ₹${record.cardPayment.toLocaleString('en-IN')}, UPI ₹${record.upiPayment.toLocaleString('en-IN')}) on ${record.saleDate}`,
      beforeJson: null,
      afterJson: record as unknown as Record<string, unknown>,
    });
    saveDb(db);
    res.status(201).json({ record });
  });

  app.patch('/api/daily-sales/:id', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const db = getDb();
    const record = db.dailySales.find((s) => s.id === req.params['id']);
    if (!record) {
      res.status(404).json({ error: 'Daily sale entry not found.' });
      return;
    }
    if (!canAccessBranch(user, record.branchId)) {
      res.status(403).json({ error: 'Unauthorized branch access.' });
      return;
    }
    const parsed = dailySaleSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const before = { ...record };
    if (parsed.data.branchId !== undefined) {
      if (!canAccessBranch(user, parsed.data.branchId)) {
        res.status(403).json({ error: 'You cannot move entries to an unassigned branch.' });
        return;
      }
      if (!db.branches.some((b) => b.id === parsed.data.branchId)) {
        res.status(404).json({ error: 'Branch not found.' });
        return;
      }
      record.branchId = parsed.data.branchId;
    }
    if (parsed.data.saleDate !== undefined) record.saleDate = parsed.data.saleDate;
    if (parsed.data.totalSale !== undefined) record.totalSale = roundMoney(parsed.data.totalSale);
    if (parsed.data.cashReceived !== undefined) record.cashReceived = roundMoney(parsed.data.cashReceived);
    if (parsed.data.cardPayment !== undefined) record.cardPayment = roundMoney(parsed.data.cardPayment);
    record.upiPayment = roundMoney(record.totalSale - record.cashReceived - (record.cardPayment ?? 0));
    if (parsed.data.remarks !== undefined) record.remarks = parsed.data.remarks;
    record.updatedAt = new Date().toISOString();

    logAudit(db, {
      entityType: 'daily_sales',
      entityId: record.id,
      action: 'UPDATE',
      branchId: record.branchId,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Updated daily sale on ${record.saleDate}: ₹${record.totalSale.toLocaleString('en-IN')} (Cash ₹${record.cashReceived.toLocaleString('en-IN')}, Card ₹${(record.cardPayment ?? 0).toLocaleString('en-IN')}, UPI ₹${record.upiPayment.toLocaleString('en-IN')})`,
      beforeJson: before as unknown as Record<string, unknown>,
      afterJson: record as unknown as Record<string, unknown>,
    });
    saveDb(db);
    res.json({ record });
  });

  app.delete('/api/daily-sales/:id', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (user.role !== 'OWNER') {
      res.status(403).json({ error: 'Only the Owner can delete daily sale entries.' });
      return;
    }
    const db = getDb();
    const idx = db.dailySales.findIndex((s) => s.id === req.params['id']);
    if (idx === -1) {
      res.status(404).json({ error: 'Daily sale entry not found.' });
      return;
    }
    const [removed] = db.dailySales.splice(idx, 1);
    logAudit(db, {
      entityType: 'daily_sales',
      entityId: removed.id,
      action: 'DELETE',
      branchId: removed.branchId,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Deleted daily sale on ${removed.saleDate}: ₹${removed.totalSale.toLocaleString('en-IN')}`,
      beforeJson: removed as unknown as Record<string, unknown>,
      afterJson: null,
    });
    saveDb(db);
    res.json({ ok: true });
  });

  // Monthly Opening Cash Balances (Owner manages per branch & month on the 1st)
  app.get('/api/opening-balances', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const db = getDb();
    const allowed = new Set(allowedBranchIds(user, db));
    const branchId = typeof req.query['branchId'] === 'string' ? req.query['branchId'] : '';
    const monthKey = typeof req.query['monthKey'] === 'string' ? req.query['monthKey'] : '';

    if (branchId && branchId !== 'ALL' && !allowed.has(branchId)) {
      res.status(403).json({ error: 'Unauthorized branch access.' });
      return;
    }
    const rows = db.monthlyOpeningBalances
      .filter((ob) => {
        if (!allowed.has(ob.branchId)) return false;
        if (branchId && branchId !== 'ALL' && ob.branchId !== branchId) return false;
        if (monthKey && ob.monthKey !== monthKey) return false;
        return true;
      })
      .sort((a, b) => b.monthKey.localeCompare(a.monthKey));

    res.json({ openingBalances: rows });
  });

  app.put('/api/opening-balances', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user || user.role !== 'OWNER') {
      res.status(403).json({ error: 'Only the Owner can set or update monthly opening cash balances.' });
      return;
    }
    const parsed = monthlyOpeningBalanceSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const db = getDb();
    const branch = db.branches.find((b) => b.id === parsed.data.branchId);
    if (!branch) {
      res.status(404).json({ error: 'Branch not found.' });
      return;
    }

    const now = new Date().toISOString();
    const existing = db.monthlyOpeningBalances.find(
      (ob) => ob.branchId === parsed.data.branchId && ob.monthKey === parsed.data.monthKey
    );
    const amount = roundMoney(parsed.data.amount);

    if (existing) {
      const before = { ...existing };
      existing.amount = amount;
      existing.remarks = parsed.data.remarks;
      existing.updatedBy = user.id;
      existing.updatedAt = now;
      logAudit(db, {
        entityType: 'opening_balances',
        entityId: existing.id,
        action: 'UPDATE',
        branchId: existing.branchId,
        actorUserId: user.id,
        actorName: user.fullName,
        summary: `Updated opening cash balance for ${branch.name} (${existing.monthKey}): ₹${amount.toLocaleString('en-IN')}`,
        beforeJson: before as unknown as Record<string, unknown>,
        afterJson: existing as unknown as Record<string, unknown>,
      });
      saveDb(db);
      res.json({ openingBalance: existing });
      return;
    }

    const record = {
      id: uuid(),
      branchId: parsed.data.branchId,
      monthKey: parsed.data.monthKey,
      amount,
      remarks: parsed.data.remarks,
      updatedBy: user.id,
      createdAt: now,
      updatedAt: now,
    };
    db.monthlyOpeningBalances.push(record);
    logAudit(db, {
      entityType: 'opening_balances',
      entityId: record.id,
      action: 'CREATE',
      branchId: record.branchId,
      actorUserId: user.id,
      actorName: user.fullName,
      summary: `Set opening cash balance for ${branch.name} (${record.monthKey}): ₹${amount.toLocaleString('en-IN')}`,
      beforeJson: null,
      afterJson: record as unknown as Record<string, unknown>,
    });
    saveDb(db);
    res.status(201).json({ openingBalance: record });
  });

  // Running Daily Cash Balance (for Manager Expenses tab)
  app.get('/api/cash-balance', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const db = getDb();
    const allowed = allowedBranchIds(user, db);
    const requestedBranchId = typeof req.query['branchId'] === 'string' ? req.query['branchId'] : '';
    const branchId = requestedBranchId && requestedBranchId !== 'ALL' ? requestedBranchId : allowed[0] ?? '';

    if (!branchId) {
      res.status(404).json({ error: 'No branch assigned.' });
      return;
    }
    if (!canAccessBranch(user, branchId)) {
      res.status(403).json({ error: 'Unauthorized branch access.' });
      return;
    }

    const date =
      typeof req.query['date'] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query['date'])
        ? req.query['date']
        : todayStr();
    const monthKey = date.slice(0, 7);
    const monthStart = `${monthKey}-01`;
    const isFirstDayOfMonth = date === monthStart;

    const ob = db.monthlyOpeningBalances.find(
      (item) => item.branchId === branchId && item.monthKey === monthKey
    );
    const openingBalance = ob ? roundMoney(ob.amount) : 0;

    let priorCashReceived = 0;
    let cashReceivedToday = 0;
    for (const sale of db.dailySales) {
      if (sale.branchId !== branchId) continue;
      if (sale.saleDate >= monthStart && sale.saleDate < date) {
        priorCashReceived += sale.cashReceived;
      } else if (sale.saleDate === date) {
        cashReceivedToday += sale.cashReceived;
      }
    }

    let priorCashExpenses = 0;
    let cashExpensesToday = 0;
    let nonCashExpensesToday = 0;
    for (const exp of db.expenses) {
      if (exp.branchId !== branchId) continue;
      if (exp.expenseDate >= monthStart && exp.expenseDate < date) {
        if (exp.paymentMode === 'Cash') priorCashExpenses += exp.amount;
      } else if (exp.expenseDate === date) {
        if (exp.paymentMode === 'Cash') cashExpensesToday += exp.amount;
        else nonCashExpensesToday += exp.amount;
      }
    }

    priorCashReceived = roundMoney(priorCashReceived);
    cashReceivedToday = roundMoney(cashReceivedToday);
    priorCashExpenses = roundMoney(priorCashExpenses);
    cashExpensesToday = roundMoney(cashExpensesToday);
    nonCashExpensesToday = roundMoney(nonCashExpensesToday);

    // On the 1st of the month, prior cash received & expenses are 0, so yesterday's balance equals the Owner's opening balance.
    const yesterdayBalanceAfterExpenses = roundMoney(openingBalance + priorCashReceived - priorCashExpenses);
    const totalCashAvailable = roundMoney(yesterdayBalanceAfterExpenses + cashReceivedToday);
    const closingCashBalance = roundMoney(totalCashAvailable - cashExpensesToday);

    res.json({
      branchId,
      date,
      monthKey,
      isFirstDayOfMonth,
      openingBalance,
      openingBalanceSet: Boolean(ob),
      openingBalanceRemarks: ob?.remarks ?? '',
      priorCashReceived,
      priorCashExpenses,
      yesterdayBalanceAfterExpenses,
      cashReceivedToday,
      totalCashAvailable,
      cashExpensesToday,
      nonCashExpensesToday,
      closingCashBalance,
    });
  });

  // Audit Logs (Owner Only)
  app.get('/api/audit-logs', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user || user.role !== 'OWNER') {
      res.status(403).json({ error: 'Owner access required.' });
      return;
    }
    const db = getDb();
    res.json({ logs: db.auditLogs.slice(0, 150) });
  });

  // SQL Scripts Download (read-only allowlist for Supabase setup deliverables)
  app.get('/api/supabase-scripts/:name', requireAuth, (req: AuthRequest, res) => {
    const user = getCurrentUser(req);
    if (!user || user.role !== 'OWNER') {
      res.status(403).json({ error: 'Owner access required.' });
      return;
    }
    const allowlist: Record<string, string> = {
      schema: '01_schema.sql',
      rls: '02_rls_policies.sql',
      seed: '03_seed.sql',
    };
    const fileName = allowlist[req.params['name'] ?? ''];
    if (!fileName) {
      res.status(404).json({ error: 'Script not found.' });
      return;
    }
    const baseDir = path.resolve(process.cwd(), 'supabase');
    const resolved = path.resolve(baseDir, fileName);
    if (!resolved.startsWith(baseDir + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Script unavailable.' });
      return;
    }
    res.type('text/plain').send(fs.readFileSync(resolved, 'utf8'));
  });

  // Unknown API route handler
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Vite Middleware (dev) or static dist serving (prod)
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SalonLedger server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
