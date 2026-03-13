import { Router, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { db } from '../lib/firebase-admin';
import { requireAuth, requireAdmin, AuthRequest } from '../middleware/auth';
import { JWT_SECRET } from '../lib/config';

const router = Router();

const SALT_ROUNDS = 10;

/**
 * POST /api/auth/login
 * Validate email + password against Firestore users collection.
 * Returns user session data on success.
 */
router.post('/login', async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'נדרשים אימייל וסיסמה' });
    }

    const emailTrimmed = String(email).trim();
    const emailLower = emailTrimmed.toLowerCase();

    if (process.env.NODE_ENV === 'development') {
      console.log('[LOGIN] Attempting login for:', emailLower);
    }

    // Try lowercase first (standard), then exact input (legacy users like "ADMIN")
    let usersSnap = await db.collection('users').where('email', '==', emailLower).limit(1).get();
    if (usersSnap.empty && emailTrimmed !== emailLower) {
      usersSnap = await db.collection('users').where('email', '==', emailTrimmed).limit(1).get();
    }
    if (usersSnap.empty) {
      return res.status(401).json({ error: 'אימייל או סיסמה שגויים' });
    }
    const matchedDoc = usersSnap.docs[0];

    const userData = matchedDoc.data();
    const storedPassword = userData.password;

    if (!storedPassword) {
      return res.status(401).json({ error: 'אימייל או סיסמה שגויים' });
    }

    // Support both bcrypt hashed and legacy plaintext passwords
    let valid = false;
    if (storedPassword.startsWith('$2a$') || storedPassword.startsWith('$2b$')) {
      valid = await bcrypt.compare(password, storedPassword);
    } else {
      // Legacy plaintext comparison — migrate password to hashed on successful login
      valid = storedPassword === password;
      if (valid) {
        const hashed = await bcrypt.hash(password, SALT_ROUNDS);
        await db.collection('users').doc(matchedDoc.id).update({
          password: hashed,
          passwordMigratedAt: new Date().toISOString()
        });
      }
    }

    if (!valid) {
      return res.status(401).json({ error: 'אימייל או סיסמה שגויים' });
    }

    const token = jwt.sign(
      { uid: matchedDoc.id, email: userData.email, role: userData.role || 'VIEWER' },
      JWT_SECRET,
      { expiresIn: '24h' }
    );
    return res.json({
      token,
      uid: matchedDoc.id,
      fullName: userData.fullName || userData.email,
      email: userData.email,
      role: userData.role || 'VIEWER',
      permissions: userData.permissions || null
    });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ error: 'שגיאה בהתחברות' });
  }
});

/**
 * POST /api/auth/create-user
 * Create a new user with a hashed password.
 */
router.post('/create-user', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const { email, fullName, password, role } = req.body;

    if (!email || !fullName || !password) {
      return res.status(400).json({ error: 'נדרשים שם, אימייל וסיסמה' });
    }

    const hashed = await bcrypt.hash(password, SALT_ROUNDS);
    const uid = `user_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    await db.collection('users').doc(uid).set({
      email: email.trim().toLowerCase(),
      fullName: fullName.trim(),
      password: hashed,
      role: role || 'VIEWER',
      active: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });

    return res.json({ uid });
  } catch (err) {
    console.error('Create user error:', err);
    return res.status(500).json({ error: 'שגיאה ביצירת משתמש' });
  }
});

/**
 * POST /api/auth/update-password
 * Update a user's password (hashed).
 */
router.post('/update-password', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const { uid, password } = req.body;

    if (!uid || !password) {
      return res.status(400).json({ error: 'נדרשים UID וסיסמה' });
    }

    const hashed = await bcrypt.hash(password, SALT_ROUNDS);

    await db.collection('users').doc(uid).update({
      password: hashed,
      updatedAt: new Date().toISOString()
    });

    return res.json({ success: true });
  } catch (err) {
    console.error('Update password error:', err);
    return res.status(500).json({ error: 'שגיאה בעדכון סיסמה' });
  }
});

/**
 * POST /api/auth/hash-existing
 * One-time migration: hash all plaintext passwords in the users collection.
 */
router.post('/hash-existing', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const usersSnap = await db.collection('users').get();
    let migrated = 0;
    let skipped = 0;

    for (const userDoc of usersSnap.docs) {
      const pw = userDoc.data().password;
      if (!pw) { skipped++; continue; }
      if (pw.startsWith('$2a$') || pw.startsWith('$2b$')) { skipped++; continue; }

      const hashed = await bcrypt.hash(pw, SALT_ROUNDS);
      await db.collection('users').doc(userDoc.id).update({
        password: hashed,
        passwordMigratedAt: new Date().toISOString()
      });
      migrated++;
    }

    return res.json({ migrated, skipped });
  } catch (err) {
    console.error('Hash migration error:', err);
    return res.status(500).json({ error: 'שגיאה במיגרציה' });
  }
});

export default router;
